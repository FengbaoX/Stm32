import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const DEFAULT_FLASH_TIMEOUT_MS = 120_000;

export interface FlashCommandOptions {
    timeoutMs?: number;
    onOutput?: (output: string) => void;
    onPathPrepared?: (originalPath: string, openOcdPath: string) => void;
    operation?: string;
    workspaceFolder?: string;
}

export interface PreparedFlashPath {
    path: string;
    cleanup?: () => void;
}

export function stripOpenOcdTelnetControls(value: string): string {
    return value
        .replace(/\xff[\xfb-\xfe][^\xff]?/g, '')
        .replace(/\xff\xff/g, '')
        .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
        .replace(/\x00/g, '')
        .replace(/\r/g, '');
}

function countOpenOcdPrompts(output: string): number {
    return (output.match(/(?:^|\n)> /g) || []).length;
}

export function quoteOpenOcdArgument(value: string): string {
    const normalized = path.sep === '/' ? value : value.split(path.sep).join('/');
    const escaped = normalized
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\$/g, '\\$')
        .replace(/\[/g, '\\[')
        .replace(/\]/g, '\\]')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');
    return `"${escaped}"`;
}

export function buildFlashProgramCommand(elfPath: string, resetAfter: boolean): string {
    return `program ${quoteOpenOcdArgument(elfPath)} verify${resetAfter ? ' reset' : ''}`;
}

function isAsciiPath(value: string): boolean {
    return /^[\x20-\x7E]+$/.test(value);
}

export function prepareOpenOcdFlashPath(
    elfPath: string,
    workspaceFolder?: string
): PreparedFlashPath {
    const absoluteElfPath = path.resolve(elfPath);
    if (isAsciiPath(absoluteElfPath)) {
        return { path: absoluteElfPath };
    }

    const baseName = path.basename(absoluteElfPath).replace(/[^\x20-\x7E]/g, '_');
    const aliasName = `flash-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}-${baseName}`;
    const candidates: Array<{ directory: string; displayPath: (alias: string) => string }> = [
        {
            directory: path.join(os.tmpdir(), 'openocd-live-watch-flash'),
            displayPath: alias => alias
        }
    ];
    if (workspaceFolder) {
        candidates.push({
            directory: path.join(workspaceFolder, '.openocd-live-watch'),
            displayPath: alias => `.openocd-live-watch/${path.basename(alias)}`
        });
    }

    for (const candidate of candidates) {
        try {
            fs.mkdirSync(candidate.directory, { recursive: true });
            const aliasAbsolutePath = path.join(candidate.directory, aliasName);
            const openOcdPath = candidate.displayPath(aliasAbsolutePath);
            if (!isAsciiPath(openOcdPath)) { continue; }
            try {
                fs.symlinkSync(absoluteElfPath, aliasAbsolutePath, 'file');
            } catch {
                fs.copyFileSync(absoluteElfPath, aliasAbsolutePath);
            }
            return {
                path: openOcdPath,
                cleanup: () => {
                    try { fs.unlinkSync(aliasAbsolutePath); } catch { }
                }
            };
        } catch {
            // Try the workspace-relative alias next.
        }
    }

    throw new Error(
        `ELF 路径包含非 ASCII 字符，且无法创建 ASCII 临时别名: ${elfPath}。` +
        '请将工程移动到纯英文路径，或确认系统临时目录可写。'
    );
}

export function extractOpenOcdError(output: string): string | undefined {
    const lines = output
        .replace(/\r/g, '')
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
    for (const line of lines) {
        if (/^>?\s*program\s/i.test(line)) {
            continue;
        }
        if (/(?:^|\s)(?:Error|Fatal)\s*:/i.test(line) ||
            /^\*\*\s*(?:Programming|Verify)\s+Failed\s*\*\*\s*$/i.test(line) ||
            /^(?:invalid command name|wrong # args|can't (?:read|set|unset)|no such variable)\b/i.test(line) ||
            /\b(?:programming|verify|flash (?:write|erase)|writing flash|reset)\s+failed\b/i.test(line) ||
            /\bchecksum mismatch\b/i.test(line)) {
            return line;
        }
    }
    return undefined;
}

export function flashProgressMessage(output: string): string | undefined {
    if (/\*\*\s*Resetting Target\s*\*\*/i.test(output)) {
        return '正在复位目标...';
    }
    if (/\*\*\s*Verified OK\s*\*\*/i.test(output)) {
        return '校验通过';
    }
    if (/\*\*\s*Verify Started\s*\*\*/i.test(output)) {
        return '正在校验 Flash...';
    }
    if (/\*\*\s*Programming Finished\s*\*\*/i.test(output)) {
        return '写入完成';
    }
    if (/\*\*\s*Programming Started\s*\*\*/i.test(output)) {
        return '正在写入 Flash...';
    }
    return undefined;
}

export function runOpenOcdCommand(
    port: number,
    command: string,
    options: FlashCommandOptions = {}
): Promise<string> {
    const timeoutMs = options.timeoutMs && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_FLASH_TIMEOUT_MS;
    const operation = options.operation || '命令';

    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: '127.0.0.1', port });
        let raw = '';
        let lastOutput = '';
        let settled = false;

        const finish = (error?: Error, output?: string) => {
            if (settled) { return; }
            settled = true;
            clearTimeout(timer);
            socket.removeAllListeners();
            socket.destroy();
            if (error) {
                reject(error);
            } else {
                resolve(output || '');
            }
        };

        const timer = setTimeout(() => {
            finish(new Error(
                `OpenOCD 在 ${Math.round(timeoutMs / 1000)} 秒内未完成${operation}（Telnet 端口 ${port}），` +
                '请查看输出面板并确认目标或连接状态'
            ));
        }, timeoutMs);

        socket.once('connect', () => {
            socket.setNoDelay(true);
            socket.write(`${command}\n`);
        });
        socket.once('error', error => {
            finish(new Error(`无法连接 OpenOCD Telnet 127.0.0.1:${port}: ${error.message}`));
        });
        socket.once('close', () => {
            finish(new Error(`OpenOCD Telnet 连接在${operation}完成前已关闭，结果未知`));
        });
        socket.on('data', data => {
            raw += data.toString('latin1');
            const output = stripOpenOcdTelnetControls(raw);
            if (output !== lastOutput) {
                lastOutput = output;
                options.onOutput?.(output);
            }
            if (countOpenOcdPrompts(output) < 2) {
                return;
            }
            const errorLine = extractOpenOcdError(output);
            if (errorLine) {
                finish(new Error(errorLine));
                return;
            }
            finish(undefined, output);
        });
    });
}

export function runOpenOcdFlash(
    port: number,
    elfPath: string,
    resetAfter: boolean,
    options: FlashCommandOptions = {}
): Promise<string> {
    const prepared = prepareOpenOcdFlashPath(elfPath, options.workspaceFolder);
    if (prepared.path !== path.resolve(elfPath)) {
        options.onPathPrepared?.(elfPath, prepared.path);
    }
    return runOpenOcdCommand(port, buildFlashProgramCommand(prepared.path, resetAfter), {
        ...options,
        operation: options.operation || (resetAfter ? '烧录并复位' : '烧录')
    }).finally(() => prepared.cleanup?.());
}
