import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
	applyOpenOcdAdapterSpeed,
	formatGdbFallbackWarning,
	mergeLaunchConfiguration,
	parseJsonc
} from '../configGeneratorCore';
import {
	buildFlashProgramCommand,
	extractOpenOcdError,
	flashProgressMessage,
	prepareOpenOcdFlashPath,
	quoteOpenOcdArgument,
	stripOpenOcdTelnetControls
} from '../flashCore';
import { calculateMemoryUsage, parseLinkerMemoryRegions, parseObjdumpSections } from '../memoryUsageCore';
import { normalizeHexColor, topLevelArrayLength } from '../typeUtils';
import { inferDebugSessionDescriptor, launchTelnetPort, rttDataPort } from '../debugSessionCore';
import { buildMemoryReadRanges, batchCommands, parseBatchLine, c5Cpu, treeUpdateDelay } from '../watchPollingCore';
// import * as myExtension from '../../extension';

suite('Extension Test Suite', () => {
	test('calculates flash image and runtime RAM by linker regions', () => {
		const regions = parseLinkerMemoryRegions(`
			MEMORY {
				ROM (rx) : ORIGIN = 0x08000000, LENGTH = 0x1000
				RAM (xrw): org = 0x20000000, len = 2K
			}
		`);
		const sections = parseObjdumpSections(`
  0 .text 00000100 08000000 08000000 00001000 2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  1 .data 00000080 20000000 08000100 00001100 2**2
                  CONTENTS, ALLOC, LOAD, DATA
  2 .bss  00000200 20000080 08000180 00001180 2**3
                  ALLOC
  3 .debug 00001000 00000000 00000000 00002000 2**0
                  CONTENTS, READONLY, DEBUGGING
		`);
		const usage = calculateMemoryUsage(regions, sections);
		assert.strictEqual(usage[0].used, 0x180);
		assert.strictEqual(usage[1].used, 0x280);
		assert.ok(Math.abs(usage[0].percent - 9.375) < 0.0001);
	});

	test('parses JSONC and preserves other launch configurations', () => {
		const parsed = parseJsonc<{ version: string; configurations: unknown[] }>(`{
			// comment
			"version": "0.2.0",
			"configurations": [
				{ "name": "Other", "type": "cppdbg", },
			],
		}`);
		const merged = mergeLaunchConfiguration(parsed, { name: 'Generated', type: 'cortex-debug' });
		const configurations = merged.configurations as Array<{ name: string }>;
		assert.deepStrictEqual(configurations.map(item => item.name), ['Generated', 'Other']);
	});

	test('uses the outer array dimension instead of nested struct members', () => {
		assert.strictEqual(
			topLevelArrayLength('struct { int16_t ch[4]; uint16_t keyboard; } [2]'),
			2
		);
		assert.strictEqual(topLevelArrayLength('int [2][3]'), 2);
		assert.strictEqual(topLevelArrayLength('int16_t [4]'), 4);
		assert.strictEqual(topLevelArrayLength('struct { int16_t ch[4]; } *'), undefined);
	});

	test('normalizes channel colors from color inputs and saved settings', () => {
		assert.strictEqual(normalizeHexColor('#A1B2C3'), '#a1b2c3');
		assert.strictEqual(normalizeHexColor('#abc'), '#aabbcc');
		assert.strictEqual(normalizeHexColor('red'), undefined);
		assert.strictEqual(normalizeHexColor('#12345'), undefined);
		assert.strictEqual(normalizeHexColor(123), undefined);
	});

	test('infers debug session adapters and OpenOCD ports', () => {
		const cortex = inferDebugSessionDescriptor({ type: 'cortex-debug' });
		assert.strictEqual(cortex.kind, 'cortex-debug');
		assert.strictEqual(cortex.pluginShouldStartWatch, true);
		assert.strictEqual(cortex.ports.telnet, 50002);

		const officialOpenOcd = inferDebugSessionDescriptor({
			type: 'stgdbtarget',
			serverExe: 'openocd',
			serverPort: '3333',
			serverParameters: ['-c', 'telnet_port 4444', '-c', 'tcl_port 6666']
		});
		assert.strictEqual(officialOpenOcd.kind, 'official-openocd');
		assert.strictEqual(officialOpenOcd.pluginShouldStartWatch, true);
		assert.strictEqual(officialOpenOcd.ports.telnet, 4444);
		assert.strictEqual(officialOpenOcd.ports.gdb, 3333);

		const stlink = inferDebugSessionDescriptor({ type: 'stlinkgdbtarget' });
		assert.strictEqual(stlink.kind, 'official-stlink');
		assert.strictEqual(stlink.pluginShouldStartWatch, false);

		const generic = inferDebugSessionDescriptor({ type: 'stgdbtarget', serverExe: 'custom-server' });
		assert.strictEqual(generic.kind, 'official-generic');
		assert.strictEqual(generic.pluginShouldStartWatch, false);
	});

	test('builds merged DAP memory read ranges', () => {
		const ranges = buildMemoryReadRanges([
			{ address: '0x20000000', size: 8 },
			{ address: '0x20000004', size: 4 },
			{ address: '0x20000100', size: 2 }
		]);
		assert.deepStrictEqual(ranges, [
			{ base: 0x20000000, count: 2 },
			{ base: 0x20000100, count: 1 }
		]);
	});

	test('leaves a quiet window for VS Code during continuous reads', () => {
		for (const interval of [50, 100, 200, 500]) {
			let last = 0;
			const sent: number[] = [];
			for (let t = 1000; t < 4000; t += interval) {
				if (t < last) { continue; }
				const next = t + treeUpdateDelay(last, t);
				assert.ok(next - last > 200);
				sent.push(next);
				last = next;
			}
			assert.ok(sent.length >= 6);
		}
	});

	test('binds C5 memory only to its paired CPU', () => {
		const names = ['stm32c5x.ap0', 'stm32c5x.cpu'];
		assert.strictEqual(c5Cpu(names[0], names), names[1]);
		assert.strictEqual(c5Cpu(names[1], names), names[1]);
		assert.strictEqual(c5Cpu('other.cpu', names), '');
		assert.strictEqual(c5Cpu(names[0], [names[0]]), '');
	});
	test('accepts only matching tagged responses and exact word counts', () => {
		const pending = new Map([[0x20000000, 2]]);
		const parse = (line: string) => parseBatchLine(stripOpenOcdTelnetControls(line), 9, pending);
		assert.deepStrictEqual(parse('\x00OLWR9:0x20000000:0x10 42\r')?.words, [16, 42]);
		assert.ok(parse('OLWR9:0x20000000:ERR unavailable')?.error);
		assert.ok(parse('OLWR9:0x20000000:0x42')?.error);
		assert.ok(parse('OLWR9:0x20000000:0x42 bad')?.error);
		assert.strictEqual(parse('OLWR8:0x20000000:0x10 42'), undefined);
		assert.strictEqual(parse('OLWR9:0x20000004:0x10 42'), undefined);
		assert.strictEqual(parse(batchCommands(9, [{ base: 0x20000000, count: 2 }])), undefined);
	});

	test('merges nine leaves into five groups and handles high addresses', () => {
		const ranges = buildMemoryReadRanges([0,4,16,20,32,36,48,52,64].map(offset =>
			({address: (0xc0000000 + offset).toString(16), size: 4})));
		assert.strictEqual(ranges.length, 5);
		assert.strictEqual(ranges[0].base, 0xc0000000);
		assert.strictEqual(batchCommands(1, ranges).trim().split('\n').length, 1);
	});

	test('formats a clear warning when GDB falls back', () => {
		const warning = formatGdbFallbackWarning('/old/bin/arm-none-eabi-gdb', '/usr/bin/gdb-multiarch');
		assert.match(warning, /\/old\/bin\/arm-none-eabi-gdb/);
		assert.match(warning, /\/usr\/bin\/gdb-multiarch/);
		assert.match(warning, /"gdb-multiarch"/);
		assert.match(warning, /本次可以继续使用/);
	});

	test('applies adapter speed to Cortex-Debug OpenOCD launches once', () => {
		const base = {
			type: 'cortex-debug',
			servertype: 'openocd',
			request: 'launch',
			openOCDLaunchCommands: ['cmsis-dap quirk enable'],
			preLaunchCommands: ['monitor reset halt']
		};
		const updated = applyOpenOcdAdapterSpeed(base, 10000);
		assert.deepStrictEqual(updated.openOCDLaunchCommands, ['cmsis-dap quirk enable']);
		assert.deepStrictEqual(updated.preLaunchCommands, [
			'monitor reset halt',
			'monitor adapter speed 10000'
		]);
		assert.strictEqual(applyOpenOcdAdapterSpeed(updated, 4000), updated);
		assert.strictEqual(applyOpenOcdAdapterSpeed(base, 0), base);

		const explicit = {
			type: 'cortex-debug',
			servertype: 'openocd',
			request: 'launch',
			openOCDLaunchCommands: ['adapter speed 4000']
		};
		assert.strictEqual(applyOpenOcdAdapterSpeed(explicit, 10000), explicit);

		const attach = {
			type: 'cortex-debug',
			servertype: 'openocd',
			request: 'attach'
		};
		assert.deepStrictEqual(
			applyOpenOcdAdapterSpeed(attach, 4000).preAttachCommands,
			['monitor adapter speed 4000']
		);

		const stm32c5 = {
			type: 'cortex-debug',
			servertype: 'openocd',
			request: 'launch',
			device: 'STM32C542KCU6',
			configFiles: ['interface/cmsis-dap.cfg', 'target/stm32c5x.cfg'],
			openOCDLaunchCommands: ['cmsis-dap quirk enable']
		};
		const c5Updated = applyOpenOcdAdapterSpeed(stm32c5, 10000);
		assert.deepStrictEqual(c5Updated.openOCDLaunchCommands, ['cmsis-dap quirk enable']);
		assert.deepStrictEqual(c5Updated.preLaunchCommands, ['monitor adapter speed 10000']);

		const jlink = { type: 'cortex-debug', servertype: 'jlink' };
		assert.strictEqual(applyOpenOcdAdapterSpeed(jlink, 10000), jlink);
	});

	test('builds flash commands with and without reset', () => {
		assert.strictEqual(
			buildFlashProgramCommand('/work/build/firmware.elf', false),
			'program "/work/build/firmware.elf" verify'
		);
		assert.strictEqual(
			buildFlashProgramCommand('/work/build/firmware.elf', true),
			'program "/work/build/firmware.elf" verify reset'
		);
		assert.strictEqual(
			quoteOpenOcdArgument('/work/my project/fw [debug].elf'),
			'"/work/my project/fw \\[debug\\].elf"'
		);
	});

	test('detects flash errors and reports progress phases', () => {
		assert.strictEqual(
			extractOpenOcdError('** Programming Finished **\n** Verify Started **\n** Verified OK **'),
			undefined
		);
		assert.match(
			extractOpenOcdError('** Programming Failed **') || '',
			/Programming Failed/
		);
		assert.match(
			extractOpenOcdError('Error: flash write failed at 0x08000000') || '',
			/flash write failed/
		);
		assert.strictEqual(
			flashProgressMessage('** Programming Started **\n** Programming Finished **'),
			'写入完成'
		);
		assert.strictEqual(
			flashProgressMessage('** Verify Started **\n** Verified OK **\n** Resetting Target **'),
			'正在复位目标...'
		);
	});

	test('strips OpenOCD telnet negotiation and ANSI control sequences', () => {
		assert.strictEqual(
			stripOpenOcdTelnetControls('\xff\xfb\x01\x1b[1m> \xff\xff\r\nOK\r\n'),
			'> \nOK\n'
		);
	});

	test('creates an ASCII alias for non-ASCII ELF paths', () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'olw-中文路径-'));
		const elfPath = path.join(directory, '固件.elf');
		fs.writeFileSync(elfPath, Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
		try {
			const prepared = prepareOpenOcdFlashPath(elfPath);
			assert.notStrictEqual(prepared.path, elfPath);
			assert.match(prepared.path, /^[\x20-\x7e]+$/);
			assert.ok(fs.existsSync(prepared.path));
			prepared.cleanup?.();
			assert.strictEqual(fs.existsSync(prepared.path), false);
		} finally {
			fs.rmSync(directory, { recursive: true, force: true });
		}
	});
});

suite('Cortex-Debug Telnet', () => {
    test('uses allocated ports before workspace defaults', () => {
        const config = { type: 'cortex-debug', pvtPorts: { telnetPort: '50102', gdbPort: 50100, tclPort: 50101 } };
        assert.deepStrictEqual(inferDebugSessionDescriptor(config, 4444).ports, { telnet: 50102, gdb: 50100, tcl: 50101 });
        assert.strictEqual(inferDebugSessionDescriptor({ type: 'cortex-debug' }, 50222).ports.telnet, 50222);
        assert.strictEqual(inferDebugSessionDescriptor({ type: 'openocdgdbtarget' }, 50222).ports.telnet, 4444);
    });
    test('parses both OpenOCD syntaxes and ignores unrelated output', () => {
        assert.strictEqual(launchTelnetPort('Launching gdb-server: openocd -c "telnet_port 52002"'), 52002);
        assert.strictEqual(launchTelnetPort("Launching gdb-server: openocd -c 'telnet port 50502'"), 50502);
        assert.strictEqual(launchTelnetPort('telnet_port 55555'), undefined);
        assert.strictEqual(launchTelnetPort('Launching gdb-server: openocd -c "telnet_port 65536"'), undefined);
    });
    test('keeps RTT data separate from debug ports', () => {
        assert.strictEqual(rttDataPort(50003, { telnet: 50003 }), 50004);
        assert.strictEqual(rttDataPort(50003, { telnet: 50002 }), 50003);
    });
});

suite('RTT port collision recovery', () => {
    test('skips consecutive GDB, Tcl and Telnet ports after 50003 fails', () => {
        const reserved = { gdb: 50004, tcl: 50005, telnet: 50006 };
        assert.strictEqual(rttDataPort(50004, reserved), 50007);
    });
});
