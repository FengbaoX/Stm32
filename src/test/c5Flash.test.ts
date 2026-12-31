import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { firmwareFiles, checkImage } from '../firmwareFiles';
import { c5ProgramSpeed, FlashTiming, flashTarget, runOpenOcdFlash, verifyFlashResponse } from '../flashCore';
import { detectProjectMcu } from '../configGeneratorCore';

suite('C5 flash', () => {
    let root: string;
    let image: string;
    setup(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'C5 测试 '));
        image = path.join(root, 'build', 'debug_GCC_STM32C542KCU6', 'test.ELF');
        fs.mkdirSync(path.dirname(image), {recursive: true});
        const header = Buffer.alloc(52);
        header.writeUInt32BE(0x7f454c46);
        header[4] = 1; header[5] = 1; header[18] = 40;
        fs.writeFileSync(image, header);
    });
    teardown(() => fs.rmSync(root, {recursive: true, force: true}));

    test('discovers C5 build, supports relative paths and flags stale absolute paths', () => {
        assert.deepEqual(firmwareFiles(root, '').files, [image]);
        assert.equal(firmwareFiles(root, path.relative(root, image)).files[0], image);
        assert.equal(firmwareFiles(root, '${workspaceFolder}\\build').files[0], image);
        assert.ok(firmwareFiles(root, '/missing/old.elf').missing);
        assert.equal(detectProjectMcu(root, image).family, 'C5');
        fs.writeFileSync(path.join(root, 'build', 'other.axf'), 'other');
        assert.equal(firmwareFiles(root, '').files.length, 2);
    });

    test('prefers CubeMX device over old board launch metadata', () => {
        fs.mkdirSync(path.join(root, '.vscode'));
        fs.writeFileSync(path.join(root, '.vscode', 'launch.json'), '{"device":"STM32H743VIT6"}');
        fs.writeFileSync(path.join(root, 'main.ioc'), 'Mcu.Name=STM32C542KCU6\n');
        assert.equal(detectProjectMcu(root).targetConfig, 'target/stm32c5x.cfg');
    });

    test('refuses malformed firmware and missing or wrong CPU', () => {
        checkImage(image);
        fs.writeFileSync(image, 'not an executable');
        assert.throws(() => checkImage(image), /ARM ELF/);
        assert.throws(() => flashTarget('OLWID:stm32h7x.cpu:stm32h7x.cpu', true), /不匹配/);
        assert.throws(() => flashTarget('OLWID:stm32c5x.ap0:stm32c5x.ap0', true), /CPU/);
    });

    test('requires verify marker and success status, including reset', () => {
        assert.throws(() => verifyFlashResponse('OLWFLASH:0:\n> '), /Verified/);
        assert.throws(() => verifyFlashResponse('** Verified OK **\nOLWFLASH:1:reset failed'), /reset failed/);
        assert.throws(() => verifyFlashResponse('** Verified OK **\n> '));
        verifyFlashResponse('** Verified OK **\nOLWFLASH:0:\n> ');
    });

    test('C5 clock defaults and explicit limits', () => {
        assert.equal(c5ProgramSpeed(), 4000);
        assert.equal(c5ProgramSpeed(10000, 0), 10000);
        assert.equal(c5ProgramSpeed(10000, 500), 500);
        assert.equal(c5ProgramSpeed(1000, 4000), 1000);
        assert.equal(c5ProgramSpeed(0, 0, 12000), 12000);
        assert.equal(c5ProgramSpeed(0, 0, 250), 250);
    });

    test('timings ignore duplicate markers and do not invent missing times', () => {
        let now = 0;
        const time = new FlashTiming(() => now);
        assert.match(time.summary(), /擦写 未知/);
        now = 100;
        time.observe('** Programming Started **');
        now = 200;
        time.observe('** Programming Started **');
        now = 900;
        time.observe('** Programming Finished **');
        time.observe('** Verify Started **');
        now = 1100;
        time.observe('** Verified OK **');
        now = 1130;
        assert.equal(time.summary(), '耗时 准备及连接 100 ms | 擦写 800 ms | 校验 200 ms | 总计 1130 ms');
    });

    for (const scenario of ['ok', 'wrong', 'failed', 'unrelated', 'changed', 'limit', 'keep']) {
        test('Telnet transaction ' + scenario, async () => {
            const commands: string[] = [];
            const initial = ['limit', 'keep'].includes(scenario) ? 10000 : 500;
            const success = ['ok', 'limit', 'keep'].includes(scenario);
            let selected = scenario === 'wrong' ? 'stm32h7x.cpu' : 'stm32c5x.ap0';
            const server = net.createServer(socket => {
                socket.write(scenario === 'unrelated' ? 'other server\r\n> ' : 'Open On-Chip Debugger\r\n> ');
                let buffer = '';
                socket.on('data', data => {
                    buffer += data.toString();
                    const lines = buffer.split('\n');
                    buffer = lines.pop()!;
                    for (const line of lines) {
                        commands.push(line);
                        let result = '';
                        if (line.includes('OLWID:')) { result = 'OLWID:' + selected + ':' + selected + ' stm32c5x.cpu'; }
                        if (line.startsWith('targets ')) { selected = line.slice(8); }
                        if (line === 'adapter speed') { result = 'adapter speed: ' + initial + ' kHz'; }
                        if (line.includes('program ')) {
                            assert.equal(selected, 'stm32c5x.cpu');
                            result = success ? '** Verified OK **\r\nOLWFLASH:0:' : 'OLWFLASH:1:** Verify Failed **';
                        }
                        socket.write(line + '\r\n\x00' + result + '\r\n>');
                        setImmediate(() => socket.write(' '));
                    }
                });
            });
            await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
            let alias = '';
            try {
                const result = runOpenOcdFlash((server.address() as net.AddressInfo).port, image, true, {
                    adapterSpeed: scenario === 'keep' ? 0 : 10000,
                    c5FlashSpeed: scenario === 'limit' ? 500 : 0,
                    expectedC5: true, onPathPrepared: (_, file) => { alias = file; },
                    beforeProgram() { if (scenario === 'changed') { throw new Error('ELF changed'); } }
                });
                if (success) { await result; }
                else { await assert.rejects(result, /不匹配|Verify Failed|不是可识别|ELF changed/); }
                const writes = commands.filter(cmd => cmd.includes('program '));
                assert.equal(writes.length, success || scenario === 'failed' ? 1 : 0);
                if (scenario === 'unrelated') { assert.equal(commands.length, 0); }
                if (scenario !== 'wrong' && scenario !== 'unrelated') {
                    const switches = commands.filter(cmd => cmd.startsWith('adapter speed '));
                    assert.deepEqual(switches, scenario === 'keep' ? [] :
                        ['adapter speed ' + (scenario === 'limit' ? 500 : 10000), 'adapter speed ' + initial]);
                    if (switches.length) {
                        assert.equal(commands.at(-1), switches[1]);
                        if (writes.length) { assert.ok(commands.indexOf(switches[0]) < commands.indexOf(writes[0])); }
                    }
                }
                assert.ok(alias && !fs.existsSync(alias));
            } finally { server.close(); }
        });
    }
});
