import * as vscode from 'vscode';
import * as net from 'net';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as util from 'util';

const execAsync = util.promisify(cp.exec);

let outputChannel: vscode.OutputChannel;

interface VariableInfo {
    id: string;
    expr: string;
    name: string;
    address: string;
    type: string;
    rawPtype: string;
    value: string;
    size: number;
    isExpandable: boolean;
    children?: VariableInfo[];
    enumMap?: Record<number, string>;
}

class LiveWatchProvider implements vscode.TreeDataProvider<WatchItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<WatchItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    constructor(public watchList: VariableInfo[]) { }

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    refreshItem(item: WatchItem): void {
        this._onDidChangeTreeData.fire(item);
    }

    getTreeItem(element: WatchItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: WatchItem): Thenable<WatchItem[]> {
        if (!element) {
            return Promise.resolve(this.watchList.map((v) => new WatchItem(v, true)));
        }

        if (!element.info.children) {
            return vscode.window.withProgress(
                { location: vscode.ProgressLocation.Window, title: `解析 ${element.info.name}...` },
                async () => {
                    await new Promise(resolve => setTimeout(resolve, 50));
                    element.info.children = await resolveChildren(element.info, currentElfPath);
                    return element.info.children.map((v) => new WatchItem(v, false));
                }
            );
        }
        return Promise.resolve(element.info.children.map((v) => new WatchItem(v, false)));
    }
}

class WatchItem extends vscode.TreeItem {
    public readonly info: VariableInfo;

    constructor(info: VariableInfo, isRoot: boolean) {
        let displayVal = info.value;
        if (info.enumMap && info.value !== "Waiting..." && info.value !== "Error" && !info.value.includes("Not Found")) {
            const intVal = parseInt(info.value, 10);
            if (info.enumMap[intVal]) {
                displayVal = `${info.value} [${info.enumMap[intVal]}]`;
            }
        }

        const label = info.isExpandable ? info.name : `${info.name}: ${displayVal}`;
        super(label, info.isExpandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        this.id = info.expr;
        this.info = info;

        const addrSuffix = info.address ? ` @${info.address}` : '';
        const shortType = info.type.length > 60 ? info.type.substring(0, 60) + '…' : info.type;
        this.description = info.isExpandable ? `{...}${addrSuffix}  (${shortType})` : `${addrSuffix}  (${shortType})`;
        this.tooltip = `Expr: ${info.expr}\nAddress: ${info.address}\nSize: ${info.size} Bytes`;
        this.iconPath = new vscode.ThemeIcon(info.isExpandable ? 'symbol-class' : 'symbol-variable');

        let ctx = info.isExpandable ? 'expandable' : 'variable';
        if (isRoot) {
            ctx += 'Root';
        }
        this.contextValue = ctx;
    }
}

let client: net.Socket | undefined;
let watchInterval: NodeJS.Timeout | undefined;
let watchList: VariableInfo[] = [];
let liveWatchProvider: LiveWatchProvider;
let currentElfPath = "";
const expandedNodes = new Set<string>();
let refreshTimer: NodeJS.Timeout | undefined;
let currentCycle = 0;
// Telnet 模式读取到的 32 位字缓存（支持跨字组装 64 位变量）
let wordCache = new Map<number, number>();
let queryIndex = 0;
const MAX_QUERIES_PER_CYCLE = 30;

// RTT 状态变量
let rttEnabled = false;
let rttSocket: net.Socket | undefined;
let rttSetupSocket: net.Socket | undefined;

// RTT 波形数据
let waveformMaxPoints = 5000;
const waveformData = new Map<string, number[]>();
const waveformTimes = new Map<string, number[]>();
const waveformVars = new Set<string>();
// 已推送到 WebView 的点数计数（增量推送，避免每帧全量序列化）
const waveformSentCount = new Map<string, number>();
let waveformPaused = false;
let waveformPanel: vscode.WebviewPanel | undefined;
let waveformTimer: NodeJS.Timeout | undefined;
let waveformRefreshMs = 100;   // 波形 WebView 推送间隔 (ms)，可由 rtt.waveformRefreshMs 配置/工具栏实时调节
let firstRTTData = true;

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel('OpenOCD Live Watch');
    context.subscriptions.push(outputChannel);

    updateElfPath();
    outputChannel.appendLine(`[INIT] ELF path: ${currentElfPath}`);

    liveWatchProvider = new LiveWatchProvider(watchList);

    const dragAndDropController: vscode.TreeDragAndDropController<WatchItem> = {
        dragMimeTypes: [],
        dropMimeTypes: ['text/plain'],
        handleDrop: async (target: WatchItem | undefined, dataTransfer: vscode.DataTransfer, token: vscode.CancellationToken) => {
            const textItem = dataTransfer.get('text/plain');
            if (textItem) {
                try {
                    const rawText = await textItem.asString();
                    let varName = rawText.trim().replace(/;$/, '').trim();
                    if (varName && !varName.includes('\n') && varName.length < 50) {
                        await addNewVariableLogic(varName);
                    }
                } catch (error) {
                    vscode.window.showErrorMessage(`拖拽解析失败: ${error}`);
                }
            }
        }
    };

    const treeView = vscode.window.createTreeView('openocdLiveWatchView', {
        treeDataProvider: liveWatchProvider,
        dragAndDropController: dragAndDropController
    });
    context.subscriptions.push(treeView);
    context.subscriptions.push(treeView.onDidExpandElement(e => expandedNodes.add(e.element.info.expr)));
    context.subscriptions.push(treeView.onDidCollapseElement(e => expandedNodes.delete(e.element.info.expr)));

    // 后台加载变量，不阻塞插件激活
    loadAndResolveVariables();
    loadWaveformVars();
    exportRTTConfig();

    context.subscriptions.push(vscode.debug.onDidStartDebugSession((session) => {
        if (session.type === 'cortex-debug') {
            setTimeout(() => {
                vscode.commands.executeCommand('openocd-live-watch.startWatch');
            }, 1500);
        }
    }));

    context.subscriptions.push(vscode.debug.onDidTerminateDebugSession((session) => {
        if (session.type === 'cortex-debug') {
            stopMonitoring();
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startWatch', async () => {
        updateElfPath();
        if (!currentElfPath) {
            vscode.window.showErrorMessage('未找到 ELF 文件，请检查配置路径。');
            return;
        }
        await loadAndResolveVariables();
        // 固件重编译后变量地址会变，启动时刷新 RTT 变量表
        await exportRTTConfig();
        startMonitoring(vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002), 3);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startRTT', async () => {
        outputChannel.appendLine('[RTT] 手动启动 RTT 通道...');
        await startRTTMode();
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.showWaveform', () => {
        createOrShowWaveform();
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.addToWaveform', async (node: WatchItem) => {
        if (!node.info.isExpandable) {
            waveformVars.add(node.info.expr);
            saveWaveformVars();
            outputChannel.appendLine(`[WAVEFORM] 添加: ${node.info.expr} (共${waveformVars.size}个)`);
            await exportRTTConfig();
            if (waveformPanel) {
                waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, refreshMs: waveformRefreshMs });
            } else {
                createOrShowWaveform();
            }
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.removeFromWaveform', () => {
        // 由 WebView 的消息事件处理
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.loadOffline', async () => {
        updateElfPath();
        if (!currentElfPath) {
            vscode.window.showErrorMessage('未找到 ELF 文件，请检查配置路径。');
            return;
        }
        outputChannel.appendLine('[OFFLINE] 加载变量列表（离线模式）...');
        await loadAndResolveVariables();
        for (const v of watchList) {
            if (v.value === 'Waiting...' || v.value === '') {
                v.value = 'Offline';
            }
        }
        liveWatchProvider.refresh();
        outputChannel.appendLine(`[OFFLINE] 已加载 ${watchList.length} 个变量（离线模式）`);
        vscode.window.showInformationMessage(`离线模式：已加载 ${watchList.length} 个变量。启动调试后运行 "Start Live Watch" 开始实时监控。`);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.addVariable', async () => {
        const varName = await vscode.window.showInputBox({ prompt: "请输入要监控的变量", placeHolder: "e.g., g_SystemConfig" });
        if (varName) {
            await addNewVariableLogic(varName.trim());
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.addSelectedVariable', async () => {
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            let text = editor.document.getText(editor.selection).trim().replace(/;$/, '').trim();
            if (text && !text.includes('\n')) {
                updateElfPath();
                if (!currentElfPath) {
                    vscode.window.showErrorMessage("未找到 ELF 文件，请检查配置路径。");
                    return;
                }
                await addNewVariableLogic(text);
                vscode.commands.executeCommand('live-watch-container.focus');
            } else {
                vscode.window.showWarningMessage("选中的文本无效。");
            }
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.editVariable', async (node: WatchItem) => {
        if (node.info.isExpandable) {
            return;
        }
        const newVal = await vscode.window.showInputBox({ prompt: `修改 ${node.info.expr} (${node.info.type})` });
        if (newVal !== undefined && client && !client.destroyed) {
            const hexPayload = encodeValue(newVal, node.info.type, node.info.size);
            if (hexPayload) {
                const addr = parseInt(node.info.address, 16);
                if (isNaN(addr)) { return; }
                if (node.info.size === 8) {
                    // 64 位变量拆成两个 32 位字写入
                    const full = BigInt(hexPayload);
                    const lo = full & 0xFFFFFFFFn;
                    const hi = (full >> 32n) & 0xFFFFFFFFn;
                    client.write(`mww 0x${addr.toString(16)} 0x${lo.toString(16)}\n`);
                    client.write(`mww 0x${(addr + 4).toString(16)} 0x${hi.toString(16)}\n`);
                } else {
                    const cmd = node.info.size === 1 ? 'mwb' : (node.info.size === 2 ? 'mwh' : 'mww');
                    client.write(`${cmd} ${node.info.address} ${hexPayload}\n`);
                }
            }
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.removeVariable', async (node: WatchItem) => {
        const index = watchList.findIndex((v) => v.id === node.info.id);
        if (index !== -1) {
            watchList.splice(index, 1);
            liveWatchProvider.refresh();
            saveWatchData();
        }
    }));
}

async function addNewVariableLogic(varName: string) {
    if (varName.includes('[') || varName.includes(']')) {
        vscode.window.showErrorMessage(`变量名不能包含 [ ]，请直接输入变量名。`);
        return;
    }
    if (watchList.find((v) => v.id === varName)) {
        return;
    }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `解析 ${varName}...` }, async () => {
        const info = await getVariableInfoFromGDB(currentElfPath, varName, varName);
        if (info) {
            watchList.push(info);
            liveWatchProvider.refresh();
            saveWatchData();
        } else {
            vscode.window.showErrorMessage(`未能解析 [${varName}]。`);
        }
    });
}

function updateElfPath() {
    let configPath = vscode.workspace.getConfiguration('openocdLiveWatch').get<string>('elfPath', '');
    if (!configPath) {
        currentElfPath = "";
        return;
    }
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0].uri.fsPath || '';
    configPath = configPath.replace('${workspaceFolder}', workspaceFolder);

    try {
        if (!fs.existsSync(configPath)) {
            currentElfPath = "";
            outputChannel.appendLine(`[WARN] 配置的路径不存在: ${configPath}`);
            return;
        }

        const stat = fs.statSync(configPath);
        if (stat.isDirectory()) {
            const files = fs.readdirSync(configPath);
            const elfFiles = files.filter(f => f.endsWith('.elf') || f.endsWith('.out'));
            
            if (elfFiles.length > 0) {
                let latestElf = elfFiles[0];
                let latestTime = fs.statSync(path.join(configPath, latestElf)).mtimeMs;
                
                for (let i = 1; i < elfFiles.length; i++) {
                    const time = fs.statSync(path.join(configPath, elfFiles[i])).mtimeMs;
                    if (time > latestTime) {
                        latestTime = time;
                        latestElf = elfFiles[i];
                    }
                }
                currentElfPath = path.join(configPath, latestElf);
                outputChannel.appendLine(`[AUTO-DETECT] 在目录下自动选中最新文件: ${currentElfPath}`);
            } else {
                currentElfPath = "";
                outputChannel.appendLine(`[WARN] 目录 ${configPath} 下未找到 .elf 或 .out 文件`);
            }
        } else {
            currentElfPath = configPath;
        }
    } catch (e) {
        outputChannel.appendLine(`[ERROR] 解析 ELF 路径失败: ${e}`);
        currentElfPath = "";
    }
}

function watchDataDir(): string | null {
    const ws = vscode.workspace.workspaceFolders?.[0];
    if (!ws) { return null; }
    return path.join(ws.uri.fsPath, '.openocd-live-watch');
}

function watchDataFile(): string | null {
    const dir = watchDataDir();
    return dir ? path.join(dir, 'watch.json') : null;
}

async function exportRTTConfig() {
    const dir = watchDataDir();
    if (!dir) { return; }
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    // 直接从当前 ELF 重新解析每个波形变量的地址/大小/类型，
    // 不依赖树视图缓存 —— 固件重编译后链接布局变化会导致缓存地址失效
    const items: {name: string, addr: string, size: number, type: string}[] = [];
    if (waveformVars.size > 0 && currentElfPath) {
        for (const expr of [...waveformVars]) {
            const info = await getVariableInfoFromGDB(currentElfPath, expr, expr);
            if (info && !info.isExpandable && info.address && info.size > 0) {
                items.push({ name: expr, addr: info.address, size: info.size, type: info.type });
            } else {
                outputChannel.appendLine(`[EXPORT] 警告: 无法从 ELF 解析波形变量 "${expr}"，已跳过`);
            }
        }
    }

    const rttWatchHLines = [
        '// 由 OpenOCD Live Watch 自动生成，请勿手动编辑',
        '#ifndef RTT_WATCH_H',
        '#define RTT_WATCH_H',
        '',
        'typedef struct {',
        '    void*   addr;',
        '    int     size;',
        '    int     is_signed;',
        '    int     is_float;',
        '    const char* name;',
        '} RTT_WatchItem;',
        '',
        `#define RTT_WATCH_COUNT ${items.length}`,
        '// 头文件同时被 main.c 等包含，静态变量可能未使用，加 unused 避免告警',
        '#if defined(__GNUC__)',
        '__attribute__((unused))',
        '#endif',
    ];
    if (items.length > 0) {
        rttWatchHLines.push('static const RTT_WatchItem _rtt_watch_items[RTT_WATCH_COUNT] = {');
        for (const item of items) {
            const isFloat = item.type.includes('float');
            const isSigned = !item.type.includes('unsigned') && !item.type.includes('uint') && !isFloat;
            rttWatchHLines.push(`    { (void*)${item.addr}, ${item.size}, ${isSigned ? 1 : 0}, ${isFloat ? 1 : 0}, "${item.name}" },`);
        }
        rttWatchHLines.push('};');
    } else {
        rttWatchHLines.push('static const RTT_WatchItem* _rtt_watch_items = NULL;');
    }
    rttWatchHLines.push(
        '',
        '// RTT 服务函数原型（供 main.c 等调用）',
        'void RTT_Watch_Init(void);',
        'void RTT_Watch_Update(void);',
        '',
        '#endif',
        ''
    );
    fs.writeFileSync(path.join(dir, 'rtt-watch.h'), rttWatchHLines.join('\n'), 'utf-8');

    fs.writeFileSync(path.join(dir, 'rtt_watch_service.c'), [
        '// 由 OpenOCD Live Watch 自动生成，固件中直接 #include 本文件',
        '#include "SEGGER_RTT.h"',
        '#include "rtt-watch.h"',
        '#include <string.h>',
        '#include <stdio.h>',
        '',
        '#ifndef RTT_WATCH_BUF_SIZE',
        '#define RTT_WATCH_BUF_SIZE  4096  // 推送缓冲 — 变量多时请调大',
        '#endif',
        'static uint8_t _rtt_buf[RTT_WATCH_BUF_SIZE];',
        '',
        'void RTT_Watch_Init(void) {',
        '    // 高速推送需在 SEGGER_RTT_Conf.h 中设 BUFFER_SIZE_UP 4096 以上',
        '    SEGGER_RTT_ConfigUpBuffer(0, "LiveWatch", NULL, 0, SEGGER_RTT_MODE_NO_BLOCK_SKIP);',
        '    // 握手信号 — 插件看到此消息即可确认 RTT 管道全通',
        '    SEGGER_RTT_Write(0, "LW:__RTT_OK__=1\\n", 16);',
        '}',
        '',
        '// 时间戳 — 默认 HAL_GetTick()（毫秒）。需要更高精度可覆盖，例如：',
        '//   #define RTT_GET_TICK()  ((uint32_t)((uint64_t)DWT->CYCCNT * 1000 / SystemCoreClock))',
        '#ifndef RTT_GET_TICK',
        '#include "main.h"   // 提供 HAL_GetTick() 原型（STM32CubeMX 工程均有 main.h）',
        '#define RTT_GET_TICK()  HAL_GetTick()',
        '#endif',
        '',
        'void RTT_Watch_Update(void) {',
        '    if (RTT_WATCH_COUNT == 0) { return; }',
        '    int pos = snprintf((char*)_rtt_buf, sizeof(_rtt_buf), "TS:%u\\n", (unsigned)RTT_GET_TICK());',
        '    if (pos <= 0 || pos >= (int)sizeof(_rtt_buf)) { return; }',
        '    for (int i = 0; i < RTT_WATCH_COUNT; i++) {',
        '        const RTT_WatchItem* item = &_rtt_watch_items[i];',
        '        uint32_t raw = 0;',
        '        if (item->size == 1)      raw = *(uint8_t*)item->addr;',
        '        else if (item->size == 2) raw = *(uint16_t*)item->addr;',
        '        else                      raw = *(uint32_t*)item->addr;',
        '        int n = 0;',
        '        if (item->is_float) {',
        '            float f; memcpy(&f, &raw, 4);',
        '            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,',
        '                "LW:%s=%.6g\\n", item->name, (double)f);',
        '        } else if (item->is_signed) {',
        '            int32_t s = (item->size==1)?(int8_t)raw:(item->size==2)?(int16_t)raw:(int32_t)raw;',
        '            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,',
        '                "LW:%s=%d\\n", item->name, (int)s);',
        '        } else {',
        '            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,',
        '                "LW:%s=%u\\n", item->name, (unsigned int)raw);',
        '        }',
        '        if (n > 0 && pos + n < (int)sizeof(_rtt_buf)) { pos += n; } else { break; }',
        '    }',
        '    if (pos > 0) { SEGGER_RTT_Write(0, _rtt_buf, pos); }',
        '}',
        '',
    ].join('\n'), 'utf-8');

    fs.writeFileSync(path.join(dir, 'rtt-watch.json'), JSON.stringify({ variables: items }, null, 2), 'utf-8');
    outputChannel.appendLine(`[EXPORT] .openocd-live-watch/rtt-watch.h — ${items.length}/${waveformVars.size} 波形变量`);
}

function saveWaveformVars() {
    const dir = watchDataDir();
    if (!dir) { return; }
    try {
        if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); }
        fs.writeFileSync(path.join(dir, 'waveform.json'), JSON.stringify({ variables: [...waveformVars] }), 'utf-8');
    } catch {}
}

function loadWaveformVars() {
    const dir = watchDataDir();
    if (!dir) { return; }
    try {
        const fpath = path.join(dir, 'waveform.json');
        if (fs.existsSync(fpath)) {
            const data = JSON.parse(fs.readFileSync(fpath, 'utf-8'));
            for (const v of (data.variables || [])) { waveformVars.add(v); }
            outputChannel.appendLine(`[WAVEFORM] 加载 ${waveformVars.size} 个已保存变量`);
        }
    } catch {}
}

function saveWatchData() {
    const fpath = watchDataFile();
    if (!fpath) { return; }
    try {
        const dir = path.dirname(fpath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        const cleaned = watchList.map(v => v.id).filter(v => !v.includes('[') && !v.includes(']'));
        fs.writeFileSync(fpath, JSON.stringify({ variables: cleaned }, null, 2), 'utf-8');
        exportRTTConfig(); 
    } catch (e) {
        outputChannel.appendLine(`[SAVE] 写入失败: ${e}`);
    }
}

function loadWatchData(): string[] {
    const fpath = watchDataFile();
    if (!fpath) { return []; }
    try {
        if (fs.existsSync(fpath)) {
            const data = JSON.parse(fs.readFileSync(fpath, 'utf-8'));
            const vars: string[] = data.variables || [];
            const cleaned = vars.filter(v => !v.includes('[') && !v.includes(']'));
            if (cleaned.length !== vars.length) {
                outputChannel.appendLine(`[LOAD] 清理非法变量: ${vars.filter(v => v.includes('[') || v.includes(']')).join(', ')}`);
                saveWatchData(); 
            }
            return cleaned;
        }
    } catch (e) {
        outputChannel.appendLine(`[LOAD] 读取失败: ${e}`);
    }
    return [];
}

async function loadAndResolveVariables() {
    const savedVars = loadWatchData();
    watchList.length = 0;
    
    // 并行异步解析所有保存的变量，大幅提高启动和刷新速度
    const results = await Promise.all(
        savedVars.map(varName => getVariableInfoFromGDB(currentElfPath, varName, varName))
    );

    for (let i = 0; i < savedVars.length; i++) {
        if (results[i]) {
            watchList.push(results[i]!);
        } else {
            watchList.push({ id: savedVars[i], expr: savedVars[i], name: savedVars[i], address: "", type: "unknown", rawPtype: "", value: "Not Found", size: 4, isExpandable: false });
        }
    }

    if (liveWatchProvider) {
        liveWatchProvider.refresh();
    }
}

async function getVariableInfoFromGDB(elfPath: string, expr: string, displayName: string): Promise<VariableInfo | null> {
    if (expr.includes('[') || expr.includes(']')) {
        outputChannel.appendLine(`[REJECT] 非法表达式: ${expr}`);
        return null;
    }

    outputChannel.appendLine(`[GDB 单次查询] 查询: ${expr}`);
    try {
        const ptypeCmd = `arm-none-eabi-gdb -batch -ex "ptype ${expr}" "${elfPath}"`;
        const { stdout: ptypeOutput } = await execAsync(ptypeCmd, { encoding: 'utf-8', timeout: 10000 });
        let type = "unknown", rawPtype = "";
        let enumMap: Record<number, string> | undefined = undefined;

        const typeMatch = ptypeOutput.match(/type\s*=\s*([\s\S]+)/);
        if (typeMatch) {
            rawPtype = typeMatch[1].trim();
            type = rawPtype.replace(/\n/g, ' ').replace(/\s+/g, ' ');
        }

        if (type.includes('enum ')) {
            enumMap = parseEnumFields(rawPtype);
        }

        let addrCmd = `print/x (void*)&(${expr})`;
        let sizeCmd = `print sizeof(${expr})`;
        let isExpandable = false;

        let typeSignature = type;
        const bStart = type.indexOf('{'), bEnd = type.lastIndexOf('}');
        if (bStart !== -1 && bEnd !== -1) {
            typeSignature = type.substring(0, bStart) + type.substring(bEnd + 1);
        }

        if (typeSignature.includes('struct ') || typeSignature.includes('union ') ||
            (type.includes('{') && !type.includes('enum ')) || type.match(/\[\d+\]/)) {
            isExpandable = true;
        }

        if (!isExpandable && !typeSignature.includes('*') && !typeSignature.includes('char')) {
            const primitiveTypePattern = /^(int|char|float|double|short|long|void|signed|unsigned|bool|_Bool|size_t|uint\d+_t|int\d+_t|enum\b)/;
            if (!primitiveTypePattern.test(stripTypeQualifiers(type.trim()))) {
                isExpandable = true;
            }
        }

        if (typeSignature.includes('*') && !type.match(/\[\d+\]/) && !typeSignature.includes('char')) {
            addrCmd = `print/x (void*)(${expr})`;   
            sizeCmd = `print sizeof(*(${expr}))`;
            let derefType = '';
            try {
                const derefCmd = `arm-none-eabi-gdb -batch -ex "ptype *(${expr})" "${elfPath}"`;
                const { stdout: derefOutput } = await execAsync(derefCmd, { encoding: 'utf-8', timeout: 10000 });
                const derefMatch = derefOutput.match(/type\s*=\s*([\s\S]+)/);
                if (derefMatch) {
                    derefType = derefMatch[1].trim();
                }
            } catch (e) {}

            if (derefType.includes('struct ') || derefType.includes('union ') || derefType.includes('{') || derefType.includes('[')) {
                isExpandable = true;
                rawPtype = derefType;
            } else {
                isExpandable = false;
            }
        }

        const infoCmd = `arm-none-eabi-gdb -batch -ex "${addrCmd}" -ex "${sizeCmd}" "${elfPath}"`;
        const { stdout: infoOutput } = await execAsync(infoCmd, { encoding: 'utf-8', timeout: 10000 });

        let address = "", size = 4;
        const addrMatch = infoOutput.match(/\$[0-9]+\s*=\s*(?:[a-zA-Z0-9_* ()\s]+)?(0x[0-9a-fA-F]+)/);
        if (addrMatch) {
            address = addrMatch[1].toLowerCase();
        }

        const sizeMatches = [...infoOutput.matchAll(/\$[0-9]+\s*=\s*([0-9]+)/g)];
        if (sizeMatches.length > 0) {
            size = parseInt(sizeMatches[sizeMatches.length - 1][1], 10);
        }

        if (address) {
            return { id: expr, expr, name: displayName, address, type, rawPtype, value: "Waiting...", size, isExpandable, enumMap };
        }
    } catch (e) {
        outputChannel.appendLine(`[ERROR] ${expr}: ${e}`);
    }
    return null;
}

async function getMultipleVariableInfoFromGDB(elfPath: string, queries: {expr: string, name: string}[]): Promise<VariableInfo[]> {
    if (queries.length === 0) {
        return [];
    }
    
    const tempFile = path.join(os.tmpdir(), `openocd_watch_batch_${Date.now()}_${Math.floor(Math.random()*10000)}.gdb`);
    const gdbScriptLines: string[] = [];

    for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        gdbScriptLines.push(`echo \\n---VAR_START_${i}---\\n`);
        gdbScriptLines.push(`ptype ${q.expr}`);
        gdbScriptLines.push(`print/x (void*)&(${q.expr})`);
        gdbScriptLines.push(`print sizeof(${q.expr})`);
    }
    
    fs.writeFileSync(tempFile, gdbScriptLines.join('\n'));
    let out = "";
    try {
        const res = await execAsync(`arm-none-eabi-gdb -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 15000 });
        out = res.stdout;
    } catch (e: any) {
        out = e.stdout || "";
        outputChannel.appendLine(`[BATCH ERROR]: ${e}`);
    }
    if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
    }

    const results: VariableInfo[] = [];
    const pointersToDeref: {index: number, expr: string}[] = [];

    for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const marker = `---VAR_START_${i}---`;
        const nextMarker = `---VAR_START_${i+1}---`;

        let blockStart = out.indexOf(marker);
        if (blockStart === -1) { continue; }
        blockStart += marker.length;

        let blockEnd = out.indexOf(nextMarker, blockStart);
        if (blockEnd === -1) { blockEnd = out.length; }
        const block = out.substring(blockStart, blockEnd);

        let type = "unknown", rawPtype = "";
        let enumMap: Record<number, string> | undefined = undefined;

        const typeMatch = block.match(/type\s*=\s*([\s\S]+?)(?=\r?\n\$[0-9]+\s*=|---|$)/);
        if (typeMatch) {
            rawPtype = typeMatch[1].trim();
            type = rawPtype.replace(/\n/g, ' ').replace(/\s+/g, ' ');
        }
        if (type.includes('enum ')) {
            enumMap = parseEnumFields(rawPtype);
        }

        let isExpandable = false;
        let typeSignature = type;
        const bStart = type.indexOf('{'), bEnd = type.lastIndexOf('}');
        if (bStart !== -1 && bEnd !== -1) {
            typeSignature = type.substring(0, bStart) + type.substring(bEnd + 1);
        }

        if (typeSignature.includes('struct ') || typeSignature.includes('union ') ||
            (type.includes('{') && !type.includes('enum ')) || type.match(/\[\d+\]/)) {
            isExpandable = true;
        }

        if (!isExpandable && !typeSignature.includes('*') && !typeSignature.includes('char')) {
            const primitiveTypePattern = /^(int|char|float|double|short|long|void|signed|unsigned|bool|_Bool|size_t|uint\d+_t|int\d+_t|enum\b)/;
            if (!primitiveTypePattern.test(stripTypeQualifiers(type.trim()))) {
                isExpandable = true;
            }
        }

        let address = "", size = 4;
        const addrMatch = block.match(/\$[0-9]+\s*=\s*(?:[a-zA-Z0-9_* ()\s]+)?(0x[0-9a-fA-F]+)/);
        if (addrMatch) {
            address = addrMatch[1].toLowerCase();
        }

        const sizeMatches = [...block.matchAll(/\$[0-9]+\s*=\s*([0-9]+)/g)];
        if (sizeMatches.length > 0) {
            size = parseInt(sizeMatches[sizeMatches.length - 1][1], 10);
        }

        results.push({ id: q.expr, expr: q.expr, name: q.name, address, type, rawPtype, value: "Waiting...", size, isExpandable, enumMap });

        if (typeSignature.includes('*') && !type.match(/\[\d+\]/) && !typeSignature.includes('char')) {
            pointersToDeref.push({ index: results.length - 1, expr: q.expr });
        }
    }

    if (pointersToDeref.length > 0) {
        const derefLines: string[] = [];
        for (let i = 0; i < pointersToDeref.length; i++) {
            const ptr = pointersToDeref[i];
            derefLines.push(`echo \\n---DEREF_START_${i}---\\n`);
            derefLines.push(`ptype *(${ptr.expr})`);
            derefLines.push(`print/x (void*)(${ptr.expr})`);
            derefLines.push(`print sizeof(*(${ptr.expr}))`);
        }
        fs.writeFileSync(tempFile, derefLines.join('\n'));
        
        let derefOut = "";
        try {
            const dRes = await execAsync(`arm-none-eabi-gdb -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 10000 });
            derefOut = dRes.stdout;
        } catch(e: any) {
            derefOut = e.stdout || "";
        }
        
        if (fs.existsSync(tempFile)) {
            fs.unlinkSync(tempFile);
        }

        for (let i = 0; i < pointersToDeref.length; i++) {
            const ptr = pointersToDeref[i];
            const marker = `---DEREF_START_${i}---`;
            const nextMarker = `---DEREF_START_${i+1}---`;
            let blockStart = derefOut.indexOf(marker);
            if (blockStart !== -1) {
                blockStart += marker.length;
                let blockEnd = derefOut.indexOf(nextMarker, blockStart);
                if (blockEnd === -1) {
                    blockEnd = derefOut.length;
                }
                const block = derefOut.substring(blockStart, blockEnd);

                const derefMatch = block.match(/type\s*=\s*([\s\S]+?)(?=\r?\n\$[0-9]+\s*=|---|$)/);
                if (derefMatch) {
                    const derefType = derefMatch[1].trim();
                    if (derefType.includes('struct ') || derefType.includes('union ') || derefType.includes('{') || derefType.includes('[')) {
                        results[ptr.index].isExpandable = true;
                        results[ptr.index].rawPtype = derefType;
                    } else {
                        results[ptr.index].isExpandable = false;
                    }
                }
                const addrMatch = block.match(/\$[0-9]+\s*=\s*(?:[a-zA-Z0-9_* ()\s]+)?(0x[0-9a-fA-F]+)/);
                if (addrMatch) {
                    results[ptr.index].address = addrMatch[1].toLowerCase();
                }

                const sizeMatches = [...block.matchAll(/\$[0-9]+\s*=\s*([0-9]+)/g)];
                if (sizeMatches.length > 0) {
                    results[ptr.index].size = parseInt(sizeMatches[sizeMatches.length - 1][1], 10);
                }
            }
        }
    }

    return results;
}

// 剥离类型限定符（volatile / const / register / CMSIS __IO 系列），
// 用于判断是否为原生类型。GDB ptype 对 _IO 宏定义的变量会返回 "volatile uint32_t"，
// 若不剥离，原生类型会被误判为可展开的结构体，导致 "解析不了"。
const TYPE_QUALIFIER_RE = /^(?:(?:__IO|__I|_IO|_OO|_O|_I|volatile|const|register|restrict)\b\s*)+/i;

function stripTypeQualifiers(typeStr: string): string {
    return typeStr.replace(TYPE_QUALIFIER_RE, '').trim();
}

function parseEnumFields(ptypeRaw: string): Record<number, string> {
    const map: Record<number, string> = {};
    const start = ptypeRaw.indexOf('{'), end = ptypeRaw.lastIndexOf('}');
    if (start === -1 || end === -1) {
        return map;
    }
    const body = ptypeRaw.substring(start + 1, end);
    const items = body.split(',');
    let currentVal = 0;
    for (const item of items) {
        const parts = item.split('=');
        const name = parts[0].trim();
        if (!name) { continue; }
        if (parts.length > 1) {
            currentVal = parseInt(parts[1].trim(), 10);
        }
        map[currentVal] = name;
        currentVal++;
    }
    return map;
}

async function resolveChildren(parent: VariableInfo, elfPath: string): Promise<VariableInfo[]> {
    const children: VariableInfo[] = [];
    outputChannel.appendLine(`[RESOLVE] 准备解析: ${parent.expr} (type=${parent.type})`);

    const queries: {expr: string, name: string}[] = [];
    const arrMatch = parent.type.match(/\[(\d+)\]/);
    const isTopLevelArray = arrMatch && (!parent.type.includes('{') || parent.type.trim().endsWith(']'));
    
    if (isTopLevelArray) {
        const count = Math.min(parseInt(arrMatch[1], 10), 100);
        for (let i = 0; i < count; i++) {
            queries.push({ expr: `${parent.expr}[${i}]`, name: `[${i}]` });
        }
    } else if (!parent.type.includes('enum ')) {
        const ptypeForAnalysis = parent.rawPtype || parent.type;
        if (ptypeForAnalysis.includes('struct ') || ptypeForAnalysis.includes('union ') || ptypeForAnalysis.includes('{')) {
            let ptypeRaw = parent.rawPtype;
            let start = ptypeRaw.indexOf('{'), end = ptypeRaw.lastIndexOf('}');
            if (start === -1 || end === -1) {
                ptypeRaw = parent.type;
                start = ptypeRaw.indexOf('{');
                end = ptypeRaw.lastIndexOf('}');
            }
            if (start === -1 || end === -1) {
                try {
                    const derefExpr = `*(${parent.expr})`;
                    const ptypeCmd = `arm-none-eabi-gdb -batch -ex "ptype ${derefExpr}" "${elfPath}"`;
                    const { stdout: ptypeOutput } = await execAsync(ptypeCmd, { encoding: 'utf-8', timeout: 10000 });
                    const typeMatch = ptypeOutput.match(/type\s*=\s*([\s\S]+)/);
                    if (typeMatch) {
                        ptypeRaw = typeMatch[1].trim();
                        start = ptypeRaw.indexOf('{');
                        end = ptypeRaw.lastIndexOf('}');
                    }
                } catch(e) {}
            }

            if (start !== -1 && end !== -1) {
                const body = ptypeRaw.substring(start + 1, end);
                let braceCount = 0, currentField = '';
                let typeSignature = parent.type;
                const bStart = parent.type.indexOf('{'), bEnd = parent.type.lastIndexOf('}');
                if (bStart !== -1 && bEnd !== -1) {
                    typeSignature = parent.type.substring(0, bStart) + parent.type.substring(bEnd + 1);
                }
                const isPointer = typeSignature.includes('*');
                const op = isPointer ? '->' : '.';

                for (let i = 0; i < body.length; i++) {
                    const char = body[i];
                    if (char === '{') { braceCount++; }
                    if (char === '}') { braceCount--; }
                    currentField += char;
                    if (char === ';' && braceCount === 0) {
                        let cleanField = currentField.replace(/;/g, '').split(':')[0].trim();
                        const cKeywords = new Set(['int','char','float','double','void','short','long','unsigned','signed','struct','union','const','volatile','static','extern','typedef','bool','_Bool','size_t','uint8_t','uint16_t','uint32_t','uint64_t','int8_t','int16_t','int32_t','int64_t']);
                        const match = cleanField.match(/([a-zA-Z0-9_]+)(?:\s*\[[0-9]+\])*$/);
                        if (match && !cKeywords.has(match[1]) && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(match[1])) {
                            queries.push({ expr: `${parent.expr}${op}${match[1]}`, name: match[1] });
                        }
                        currentField = '';
                    }
                }
            } else {
                parent.isExpandable = false;
            }
        }
    }

    if (queries.length === 0) {
        return children;
    }

    outputChannel.appendLine(`[BATCH RESOLVE] 正在批量获取 ${queries.length} 个子成员信息...`);
    const batchedInfos = await getMultipleVariableInfoFromGDB(elfPath, queries);

    for (const childInfo of batchedInfos) {
        if (childInfo) {
            children.push(childInfo);
        }
    }

    outputChannel.appendLine(`[RESOLVE DONE] 成功展开 ${children.length} 个子成员`);
    return children;
}

function getAllResolvedLeafs(list: VariableInfo[]): VariableInfo[] {
    let result: VariableInfo[] = [];
    for (const item of list) {
        if (item.isExpandable) {
            if (item.children && expandedNodes.has(item.expr)) {
                result.push(...getAllResolvedLeafs(item.children));
            }
        } else {
            result.push(item);
        }
    }
    return result;
}

// 从字缓存中按字节组装变量值（支持跨 32 位字的 64 位变量）
function readItemValue(item: VariableInfo): string | null {
    const a = parseInt(item.address, 16);
    if (isNaN(a) || item.size <= 0 || item.size > 8) { return null; }
    let value = 0n;
    for (let i = 0; i < item.size; i++) {
        const addr = a + i;
        const word = wordCache.get(addr & ~3);
        if (word === undefined) { return null; }
        value |= BigInt((word >> ((addr & 3) * 8)) & 0xFF) << BigInt(i * 8);
    }
    return decodeValue(value, item.type, item.size);
}

function startMonitoring(port: number, retryCount = 0, pollMs?: number) {
    stopMonitoring();
    startTelnetMode(port, retryCount, pollMs);
}

function startTelnetMode(port: number, retryCount = 0, pollMs?: number) {
    client = new net.Socket();
    let telnetBuffer = "";
    const interval = Math.max(200, pollMs ?? vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('pollInterval', 200));

    client.connect(port, '127.0.0.1', () => {
        const speed = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('adapterSpeed', 0);
        if (speed > 0 && client) { client.write(`adapter speed ${speed}\n`); }
        outputChannel.appendLine(`[TELNET] 连接成功 (127.0.0.1:${port})${speed>0?', SWD='+speed+'kHz':''}，轮询间隔 ${interval}ms`);
        watchInterval = setInterval(() => {
            if (!client || client.destroyed) { return; }
            currentCycle++;
            const leafs = getAllResolvedLeafs(watchList);
            const cmds = new Map<number, string>();
            for (const item of leafs) {
                const a = parseInt(item.address, 16);
                if (isNaN(a) || a <= 0x100) { continue; }
                const aligned = a & ~3;
                if (!cmds.has(aligned)) {
                    cmds.set(aligned, `mdw 0x${aligned.toString(16)}\n`);
                }
                // 64 位变量（uint64_t/int64_t/double）需要读取覆盖其地址范围的全部 32 位字
                if (item.size > 4) {
                    const endAddr = a + item.size;
                    for (let w = (a + 4) & ~3; w < endAddr; w += 4) {
                        if (!cmds.has(w)) {
                            cmds.set(w, `mdw 0x${w.toString(16)}\n`);
                        }
                    }
                }
            }
            const entries = [...cmds.entries()];
            const total = entries.length;
            if (total > 0) {
                if (queryIndex >= total) { queryIndex = 0; }
                const end = Math.min(queryIndex + MAX_QUERIES_PER_CYCLE, total);
                let buf = '';
                for (let i = queryIndex; i < end; i++) { buf += entries[i][1]; }
                client.write(buf);
                queryIndex = end >= total ? 0 : end;
            }
        }, interval);
    });

    client.on('error', (err) => {
        outputChannel.appendLine(`[TELNET ERROR] ${err}`);
        if (retryCount > 0) {
            setTimeout(() => startMonitoring(port, retryCount - 1), 1000);
        } else if (watchInterval) { clearInterval(watchInterval); }
    });

    client.on('data', (data) => {
        telnetBuffer += data.toString();
        const lines = telnetBuffer.split('\n');
        telnetBuffer = lines.pop() || "";
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) { continue; }
            // 兼容 OpenOCD 输出值带/不带 0x 前缀
            const match = line.match(/(0x[0-9a-fA-F]+):?\s+((?:(?:0x)?[0-9a-fA-F]+\s+)*(?:0x)?[0-9a-fA-F]+)/i);
            if (!match) { continue; }
            const baseAddr = parseInt(match[1], 16);
            if (isNaN(baseAddr)) { continue; }
            const words = match[2].trim().split(/\s+/);
            for (let wi = 0; wi < words.length; wi++) {
                const wv = parseInt(words[wi], 16);
                if (!isNaN(wv)) {
                    wordCache.set(baseAddr + wi * 4, wv);
                }
            }
        }
        if (wordCache.size === 0) { return; }
        let uiNeedsUpdate = false;
        for (const item of getAllResolvedLeafs(watchList)) {
            const parsedVal = readItemValue(item);
            if (parsedVal !== null && item.value !== parsedVal) {
                item.value = parsedVal;
                uiNeedsUpdate = true;
            }
        }
        if (uiNeedsUpdate && !refreshTimer) {
            refreshTimer = setTimeout(() => { liveWatchProvider.refresh(); refreshTimer = undefined; }, 50);
        }
    });
}

async function startRTTMode() {
    // RTT 已在运行：只清空缓存并刷新面板，避免重复执行 rtt setup/server start
    // （旧 server 仍占用 50003 时，重复 setup 会报 "Address already in use"）
    if (rttEnabled && rttSocket && !rttSocket.destroyed) {
        outputChannel.appendLine('[RTT] RTT 通道已在运行，仅刷新波形缓存');
        waveformData.clear();
        waveformTimes.clear();
        waveformSentCount.clear();
        if (waveformPanel) {
            waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, clear: true, refreshMs: waveformRefreshMs });
        } else if (waveformVars.size > 0) {
            createOrShowWaveform();
        }
        return;
    }
    // 清理旧的 RTT setup socket（防止多次调用泄漏）
    if (rttSetupSocket) {
        rttSetupSocket.removeAllListeners();
        rttSetupSocket.destroy();
        rttSetupSocket = undefined;
    }
    // 清理旧的 RTT data socket
    if (rttSocket) {
        rttSocket.removeAllListeners();
        rttSocket.destroy();
        rttSocket = undefined;
    }
    waveformData.clear();
    waveformTimes.clear();
    waveformSentCount.clear();
    rttEnabled = false;
    outputChannel.appendLine('[RTT] 波形缓存已清空');
    const rttCfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    const rttAddr = await getRTTSymbolAddress();
    if (!rttAddr) {
        vscode.window.showErrorMessage('RTT 模式需要固件链接 SEGGER_RTT（未找到 _SEGGER_RTT 符号）');
        return;
    }

    rttSetupSocket = new net.Socket();
    const setupPort = rttCfg.get<number>('port', 50002);
    rttSetupSocket.connect(setupPort, '127.0.0.1', () => {
        if (!rttSetupSocket || rttSetupSocket.destroyed) { return; }
        rttSetupSocket.write(`rtt setup 0x${rttAddr.toString(16)} 0x1000 "SEGGER RTT"\n`);
        rttSetupSocket.write(`rtt start\n`);
        const rttPollMs = rttCfg.get<number>('rtt.pollInterval', 1);
        rttSetupSocket.write(`rtt polling_interval ${rttPollMs}\n`);
        const rttServerPort = rttCfg.get<number>('rtt.serverPort', 50003);
        // 先停止可能残留的旧 RTT server，避免 "Address already in use"
        rttSetupSocket.write(`rtt server stop ${rttServerPort}\n`);
        rttSetupSocket.write(`rtt server start ${rttServerPort} 0\n`);
        rttSetupAddr = rttAddr;
    outputChannel.appendLine(`[RTT] 初始化: setup @0x${rttAddr.toString(16)}, poll=${rttPollMs}ms, server=:${rttServerPort}`);
        setTimeout(() => {
            if (rttSetupSocket) {
                rttSetupSocket.removeAllListeners();
                rttSetupSocket.destroy();
                rttSetupSocket = undefined;
            }
            tryConnectRTTServer(rttServerPort);
        }, 500);
    });
    rttSetupSocket.on('error', (err) => {
        outputChannel.appendLine(`[RTT] Telnet 初始化失败: ${err}`);
        vscode.window.showErrorMessage(`RTT 初始化失败: ${err.message}`);
        if (rttSetupSocket) {
            rttSetupSocket.removeAllListeners();
            rttSetupSocket.destroy();
            rttSetupSocket = undefined;
        }
    });
    // 读取 OpenOCD 的 RTT 命令回显/响应，便于排查 setup/start/server 失败原因
    rttSetupSocket.on('data', (data: Buffer) => {
        const text = data.toString('utf-8').replace(/[^\x20-\x7e\r\n]/g, '');
        const trimmed = text.trim();
        if (trimmed) {
            outputChannel.appendLine(`[RTT SETUP] ${trimmed}`);
        }
        if (/address already in use|couldn't bind|could not bind/i.test(text)) {
            outputChannel.appendLine('[RTT] RTT server 端口被占用（通常是旧 server 未清理），已尝试重新启动；若仍失败请重启调试会话');
        } else if (/error|failed|unknown command|not supported|invalid/i.test(text)) {
            outputChannel.appendLine('[RTT] OpenOCD 返回错误，请检查 RTT 命令与 OpenOCD 版本');
        }
    });
}

async function getRTTSymbolAddress(): Promise<number> {
    if (!currentElfPath) { return 0; }
    try {
        const cmd = `arm-none-eabi-gdb -batch -ex "print/x (void*)&_SEGGER_RTT" "${currentElfPath}"`;
        const { stdout: output } = await execAsync(cmd, { encoding: 'utf-8', timeout: 5000 });
        // 匹配 "$1 = 0x..." 或 "$1 = (void *) 0x..." 等 GDB 输出格式
        const match = output.match(/\$[0-9]+.*(0x[0-9a-fA-F]+)/);
        if (match) {
            const addr = parseInt(match[1], 16);
            outputChannel.appendLine(`[RTT] 从 ELF 找到 _SEGGER_RTT @ 0x${addr.toString(16)}`);
            return addr;
        }
    } catch { }
    return 0;
}

const RTT_MAX_CONNECT_ATTEMPTS = 5;
// 最近一次 RTT setup 使用的控制块地址（无数据自愈重连时复用）
let rttSetupAddr = 0;

// 通过 Telnet 重新执行 RTT setup/start/server，用于"已连接但无数据"时的自愈
async function reinitRTTServer(port: number): Promise<void> {
    const rttCfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    const setupPort = rttCfg.get<number>('port', 50002);
    const rttPollMs = rttCfg.get<number>('rtt.pollInterval', 1);
    const addr = rttSetupAddr;
    if (!addr) { return; }
    return new Promise<void>((resolve) => {
        const s = new net.Socket();
        let done = false;
        const finish = () => {
            if (!done) { done = true; s.removeAllListeners(); s.destroy(); resolve(); }
        };
        s.setTimeout(3000);
        s.on('timeout', finish);
        s.on('error', () => finish());
        s.on('close', finish);
        s.connect(setupPort, '127.0.0.1', () => {
            s.write(`rtt server stop ${port}\n`);
            s.write(`rtt setup 0x${addr.toString(16)} 0x1000 "SEGGER RTT"\n`);
            s.write(`rtt start\n`);
            s.write(`rtt polling_interval ${rttPollMs}\n`);
            s.write(`rtt server start ${port} 0\n`);
            outputChannel.appendLine(`[RTT] 自动重新初始化: setup @0x${addr.toString(16)}, server=:${port}`);
            setTimeout(finish, 800);
        });
    });
}

function tryConnectRTTServer(port: number, attempt = 0): void {
    if (rttSocket) {
        rttSocket.removeAllListeners();
        rttSocket.destroy();
        rttSocket = undefined;
    }
    const sock = new net.Socket();
    rttSocket = sock;
    let rttBuf = '';
    let lastTs: number | undefined = undefined;
    const unknownLogged = new Set<string>();

    // 先注册数据处理器，再 connect，确保不丢失任何数据
    sock.on('data', (data: Buffer) => {
        if (!rttSocket || rttSocket !== sock) { return; }
        if (firstRTTData) {
            outputChannel.appendLine(`[RTT] 收到首批数据 (${data.length} 字节, hex=${data.toString('hex').substring(0, 64)})`);
            firstRTTData = false;
        }
        rttBuf += data.toString('utf-8');
        const lines = rttBuf.split('\n');
        rttBuf = lines.pop() || '';

        for (const line of lines) {
            if (line.startsWith('TS:')) {
                const ts = parseFloat(line.substring(3).trim());
                if (!isNaN(ts)) { lastTs = ts; }
                continue;
            }
            if (line.startsWith('LW:')) {
                const eqIdx = line.indexOf('=', 3);
                if (eqIdx === -1) { continue; }
                const name = line.substring(3, eqIdx).trim();
                const value = line.substring(eqIdx + 1).trim();
                if (name && value) {
                    if (waveformVars.has(name)) {
                        const val = parseFloat(value);
                        if (!isNaN(val)) {
                            pushToWaveform(name, val, lastTs ?? Date.now());
                        }
                    } else if (name !== '__RTT_OK__' && !unknownLogged.has(name)) {
                        // 每个未知变量只提示一次，避免高频推送刷屏
                        unknownLogged.add(name);
                        outputChannel.appendLine(`[RTT] 未知变量: "${name}" (波形列表: ${[...waveformVars].join(', ')})`);
                    }
                }
            }
        }
    });

    sock.on('error', (err: NodeJS.ErrnoException) => {
        if (rttSocket !== sock) { return; }
        if (err.code === 'ECONNREFUSED') {
            outputChannel.appendLine(`[RTT] TCP server 不可用 (${err.message})，重试 ${attempt + 1}/${RTT_MAX_CONNECT_ATTEMPTS}...`);
            rttSocket = undefined;
            sock.destroy();
            rttEnabled = false;
            if (attempt + 1 < RTT_MAX_CONNECT_ATTEMPTS) {
                // OpenOCD 的 rtt server 可能需要更长时间就绪，逐秒重试
                setTimeout(() => tryConnectRTTServer(port, attempt + 1), 1000);
            } else {
                outputChannel.appendLine('[RTT]   请确认 OpenOCD 版本支持 RTT，且 rtt server start 已成功执行');
                vscode.window.showWarningMessage('RTT 服务器不可用，请检查 OpenOCD 版本/RTT 配置');
            }
        } else {
            outputChannel.appendLine(`[RTT] Socket 错误: ${err}`);
            rttEnabled = false;
        }
    });

    sock.on('close', () => {
        // 连接建立后意外断开 → 自动重连（主动清理会先 removeAllListeners，不会进入此分支）
        if (rttSocket !== sock) { return; }
        if (rttEnabled) {
            outputChannel.appendLine(`[RTT] 连接意外断开，尝试重连 (${attempt + 1}/${RTT_MAX_CONNECT_ATTEMPTS})...`);
            rttEnabled = false;
            rttSocket = undefined;
            if (attempt + 1 < RTT_MAX_CONNECT_ATTEMPTS) {
                setTimeout(() => tryConnectRTTServer(port, attempt + 1), 1000);
            }
        }
    });

    sock.on('connect', () => {
        if (rttSocket !== sock) { return; }
        rttEnabled = true;
        firstRTTData = true;
        outputChannel.appendLine(`[RTT] TCP 通道已连接 (127.0.0.1:${port})`);
        if (waveformVars.size > 0) {
            if (waveformPanel) {
                // 面板已存在：扩展端刚清空缓存，通知 WebView 清空旧数据
                waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, clear: true, refreshMs: waveformRefreshMs });
            } else {
                createOrShowWaveform();
            }
        }
        setTimeout(async () => {
            if (firstRTTData && rttEnabled) {
                outputChannel.appendLine('[RTT] 3秒内未收到任何数据，尝试自动重新初始化 RTT 通道...');
                await reinitRTTServer(port);
                if (rttSocket && !rttSocket.destroyed) {
                    rttSocket.removeAllListeners();
                    rttSocket.destroy();
                    rttSocket = undefined;
                }
                rttEnabled = false;
                tryConnectRTTServer(port);
                outputChannel.appendLine('[RTT] 自动重新初始化完成。若仍无数据请检查：');
                outputChannel.appendLine('[RTT]   1. 固件是否已重新编译并烧录（RTT_WATCH_COUNT 是否已更新）');
                outputChannel.appendLine('[RTT]   2. RTT_Watch_Update() 是否在周期性调用');
                outputChannel.appendLine('[RTT]   3. SEGGER_RTT_Conf.h 中 BUFFER_SIZE_UP 是否足够大（建议 8192）');
                outputChannel.appendLine('[RTT]   4. SWD 频率是否过低（可设置 openocdLiveWatch.adapterSpeed，如 4000）');
            }
        }, 3000);
    });

    sock.connect(port, '127.0.0.1');
}

function pushToWaveform(name: string, val: number, ts?: number): void {
    let buf = waveformData.get(name);
    let tbuf = waveformTimes.get(name);
    if (!buf || !tbuf) { 
        buf = []; waveformData.set(name, buf); 
        tbuf = []; waveformTimes.set(name, tbuf); 
    }
    
    buf.push(val);
    tbuf.push(ts ?? Date.now());

    // 【性能优化】使用截断策略取代 $O(N)$ 的频繁 shift
    const overflowThreshold = waveformMaxPoints + Math.floor(waveformMaxPoints * 0.1);
    if (buf.length > overflowThreshold) {
        const deleteCount = buf.length - waveformMaxPoints;
        buf.splice(0, deleteCount);
        tbuf.splice(0, deleteCount);
        // 前端被丢弃，同步调整已推送计数，保证与缓冲区索引对齐
        const sent = waveformSentCount.get(name);
        if (sent !== undefined) {
            waveformSentCount.set(name, Math.max(0, sent - deleteCount));
        }
    }
}

function pushWaveformToWebView(): void {
    if (!waveformPanel || waveformVars.size === 0 || waveformPaused) { return; }
    // 【性能优化】增量推送：只发送自上次推送以来的新点，而非全量序列化
    // total 字段用于 WebView 端前端截断同步（缓冲区溢出时）
    const data: Record<string, { total: number; start: number; values: number[]; times: number[] }> = {};
    for (const name of waveformVars) {
        const d = waveformData.get(name);
        const t = waveformTimes.get(name);
        if (!d || !t || d.length === 0) { continue; }
        const sent = waveformSentCount.get(name) ?? 0;
        if (d.length <= sent) { continue; } // 无新数据
        data[name] = { total: d.length, start: sent, values: d.slice(sent), times: t.slice(sent) };
        waveformSentCount.set(name, d.length);
    }
    if (Object.keys(data).length === 0) { return; }
    try {
        waveformPanel.webview.postMessage({ type: 'data', data });
    } catch (e) {
        // 面板可能在推送瞬间被关闭，忽略并停止推送
        outputChannel.appendLine(`[WAVEFORM] 推送失败（面板可能已关闭）: ${e}`);
        if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
    }
}

function getWaveformHTML(): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body{margin:0;padding:0;background:#1e1e1e;color:#c8c8c8;font:12px Consolas,monospace;overflow:hidden;display:flex;flex-direction:column;height:100vh}
        #toolbar{display:flex;gap:6px;padding:4px 8px;background:#252526;align-items:center;flex-shrink:0;flex-wrap:wrap;border-bottom:1px solid #333}
        #toolbar button{background:#333;color:#c8c8c8;border:1px solid #555;padding:2px 8px;cursor:pointer;font:11px Consolas,monospace;border-radius:3px}
        #toolbar button:hover{background:#4a4a4a}
        #toolbar button.ac{background:#0e639c;border-color:#0e639c}
        #varlist{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
        .chip{display:flex;align-items:center;gap:4px;background:#333;padding:2px 8px;border-radius:3px;font-size:11px;cursor:pointer;user-select:none;border:1px solid transparent}
        .chip:hover{border-color:#666}
        .chip.off{opacity:0.35}
        .chip .dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
        .chip .val{color:#9cdcfe;font-size:10px}
        .chip .rm{cursor:pointer;margin-left:3px;opacity:0.4;font-weight:bold}
        .chip .rm:hover{opacity:1;color:#ff6b6b}
        #win{width:64px;background:#1e1e1e;color:#c8c8c8;border:1px solid #555;border-radius:3px;font:11px Consolas,monospace;padding:1px 4px}
        .lbl{color:#888;font-size:10px}
        canvas{flex:1;display:block;width:100%;min-height:0;cursor:crosshair}
    </style></head><body>
    <div id="toolbar">
        <div id="varlist"></div>
        <span id="hint" style="color:#888;font-size:11px;flex:1">右键变量 → Add to Waveform</span>
        <span class="lbl">窗口</span><input id="win" type="number" value="2000" min="100" step="100" title="自动跟随窗口宽度(ms)">
        <span class="lbl">刷新</span><select id="ref" title="波形刷新间隔(ms)"><option value="16">16ms</option><option value="33">33ms</option><option value="50">50ms</option><option value="100" selected>100ms</option><option value="200">200ms</option><option value="500">500ms</option></select>
        <button id="pauseBtn" onclick="togglePause()" title="暂停/继续">⏸</button>
        <button onclick="zoomReset()" title="复位/自动跟随">↺</button>
        <button id="scaleBtn" onclick="toggleAutoScale()" title="Y 轴自动缩放">Y自动</button>
        <button id="scrollBtn" onclick="toggleAutoScroll()" title="自动跟随最新数据">跟随</button>
        <button onclick="exportCSV()" title="导出 CSV">⬇CSV</button>
        <button onclick="clearData()" title="清除数据">🗑</button>
        <button onclick="clearMarkers()" title="清除标记">📌×</button>
        <span id="info" style="color:#888;font-size:10px"></span>
    </div>
    <canvas id="c"></canvas>
    <script>
    // SerialWork 风格通道配色：QColor::fromHsv(i*360/16, 240, 210)
    const colors=["#d20c0c","#d2550c","#d2a10c","#bbd20c","#6fd20c","#27d20c","#0cd23e","#0cd286","#0cd2d2","#0c8ad2","#0c3ed2","#230cd2","#6f0cd2","#b80cd2","#d20ca1","#d20c58"];
    let varNames=[], timeSeries={}, values={};
    let visFlags={}, lastVals={};
    let latestT=-Infinity;
    let autoScroll=true, autoScale=true, winMs=2000;
    let viewLeft=-1, viewW=2000;
    let dragging=false, dragStartX=0, dragViewLeft=0;
    let cursorX=-1, cursorY=-1;
    let paused=false;
    let renderPending=false;
    let markers=[];
    let pps=0, ppsAccum=0;
    let lastDataTime='';

    function resize(){
        const c=document.getElementById('c'),dpr=window.devicePixelRatio||1;
        const cw=c.clientWidth||window.innerWidth, ch=c.clientHeight||(window.innerHeight-40);
        c.width=Math.round(cw*dpr);c.height=Math.round(ch*dpr);
        const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
        requestDraw();
    }
    window.onresize=resize;resize();

    // 渲染节流（SerialWork 的 m_renderTimer + m_needReplot 思路）
    function requestDraw() {
        if (!renderPending) {
            renderPending = true;
            requestAnimationFrame(function(){ draw(); renderPending=false; });
        }
    }

    function lowerBound(arr,val){let lo=0,hi=arr.length;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid]<val)lo=mid+1;else hi=mid;}return lo;}
    function upperBound(arr,val){let lo=0,hi=arr.length;while(lo<hi){const mid=(lo+hi)>>1;if(arr[mid]<=val)lo=mid+1;else hi=mid;}return lo;}

    function fmtMs(ms){
        if(!isFinite(ms)) return '';
        if(ms>=60000) return (ms/60000).toFixed(1)+'m';
        if(ms>=1000) return (ms/1000).toFixed(2)+'s';
        return Math.round(ms)+'ms';
    }

    function draw(){
        const c=document.getElementById('c'),ctx=c.getContext('2d');
        // 使用 CSS 像素坐标（context 已做 dpr 变换），避免 HiDPI 错位
        const w=c.clientWidth||window.innerWidth, h=c.clientHeight||(window.innerHeight-40);
        ctx.fillStyle='#1e1e1e';ctx.fillRect(0,0,w,h);
        if(varNames.length===0){ctx.fillStyle='#555';ctx.fillText('右键树视图变量 → Add to Waveform',20,h/2);return;}

        const vis=varNames.filter(function(n){return visFlags[n]!==false;});
        if(vis.length===0){ctx.fillStyle='#555';ctx.fillText('全部通道已隐藏（点击通道标签恢复）',20,h/2);return;}

        latestT=-Infinity;
        for(let vi=0;vi<vis.length;vi++){const ts=timeSeries[vis[vi]];if(ts&&ts.length)latestT=Math.max(latestT,ts[ts.length-1]);}
        if(!isFinite(latestT)||latestT===-Infinity){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}

        let tLeft,tRight;
        if(autoScroll){
            tRight=latestT;
            tLeft=Math.max(0,latestT-winMs);   // SerialWork: minX 不小于 0
        }else{
            if(viewLeft<0){viewLeft=Math.max(0,latestT-winMs);viewW=winMs;}
            tLeft=viewLeft;tRight=viewLeft+viewW;
        }
        if(tRight<=tLeft)return;

        // Y 范围：可见通道 + 自动缩放 5% 边距（SerialWork）
        let vmin=Infinity,vmax=-Infinity;
        for(let vi=0;vi<vis.length;vi++){
            const name=vis[vi],d=values[name],ts=timeSeries[name];
            if(!d||!ts)continue;
            const s=lowerBound(ts,tLeft),e=upperBound(ts,tRight);
            for(let i=s;i<e;i++){const v=d[i];if(v<vmin)vmin=v;if(v>vmax)vmax=v;}
        }
        if(!isFinite(vmin)){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}
        if(vmin===vmax){vmin-=1;vmax+=1;}
        if(autoScale){const m=(vmax-vmin)*0.05;vmin-=m;vmax+=m;}

        const pl=55,pr=w-15,pt=10,pb=h-30,pw=pr-pl,ph=pb-pt;
        const X=function(t){return pl+pw*((t-tLeft)/(tRight-tLeft));};
        const Y=function(v){return pt+ph*(1-(v-vmin)/(vmax-vmin));};

        // 网格与坐标（SerialWork 深色主题：网格 #3c3c3c，文字 #c8c8c8）
        ctx.strokeStyle='#3c3c3c';ctx.lineWidth=1;ctx.fillStyle='#c8c8c8';ctx.font='10px Consolas,monospace';
        for(let i=0;i<=4;i++){
            const y=pt+(ph/4)*i;
            ctx.beginPath();ctx.moveTo(pl,y);ctx.lineTo(pr,y);ctx.stroke();
            ctx.fillText((vmax-(vmax-vmin)*i/4).toFixed(1),2,y+3);
        }
        const nTicks=6;
        for(let i=0;i<=nTicks;i++){
            const t=tLeft+(tRight-tLeft)*i/nTicks,x=X(t);
            ctx.beginPath();ctx.moveTo(x,pt);ctx.lineTo(x,pb);ctx.stroke();
            if(i<nTicks){ctx.fillText(Math.round(t-tLeft)+'ms',x-14,pb+12);}
        }
        ctx.fillStyle='#888';ctx.fillText('时间 (ms)',w/2-30,h-4);

        // 通道曲线
        const GAP_MS=200;
        for(let vi=0;vi<vis.length;vi++){
            const name=vis[vi],d=values[name],ts=timeSeries[name];
            if(!d||!ts||d.length<2)continue;
            const color=colors[varNames.indexOf(name)%colors.length];
            ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.beginPath();
            let first=true,lastT=0;
            const s=lowerBound(ts,tLeft),e=upperBound(ts,tRight);
            for(let i=s;i<e;i++){
                const x=X(ts[i]),y=Y(d[i]);
                if(first||ts[i]-lastT>GAP_MS){ctx.moveTo(x,y);first=false;}else{ctx.lineTo(x,y);}
                lastT=ts[i];
            }
            ctx.stroke();
        }

        // 双击标记（SerialWork 风格：红点 + 说明框）
        for(let mi=0;mi<markers.length;mi++){
            const mk=markers[mi],x=X(mk.x),y=Y(mk.y);
            ctx.fillStyle='#ff5050';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
            ctx.fillStyle='rgba(45,45,50,0.92)';ctx.strokeStyle='rgba(100,150,255,0.7)';
            const mw=140,mh=34;
            ctx.fillRect(x+6,y-mh-4,mw,mh);ctx.strokeRect(x+6,y-mh-4,mw,mh);
            ctx.fillStyle='#f0f0f0';ctx.font='10px Consolas,monospace';
            ctx.fillText('X: '+fmtMs(mk.x-tLeft),x+12,y-mh+5);
            ctx.fillText('Y: '+mk.y.toFixed(2),x+12,y-mh+18);
        }

        // 十字光标 tracer（SerialWork 红色虚线 + X/Y 读数）
        if(cursorX>=pl&&cursorX<=pr&&cursorY>=pt&&cursorY<=pb){
            ctx.strokeStyle='rgba(255,60,60,0.85)';ctx.lineWidth=1;ctx.setLineDash([4,4]);
            ctx.beginPath();ctx.moveTo(cursorX,pt);ctx.lineTo(cursorX,pb);ctx.stroke();
            ctx.beginPath();ctx.moveTo(pl,cursorY);ctx.lineTo(pr,cursorY);ctx.stroke();
            ctx.setLineDash([]);
            const ct=tLeft+(cursorX-pl)/pw*(tRight-tLeft);
            const cv=vmax-(cursorY-pt)/ph*(vmax-vmin);
            ctx.fillStyle='rgba(45,45,45,0.92)';ctx.strokeStyle='rgba(100,100,100,0.8)';
            const tw=160,th=36;
            ctx.fillRect(cursorX+6,cursorY-24,tw,th);ctx.strokeRect(cursorX+6,cursorY-24,tw,th);
            ctx.fillStyle='#fff';ctx.font='11px Consolas,monospace';
            ctx.fillText('X: '+(ct-tLeft).toFixed(1)+' ms',cursorX+12,cursorY-8);
            ctx.fillText('Y: '+cv.toFixed(3),cursorX+12,cursorY+8);
        }

        // PPS 标签（SerialWork 右下角）
        ctx.fillStyle='rgba(50,50,50,0.85)';ctx.fillRect(w-74,h-26,66,20);
        ctx.fillStyle='#fff';ctx.font='11px Consolas,monospace';
        ctx.fillText(pps+' pps',w-70,h-11);

        if(lastDataTime){document.getElementById('info').textContent='最新: '+lastDataTime;}
    }

    // —— 交互：滚轮缩放 / 拖拽平移（自动跟随关闭时）/ 双击标记 ——
    const canvas=document.getElementById('c');
    canvas.onwheel=function(e){
        e.preventDefault();
        const w=canvas.clientWidth||window.innerWidth;
        const pl=55,pr=w-15,pw=pr-pl;
        if(autoScroll){autoScroll=false;viewLeft=Math.max(0,latestT-winMs);viewW=winMs;updateScrollBtn();}
        const zf=e.deltaY>0?1.2:1/1.2;
        const mx=Math.max(0,Math.min(1,(e.offsetX-pl)/pw));
        const cT=viewLeft+mx*viewW;
        viewW=Math.min(10*winMs,Math.max(100,viewW*zf));
        viewLeft=cT-mx*viewW;
        requestDraw();
    };
    canvas.onmousedown=function(e){
        dragging=true;dragStartX=e.offsetX;
        if(autoScroll){autoScroll=false;viewLeft=Math.max(0,latestT-winMs);viewW=winMs;updateScrollBtn();}
        dragViewLeft=viewLeft;
    };
    canvas.onmouseup=function(){dragging=false;};
    canvas.onmouseleave=function(){dragging=false;cursorX=-1;cursorY=-1;requestDraw();};
    canvas.onmousemove=function(e){
        cursorX=e.offsetX;cursorY=e.offsetY;
        if(dragging){
            const w=canvas.clientWidth||window.innerWidth;
            const pl=55,pr=w-15,pw=pr-pl;
            viewLeft=dragViewLeft-(e.offsetX-dragStartX)/pw*viewW;
        }
        requestDraw();
    };
    canvas.ondblclick=function(e){
        const w=canvas.clientWidth||window.innerWidth,h=canvas.clientHeight||(window.innerHeight-40);
        const pl=55,pr=w-15,pt=10,pb=h-30,pw=pr-pl,ph=pb-pt;
        if(e.offsetX<pl||e.offsetX>pr||e.offsetY<pt||e.offsetY>pb)return;
        const tl=autoScroll?Math.max(0,latestT-winMs):viewLeft;
        const tRange=autoScroll?winMs:viewW;
        const vr=calcVMinMax();
        if(!vr)return;
        const ct=tl+(e.offsetX-pl)/pw*tRange;
        const cv=vr.max-(e.offsetY-pt)/ph*(vr.max-vr.min);
        markers.push({x:ct,y:cv});
        requestDraw();
    };

    function calcVMinMax(){
        const vis=varNames.filter(function(n){return visFlags[n]!==false;});
        const tl=autoScroll?Math.max(0,latestT-winMs):viewLeft,tr=autoScroll?latestT:viewLeft+viewW;
        let vmin=Infinity,vmax=-Infinity;
        for(let vi=0;vi<vis.length;vi++){
            const d=values[vis[vi]],ts=timeSeries[vis[vi]];
            if(!d||!ts)continue;
            const s=lowerBound(ts,tl),e=upperBound(ts,tr);
            for(let i=s;i<e;i++){if(d[i]<vmin)vmin=d[i];if(d[i]>vmax)vmax=d[i];}
        }
        if(!isFinite(vmin))return null;
        return {min:vmin,max:vmax};
    }

    function togglePause(){paused=!paused;vscode.postMessage({type:'togglePause'});document.getElementById('pauseBtn').className=paused?'ac':'';}
    function zoomReset(){autoScroll=true;viewLeft=-1;updateScrollBtn();requestDraw();}
    function toggleAutoScale(){autoScale=!autoScale;document.getElementById('scaleBtn').className=autoScale?'ac':'';requestDraw();}
    function toggleAutoScroll(){autoScroll=!autoScroll;if(autoScroll)viewLeft=-1;updateScrollBtn();requestDraw();}
    function updateScrollBtn(){document.getElementById('scrollBtn').className=autoScroll?'ac':'';}
    function toggleVis(name){visFlags[name]=visFlags[name]===false?true:false;updateChips();requestDraw();}
    function clearMarkers(){markers=[];requestDraw();}
    function clearData(){values={};timeSeries={};lastVals={};latestT=-Infinity;viewLeft=-1;vscode.postMessage({type:'clear'});requestDraw();updateChips();}

    function exportCSV(){
        if(!varNames.length)return;
        let allTimes=new Set();
        for(const name of varNames){const ts=timeSeries[name];if(ts)for(let i=0;i<ts.length;i++)allTimes.add(ts[i]);}
        const sorted=Array.from(allTimes).sort(function(a,b){return a-b;});
        const idxMaps={};
        for(const name of varNames){
            const ts=timeSeries[name],m=new Map();
            if(ts)for(let i=0;i<ts.length;i++){if(!m.has(ts[i]))m.set(ts[i],i);}
            idxMaps[name]=m;
        }
        // SerialWork 风格：第一列 Time(ms)
        const header='Time(ms),'+varNames.join(',');
        const rows=[header];
        const t0=sorted.length?sorted[0]:0;
        for(let r=0;r<sorted.length;r++){
            const t=sorted[r];
            const parts=[(t-t0).toFixed(2)];
            for(const name of varNames){
                const d=values[name],m=idxMaps[name];
                const i=m?m.get(t):-1;
                parts.push(d&&i>=0&&i<d.length?String(d[i]):'');
            }
            rows.push(parts.join(','));
        }
        const csv=rows.join(String.fromCharCode(10));
        const blob=new Blob([csv],{type:'text/csv'}),url=URL.createObjectURL(blob);
        const a=document.createElement('a');a.href=url;a.download='waveform.csv';a.click();URL.revokeObjectURL(url);
    }

    function escapeHtml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
    function updateChips(){
        const d=document.getElementById('varlist'),h=document.getElementById('hint');
        h.style.display=varNames.length===0?'inline':'none';
        d.innerHTML=varNames.map(function(n,i){
            const color=colors[i%colors.length];
            const off=visFlags[n]===false?' off':'';
            const val=(lastVals[n]!==undefined)?lastVals[n].toFixed(3):'--';
            return '<div class="chip'+off+'" data-name="'+escapeHtml(n)+'" onclick="toggleVis(this.dataset.name)" title="点击显示/隐藏">'+
                '<div class="dot" style="background:'+color+'"></div>'+escapeHtml(n)+
                '<span class="val">'+val+'</span>'+
                '<span class="rm" onclick="event.stopPropagation();rmv(this.parentElement.dataset.name)">x</span></div>';
        }).join('');
    }
    function rmv(name){vscode.postMessage({type:'remove',name:name});}

    const vscode=acquireVsCodeApi();
    window.addEventListener('message',function(e){
        const msg=e.data;
        if(msg.type==='init'){
            varNames=msg.names;
            if(msg.clear){values={};timeSeries={};lastVals={};latestT=-Infinity;}
            for(const key of Object.keys(values)){if(!varNames.includes(key)){delete values[key];}}
            for(const key of Object.keys(timeSeries)){if(!varNames.includes(key)){delete timeSeries[key];}}
            if(typeof msg.paused==='boolean'){paused=msg.paused;document.getElementById('pauseBtn').className=paused?'ac':'';}
            winMs=parseInt(document.getElementById('win').value)||2000;
            if(typeof msg.refreshMs==='number'){
                const sel=document.getElementById('ref');
                const sv=String(msg.refreshMs);
                if(![...sel.options].some(function(o){return o.value===sv;})){
                    const o=document.createElement('option');o.value=sv;o.text=msg.refreshMs+'ms';sel.appendChild(o);
                }
                sel.value=sv;
            }
            updateChips();requestDraw();
        }
        if(msg.type==='data'){
            if(!paused){
                const d=msg.data||{};
                for(const name in d){
                    const e=d[name];
                    let v=values[name]||[],ts=timeSeries[name]||[];
                    if(e.start===0){
                        v=e.values;ts=e.times;
                    }else if(e.start>v.length){
                        v=e.values;ts=e.times;
                    }else{
                        const drop=v.length-e.start;
                        if(drop>0){v=v.slice(drop);ts=ts.slice(drop);}
                        v=v.concat(e.values);
                        ts=ts.concat(e.times);
                    }
                    values[name]=v;timeSeries[name]=ts;
                    if(e.values.length){lastVals[name]=e.values[e.values.length-1];}
                    ppsAccum+=e.values.length;
                }
                lastDataTime=new Date().toLocaleTimeString();
                updateChips();
                requestDraw();
            }
        }
        if(msg.type==='paused'){paused=msg.paused;document.getElementById('pauseBtn').className=paused?'ac':'';if(!paused)requestDraw();}
    });

    // PPS 统计：每秒包数 = 每通道每秒新增点数 / 通道数（每包对每个通道贡献 1 个点）
    setInterval(function(){
        pps=ppsAccum?Math.round(ppsAccum/(varNames.length||1)):0;
        ppsAccum=0;
        if(!paused)requestDraw();
    },1000);

    document.getElementById('win').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=100){winMs=v;viewLeft=-1;requestDraw();}
    });

    document.getElementById('ref').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=16){vscode.postMessage({type:'setRefresh',ms:v});}
    });

    requestDraw();
    updateChips();
    vscode.postMessage({type:'ready'});
    </script></body></html>`;
}

function createOrShowWaveform(): void {
    waveformMaxPoints = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.waveformMaxPoints', 5000);
    waveformRefreshMs = Math.max(16, Math.min(1000, vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.waveformRefreshMs', 100)));
    if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
    if (waveformPanel) { waveformPanel.reveal(); return; }
    // 全新面板：WebView 状态为空，重置推送计数以便首帧发送全量数据
    waveformSentCount.clear();

    waveformPanel = vscode.window.createWebviewPanel('rttWaveform', 'RTT 波形', vscode.ViewColumn.Two, { enableScripts: true, retainContextWhenHidden: true });
    waveformPanel.webview.html = getWaveformHTML();
    waveformPanel.webview.onDidReceiveMessage(msg => {
        if (msg.type === 'ready') {
            // WebView 已就绪，补发 init（HTML 加载完成前发送的 init 可能丢失）。
            // 同时重置推送计数：加载期间发送的数据消息会被丢弃，但计数已推进，
            // 必须清零才能让下一次推送把缓冲区的全量数据补发给前端。
            waveformSentCount.clear();
            waveformPanel?.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, clear: true, refreshMs: waveformRefreshMs });
        }
        if (msg.type === 'togglePause') {
            waveformPaused = !waveformPaused;
            if (!waveformPaused) {
                // 恢复时强制全量刷新：暂停期间扩展端缓冲区可能已截断，增量计数与前端错位
                waveformSentCount.clear();
            }
            waveformPanel?.webview.postMessage({ type: 'paused', paused: waveformPaused });
            outputChannel.appendLine(`[WAVEFORM] ${waveformPaused ? '暂停' : '继续'}`);
        }
        if (msg.type === 'setRefresh' && typeof msg.ms === 'number') {
            waveformRefreshMs = Math.max(16, Math.min(1000, Math.round(msg.ms)));
            if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
            if (waveformPanel && !waveformPaused) {
                waveformTimer = setInterval(() => {
                    if (!waveformPanel || waveformPaused) { return; }
                    pushWaveformToWebView();
                }, waveformRefreshMs);
            }
            outputChannel.appendLine(`[WAVEFORM] 刷新间隔 ${waveformRefreshMs}ms`);
        }
        if (msg.type === 'clear') {
            // WebView "清除数据"：清空扩展端缓冲并让前端重置
            waveformData.clear();
            waveformTimes.clear();
            waveformSentCount.clear();
            waveformPanel?.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, clear: true, refreshMs: waveformRefreshMs });
        }
        if (msg.type === 'remove' && msg.name) {
            waveformVars.delete(msg.name);
            waveformData.delete(msg.name);
            waveformTimes.delete(msg.name);
            waveformSentCount.delete(msg.name);
            saveWaveformVars();
            exportRTTConfig();
            waveformPanel?.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, refreshMs: waveformRefreshMs });
        }
    });
    
    waveformPanel.onDidDispose(() => { 
        waveformPanel = undefined; 
        if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; } 
    });
    
    waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars], paused: waveformPaused, refreshMs: waveformRefreshMs });
    waveformTimer = setInterval(() => {
        if (!waveformPanel || waveformPaused) {
            return;
        }
        pushWaveformToWebView();
    }, waveformRefreshMs);
}

function stopMonitoring() {
    // 【稳定性优化】完全清理所有的事件句柄和定时器，防内存泄漏
    if (client) {
        client.removeAllListeners();
        client.destroy();
        client = undefined;
    }
    if (rttSocket) {
        rttSocket.removeAllListeners();
        rttSocket.destroy();
        rttSocket = undefined;
    }
    if (rttSetupSocket) {
        rttSetupSocket.removeAllListeners();
        rttSetupSocket.destroy();
        rttSetupSocket = undefined;
    }
    if (watchInterval) {
        clearInterval(watchInterval);
        watchInterval = undefined;
    }
    if (waveformTimer) {
        clearInterval(waveformTimer);
        waveformTimer = undefined;
    }
    if (refreshTimer) {
        clearTimeout(refreshTimer);
        refreshTimer = undefined;
    }
    rttEnabled = false;
    // 清空波形缓存，防止下次启动时混入旧数据
    waveformData.clear();
    waveformTimes.clear();
    waveformSentCount.clear();
    wordCache.clear();
    outputChannel.appendLine('[MONITOR] 监控已停止，资源已释放');
}

function decodeValue(value: bigint, type: string, size: number): string {
    if (type.includes('float') && size === 4) {
        const buf = Buffer.alloc(4);
        buf.writeUInt32LE(Number(value & 0xFFFFFFFFn));
        let f = buf.readFloatLE();
        if (f === 0) { return '0'; }
        return parseFloat(f.toPrecision(6)).toString();
    }
    if (type.includes('double') && size === 8) {
        const buf = Buffer.alloc(8);
        buf.writeBigUInt64LE(value & 0xFFFFFFFFFFFFFFFFn);
        let d = buf.readDoubleLE();
        if (d === 0) { return '0'; }
        return parseFloat(d.toPrecision(9)).toString();
    }
    // bool / _Bool → true/false
    if (type === 'bool' || type === '_Bool' || type.includes('bool')) {
        return value === 0n ? 'false' : 'true';
    }
    // char（非 unsigned char / uint8_t）→ 数值 + 可打印字符
    if (size === 1 && /\bchar\b/.test(type) && !type.includes('unsigned')) {
        const v = Number(value & 0xFFn);
        const sv = v >= 0x80 ? v - 0x100 : v;
        if (sv >= 0x20 && sv <= 0x7e) { return `${sv} '${String.fromCharCode(sv)}'`; }
        return String(sv);
    }
    const isUnsigned = type.includes('unsigned') || type.includes('uint');
    if (isUnsigned) {
        return value.toString();
    }
    // 有符号扩展
    if (size === 1) {
        const v = Number(value & 0xFFn);
        return String(v >= 0x80 ? v - 0x100 : v);
    } else if (size === 2) {
        const v = Number(value & 0xFFFFn);
        return String(v >= 0x8000 ? v - 0x10000 : v);
    } else if (size === 4) {
        const v = Number(value & 0xFFFFFFFFn);
        return String(v >= 0x80000000 ? v - 0x100000000 : v);
    } else if (size === 8) {
        const v = value & 0xFFFFFFFFFFFFFFFFn;
        return (v & 0x8000000000000000n) ? String(v - 0x10000000000000000n) : String(v);
    }
    return value.toString();
}

function encodeValue(input: string, type: string, size: number): string | null {
    try {
        if (type.includes('float') && size === 4) {
            const buf = Buffer.alloc(4);
            buf.writeFloatLE(parseFloat(input));
            return '0x' + buf.readUInt32LE().toString(16);
        }
        if (type.includes('double') && size === 8) {
            const buf = Buffer.alloc(8);
            buf.writeDoubleLE(parseFloat(input));
            return '0x' + buf.readBigUInt64LE().toString(16);
        }
        const trimmed = input.trim();
        const raw = trimmed.toLowerCase().startsWith('0x')
            ? BigInt(trimmed)
            : BigInt(Math.trunc(parseFloat(trimmed)));
        if (size === 1) { return '0x' + (raw & 0xFFn).toString(16); }
        if (size === 2) { return '0x' + (raw & 0xFFFFn).toString(16); }
        if (size === 4) { return '0x' + (raw & 0xFFFFFFFFn).toString(16); }
        if (size === 8) { return '0x' + (raw & 0xFFFFFFFFFFFFFFFFn).toString(16); }
        return null;
    } catch {
        return null;
    }
}

export function deactivate() {
    stopMonitoring(); 
}