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
    expectedC5?: boolean;
    adapterSpeed?: number;
    c5FlashSpeed?: number;
    stopRtt?: boolean;
    beforeProgram?: () => void;
    log?: (message: string) => void;
}

// Only use the default for a dedicated process. Preserve an existing server's
// clock unless the workspace has requested a speed or an explicit ceiling.
export function c5ProgramSpeed(adapterSpeed = 0, limit = 0, current = 4000): number {
    const speed = Number.isSafeInteger(adapterSpeed) && adapterSpeed > 0 ? adapterSpeed : current;
    return Number.isSafeInteger(limit) && limit > 0 ? Math.min(speed, limit) : speed;
}

export class FlashTiming {
    private readonly start: number;
    private writing?: number;
    private written?: number;
    private verifying?: number;
    private verified?: number;

    constructor(private readonly now = () => performance.now()) {
        this.start = now();
    }

    // Use complete lines so a marker split across TCP reads still counts once.
    observe(line: string) {
        if (/\*\*\s*Programming Started\s*\*\*/i.test(line)) { this.writing ??= this.now(); }
        if (/\*\*\s*Programming Finished\s*\*\*/i.test(line)) { this.written ??= this.now(); }
        if (/\*\*\s*Verify Started\s*\*\*/i.test(line)) { this.verifying ??= this.now(); }
        if (/\*\*\s*Verified OK\s*\*\*/i.test(line)) { this.verified ??= this.now(); }
    }

    summary() {
        const duration = (a?: number, b?: number) =>
            a === undefined || b === undefined || b < a ? '未知' : Math.round(b - a) + ' ms';
        return '耗时 准备及连接 ' + duration(this.start, this.writing) +
            ' | 擦写 ' + duration(this.writing, this.written) +
            ' | 校验 ' + duration(this.verifying, this.verified) +
            ' | 总计 ' + duration(this.start, this.now());
    }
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
    if (isAsciiPath(absoluteElfPath) && !/[{}]/.test(absoluteElfPath) && absoluteElfPath.length < 220) {
        return { path: absoluteElfPath };
    }

    const baseName = 'image' + path.extname(absoluteElfPath).replace(/[^a-zA-Z0-9.]/g, '');
    const aliasName = `flash-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}-${baseName}`;
    const candidates: Array<{ directory: string; displayPath: (alias: string) => string }> = [
        {
            directory: path.join(os.tmpdir(), 'openocd-live-watch-flash'),
            displayPath: alias => alias
        }
    ];
    if (process.platform === 'win32') {
        candidates.push({ directory: path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp', 'openocd-live-watch-flash'),
            displayPath: alias => alias });
    }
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
            fs.copyFileSync(absoluteElfPath, aliasAbsolutePath, fs.constants.COPYFILE_EXCL);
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
            /unable to reset target|openocd init failed|couldn't open|no flash bank found|no stldr loader|checksum mismatch/i.test(line)) {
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

// All checks and the single program command share one Telnet connection.
// The selected target is connection-local. Never reconnect and replay a write.
export function flashTarget(reply: string, expectedC5: boolean) {
    const match = /^OLWID:([^:\n]+):([^\n]+)$/m.exec(reply);
    if (!match) { throw new Error('无法确认 OpenOCD 当前目标，请检查 Telnet 端口和目标配置'); }
    const current = match[1].trim();
    const names = match[2].trim().split(/\s+/);
    if (!names.includes(current)) { throw new Error('OpenOCD 目标列表与当前目标不一致'); }
    const c5 = /^stm32c5[\w-]*\.(cpu|ap0)$/i.test(current);
    if (expectedC5 && !c5) {
        throw new Error(`C5 工程与 OpenOCD 目标 ${current} 不匹配，请关闭其他工程的 OpenOCD 或检查 target 配置`);
    }
    const cpu = c5 ? current.replace(/\.ap0$/i, '.cpu') : current;
    if (!names.includes(cpu)) { throw new Error('未找到 C5 对应的 CPU 目标 ' + cpu); }
    return {current, cpu, c5};
}

export function verifyFlashResponse(output: string): void {
    const status = /^OLWFLASH:(\d+):(.*)$/m.exec(output);
    const error = extractOpenOcdError(output);
    if (!status || status[1] !== '0' || error) {
        throw new Error(error || status?.[2] || 'OpenOCD 未确认 program 执行结果，请查看烧录日志');
    }
    if (!/^\s*\*\*\s*Verified OK\s*\*\*\s*$/im.test(output)) {
        throw new Error('未收到 Verified OK，无法确认 Flash 写入和校验成功');
    }
}

export async function runOpenOcdFlash(
    port: number,
    elfPath: string,
    resetAfter: boolean,
    options: FlashCommandOptions = {}
): Promise<string> {
    const prepared = prepareOpenOcdFlashPath(elfPath, options.workspaceFolder);
    const socket = new net.Socket();
    let restoreSpeed = 0;
    let failure: Error | undefined;
    let rejectPending: ((error: Error) => void) | undefined;
    const fail = (error: Error) => {
        failure = error;
        rejectPending?.(error);
    };
    socket.on('error', err => fail(new Error(`OpenOCD Telnet ${port} 连接错误 ${err.message}`)));
    socket.on('close', () => fail(new Error(`OpenOCD Telnet ${port} 已断开，操作结果未知`)));
    socket.setNoDelay(true);

    function request(command: string, phase: string, timeout = 4000, report = false) {
        return new Promise<string>((resolve, reject) => {
            if (failure || socket.destroyed) { reject(failure ?? new Error('Telnet 已断开')); return; }
            let raw = '';
            const timer = setTimeout(() => {
                fail(new Error(`${phase}超时，Telnet ${port}。请检查端口、探针及目标状态`));
                socket.destroy();
            }, timeout);
            const cleanup = () => {
                clearTimeout(timer);
                socket.off('data', receive);
                rejectPending = undefined;
            };
            const receive = (chunk: Buffer) => {
                raw += chunk.toString('latin1');
                const text = stripOpenOcdTelnetControls(raw);
                if (report) { options.onOutput?.(text); }
                if (!/(?:^|\n)> $/.test(text)) { return; }
                cleanup();
                resolve(text);
            };
            rejectPending = error => { cleanup(); reject(error); };
            socket.on('data', receive);
            if (command) { socket.write(command + '\n'); }
            else { socket.connect(port, '127.0.0.1'); }
        });
    }

    try {
        if (prepared.path !== path.resolve(elfPath)) { options.onPathPrepared?.(elfPath, prepared.path); }
        const greeting = await request('', '等待 OpenOCD 欢迎信息');
        if (!/Open On-Chip Debugger|OpenOCD/i.test(greeting)) {
            throw new Error(`端口 ${port} 不是可识别的 OpenOCD Telnet 服务，已取消烧录`);
        }
        const identify = () => request('set olw_id "OLWID:[target current]:[target names]"', '检查目标');
        const target = flashTarget(await identify(), !!options.expectedC5);
        options.log?.(`Telnet=${port} current=${target.current} CPU=${target.cpu}`);
        if (target.current !== target.cpu) {
            await request('targets ' + target.cpu, '选择 CPU');
            if (flashTarget(await identify(), true).current !== target.cpu) {
                throw new Error('无法切换至 ' + target.cpu);
            }
        }
        if (options.stopRtt) {
            const reply = await request('rtt stop', '暂停 RTT');
            const error = extractOpenOcdError(reply);
            if (error) { options.log?.('RTT 暂停提示 ' + error); }
        }
        if (target.c5) {
            const speed = await request('adapter speed', '查询时钟');
            const previous = Number(/adapter speed:\s*(\d+)\s*kHz/i.exec(speed)?.[1]);
            const requested = c5ProgramSpeed(options.adapterSpeed, options.c5FlashSpeed, previous);
            if (previous > 0 && previous !== requested) {
                restoreSpeed = previous;
                const changed = await request('adapter speed ' + requested, '设置烧录时钟');
                const error = extractOpenOcdError(changed);
                if (error) { throw new Error(error); }
                const reported = /adapter speed:\s*(\d+)\s*kHz/i.exec(changed)?.[1];
                options.log?.(`C5 烧录时钟 ${previous} → 请求 ${requested} kHz，OpenOCD 返回 ${reported ?? '未知'} kHz`);
            } else if (!previous) {
                options.log?.('无法读取当前时钟，沿用 OpenOCD 设置');
            } else {
                options.log?.(`C5 沿用烧录时钟 ${previous} kHz`);
            }
        }
        options.beforeProgram?.();
        const program = buildFlashProgramCommand(prepared.path, resetAfter);
        const result = await request(`set olw_result "OLWFLASH:[catch {${program}} olw_msg]:$olw_msg"`,
            '烧录与校验', options.timeoutMs || DEFAULT_FLASH_TIMEOUT_MS, true);
        verifyFlashResponse(result);
        return result;
    } finally {
        if (restoreSpeed && !socket.destroyed && !failure) {
            try {
                const reply = await request('adapter speed ' + restoreSpeed, '恢复调试时钟');
                const error = extractOpenOcdError(reply);
                if (error) { throw new Error(error); }
                options.log?.(`已恢复时钟 ${restoreSpeed} kHz`);
            } catch (error) { options.log?.('恢复时钟失败 ' + String(error)); }
        }
        socket.destroy();
        prepared.cleanup?.();
    }
}
