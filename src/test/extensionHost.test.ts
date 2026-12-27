import * as assert from 'assert';
import * as vscode from 'vscode';

suite('VS Code Extension Host', () => {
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

		assert.ok(commands.includes('openocd-live-watch.diagnose'));
		assert.ok(commands.includes('openocd-live-watch.stopWatch'));
		const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
		assert.strictEqual(configuration.get('managedOpenOcd.autoStart'), false);
		assert.strictEqual(configuration.get('managedOpenOcd.gdbPort'), 3333);
		assert.strictEqual(configuration.get('generator.targetConfig'), 'auto');
		assert.strictEqual(configuration.get('generator.device'), 'auto');
		assert.ok(commands.includes('openocd-live-watch.showMemoryUsage'));
	});

});
