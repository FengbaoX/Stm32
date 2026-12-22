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

const START_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 2_000;

interface LaunchConfiguration {
    executable?: string;
    scriptsRoot?: string;
    configFile: string;
    telnetPort: number;
    gdbPort: number;
    adapterSerial: string;
    extraArgs: string[];
    workspaceFolder?: string;
    usesBundledC5Config: boolean;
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

export class ManagedOpenOcd {
    private child?: cp.ChildProcessWithoutNullStreams;
    private spawnError?: Error;
    private starting?: Promise<ManagedOpenOcdResult>;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly output: vscode.OutputChannel
    ) { }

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
            const message = `127.0.0.1:${launch.telnetPort} 已有 OpenOCD，直接复用`;
            this.output.appendLine(`[OPENOCD] ${message}`);
            return { started: false, message };
        }

        if (this.child && this.child.exitCode === null) {
            if (await this.waitForReady(this.child, launch.telnetPort)) {
                return { started: false, message: '插件托管的 OpenOCD 已在启动中，端口现已就绪' };
            }
            throw new Error('插件托管的 OpenOCD 进程存在，但 Telnet 端口没有就绪');
        }

        const runtime = await this.resolveRuntime(launch);
        if (launch.usesBundledC5Config &&
            !fs.existsSync(path.join(runtime.scriptsRoot, 'target', 'stm32c5x.cfg'))) {
            throw new Error(
                `OpenOCD 脚本目录不含 STM32C5 支持: ${runtime.scriptsRoot}。` +
                '请检查内置 STM32C5 运行时，或设置 managedOpenOcd.executable 与 scriptsRoot 使用其他版本。'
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
        const bundledConfig = this.context.asAbsolutePath(path.join('resources', 'stm32c5-managed.cfg'));
        const configFile = configuredConfig
            ? expandPath(configuredConfig, workspaceFolder)
            : bundledConfig;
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
            extraArgs: Array.isArray(extraArgs) ? extraArgs : [],
            workspaceFolder,
            usesBundledC5Config: !configuredConfig
        };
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
                source: `插件内置 STM32C5 运行时 (${bundled.version})`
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
            '当前平台没有内置 STM32C5 OpenOCD，且系统 PATH 中也没有可用的 OpenOCD。' +
            '请设置 openocdLiveWatch.managedOpenOcd.executable 与 scriptsRoot 使用外部版本。'
        );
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
