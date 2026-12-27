import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { TelnetLines } from '../telnetTransport';
import { decodeBinaryValue, decodeValue, encodeValue, readItemValue } from '../valueCodec';
import { getAllResolvedLeafs, type VariableInfo } from '../variableModel';
import { createVariableResolver } from '../gdbResolver';

suite('Live Watch modules', () => {
    test('Telnet controls, partial replies and multiple lines', () => {
        const lines = new TelnetLines();
        assert.deepEqual(lines.accept(Buffer.from('\xff\xfb\x03\r> OLW', 'latin1')), []);
        assert.deepEqual(lines.accept(Buffer.from('S:0:running\r\n\x00OLWP:cmsis-dap\r\n')), ['OLWS:0:running', 'OLWP:cmsis-dap']);
        assert.throws(() => lines.accept(Buffer.alloc(1024 * 1024 + 1)));
    });

    test('multibyte little endian, packed fields and missing data', () => {
        const words = new Map([[0x20000000, 0x12345678], [0x20000004, 0x89abcdef]]);
        const item = {address: '0x20000003', size: 2, type: 'uint16_t'};
        assert.equal(readItemValue(item, words), String(0xef12));
        assert.equal(readItemValue({ ...item, address: '0x20000000', size: 8, type: 'uint64_t' }, words),
            String(0x89abcdef12345678n));
        words.delete(0x20000004);
        assert.equal(readItemValue(item, words), null);
    });

    test('binary and memory numeric conversions agree', () => {
        for (const [type, size, value] of [['int8_t', 1, '-2'], ['int16_t', 2, '-32768'],
            ['uint32_t', 4, '4294967295'], ['float', 4, '1.5']] as const) {
            const raw = BigInt(encodeValue(value, type, size)!);
            assert.equal(decodeValue(raw, type, size), value);
            assert.equal(decodeBinaryValue({type, size}, Number(raw)), Number(value));
        }
        assert.equal(encodeValue('NaN', 'float', 4), null);
        assert.equal(encodeValue('Infinity', 'double', 8), null);
    });

    test('skips descendants when a parent is collapsed', () => {
        const angle = {expr:'INS.Pitch.Angle'} as VariableInfo;
        const pitch = {...angle, expr:'INS.Pitch', isExpandable:true, children:[angle]};
        const root = {...pitch, expr:'INS', children:[pitch]};
        assert.deepEqual(getAllResolvedLeafs([root], new Set(['INS.Pitch'])), []);
        assert.deepEqual(getAllResolvedLeafs([root], new Set(['INS', 'INS.Pitch'])), [angle]);
    });

    test('GDB batches share pending queries, clone results and invalidate on ELF rebuild', async function () {
        if (process.platform === 'win32') { this.skip(); }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'olw 测试 '));
        const executable = path.join(dir, 'mock gdb');
        const elf = path.join(dir, 'sample.elf');
        try {
            fs.writeFileSync(elf, 'a');
            fs.writeFileSync(executable, "#!/bin/sh\nprintf '%s\\n' '---VAR_START_0---' 'type = float' '$1 = 0x20001738' '$2 = 4'\n", {mode: 0o700});
            let calls = 0;
            const resolver = createVariableResolver(() => { calls++; return executable; }, () => {});
            const read = () => resolver.getVariableInfoFromGDB(elf, 'INS.Pitch.Angle', 'Pitch');
            const [a, b] = await Promise.all([read(), read()]);
            assert.equal(a?.address, '0x20001738');
            assert.equal(b?.size, 4);
            assert.notEqual(a, b);
            await read();
            assert.equal(calls, 1);
            fs.appendFileSync(elf, 'b');
            await read();
            assert.equal(calls, 2);
            resolver.clear();
            await read();
            assert.equal(calls, 3);
        } finally { fs.rmSync(dir, {recursive: true, force: true}); }
    });
});
