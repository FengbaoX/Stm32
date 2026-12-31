import * as cp from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const RUNTIME_ARCHIVE_NAME = 'openocd-runtime.tar.gz';
const TAR_TIMEOUT_MS = 60_000;

export interface BundledRuntimeInfo {
    executable: string;
    scriptsRoot: string;
    destination: string;
    archivePath: string;
    platformKey: string;
    alreadyInstalled: boolean;
    version: string;
}

export interface BundledRuntimeOptions {
    platform?: NodeJS.Platform;
    arch?: string;
    log?: (line: string) => void;
    progress?: (message: string) => void;
}

export function runtimePlatformKey(
    platform: NodeJS.Platform = process.platform,
    arch: string = process.arch
): string {
    return `${platform}-${arch}`;
}

export function bundledRuntimeArchivePath(extensionRoot: string, platformKey: string): string {
    return path.join(extensionRoot, 'resources', 'openocd', platformKey, RUNTIME_ARCHIVE_NAME);
}

function sha256File(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', chunk => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

function isExecutableFile(filePath: string, platform: NodeJS.Platform): boolean {
    try {
        if (!fs.statSync(filePath).isFile()) { return false; }
        if (platform !== 'win32') {
            fs.accessSync(filePath, fs.constants.X_OK);
        }
        return true;
    } catch {
        return false;
    }
}

export function validateBundledRuntimeDirectory(
    destination: string,
    platform: NodeJS.Platform = process.platform
): { executable: string; scriptsRoot: string } | undefined {
    const executable = path.join(destination, 'bin', platform === 'win32' ? 'openocd.exe' : 'openocd');
    const scriptsRoot = path.join(destination, 'openocd', 'scripts');
    if (!isExecutableFile(executable, platform) ||
        !fs.existsSync(path.join(scriptsRoot, 'target', 'stm32c5x.cfg')) ||
        !fs.existsSync(path.join(scriptsRoot, 'interface', 'cmsis-dap.cfg'))) {
        return undefined;
    }
    // An interrupted installation can leave a working binary and target
    // script without the chip-specific STLDR files required for programming.
    for (const name of ['STM32C53x_C54x', 'STM32C55x_C56x', 'STM32C59x_C5Ax']) {
        try {
            const file = path.join(scriptsRoot, 'flash_loaders', 'stm32c5', name + '.xldr');
            const bytes = fs.readFileSync(file);
            if (bytes.length < 52 || bytes.readUInt32BE(0) !== 0x7f454c46 ||
                bytes.readUInt16LE(18) !== 40 || bytes.readUInt32LE(32) +
                bytes.readUInt16LE(46) * bytes.readUInt16LE(48) > bytes.length) { return undefined; }
        } catch { return undefined; }
    }
    return { executable, scriptsRoot };
}

function extractRuntimeArchive(archivePath: string, destination: string, platform: NodeJS.Platform): void {
    const args = platform === 'win32'
        ? ['-xzf', archivePath]
        : ['-xzf', archivePath, '--no-same-owner'];
    const candidates = platform === 'win32'
        ? ['tar.exe', path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')]
        : ['tar'];
    let missingError: NodeJS.ErrnoException | undefined;

    for (const command of candidates) {
        const result = cp.spawnSync(command, args, {
            cwd: destination,
            encoding: 'utf-8',
            timeout: TAR_TIMEOUT_MS,
            windowsHide: true
        });
        const error = result.error as NodeJS.ErrnoException | undefined;
        if (error?.code === 'ENOENT') {
            missingError = error;
            continue;
        }
        if (error) {
            throw new Error(`无法执行 ${command} 解压内置 OpenOCD: ${error.message}`);
        }
        if (result.status !== 0) {
            const detail = `${result.stderr || ''}${result.stdout || ''}`.trim();
            throw new Error(
                `解压内置 OpenOCD 失败: ${detail || `tar 退出码 ${result.status ?? 'unknown'}`}`
            );
        }
        return;
    }

    throw new Error(
        `当前系统缺少 tar 解压工具，无法释放内置 OpenOCD: ${missingError?.message || 'tar not found'}`
    );
}

function readOpenOcdVersion(executable: string): string {
    const result = cp.spawnSync(executable, ['--version'], {
        encoding: 'utf-8',
        timeout: 10_000,
        windowsHide: true
    });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
    if (result.error) {
        throw new Error(`内置 OpenOCD 无法运行: ${result.error.message}`);
    }
    if (result.status !== 0) {
        throw new Error(`内置 OpenOCD 无法运行: ${output || `退出码 ${result.status ?? 'unknown'}`}`);
    }
    const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return lines.find(line => /Open On-Chip Debugger/i.test(line)) || lines[0] || 'OpenOCD';
}

export async function ensureExtractedBundledRuntime(
    extensionRoot: string,
    globalStorageRoot: string,
    options: BundledRuntimeOptions = {}
): Promise<BundledRuntimeInfo | undefined> {
    const platform = options.platform ?? process.platform;
    const arch = options.arch ?? process.arch;
    const platformKey = runtimePlatformKey(platform, arch);
    const archivePath = bundledRuntimeArchivePath(extensionRoot, platformKey);
    if (!fs.existsSync(archivePath)) {
        return undefined;
    }

    const archiveHash = await sha256File(archivePath);
    const runtimeRoot = path.join(globalStorageRoot, 'runtimes');
    const destination = path.join(runtimeRoot, `openocd-${platformKey}-${archiveHash.slice(0, 12)}`);
    const existing = validateBundledRuntimeDirectory(destination, platform);
    if (existing) {
        const version = readOpenOcdVersion(existing.executable);
        options.log?.(`[RUNTIME] 使用内置 OpenOCD: ${destination} (${version})`);
        return {
            ...existing,
            destination,
            archivePath,
            platformKey,
            alreadyInstalled: true,
            version
        };
    }

    options.progress?.(`解压内置 OpenOCD 运行时 (${platformKey})...`);
    fs.mkdirSync(runtimeRoot, { recursive: true });
    const temporary = path.join(
        runtimeRoot,
        `.extract-${platformKey}-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`
    );
    fs.mkdirSync(temporary, { recursive: true });

    try {
        extractRuntimeArchive(archivePath, temporary, platform);
        const extracted = validateBundledRuntimeDirectory(temporary, platform);
        if (!extracted) {
            throw new Error(`内置 OpenOCD 压缩包内容不完整: ${archivePath}`);
        }
        if (platform !== 'win32') {
            fs.chmodSync(extracted.executable, 0o755);
        }
        const version = readOpenOcdVersion(extracted.executable);

        if (fs.existsSync(destination)) {
            const invalidDestination = `${destination}-invalid-${Date.now()}`;
            fs.renameSync(destination, invalidDestination);
            options.log?.(`[RUNTIME] 旧的不完整运行时已移至 ${invalidDestination}`);
        }
        fs.renameSync(temporary, destination);

        const installed = validateBundledRuntimeDirectory(destination, platform);
        if (!installed) {
            throw new Error(`内置 OpenOCD 解压后校验失败: ${destination}`);
        }
        options.log?.(`[RUNTIME] 已解压内置 OpenOCD: ${destination} (${version})`);
        return {
            ...installed,
            destination,
            archivePath,
            platformKey,
            alreadyInstalled: false,
            version
        };
    } catch (error) {
        try {
            if (fs.existsSync(temporary)) {
                fs.rmSync(temporary, { recursive: true, force: true });
            }
        } catch {
            // Preserve the original extraction error.
        }
        throw error;
    }
}
