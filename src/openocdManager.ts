import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import {
    discoverCachedOpenOcdRuntime,
    expandPath,
    findOnPath,
    inferScriptsRoot,
    type OpenOcdRuntime
} from './openocdRuntime';
import { ensureBundledOpenOcdRuntime, isLegacyPluginRuntimePath } from './runtimeInstaller';
import { runOpenOcdCommand } from './flashCore';
import { detectProjectMcu } from './configGeneratorCore';

const START_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 2_000;

interface LaunchConfiguration {
    executable?: string;
    scriptsRoot?: string;
    configFile: string;
    telnetPort: number;
    gdbPort: number;
    adapterSerial: string;
    adapterSpeed: number;
    extraArgs: string[];
    workspaceFolder?: string;
    requiredTargetConfig?: string;
}

export interface ManagedOpenOcdResult {
    started: boolean;
    message: string;
}

function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function canConnect(port: number, timeoutMs = 400): Promise<boolean> {
    return new Promise(resolve => {
        const socket = net.createConnection({ host: '127.0.0.1', port });
        let settled = false;
        const finish = (result: boolean) => {
            if (settled) { return; }
            settled = true;
            socket.removeAllListeners();
            socket.destroy();
            resolve(result);
        };

        socket.setTimeout(timeoutMs, () => finish(false));
        socket.once('connect', () => finish(true));
        socket.once('error', () => finish(false));
    });
}

function describeCommand(executable: string, args: string[]): string {
    return [executable, ...args].map(value => {
        if (/^[A-Za-z0-9_./:=+-]+$/.test(value)) { return value; }
        return `'${value.replace(/'/g, `'\\''`)}'`;
    }).join(' ');
}

function normalizeOpenOcdScriptPath(value: string, defaultDirectory: 'interface' | 'target'): string {
    const normalized = value.trim().replace(/\\/g, '/');
    if (!normalized) { return ''; }
    if (normalized.startsWith(`${defaultDirectory}/`) ||
        normalized.startsWith('interface/') ||
        normalized.startsWith('target/') ||
        normalized.startsWith('board/')) {
        return normalized;
    }
    return `${defaultDirectory}/${normalized}`;
}

export class ManagedOpenOcd {
    private child?: cp.ChildProcessWithoutNullStreams;
    private spawnError?: Error;
    private starting?: Promise<ManagedOpenOcdResult>;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly output: vscode.OutputChannel
    ) { }

    /** 当前运行中的 OpenOCD 是否由本插件启动（而不是复用外部实例）。 */
    get hasManagedProcess(): boolean {
        return Boolean(this.child && this.child.exitCode === null);
    }

    ensureRunning(): Promise<ManagedOpenOcdResult> {
        if (!this.starting) {
            this.starting = this.ensureRunningInternal().finally(() => {
                this.starting = undefined;
            });
        }
        return this.starting;
    }

    async stop(): Promise<boolean> {
        const child = this.child;
        if (!child || child.exitCode !== null) {
            this.child = undefined;
            return false;
        }

        this.output.appendLine('[OPENOCD] 正在停止插件托管的 OpenOCD...');
        const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
        child.kill();
        await Promise.race([exited, delay(STOP_TIMEOUT_MS)]);
        if (child.exitCode === null) {
            child.kill('SIGKILL');
        }
        if (this.child === child) {
            this.child = undefined;
        }
        this.output.appendLine('[OPENOCD] 插件托管的 OpenOCD 已停止');
        return true;
    }

    async dispose(): Promise<void> {
        await this.stop();
    }

    private async ensureRunningInternal(): Promise<ManagedOpenOcdResult> {
        const launch = this.readLaunchConfiguration();
        if (await canConnect(launch.telnetPort)) {
            await this.applyAdapterSpeed(launch);
            const message = `127.0.0.1:${launch.telnetPort} 已有 OpenOCD，直接复用`;
            this.output.appendLine(`[OPENOCD] ${message}`);
            return { started: false, message };
        }

        if (this.child && this.child.exitCode === null) {
            if (await this.waitForReady(this.child, launch.telnetPort)) {
                await this.applyAdapterSpeed(launch);
                return { started: false, message: '插件托管的 OpenOCD 已在启动中，端口现已就绪' };
            }
            throw new Error('插件托管的 OpenOCD 进程存在，但 Telnet 端口没有就绪');
        }

        const runtime = await this.resolveRuntime(launch);
        if (launch.requiredTargetConfig &&
            !fs.existsSync(path.join(runtime.scriptsRoot, launch.requiredTargetConfig))) {
            throw new Error(
                `OpenOCD 脚本目录不含目标配置 ${launch.requiredTargetConfig}: ${runtime.scriptsRoot}。` +
                '请设置 managedOpenOcd.targetConfig、managedOpenOcd.configFile，' +
                '或使用包含该芯片支持的外部 OpenOCD。'
            );
        }

        const args = [
            '-s', runtime.scriptsRoot,
            '-f', launch.configFile,
            '-c', `telnet port ${launch.telnetPort}`,
            '-c', `gdb port ${launch.gdbPort}`
        ];
        if (launch.adapterSerial) {
            args.push('-c', `adapter serial ${launch.adapterSerial}`);
        }
        args.push(...launch.extraArgs);

        this.output.appendLine(`[OPENOCD] 运行时: ${runtime.source} (${runtime.executable})`);
        this.output.appendLine(`[OPENOCD] 启动: ${describeCommand(runtime.executable, args)}`);
        this.spawnError = undefined;
        const child = cp.spawn(runtime.executable, args, {
            cwd: launch.workspaceFolder || this.context.extensionPath,
            env: {
                ...process.env,
                OPENOCD_SCRIPTS: runtime.scriptsRoot
            },
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true
        });
        this.child = child;
        child.stdin.end();
        this.pipeOutput(child.stdout, 'stdout');
        this.pipeOutput(child.stderr, 'stderr');
        child.once('error', error => {
            this.spawnError = error;
            this.output.appendLine(`[OPENOCD ERROR] ${error.message}`);
        });
        child.once('exit', (code, signal) => {
            this.output.appendLine(`[OPENOCD] 进程退出 code=${code ?? 'null'} signal=${signal ?? 'null'}`);
            if (this.child === child) {
                this.child = undefined;
            }
        });

        if (!await this.waitForReady(child, launch.telnetPort)) {
            await this.stop();
            throw new Error(
                `OpenOCD 启动失败或 ${Math.round(START_TIMEOUT_MS / 1000)} 秒内未监听 ` +
                `127.0.0.1:${launch.telnetPort}，请查看输出面板`
            );
        }

        await this.applyAdapterSpeed(launch);

        const message = `插件已启动 OpenOCD，Telnet 127.0.0.1:${launch.telnetPort}`;
        this.output.appendLine(`[OPENOCD] ${message}`);
        return { started: true, message };
    }

    private readLaunchConfiguration(): LaunchConfiguration {
        const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        let configuredExecutable = configuration.get<string>('managedOpenOcd.executable', '').trim();
        let configuredScriptsRoot = configuration.get<string>('managedOpenOcd.scriptsRoot', '').trim();
        if (configuredExecutable &&
            isLegacyPluginRuntimePath(this.context, configuredExecutable, workspaceFolder)) {
            this.output.appendLine(
                `[RUNTIME] 检测到旧版插件写入的运行时路径，改用内置版本: ${configuredExecutable}`
            );
            configuredExecutable = '';
        }
        if (configuredScriptsRoot &&
            isLegacyPluginRuntimePath(this.context, configuredScriptsRoot, workspaceFolder)) {
            configuredScriptsRoot = '';
        }
        const configuredConfig = configuration.get<string>('managedOpenOcd.configFile', '').trim();
        let configFile = '';
        let requiredTargetConfig: string | undefined;
        if (configuredConfig) {
            configFile = expandPath(configuredConfig, workspaceFolder);
        } else {
            const requestedTarget = configuration.get<string>('managedOpenOcd.targetConfig', 'auto').trim();
            let targetConfig = '';
            if (requestedTarget && requestedTarget.toLowerCase() !== 'auto') {
                targetConfig = normalizeOpenOcdScriptPath(requestedTarget, 'target');
            } else {
                const configuredElfPath = configuration.get<string>('elfPath', '');
                const detected = workspaceFolder
                    ? detectProjectMcu(workspaceFolder, configuredElfPath)
                    : {};
                targetConfig = detected.targetConfig || '';
            }
            if (!targetConfig || /[\r\n]/.test(targetConfig)) {
                throw new Error(
                    '无法自动识别芯片的 OpenOCD target 配置。请先执行 OpenOCD: Generate Project Debug Config，' +
                    '或设置 openocdLiveWatch.managedOpenOcd.targetConfig（例如 target/stm32h7x.cfg）' +
                    '或 managedOpenOcd.configFile。'
                );
            }
            const interfaceConfig = normalizeOpenOcdScriptPath(
                configuration.get<string>('generator.interfaceConfig', 'interface/cmsis-dap.cfg'),
                'interface'
            ) || 'interface/cmsis-dap.cfg';
            const transport = configuration.get<string>('managedOpenOcd.transport', 'swd').trim() || 'swd';
            if (!/^[A-Za-z0-9_-]+$/.test(transport)) {
                throw new Error(`无效的 managedOpenOcd.transport: ${transport}`);
            }
            configFile = this.writeManagedConfig(interfaceConfig, targetConfig, transport);
            requiredTargetConfig = targetConfig;
            this.output.appendLine(
                `[OPENOCD] 自动托管配置: interface=${interfaceConfig}, ` +
                `target=${targetConfig}, transport=${transport}`
            );
        }
        if (!fs.existsSync(configFile)) {
            throw new Error(`OpenOCD 配置文件不存在: ${configFile}`);
        }

        const extraArgs = configuration.get<string[]>('managedOpenOcd.extraArgs', []);
        return {
            executable: configuredExecutable
                ? expandPath(configuredExecutable, workspaceFolder)
                : undefined,
            scriptsRoot: configuredScriptsRoot || undefined,
            configFile,
            telnetPort: configuration.get<number>('port', 50002),
            gdbPort: configuration.get<number>('managedOpenOcd.gdbPort', 3333),
            adapterSerial: configuration.get<string>('managedOpenOcd.adapterSerial', '').trim(),
            adapterSpeed: configuration.get<number>('adapterSpeed', 0),
            extraArgs: Array.isArray(extraArgs) ? extraArgs : [],
            workspaceFolder,
            requiredTargetConfig
        };
    }

    private writeManagedConfig(interfaceConfig: string, targetConfig: string, transport: string): string {
        const configRoot = path.join(this.context.globalStorageUri.fsPath, 'managed-configs');
        fs.mkdirSync(configRoot, { recursive: true });
        const safeName = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, '_');
        const configFile = path.join(
            configRoot,
            `${safeName(interfaceConfig)}__${safeName(targetConfig)}__${safeName(transport)}.cfg`
        );
        const lines = [
            '# Auto-generated by OpenOCD Live Debug',
            `source [find ${interfaceConfig}]`
        ];
        if (interfaceConfig.toLowerCase().includes('cmsis-dap')) {
            lines.push('cmsis-dap quirk enable');
        }
        lines.push(`transport select ${transport}`);
        lines.push(`source [find ${targetConfig}]`);
        const content = `${lines.join('\n')}\n`;
        if (!fs.existsSync(configFile) || fs.readFileSync(configFile, 'utf-8') !== content) {
            fs.writeFileSync(configFile, content, 'utf-8');
        }
        return configFile;
    }

    private async resolveRuntime(launch: LaunchConfiguration): Promise<OpenOcdRuntime> {
        if (launch.executable) {
            let executable = launch.executable;
            if (!path.isAbsolute(executable) && !executable.includes(path.sep)) {
                executable = findOnPath(executable) || executable;
            }
            const scriptsRoot = inferScriptsRoot(executable, launch.scriptsRoot, launch.workspaceFolder);
            if (!scriptsRoot) {
                throw new Error(
                    `无法从 OpenOCD 可执行文件推断 scripts 目录: ${executable}。` +
                    '请设置 openocdLiveWatch.managedOpenOcd.scriptsRoot。'
                );
            }
            return { executable, scriptsRoot, source: '用户配置（覆盖内置版本）' };
        }

        const bundled = await ensureBundledOpenOcdRuntime(this.context, this.output);
        if (bundled) {
            return {
                executable: bundled.executable,
                scriptsRoot: bundled.scriptsRoot,
                source: `插件内置 OpenOCD 运行时 (${bundled.version})`
            };
        }

        const cached = discoverCachedOpenOcdRuntime();
        if (cached) {
            return cached;
        }

        const systemCommand = findOnPath('openocd');
        if (systemCommand) {
            const scriptsRoot = inferScriptsRoot(systemCommand, launch.scriptsRoot, launch.workspaceFolder);
            if (scriptsRoot) {
                return { executable: systemCommand, scriptsRoot, source: 'PATH 中的系统 OpenOCD' };
            }
        }
        throw new Error(
            '当前平台没有内置 OpenOCD 运行时，且系统 PATH 中也没有可用的 OpenOCD。' +
            '请设置 openocdLiveWatch.managedOpenOcd.executable 与 scriptsRoot 使用外部版本。'
        );
    }

    private async applyAdapterSpeed(launch: LaunchConfiguration): Promise<void> {
        if (!(launch.adapterSpeed > 0)) { return; }
        try {
            await runOpenOcdCommand(
                launch.telnetPort,
                `adapter speed ${launch.adapterSpeed}`,
                { timeoutMs: 3000, operation: '设置 SWD 时钟' }
            );
            this.output.appendLine(`[OPENOCD] adapter speed ${launch.adapterSpeed} kHz`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.output.appendLine(`[OPENOCD WARN] 设置 adapter speed 失败，继续使用当前速度: ${message}`);
        }
    }

    private async waitForReady(child: cp.ChildProcessWithoutNullStreams, port: number): Promise<boolean> {
        const deadline = Date.now() + START_TIMEOUT_MS;
        while (Date.now() < deadline) {
            if (this.spawnError) { return false; }
            if (child.exitCode !== null) { return false; }
            if (await canConnect(port)) { return true; }
            await delay(100);
        }
        return false;
    }

    private pipeOutput(stream: NodeJS.ReadableStream, source: string): void {
        let pending = '';
        stream.on('data', (data: Buffer | string) => {
            pending += typeof data === 'string' ? data : data.toString('utf8');
            const lines = pending.split(/\r?\n/);
            pending = lines.pop() || '';
            for (const line of lines) {
                if (line) { this.output.appendLine(`[OPENOCD ${source}] ${line}`); }
            }
        });
        stream.on('end', () => {
            if (pending) { this.output.appendLine(`[OPENOCD ${source}] ${pending}`); }
            pending = '';
        });
    }
}
