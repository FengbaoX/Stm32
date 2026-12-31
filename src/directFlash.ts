import * as cp from 'node:child_process';
import { buildFlashProgramCommand, c5ProgramSpeed, prepareOpenOcdFlashPath, verifyFlashResponse, type FlashCommandOptions } from './flashCore';
import type { OpenOcdRuntime } from './openocdRuntime';

// Run only in a dedicated process. Check the selected target after init, when
// the C5 script has examined the device and configured its flash loader.
export function directProgramScript(image: string, reset: boolean, options: FlashCommandOptions, adapterSpeed: number) {
    const speed = Number.isInteger(adapterSpeed) && adapterSpeed > 0 ? adapterSpeed : 0;
    const c5Speed = c5ProgramSpeed(speed, options.c5FlashSpeed);
    return [
        'set olw_target [target current]',
        'set olw_c5 [regexp -nocase {^stm32c5[a-z0-9_-]*\\.(cpu|ap0)$} $olw_target]',
        'if {$olw_target eq ""} {error "No OpenOCD target"}',
        ...(options.expectedC5 ? ['if {!$olw_c5} {error "C5 target mismatch: $olw_target"}'] : []),
        'if {$olw_c5} {',
        '    set olw_cpu [regsub -nocase {\\.ap0$} $olw_target .cpu]',
        '    if {[lsearch -exact [target names] $olw_cpu] < 0} {error "Missing C5 CPU: $olw_cpu"}',
        '    if {$olw_target ne $olw_cpu} {targets $olw_cpu}',
        '    if {[target current] ne $olw_cpu} {error "C5 CPU selection failed"}',
        `    adapter speed ${c5Speed}`,
        `    echo "C5 SWD requested=${c5Speed} kHz, [capture {adapter speed}]"`,
        `} elseif {${speed} > 0} {adapter speed ${speed}}`,
        'echo "OLWBEGIN:[target current]"',
        `set olw_rc [catch {${buildFlashProgramCommand(image, reset)}} olw_detail]`,
        'echo "OLWFLASH:$olw_rc:$olw_detail"',
        'if {$olw_rc != 0} {shutdown error} else {shutdown}'
    ].join('\n');
}

export function checkDirectResult(output: string, code: number | null) {
    const start = output.lastIndexOf('OLWBEGIN:');
    if (start < 0) {
        const lines = output.trim().split(/\r?\n/);
        const reason = lines.find(line => /C5 target mismatch|Missing C5 CPU|C5 CPU selection|no stldr loader/i.test(line))
            ?? lines.find(line => /error\s*:|fatal|failed|unable to|can't find|permission denied/i.test(line))
            ?? lines.at(-1);
        throw new Error('OpenOCD 未确认开始烧录，' + (reason || '退出码 ' + code));
    }
    verifyFlashResponse(output.slice(start));
    if (code !== 0) { throw new Error('OpenOCD 异常退出，退出码 ' + code + '，请检查目标状态'); }
}

export async function directFlash(
    runtime: OpenOcdRuntime, args: string[], cwd: string, image: string, reset: boolean,
    adapterSpeed: number, options: FlashCommandOptions
): Promise<string> {
    const prepared = prepareOpenOcdFlashPath(image, cwd);
    try {
        if (prepared.path !== image) { options.onPathPrepared?.(image, prepared.path); }
        const command = directProgramScript(prepared.path, reset, options, adapterSpeed);
        options.beforeProgram?.();
        return await new Promise<string>((resolve, reject) => {
            // No shell, no listening ports, no automatic retry after launch.
            const child = cp.spawn(runtime.executable, [...args, '-c', 'init', '-c', command], {
                cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
                env: { ...process.env, OPENOCD_SCRIPTS: runtime.scriptsRoot }
            });
            let output = '';
            let timeout = false;
            let spawnError: Error | undefined;
            const timer = setTimeout(() => {
                timeout = true;
                child.kill('SIGKILL');
            }, options.timeoutMs ?? 120000);
            for (const stream of [child.stdout, child.stderr]) {
                stream.setEncoding('utf8');
                stream.on('data', (data: string) => {
                    output += data;
                    options.onOutput?.(output);
                });
            }
            child.once('error', err => { spawnError = err; });
            child.once('close', code => {
                clearTimeout(timer);
                if (timeout) { reject(new Error('独立烧录超时，结果未知，请先检查板上固件和探针状态')); return; }
                if (spawnError) { reject(spawnError); return; }
                try {
                    checkDirectResult(output, code);
                    resolve(output);
                } catch (error) { reject(error); }
            });
        });
    } finally { prepared.cleanup?.(); }
}
