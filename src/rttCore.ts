// SEGGER_RTT_CB.acID starts with the ten ASCII bytes "SEGGER RTT".
// Read three aligned words rather than repeatedly searching a whole SRAM range.
export function rttHeaderReady(payload: string): boolean {
    const words = payload.trim().split(/\s+/).map(Number);
    return words.length === 3 && words[0] === 0x47474553 && words[1] === 0x52205245 &&
        (words[2] & 0xffff) === 0x5454;
}

export const RTT_MAGIC = Buffer.from('LWB1');
const HEADER = 16;

type FrameVisitor = (seq: number, timestampUs: number, mask: number, data: Buffer, offset: number) => void;

// The callback consumes the incoming buffer synchronously. Only an incomplete
// frame (at most 143 bytes) needs to survive the current TCP chunk.
export class RttFrameReader {
    private tail = Buffer.alloc(0);
    private lastMask = 0;
    private size = HEADER;

    get pendingBytes() { return this.tail.length; }

    feed(chunk: Buffer, visit: FrameVisitor): void {
        const data = this.tail.length ? Buffer.concat([this.tail, chunk]) : chunk;
        let at = 0;
        while (at < data.length) {
            const magic = data.indexOf(RTT_MAGIC, at);
            if (magic < 0) {
                at = Math.max(at, data.length - 3);
                break;
            }
            at = magic;
            if (data.length - at < HEADER) { break; }
            const mask = data.readUInt32LE(at + 12);
            if (mask !== this.lastMask) {
                this.lastMask = mask;
                this.size = HEADER;
                for (let bits = mask; bits; bits &= bits - 1) { this.size += 4; }
            }
            if (data.length - at < this.size) { break; }
            visit(data.readUInt32LE(at + 4), data.readUInt32LE(at + 8), mask, data, at + HEADER);
            at += this.size;
        }
        if (at < data.length) {
            this.tail = Buffer.from(data.subarray(at));
        } else if (this.tail.length) {
            this.tail = Buffer.alloc(0);
        }
    }
}

// Count forward gaps including those during startup. An explicit hello starts
// a new sequence; zero with a nonempty mask is an ordinary 32-bit rollover.
export class RttSequence {
    private expected: number | undefined;
    reset() { this.expected = undefined; }
    next(seq: number): number {
        const delta = this.expected === undefined ? 0 : (seq - this.expected) >>> 0;
        this.expected = (seq + 1) >>> 0;
        return delta >= 0x80000000 ? -1 : delta;
    }
}
