// Load the actual production bundle with a minimal, offline VS Code API.
const fs = require('node:fs');
const assert = require('node:assert/strict');
if (!['linux','win32'].includes(process.platform) || process.arch !== 'x64') {
    console.log('Skipped: bundled OpenOCD not available on this test host');
    process.exit(0);
}
const root = process.argv[2] || process.cwd();
const manifest = JSON.parse(fs.readFileSync(root + '/package.json', 'utf8'));
const bundle = fs.readFileSync(root + '/' + manifest.main, 'utf8');
const commands = new Map();
const disposable = () => ({ dispose() {} });
const api = {
    ProgressLocation:{Notification:1},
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
// Fail this integration test if the extension tries to contact a TCP service.
const noNetwork = {
    createConnection() { throw new Error('unexpected TCP connection'); },
    Socket: class { constructor() { throw new Error('unexpected TCP socket'); } }
};
const mod = {exports: {}};
new Function('require','module','exports',bundle)(key => key === 'vscode' ? api : ['net', 'node:net'].includes(key) ? noNetwork : require(key),mod,mod.exports);

const path = require('path'), os = require('os');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'olw-C5-测试-'));
const dir = path.join(tmp, 'build/debug_GCC_STM32C542KCU6');
fs.mkdirSync(dir, {recursive: true});
const logs=[],errors=[],info=[];
const image = path.join(dir, 'kcu6.elf');
const data = Buffer.alloc(52);
data.writeUInt32BE(0x7f454c46);data[4]=1;data[5]=1;data[18]=40;
fs.writeFileSync(image, data);
api.workspace.workspaceFolders = [{uri:{fsPath:tmp}}];
api.ProgressLocation = {Notification:1};
const conf = path.join(tmp,'dummy.cfg');
fs.writeFileSync(conf,'adapter driver dummy\n');
const stubs=`set chosen stm32c5x.ap0
proc target {op} {global chosen; if {$op eq "current"} {return $chosen}; return [list stm32c5x.ap0 stm32c5x.cpu]}
proc targets {t} {global chosen; set chosen $t}
proc reset {op} {global chosen; if {$chosen ne "stm32c5x.cpu"} {error wrong_cpu}; echo "reset $op"}
proc flash {cmd args} {echo "WRITE_CLOCK [capture {adapter speed}]"; echo "mock flash $cmd $args"; if {![file exists [lindex $args end]]} {error "file missing"}}
proc verify_image {fname} {global verifyfail; echo "VERIFY_CLOCK [capture {adapter speed}]"; echo "verify $fname"; if {[info exists verifyfail]} {error "mock fail"}}
adapter speed 500`;
const settings={adapterSpeed:10000,'port':50002,'managedOpenOcd.configFile':conf,'managedOpenOcd.extraArgs':['-c','init','-c',stubs]};
const old = api.workspace.getConfiguration;
api.workspace.getConfiguration = section => ({get:(k,d)=>settings[k]??old(section).get(k,d)});
api.window.createOutputChannel=()=>({appendLine:l=>{logs.push(l)},show(){},...disposable()});
api.window.withProgress=async (_,run)=>run({report(){}});
api.window.showErrorMessage=m=>errors.push(m);
api.window.showInformationMessage=m=>info.push(m);
(async()=>{
 try{
  await mod.exports.activate({subscriptions:[],extensionPath:root,globalStorageUri:{fsPath:tmp}});
  await commands.get('openocd-live-watch.flashFirmware')();
  assert.equal(errors.length,0,errors.join(' '));assert.equal(info.length,1);
  assert(!logs.some(m=>m.includes('reset run')));
  const clocks = () => logs.filter(line=>line.includes('_CLOCK adapter speed:'))
      .map(line=>Number(/adapter speed: (\d+)/.exec(line)[1]));
  const [writeClock,verifyClock] = clocks();
  assert(logs.some(line=>line.includes('C5 SWD requested=10000 kHz')));
  assert(writeClock > 500 && verifyClock === writeClock);
  settings.c5FlashSpeed = 500;
  await commands.get('openocd-live-watch.flashAndReset')();
  assert.equal(errors.length,0,errors.join(' '));assert.equal(info.length,2);
  assert(logs.some(m=>m.includes('reset run')));
  assert.deepEqual(clocks(),[writeClock,verifyClock,500,500]);
  const timings = logs.filter(line=>line.includes('[FLASH] 耗时'));
  assert.equal(timings.length,2);
  assert(timings.every(line=>!line.includes('未知')));
  delete settings.c5FlashSpeed;
  settings.adapterSpeed = 0;
  assert.equal(logs.filter(m=>m.startsWith('[FLASH]')&&m.includes('Verified OK')).length,2);
  assert(!logs.some(line => /Listening on port .* for (telnet|gdb|tcl)/i.test(line)));
  assert.equal(logs.filter(line => line.includes('一次性 OpenOCD')).length, 2);
  settings['managedOpenOcd.extraArgs'] = ['-c','init','-c',stubs,'-c','set verifyfail 1'];
  await commands.get('openocd-live-watch.flashAndReset')();
  assert.match(errors[0], /Verify Failed/);
  assert(logs.some(line=>line.includes('C5 SWD requested=4000 kHz')));
  assert(clocks()[4] > 500 && clocks()[4] === clocks()[5]);
  assert.equal(info.length,2);
  assert.equal(logs.filter(line => line.includes('mock flash write_image')).length, 3);
  assert.equal(logs.filter(line => line.includes('reset run')).length,1);
  settings['managedOpenOcd.extraArgs'] = ['-c','init','-c',stubs,'-c','set chosen stm32h7x.cpu'];
  await commands.get('openocd-live-watch.flashFirmware')();
  assert.match(errors[1], /C5 target mismatch/);
  assert.equal(logs.filter(line => line.includes('mock flash write_image')).length, 3);
  await mod.exports.deactivate();
  console.log(`DIRECT FLASH PASS / SWD ${clocks().join('/')} / no TCP / verify failure / wrong CPU`);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1;});
