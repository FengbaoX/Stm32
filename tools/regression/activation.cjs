// Load the actual production bundle with a minimal, offline VS Code API.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = process.argv[2] || process.cwd();
const manifest = JSON.parse(fs.readFileSync(root + '/package.json', 'utf8'));
const bundle = fs.readFileSync(root + '/' + manifest.main, 'utf8');
const commands = new Map();
const disposable = () => ({ dispose() {} });
const api = {
    StatusBarAlignment: { Left: 1 }, TreeItem: class {}, EventEmitter: class {},
    window: {
        createOutputChannel: () => ({ appendLine() {}, show() {}, ...disposable() }),
        createStatusBarItem: () => ({ show() {}, hide() {}, ...disposable() }),
        createTreeView: () => ({
            onDidExpandElement: disposable, onDidCollapseElement: disposable,
            onDidChangeVisibility: disposable, ...disposable()
        })
    },
    workspace: {
        getConfiguration: section => ({ get: (key, fallback) =>
            manifest.contributes.configuration.properties[section + '.' + key]?.default ?? fallback }),
        onDidChangeConfiguration: disposable
    },
    debug: {
        registerDebugConfigurationProvider: disposable, registerDebugAdapterTrackerFactory: disposable,
        onDidReceiveDebugSessionCustomEvent: disposable, onDidStartDebugSession: disposable,
        onDidChangeActiveStackItem: disposable, onDidTerminateDebugSession: disposable
    },
    commands: {
        registerCommand(name, handler) {
            assert(!commands.has(name), name);
            commands.set(name, handler);
            return disposable();
        },
        async executeCommand() {}
    }
};
const mod = {exports: {}};
new Function('require','module','exports',bundle)(key => key === 'vscode' ? api : require(key),mod,mod.exports);
(async () => {
    await mod.exports.activate({subscriptions: []});
    for (const {command} of manifest.contributes.commands) {
        assert.equal(typeof commands.get(command), 'function', command);
    }
    commands.get('openocd-live-watch.diagnose')();
    commands.get('openocd-live-watch.stopWatch')();
    await mod.exports.deactivate();
    console.log(manifest.version, commands.size, 'commands, activation PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
