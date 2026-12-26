import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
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
// import * as myExtension from '../../extension';

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('Sample test', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});

	test('registers managed OpenOCD commands and defaults', async () => {
		const extension = vscode.extensions.all.find(
			item => item.packageJSON.name === 'openocd-live-debug'
		);
		assert.ok(extension, 'extension should be available in the development host');
		await extension.activate();

		const commands = await vscode.commands.getCommands(true);
		assert.ok(commands.includes('openocd-live-watch.startOpenOcd'));
		assert.ok(commands.includes('openocd-live-watch.stopOpenOcd'));
		assert.ok(commands.includes('openocd-live-watch.flashFirmware'));
		assert.ok(commands.includes('openocd-live-watch.flashAndReset'));
		assert.ok(commands.includes('openocd-live-watch.generateConfig'));
		assert.ok(commands.includes('openocd-live-watch.installRuntime'));

		const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
		assert.strictEqual(configuration.get('managedOpenOcd.autoStart'), false);
		assert.strictEqual(configuration.get('managedOpenOcd.gdbPort'), 3333);
		assert.strictEqual(configuration.get('generator.targetConfig'), 'auto');
		assert.strictEqual(configuration.get('generator.device'), 'auto');
		assert.ok(commands.includes('openocd-live-watch.showMemoryUsage'));
	});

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
