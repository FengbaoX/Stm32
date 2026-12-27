export interface StreamItem { name: string; address: number; size: number }
interface Leaf { expr: string; address: string; size: number }
interface Sample { address: number; size: number; raw: number; at: number }

// Store one native word per channel, never per point. Match by expression AND
// location. A missing manifest address, a new ELF or an old sample must use DAP.
export class LatestWords {
    private values = new Map<string, Sample>();

    put(item: StreamItem, raw: number, now: number) {
        if (!(item.address > 0x100 && item.address <= 0xffffffff) ||
            (item.size !== 4 && item.size !== 2 && item.size !== 1)) { return; }
        const entry = this.values.get(item.name);
        if (entry && entry.address === item.address && entry.size === item.size) {
            entry.raw = raw;
            entry.at = now;
        } else {
            this.values.set(item.name, { address: item.address, size: item.size, raw, at: now });
        }
    }

    get(leaf: Leaf, now: number) {
        const item = this.values.get(leaf.expr);
        if (!item || now - item.at >= 300 || now < item.at ||
            item.size !== leaf.size || item.address !== parseInt(leaf.address, 16)) { return; }
        return item.size === 4 ? item.raw >>> 0 : item.raw & (item.size === 2 ? 65535 : 255);
    }

    remove(name: string) { this.values.delete(name); }
    clear() { this.values.clear(); }
}

// Feedback is based on consecutive 500 ms reporting windows. A single gap
// (e.g. a legacy firmware's initial backlog) must not penalize steady state.
export class PollBudget {
    factor = 1;
    private bad = 0;
    private good = 0;
    private next = 0;

    observe(gaps: number) {
        const before = this.factor;
        this.bad = gaps > 0 ? this.bad + 1 : 0;
        this.good = gaps === 0 ? this.good + 1 : 0;
        if (this.bad >= 2) {
            this.factor = Math.min(8, this.factor * 2);
            this.bad = 0;
        } else if (this.good >= 6) {
            this.factor = Math.max(1, this.factor / 2);
            this.good = 0;
        }
        if (this.factor !== before) { this.next = 0; }
        return this.factor !== before;
    }

    due(now: number, interval: number, streaming: boolean) {
        if (!streaming) { this.next = 0; return true; }
        if (now < this.next - 2) { return false; }
        this.next = now + Math.max(100, interval) * this.factor;
        return true;
    }

    reset() {
        this.next = this.good = this.bad = 0;
        this.factor = 1;
    }
}
