export interface WatchMemoryRange {
    base: number;
    count: number;
}

export interface WatchMemoryItem {
    address: string;
    size: number;
}

function hexAddressToNumber(address: string): number | undefined {
    const parsed = Number.parseInt(address, 16);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 把若干变量地址转换成 32 位对齐的连续读取区间，并合并相邻/重叠区间，
 * 使一轮轮询 尽量少调用 read_memory。
 */
export function buildMemoryReadRanges(items: WatchMemoryItem[]): WatchMemoryRange[] {
    const ranges: WatchMemoryRange[] = [];
    for (const item of items) {
        const address = hexAddressToNumber(item.address);
        if (address === undefined || address <= 0x100 || item.size <= 0) {
            continue;
        }
        const base = (address & ~3) >>> 0;
        const count = Math.ceil(((address & 3) + item.size) / 4);
        ranges.push({ base, count });
    }

    ranges.sort((left, right) => left.base - right.base || left.count - right.count);
    const merged: WatchMemoryRange[] = [];
    for (const range of ranges) {
        const last = merged[merged.length - 1];
        const rangeEnd = range.base + range.count * 4;
        if (last && range.base <= last.base + last.count * 4) {
            last.count = Math.max(last.count, Math.ceil((rangeEnd - last.base) / 4));
        } else {
            merged.push({ ...range });
        }
    }
    return merged;
}

// Return one tagged line per range. Keep commands short for OpenOCD's Telnet line editor.
// Use the session's selected target, including on multi-core devices.
export function batchCommands(id: number, ranges: WatchMemoryRange[], prefix = ''): string {
    const lines: string[] = [];
    for (let i = 0; i < ranges.length; i += 5) {
        const specs = ranges.slice(i, i + 5).map(r => `0x${r.base.toString(16)} ${r.count}`).join(' ');
        lines.push(`set olw_r {}; foreach {olw_a olw_n} {${specs}} {` +
            'if {[catch {' + prefix + 'read_memory $olw_a 32 $olw_n} olw_v]} {set olw_v "ERR $olw_v"}; ' +
            `lappend olw_r "OLWR${id}:$olw_a:$olw_v"}; join $olw_r "\\n"\n`);
    }
    return lines.join('');
}

export function parseBatchLine(line: string, id: number, pending: Map<number, number>) {
    const match = /^OLWR(\d+):(0x[\da-f]+):(.+)$/i.exec(line);
    if (!match || Number(match[1]) !== id) { return; }
    const base = Number(match[2]);
    const count = pending.get(base);
    if (!count) { return; }
    const payload = match[3].trim();
    if (/^ERR\b/.test(payload)) { return { base, words: [], error: payload }; }
    const tokens = payload.split(/\s+/);
    if (tokens.length !== count || tokens.some(t => !/^(0x[\da-f]{1,8}|\d+)$/i.test(t) || Number(t) > 0xffffffff)) {
        return { base, words: [], error: '格式或字数异常 ' + payload.slice(0, 100) };
    }
    return { base, words: tokens.map(Number), error: '' };
}

// Only bind the STM32C5 CPU paired with the current target. Never select another chip.
export function c5Cpu(current: string, names: string[]): string {
    if (!/^stm32c5[\da-z_-]*\.(ap0|cpu)$/i.test(current)) { return ''; }
    const cpu = current.replace(/\.ap0$/i, '.cpu');
    return names.includes(cpu) ? cpu : '';
}

// VS Code debounces tree changes for 200 ms (leading + trailing).
// Leave a quiet window between notifications even when reads never stop.
export function treeUpdateDelay(lastSent: number, now: number): number {
    return Math.max(25, 300 - Math.max(0, now - lastSent));
}
