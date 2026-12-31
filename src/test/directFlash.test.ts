import * as assert from 'node:assert/strict';
import { checkDirectResult, directProgramScript } from '../directFlash';

suite('Standalone OpenOCD flash', () => {
    const ok = 'OLWBEGIN:stm32c5x.cpu\n** Verified OK **\nOLWFLASH:0:\nshutdown command invoked\n';

    test('requires completed verification and a clean child process exit', () => {
        checkDirectResult(ok, 0);
        assert.throws(() => checkDirectResult(ok, null), /异常退出/);
        assert.throws(() => checkDirectResult(ok, 1), /异常退出/);
        assert.throws(() => checkDirectResult(ok.replace('Verified OK', 'Verify Started'), 0), /Verified OK/);
        assert.throws(() => checkDirectResult(ok.replace('OLWFLASH:0:', 'OLWFLASH:1:reset failed'), 0), /reset failed/);
    });

    test('rejects an initialization failure even if the startup log contains verification text', () => {
        assert.throws(() => checkDirectResult('** Verified OK **\nOLWFLASH:0:\nError: unable to open CMSIS-DAP', 1), /CMSIS-DAP/);
        assert.throws(() => checkDirectResult('C5 target mismatch: stm32h7x.cpu', 1), /mismatch/);
    });

    test('emits a single command, escapes Tcl and preserves both reset variants', () => {
        for (const reset of [true, false]) {
            const command = directProgramScript('my [test] $image.elf', reset, {expectedC5:true}, 10000);
            assert.ok(command.includes('program "my \\[test\\] \\$image.elf" verify' + (reset ? ' reset' : '') + '}'));
            assert.equal(command.match(/program /g)?.length, 1);
            assert.ok(command.indexOf('C5 target mismatch') < command.indexOf('program '));
            assert.ok(command.includes('adapter speed 10000'));
            assert.ok(!command.includes('adapter speed 500'));
            assert.ok(command.indexOf('adapter speed 10000') > command.indexOf('C5 CPU selection failed'));
        }
    });
});
