import * as assert from 'node:assert/strict';
import { RttFrameReader, RttSequence, rttHeaderReady } from '../rttCore';

function frame(seq: number, mask: number, values: number[]) {
    const data = Buffer.alloc(16 + values.length * 4);
    data.write('LWB1');
    data.writeUInt32LE(seq, 4);
    data.writeUInt32LE((seq * 1000) >>> 0, 8);
    data.writeUInt32LE(mask, 12);
    values.forEach((v, i) => data.writeUInt32LE(v, 16 + i * 4));
    return data;
}

suite('RTT startup and stream', () => {
    test('checks the complete little endian SEGGER RTT signature', () => {
        const id = Buffer.from('SEGGER RTT\0\0');
        const words = [0, 4, 8].map(i => id.readUInt32LE(i));
        assert.ok(rttHeaderReady(words.join(' ')));
        assert.ok(rttHeaderReady(words.map(v => '0x' + v.toString(16)).join(' ')));
        assert.ok(!rttHeaderReady('0x47474553 0x52205245 0'));
        assert.ok(!rttHeaderReady('0 0 0'));
    });
    test('keeps startup and steady-state losses visible and handles rollover', () => {
        const counter = new RttSequence();
        assert.equal(counter.next(1), 0);
        assert.equal(counter.next(2502), 2500);
        assert.equal(counter.next(2506), 3);
        assert.equal(counter.next(2506), -1);
        counter.reset();
        assert.equal(counter.next(0xffffffff), 0);
        assert.equal(counter.next(0), 0);
        assert.equal(counter.next(1), 0);
    });
    test('handles arbitrary TCP boundaries, hello, changing masks and bit 31', () => {
        const bytes = Buffer.concat([Buffer.from('noise'), frame(0, 0, []),
            frame(1, 0x80000001, [15, 23]), frame(2, 4, [7])]);
        for (let split = 0; split <= bytes.length; split++) {
            const reader = new RttFrameReader();
            const seen: number[][] = [];
            for (const part of [bytes.subarray(0, split), bytes.subarray(split)]) {
                reader.feed(part, (seq, ts, mask, data, at) => {
                    const row = [seq, ts];
                    for (let m = mask; m; m &= m - 1) {
                        row.push(31 - Math.clz32(m & -m), data.readUInt32LE(at));
                        at += 4;
                    }
                    seen.push(row);
                });
            }
            assert.deepEqual(seen, [[0,0], [1,1000,0,15,31,23], [2,2000,2,7]]);
            assert.equal(reader.pendingBytes, 0);
        }
    });
    test('processes a large backlog without the previous 256 KiB cutoff', () => {
        const reader = new RttFrameReader();
        const frame32 = frame(1, 0xffffffff, Array(32).fill(2));
        const batch = Buffer.concat(Array(3000).fill(frame32));
        let received = 0;
        reader.feed(batch, () => { received++; });
        assert.equal(received, 3000);
        assert.equal(reader.pendingBytes, 0);
    });
});
