import * as vscode from 'vscode';
import * as net from 'net';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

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
                    element.info.children = resolveChildren(element.info, currentElfPath);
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

        // 值放入 label 而非 description，确保 VS Code 每次都重绘
        const label = info.isExpandable ? info.name : `${info.name}: ${displayVal}`;
        super(label, info.isExpandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        this.id = info.expr;
        this.info = info;

        const addrSuffix = info.address ? ` @${info.address}` : '';
        this.description = info.isExpandable ? `{...}${addrSuffix}  (${info.type})` : `${addrSuffix}  (${info.type})`;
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
let rttTick = 0;          // RTT 刷新计数器
let cycleAddrMap = new Map<number, VariableInfo[]>();
let queryIndex = 0;
const MAX_QUERIES_PER_CYCLE = 30;

// ============================================================
// RTT 状态变量
// ============================================================
let rttEnabled = false;
let rttSocket: net.Socket | undefined;  // RTT TCP 数据流 socket

// ============================================================
// RTT 波形数据
// ============================================================
let waveformMaxPoints = 5000;                       // 可配置，每变量最多缓存点数
const waveformData = new Map<string, number[]>();   // name → 值历史
const waveformTimes = new Map<string, number[]>();  // name → 时间戳历史
const waveformVars = new Set<string>();             // 用户选择绘制的变量
let waveformPaused = false;                         // 暂停波形刷新
let waveformPanel: vscode.WebviewPanel | undefined;
let waveformTimer: NodeJS.Timeout | undefined;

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

    loadAndResolveVariables();
    loadWaveformVars();   // 恢复上次的波形变量选择
    exportRTTConfig();    // 生成 rtt-watch.h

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
        loadAndResolveVariables();
        startMonitoring(vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002), 3);
    }));

    // 手动启动 RTT（波形通道）
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startRTT', async () => {
        outputChannel.appendLine('[RTT] 手动启动 RTT 通道...');
        await startRTTMode();
    }));

    // RTT 波形窗口
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.showWaveform', () => {
        createOrShowWaveform();
    }));

    // 树视图右键 → 添加叶子变量到波形
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.addToWaveform', (node: WatchItem) => {
        if (!node.info.isExpandable) {
            waveformVars.add(node.info.expr);
            saveWaveformVars();
            outputChannel.appendLine(`[WAVEFORM] 添加: ${node.info.expr} (共${waveformVars.size}个)`);
            exportRTTConfig();  // 立即更新 rtt-watch.h
            if (waveformPanel) {
                waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars] });
            } else {
                createOrShowWaveform();
            }
        }
    }));

    // 从波形中移除变量
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.removeFromWaveform', () => {
        // 通过 WebView 的 remove 消息处理，这里不需要额外操作
    }));

    // 离线模式：无调试会话时加载变量列表（会议演示、离线配置场景）
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.loadOffline', async () => {
        updateElfPath();
        if (!currentElfPath) {
            vscode.window.showErrorMessage('未找到 ELF 文件，请检查配置路径。');
            return;
        }
        outputChannel.appendLine('[OFFLINE] 加载变量列表（离线模式）...');
        loadAndResolveVariables();
        // 将所有值标记为离线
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
                let cmd = node.info.size === 1 ? 'mwb' : (node.info.size === 2 ? 'mwh' : 'mww');
                client.write(`${cmd} ${node.info.address} ${hexPayload}\n`);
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
        const info = getVariableInfoFromGDB(currentElfPath, varName, varName);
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
            // 如果是目录，自动扫描里面的 .elf 或 .out 文件
            const files = fs.readdirSync(configPath);
            const elfFiles = files.filter(f => f.endsWith('.elf') || f.endsWith('.out'));
            
            if (elfFiles.length > 0) {
                // 如果有多个，优先选择最新修改的文件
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
            // 如果直接是文件，保持原样
            currentElfPath = configPath;
        }
    } catch (e) {
        outputChannel.appendLine(`[ERROR] 解析 ELF 路径失败: ${e}`);
        currentElfPath = "";
    }
}

// ============================================================
// 持久化 — .openocd-live-watch/ 配置文件夹
// ============================================================

function watchDataDir(): string | null {
    const ws = vscode.workspace.workspaceFolders?.[0];
    if (!ws) { return null; }
    return path.join(ws.uri.fsPath, '.openocd-live-watch');
}

function watchDataFile(): string | null {
    const dir = watchDataDir();
    return dir ? path.join(dir, 'watch.json') : null;
}

/** 导出 RTT 全部文件到 .openocd-live-watch/ */
function exportRTTConfig() {
    const dir = watchDataDir();
    if (!dir) { return; }
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    // 收集波形选中的叶子变量（若未选任何变量则导出空表）
    const items: {name: string, addr: string, size: number, type: string}[] = [];
    if (waveformVars.size > 0) {
        const collect = (list: VariableInfo[]) => {
            for (const v of list) {
                if (v.isExpandable && !v.children && currentElfPath) {
                    v.children = resolveChildren(v, currentElfPath);  // 懒加载 → 立即解析
                }
                if (!v.isExpandable && v.address && v.size > 0 && waveformVars.has(v.expr)) {
                    items.push({ name: v.expr, addr: v.address, size: v.size, type: v.type });
                }
                if (v.children) { collect(v.children); }
            }
        };
        collect(watchList);
    }

    // 写 rtt-watch.h — 变量地址表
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
    rttWatchHLines.push('', '#endif', '');
    fs.writeFileSync(path.join(dir, 'rtt-watch.h'), rttWatchHLines.join('\n'), 'utf-8');

    // 写 rtt_watch_service.c — 单文件自包含，固件直接 #include
    fs.writeFileSync(path.join(dir, 'rtt_watch_service.c'), [
        '// 由 OpenOCD Live Watch 自动生成，固件中直接 #include 本文件',
        '#include "SEGGER_RTT.h"',
        '#include "rtt-watch.h"',
        '#include <string.h>',
        '#include <stdio.h>',
        '',
        'static uint8_t _rtt_buf[2048];  // 高速推送需要大缓冲',
        '',
        'void RTT_Watch_Init(void) {',
        '    // 高速推送需在 SEGGER_RTT_Conf.h 中设 BUFFER_SIZE_UP 4096 以上',
        '    SEGGER_RTT_ConfigUpBuffer(0, "LiveWatch", NULL, 0, SEGGER_RTT_MODE_NO_BLOCK_SKIP);',
        '    // 握手信号 — 插件看到此消息即可确认 RTT 管道全通',
        '    SEGGER_RTT_Write(0, "LW:__RTT_OK__=1\\n", 16);',
        '}',
        '',
        '// MCU 时间戳函数 — 按需修改为你的系统 tick 函数',
        '#ifndef RTT_GET_TICK',
        '#define RTT_GET_TICK() HAL_GetTick()  // 或 xTaskGetTickCount()*portTICK_PERIOD_MS',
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
        '                "LW:%s=%.6f\\n", item->name, (double)f);',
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

    // 写 JSON 配置（供参考）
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
        exportRTTConfig();  // 同步导出 RTT 配置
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
                saveWatchData();  // 回写清理后的数据
            }
            return cleaned;
        }
    } catch (e) {
        outputChannel.appendLine(`[LOAD] 读取失败: ${e}`);
    }
    return [];
}

function loadAndResolveVariables() {
    const savedVars = loadWatchData();

    watchList.length = 0;
    for (const varName of savedVars) {
        const info = getVariableInfoFromGDB(currentElfPath, varName, varName);
        if (info) {
            watchList.push(info);
        } else {
            watchList.push({ id: varName, expr: varName, name: varName, address: "", type: "unknown", rawPtype: "", value: "Not Found", size: 4, isExpandable: false });
        }
    }
    if (liveWatchProvider) {
        liveWatchProvider.refresh();
    }
}

function getVariableInfoFromGDB(elfPath: string, expr: string, displayName: string): VariableInfo | null {
    // 顶层单变量解析保持不变，绝对稳定
    if (expr.includes('[') || expr.includes(']')) {
        outputChannel.appendLine(`[REJECT] 非法表达式: ${expr}`);
        return null;
    }

    outputChannel.appendLine(`[GDB 单次查询] 查询: ${expr}`);
    try {
        const ptypeCmd = `arm-none-eabi-gdb -batch -ex "ptype ${expr}" "${elfPath}"`;
        const ptypeOutput = cp.execSync(ptypeCmd, { encoding: 'utf-8', timeout: 10000 });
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

        // 增强检测：处理 typedef struct（ptype 可能只返回类型名，没有 struct {...}）
        if (!isExpandable && !typeSignature.includes('*') && !typeSignature.includes('char')) {
            const primitiveTypePattern = /^(int|char|float|double|short|long|void|signed|unsigned|bool|_Bool|size_t|uint\d+_t|int\d+_t|enum\b)/;
            if (!primitiveTypePattern.test(type.trim())) {
                isExpandable = true;
            }
        }

        if (typeSignature.includes('*') && !type.match(/\[\d+\]/) && !typeSignature.includes('char')) {
            addrCmd = `print/x (void*)(${expr})`;   
            sizeCmd = `print sizeof(*(${expr}))`;
            let derefType = '';
            try {
                const derefCmd = `arm-none-eabi-gdb -batch -ex "ptype *(${expr})" "${elfPath}"`;
                const derefOutput = cp.execSync(derefCmd, { encoding: 'utf-8', timeout: 10000 });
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
        const infoOutput = cp.execSync(infoCmd, { encoding: 'utf-8', timeout: 10000 });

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
        vscode.window.showErrorMessage(`GDB 命令执行失败: ${e}`);
    }
    return null;
}

function getMultipleVariableInfoFromGDB(elfPath: string, queries: {expr: string, name: string}[]): VariableInfo[] {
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
        out = cp.execSync(`arm-none-eabi-gdb -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 15000 });
    } catch (e) {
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
        if (blockStart === -1) {
            continue;
        }
        blockStart += marker.length;

        let blockEnd = out.indexOf(nextMarker, blockStart);
        if (blockEnd === -1) {
            blockEnd = out.length;
        }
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

        // 增强检测：处理 typedef struct（ptype 可能只返回类型名，没有 struct {...}）
        if (!isExpandable && !typeSignature.includes('*') && !typeSignature.includes('char')) {
            const primitiveTypePattern = /^(int|char|float|double|short|long|void|signed|unsigned|bool|_Bool|size_t|uint\d+_t|int\d+_t|enum\b)/;
            if (!primitiveTypePattern.test(type.trim())) {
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
            derefOut = cp.execSync(`arm-none-eabi-gdb -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 10000 });
        } catch(e) {}
        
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
        if (!name) {
            continue;
        }
        if (parts.length > 1) {
            currentVal = parseInt(parts[1].trim(), 10);
        }
        map[currentVal] = name;
        currentVal++;
    }
    return map;
}

function resolveChildren(parent: VariableInfo, elfPath: string): VariableInfo[] {
    const children: VariableInfo[] = [];
    outputChannel.appendLine(`[RESOLVE] 准备解析: ${parent.expr} (type=${parent.type})`);

    const queries: {expr: string, name: string}[] = [];
    const arrMatch = parent.type.match(/\[(\d+)\]/);
    const isTopLevelArray = arrMatch && (!parent.type.includes('{') || parent.type.trim().endsWith(']'));
    
    // 步骤 1：收集所有子成员的查询需求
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
                // 回退 1：rawPtype 无结构体 body 时，尝试使用 parent.type
                ptypeRaw = parent.type;
                start = ptypeRaw.indexOf('{');
                end = ptypeRaw.lastIndexOf('}');
            }
            if (start === -1 || end === -1) {
                // 回退 2：重新查询 GDB
                try {
                    const derefExpr = `*(${parent.expr})`;
                    const ptypeCmd = `arm-none-eabi-gdb -batch -ex "ptype ${derefExpr}" "${elfPath}"`;
                    const ptypeOutput = cp.execSync(ptypeCmd, { encoding: 'utf-8', timeout: 10000 });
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
                    if (char === '{') {
                        braceCount++;
                    }
                    if (char === '}') {
                        braceCount--;
                    }
                    currentField += char;
                    if (char === ';' && braceCount === 0) {
                        let cleanField = currentField.replace(/;/g, '').split(':')[0].trim();
                        // 提取末尾的字段名（排除函数指针等复杂类型）
                        const cKeywords = new Set(['int','char','float','double','void','short','long','unsigned','signed','struct','union','const','volatile','static','extern','typedef','bool','_Bool','size_t','uint8_t','uint16_t','uint32_t','uint64_t','int8_t','int16_t','int32_t','int64_t']);
                        const match = cleanField.match(/([a-zA-Z0-9_]+)(?:\s*\[[0-9]+\])*$/);
                        if (match && !cKeywords.has(match[1]) && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(match[1])) {
                            queries.push({ expr: `${parent.expr}${op}${match[1]}`, name: match[1] });
                        }
                        currentField = '';
                    }
                }
            } else {
                // 所有回退均无法解析结构体 body，标记为不可展开
                parent.isExpandable = false;
            }
        }
    }

    if (queries.length === 0) {
        return children;
    }

    // 步骤 2：执行批量渲染
    outputChannel.appendLine(`[BATCH RESOLVE] 正在批量获取 ${queries.length} 个子成员信息...`);
    const batchedInfos = getMultipleVariableInfoFromGDB(elfPath, queries);

    // 步骤 3：保存结果（已放宽指针过滤，允许所有指针显示及展开）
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
            // 只在节点真正展开时才查询子成员，收回后停止查询
            if (item.children && expandedNodes.has(item.expr)) {
                result.push(...getAllResolvedLeafs(item.children));
            }
        } else {
            result.push(item);
        }
    }
    return result;
}

function extractBytes(hex32: string, varAddr: number, wordAddr: number, size: number): string {
    const val = parseInt(hex32, 16);
    const offset = varAddr - wordAddr;
    const shifted = (val >> (offset * 8));
    const mask = size === 4 ? 0xFFFFFFFF : (1 << (size * 8)) - 1;
    return ((shifted & mask) >>> 0).toString(16);
}

function startMonitoring(port: number, retryCount = 0, pollMs?: number) {
    stopMonitoring();
    startTelnetMode(port, retryCount, pollMs);
}

/** Telnet 模式：mdw 轮询 */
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
            const addrMap = new Map<number, VariableInfo[]>();
            const cmds = new Map<number, string>();
            for (const item of leafs) {
                const a = parseInt(item.address, 16);
                let arr = addrMap.get(a);
                if (!arr) { addrMap.set(a, arr = []); }
                arr.push(item);
                if (!isNaN(a) && a > 0x100) {
                    const aligned = a & ~3;
                    if (!cmds.has(aligned)) {
                        cmds.set(aligned, `mdw 0x${aligned.toString(16)}\n`);
                    }
                }
            }
            cycleAddrMap = addrMap;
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
        let uiNeedsUpdate = false;
        const addrMap = cycleAddrMap;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) { continue; }
            const match = line.match(/(0x[0-9a-fA-F]+):?\s+((?:[0-9a-fA-F]+\s+)*[0-9a-fA-F]+)/i);
            if (!match) { continue; }
            const baseAddr = parseInt(match[1], 16);
            if (isNaN(baseAddr)) { continue; }
            const words = match[2].trim().split(/\s+/);
            for (let wi = 0; wi < words.length; wi++) {
                const wordAddr = baseAddr + wi * 4;
                const rawHexVal = words[wi];
                for (let offset = 0; offset < 4; offset += 1) {
                    const a = wordAddr + offset;
                    const items = addrMap.get(a);
                    if (!items) { continue; }
                    for (const item of items) {
                        const extractedHex = extractBytes(rawHexVal, a, wordAddr, item.size);
                        const parsedVal = decodeValue(extractedHex, item.type, item.size);
                        if (item.value !== parsedVal) {
                            outputChannel.appendLine(`[TELNET] ${item.expr}: ${item.value} -> ${parsedVal}`);
                            item.value = parsedVal;
                            uiNeedsUpdate = true;
                        }
                    }
                }
            }
        }
        if (uiNeedsUpdate && !refreshTimer) {
            refreshTimer = setTimeout(() => { liveWatchProvider.refresh(); refreshTimer = undefined; }, 50);
        }
    });
}

/** RTT 模式：仅通过 RTT TCP 流更新数据，不做 mdw 轮询 */
async function startRTTMode() {
    // 清理旧 RTT 连接 + 清空波形缓存
    if (rttSocket) { rttSocket.destroy(); rttSocket = undefined; }
    waveformData.clear();
    waveformTimes.clear();
    outputChannel.appendLine('[RTT] 波形缓存已清空');
    const rttCfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    const rttAddr = getRTTSymbolAddress();
    if (!rttAddr) {
        vscode.window.showErrorMessage('RTT 模式需要固件链接 SEGGER_RTT');
        return;
    }

    // 用专用 Telnet 连接发送 RTT 初始化命令
    const rttSetup = new net.Socket();
    const setupPort = rttCfg.get<number>('port', 50002);
    rttSetup.connect(setupPort, '127.0.0.1', () => {
        rttSetup.write(`rtt setup 0x${rttAddr.toString(16)} 0x1000 "SEGGER RTT"\n`);
        rttSetup.write(`rtt start\n`);
        const rttPollMs = rttCfg.get<number>('rtt.pollInterval', 1);
        rttSetup.write(`rtt polling_interval ${rttPollMs}\n`);
        const rttServerPort = rttCfg.get<number>('rtt.serverPort', 50003);
        rttSetup.write(`rtt server start ${rttServerPort} 0\n`);
        outputChannel.appendLine(`[RTT] 初始化: setup @0x${rttAddr.toString(16)}, poll=${rttPollMs}ms, server=:${rttServerPort}`);
        // 等 500ms 让 OpenOCD 启动 RTT server
        setTimeout(() => {
            rttSetup.destroy();
            tryConnectRTTServer(rttServerPort);
        }, 500);
    });
    rttSetup.on('error', (err) => {
        outputChannel.appendLine(`[RTT] Telnet 初始化失败: ${err}`);
    });
}

// ============================================================
// RTT 支持函数
// ============================================================

/** 从 ELF 中查找 _SEGGER_RTT 控制块地址 */
function getRTTSymbolAddress(): number {
    if (!currentElfPath) { return 0; }
    try {
        const cmd = `arm-none-eabi-gdb -batch -ex "print/x (void*)&_SEGGER_RTT" "${currentElfPath}"`;
        const output = cp.execSync(cmd, { encoding: 'utf-8', timeout: 5000 });
        const match = output.match(/(0x[0-9a-fA-F]+)/);
        if (match) {
            const addr = parseInt(match[1], 16);
            outputChannel.appendLine(`[RTT] 从 ELF 找到 _SEGGER_RTT @ 0x${addr.toString(16)}`);
            return addr;
        }
    } catch {
        // 固件未链接 SEGGER_RTT
    }
    return 0;
}

/** 尝试连接 RTT TCP server，失败则回退到 Telnet 内联 RTT 数据 */
function tryConnectRTTServer(port: number): void {
    if (rttSocket) { rttSocket.destroy(); rttSocket = undefined; }
    rttSocket = new net.Socket();
    let rttBuf = '';

    let firstRTTData = true;
    let rttTotalBytes = 0;
    const setupRTTDataHandler = (socket: net.Socket) => {
        socket.on('data', (data: Buffer) => {
            rttTotalBytes += data.length;
            if (firstRTTData) {
                outputChannel.appendLine(`[RTT] 收到首批数据 (${data.length} 字节, hex=${data.toString('hex').substring(0, 64)})`);
                firstRTTData = false;
            }
            rttBuf += data.toString('utf-8');
            const lines = rttBuf.split('\n');
            rttBuf = lines.pop() || '';
            let mcuTs = Date.now();
            let matchCount = 0;
            for (const line of lines) {
                if (line.startsWith('TS:')) {
                    const ts = parseInt(line.substring(3).trim(), 10);
                    if (!isNaN(ts)) { mcuTs = ts; }
                    continue;
                }
                if (line.startsWith('LW:')) {
                    const eqIdx = line.indexOf('=', 3);
                    if (eqIdx === -1) { continue; }
                    const name = line.substring(3, eqIdx).trim();
                    const value = line.substring(eqIdx + 1).trim();
                    if (name && value && waveformVars.has(name)) {
                        const val = parseFloat(value);
                        if (!isNaN(val)) {
                            pushToWaveform(name, val, mcuTs);
                            matchCount++;
                        }
                    }
                }
            }
            if (matchCount > 0) {
                outputChannel.appendLine(`[RTT] 波形数据点: ${matchCount}`);
            }
        });
    };

    rttSocket.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'ECONNREFUSED') {
            outputChannel.appendLine(`[RTT] TCP server 不可用 (${err.message})，回退到 Telnet 内联模式`);
            // 清理失败的 socket，标记 RTT 为非 TCP 模式
            rttSocket?.destroy();
            rttSocket = undefined;
            rttEnabled = true;  // RTT 已通过 Telnet rtt setup/start 启用，数据会出现在 Telnet console 中
            outputChannel.appendLine('[RTT] 内联模式就绪：固件写入 RTT 的数据将由 Telnet console 输出');
        } else {
            outputChannel.appendLine(`[RTT] Socket 错误: ${err}`);
            rttEnabled = false;
        }
    });

    rttSocket.on('connect', () => {
        rttEnabled = true;
        outputChannel.appendLine(`[RTT] TCP 通道已连接 (127.0.0.1:${port})`);
        setupRTTDataHandler(rttSocket!);
        // RTT 就绪 → 重建波形面板（确保 WebView 状态刷新）
        if (waveformVars.size > 0) {
            if (waveformPanel) { waveformPanel.dispose(); waveformPanel = undefined; }
            createOrShowWaveform();
        }
        // 3 秒后仍未收到数据 → 提示固件可能未推送
        setTimeout(() => {
            if (firstRTTData && rttEnabled) {
                outputChannel.appendLine('[RTT] 3秒内未收到任何数据！请检查：');
                outputChannel.appendLine('[RTT]   1. 固件是否已重新编译（make clean && make）');
                outputChannel.appendLine('[RTT]   2. rtt_watch_service.c 中 RTT_Watch_Update() 是否在周期性调用');
                outputChannel.appendLine('[RTT]   3. SEGGER_RTT_Write() 返回值是否 > 0');
            }
        }, 3000);
    });

    rttSocket.connect(port, '127.0.0.1');
}

/** 根据变量名更新 RTT 推送的值，返回是否找到匹配 */
function updateRTTValue(name: string, value: string): boolean {
    const findByExpr = (list: VariableInfo[]): VariableInfo | undefined => {
        for (const v of list) {
            if (v.expr === name || v.name === name) { return v; }
            if (v.children) {
                const found = findByExpr(v.children);
                if (found) { return found; }
            }
        }
        return undefined;
    };
    const item = findByExpr(watchList);
    if (item && item.value !== value) {
        outputChannel.appendLine(`[RTT UPDATE] ${name}: ${item.value} -> ${value}`);
        item.value = value;
        // 复用 Telnet 的 refreshTimer 防抖机制
        if (!refreshTimer) {
            refreshTimer = setTimeout(() => {
                liveWatchProvider.refresh();
                refreshTimer = undefined;
            }, 50);
        }
        // 同时写入波形缓冲区
        pushToWaveform(name, parseFloat(value));
        return true;
    }
    // 即使 watchList 中没有，也可能是纯波形变量
    if (!isNaN(parseFloat(value))) {
        pushToWaveform(name, parseFloat(value));
    }
    return false;
}

// ============================================================
// RTT 波形面板
// ============================================================

function pushToWaveform(name: string, val: number, ts?: number): void {
    let buf = waveformData.get(name);
    let tbuf = waveformTimes.get(name);
    if (!buf) { buf = []; waveformData.set(name, buf); tbuf = []; waveformTimes.set(name, tbuf); }
    buf.push(val);
    tbuf!.push(ts ?? Date.now());
    if (buf.length > waveformMaxPoints) { buf.shift(); tbuf!.shift(); }
}

/** 推送波形数据到 WebView（含真实时间戳），暂停时跳过 */
function pushWaveformToWebView(): void {
    if (!waveformPanel || waveformVars.size === 0 || waveformPaused) { return; }
    const values: Record<string, number[]> = {};
    const timeSeries: Record<string, number[]> = {};
    for (const name of waveformVars) {
        const d = waveformData.get(name);
        const t = waveformTimes.get(name);
        if (!d || !t || d.length === 0) { continue; }
        values[name] = d;
        timeSeries[name] = t;
    }
    if (Object.keys(values).length === 0) { return; }
    waveformPanel.webview.postMessage({ type: 'data', values, timeSeries });
}

function getWaveformHTML(): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        body{margin:0;padding:0;background:#1e1e1e;color:#ccc;font:12px monospace;overflow:hidden;display:flex;flex-direction:column;height:100vh}
        #toolbar{display:flex;gap:6px;padding:4px 8px;background:#2d2d2d;align-items:center;flex-shrink:0;flex-wrap:wrap}
        #toolbar button{background:#3c3c3c;color:#ccc;border:1px solid #555;padding:2px 8px;cursor:pointer;font:11px monospace;border-radius:2px}
        #toolbar button:hover{background:#555}
        #toolbar button.ac{background:#0e639c;border-color:#0e639c}
        #varlist{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
        .chip{display:flex;align-items:center;gap:3px;background:#3c3c3c;padding:2px 8px;border-radius:3px;font-size:11px}
        .chip .dot{width:7px;height:7px;border-radius:50%;flex-shrink:0}
        .chip .rm{cursor:pointer;margin-left:4px;opacity:0.4;font-weight:bold}
        .chip .rm:hover{opacity:1;color:#ff6b6b}
        canvas{flex:1;display:block;cursor:grab}
        canvas:active{cursor:grabbing}
    </style></head><body>
    <div id="toolbar">
        <div id="varlist"></div>
        <span id="hint" style="color:#888;font-size:11px;flex:1">右键变量 → Add to Waveform</span>
        <button id="pauseBtn" onclick="togglePause()" title="暂停/继续">⏯</button>
        <button onclick="zoomReset()" title="复位缩放">↺</button>
        <button onclick="exportCSV()" title="导出 CSV">⬇ CSV</button>
        <span id="info" style="color:#888;font-size:10px"></span>
    </div>
    <canvas id="c"></canvas>
    <script>
    const colors=["#ff6b6b","#4ecdc4","#ffe66d","#a29bfe","#fd79a8","#00cec9","#fab1a0","#81ecec"];
    let varNames=[], times=[], timeSeries={}, values={};
    let viewX=0, viewW=1, viewY=0, viewH=1; // 视口: x起始比例, 宽度比例
    let dragging=false, dragStart=0, dragViewX=0;
    let cursorX=-1, cursorY=-1;  // 鼠标游标位置
    let lastDataTime='';

    function resize(){const c=document.getElementById('c'),dpr=window.devicePixelRatio||1;c.width=window.innerWidth*dpr;c.height=(window.innerHeight-32)*dpr;c.style.width=window.innerWidth+'px';c.style.height=(window.innerHeight-32)+'px';const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);}
    window.onresize=resize;resize();

    function draw(){
        const c=document.getElementById('c'),ctx=c.getContext('2d'),w=c.width,h=c.height;
        ctx.fillStyle='#1e1e1e';ctx.fillRect(0,0,w,h);
        if(varNames.length===0){ctx.fillStyle='#555';ctx.fillText('右键树视图变量 → Add to Waveform',20,h/2);return;}

        // 合并所有变量的时间戳作为全局时间轴（必须放在最前面）
        times=[];const tsSet=new Set();
        for(const name of varNames){const ts=timeSeries[name];if(ts)for(const t of ts)tsSet.add(t);}
        times=[...tsSet].sort((a,b)=>a-b);
        if(times.length<2){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}

        const tStart=Math.max(0,(viewX*times.length|0)), tEnd=Math.min(((viewX+viewW)*times.length)|0+1, times.length);
        if(tEnd-tStart<2)return;
        const tRange=times[tEnd-1]-times[tStart]||1000;

        // 计算可见范围 Y 轴（用时间戳比对而非数组索引）
        const tMin=times[tStart],tMax=times[tEnd-1];
        let vmin=Infinity,vmax=-Infinity;
        for(const name of varNames){const d=values[name],ts=timeSeries[name];if(!d||!ts)continue;
            for(let i=0;i<d.length;i++){if(ts[i]>=tMin&&ts[i]<=tMax){const v=d[i];if(v<vmin)vmin=v;if(v>vmax)vmax=v;}}}
        if(!isFinite(vmin)){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}
        if(vmin===vmax){vmin-=1;vmax+=1;}
        const range=vmax-vmin, ph=h-40, pw=w-60;

        // 网格 + Y 轴标签
        ctx.strokeStyle='#333';ctx.lineWidth=1;ctx.fillStyle='#888';ctx.font='10px monospace';
        for(let i=0;i<=4;i++){const y=10+(ph/4)*i;ctx.beginPath();ctx.moveTo(50,y);ctx.lineTo(w-10,y);ctx.stroke();ctx.fillText((vmax-(range/4)*i).toFixed(1),4,y+4);}
        // X 轴时间标签
        const tStep=tRange/4;
        for(let i=0;i<=4;i++){const ts=times[tStart]+tStep*i;const x=50+(pw*i/4);ctx.fillText(new Date(ts).toLocaleTimeString(),x,10+ph+15);}

        // 画线（时间断点 > 200ms 则断开）
        const GAP_MS=200;
        for(let vi=0;vi<varNames.length;vi++){
            const name=varNames[vi],d=values[name],ts=timeSeries[name];
            if(!d||!ts||d.length<2)continue;
            ctx.strokeStyle=colors[vi%colors.length];ctx.lineWidth=1.5;
            ctx.beginPath();let first=true, lastT=0;
            for(let i=0;i<d.length;i++){
                if(ts[i]<times[tStart]||ts[i]>times[tEnd-1])continue;
                const x=50+pw*((ts[i]-times[tStart])/tRange),y=10+ph*(1-(d[i]-vmin)/range);
                if(first||ts[i]-lastT>GAP_MS){ctx.moveTo(x,y);first=false;}else ctx.lineTo(x,y);
                lastT=ts[i];
            }
            ctx.stroke();
            // 稀疏时画数据点
            if(tEnd-tStart<d.length*0.3){
                ctx.fillStyle=colors[vi%colors.length];
                for(let i=0;i<d.length;i++){
                    if(ts[i]<times[tStart]||ts[i]>times[tEnd-1])continue;
                    const x=50+pw*((ts[i]-times[tStart])/tRange),y=10+ph*(1-(d[i]-vmin)/range);
                    ctx.fillRect(x-1.5,y-1.5,3,3);
                }
            }
        }

        // 游标
        if(cursorX>=50&&cursorX<=w-10&&cursorY>=10&&cursorY<=10+ph&&tEnd>tStart){
            const ct=times[tStart]+(times[tEnd-1]-times[tStart])*((cursorX-50)/pw);
            ctx.strokeStyle='#fff8';ctx.lineWidth=1;ctx.setLineDash([4,4]);
            ctx.beginPath();ctx.moveTo(cursorX,10);ctx.lineTo(cursorX,10+ph);ctx.stroke();
            ctx.setLineDash([]);
            const tstr=new Date(ct).toLocaleTimeString()+'.'+String(ct%1000).padStart(3,'0');
            ctx.fillStyle='#fffc';ctx.fillText(tstr,Math.min(cursorX+4,w-120),14);
            let cy=28;
            for(let vi=0;vi<varNames.length;vi++){
                const name=varNames[vi],d=values[name],ts=timeSeries[name];
                if(!d||!ts)continue;
                let best=0,bestDist=Infinity;
                for(let i=0;i<ts.length;i++){const dist=Math.abs(ts[i]-ct);if(dist<bestDist){bestDist=dist;best=i;}}
                if(bestDist>500)continue;
                const vy=10+ph*(1-(d[best]-vmin)/range);
                ctx.fillStyle=colors[vi%colors.length];
                ctx.fillRect(cursorX-3,vy-3,7,7);
                ctx.fillStyle='#fff';ctx.fillText(name+': '+d[best],Math.min(cursorX+4,w-160),cy);
                cy+=14;
            }
        }

        // 当前值标注
        if(lastDataTime){document.getElementById('info').textContent='最新: '+lastDataTime;}
    }

    // 缩放：鼠标滚轮
    document.getElementById('c').onwheel=e=>{
        e.preventDefault();
        const zf=e.deltaY>0?1.2:1/1.2;
        const mx=e.offsetX/parseInt(document.getElementById('c').style.width||window.innerWidth);
        const cx=viewX+mx*viewW;
        viewW=Math.min(1,Math.max(0.01,viewW*zf));
        viewX=Math.max(0,Math.min(1-viewW,cx-mx*viewW));
        draw();
    };

    // 平移：拖拽
    const canvas=document.getElementById('c');
    canvas.onmousedown=e=>{dragging=true;dragStart=e.offsetX;dragViewX=viewX;};
    canvas.onmouseup=()=>{dragging=false;};
    canvas.onmouseleave=()=>{dragging=false;};
    canvas.onmousemove=e=>{cursorX=e.offsetX;cursorY=e.offsetY;if(dragging){const dx=(e.offsetX-dragStart)/parseInt(canvas.style.width||window.innerWidth);viewX=Math.max(0,Math.min(1-viewW,dragViewX-dx*viewW));}draw();};
    canvas.onmouseout=()=>{cursorX=-1;draw();};

    let paused=false;
    function togglePause(){paused=!paused;vscode.postMessage({type:'togglePause'});document.getElementById('pauseBtn').className=paused?'ac':'';}
    function zoomReset(){viewX=0;viewW=1;draw();}

    // CSV 导出
    function exportCSV(){
        if(!varNames.length)return;
        let allTimes=new Set();for(const name of varNames){const ts=timeSeries[name];if(ts)for(const t of ts)allTimes.add(t);}
        const sorted=[...allTimes].sort((a,b)=>a-b);
        let csv='time,'+varNames.join(',')+'\\n';
        for(const t of sorted){
            let row=new Date(t).toISOString();
            for(const name of varNames){const d=values[name],ts=timeSeries[name];if(!d||!ts){row+=',';continue;}const i=ts.indexOf(t);row+=','+(i>=0?d[i]:'');}
            csv+=row+'\\n';
        }
        const blob=new Blob([csv],{type:'text/csv'}),url=URL.createObjectURL(blob);
        const a=document.createElement('a');a.href=url;a.download='waveform.csv';a.click();URL.revokeObjectURL(url);
    }

    function updateChips(){
        const d=document.getElementById('varlist'),h=document.getElementById('hint');
        h.style.display=varNames.length===0?'inline':'none';
        d.innerHTML=varNames.map((n,i)=>'<div class="chip" data-name="'+n.replace(/"/g,'&quot;')+'"><div class="dot" style="background:'+colors[i%colors.length]+'"></div>'+n.replace(/</g,'&lt;')+'<span class="rm" onclick="rmv(this.parentElement.dataset.name)">x</span></div>').join('');
    }
    function rmv(name){vscode.postMessage({type:'remove',name:name});}
    const vscode=acquireVsCodeApi();
    window.addEventListener('message',e=>{
        const msg=e.data;
        if(msg.type==='init'){varNames=msg.names;updateChips();draw();}
        if(msg.type==='data'){if(!paused){values=msg.values||{};timeSeries=msg.timeSeries||{};lastDataTime=new Date().toLocaleTimeString();draw();}}
        if(msg.type==='paused'){paused=msg.paused;document.getElementById('pauseBtn').className=paused?'ac':'';if(!paused)draw();}
    });
    draw();updateChips();
    </script></body></html>`;
}

function createOrShowWaveform(): void {
    waveformMaxPoints = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.waveformMaxPoints', 5000);
    // 清除旧 timer 防止堆积
    if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
    if (waveformPanel) { waveformPanel.reveal(); return; }
    waveformPanel = vscode.window.createWebviewPanel('rttWaveform', 'RTT 波形', vscode.ViewColumn.Two, { enableScripts: true, retainContextWhenHidden: true });
    waveformPanel.webview.html = getWaveformHTML();
    waveformPanel.webview.onDidReceiveMessage(msg => {
        if (msg.type === 'togglePause') {
            waveformPaused = !waveformPaused;
            waveformPanel?.webview.postMessage({ type: 'paused', paused: waveformPaused });
            outputChannel.appendLine(`[WAVEFORM] ${waveformPaused ? '暂停' : '继续'}`);
        }
        if (msg.type === 'remove' && msg.name) {
            waveformVars.delete(msg.name);
            saveWaveformVars();
            exportRTTConfig();  // 更新 rtt-watch.h
            waveformPanel?.webview.postMessage({ type: 'init', names: [...waveformVars] });
        }
    });
    waveformPanel.onDidDispose(() => { waveformPanel = undefined; if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; } });
    waveformPanel.webview.postMessage({ type: 'init', names: [...waveformVars] });
    // 每 100ms 只推送选中变量的数据
    waveformTimer = setInterval(() => {
        if (!waveformPanel) { if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; } return; }
        pushWaveformToWebView();
    }, 100);
}

function stopMonitoring() {
    if (client) {
        client.destroy();
        client = undefined;
    }
    if (rttSocket) {
        rttSocket.destroy();
        rttSocket = undefined;
    }
    if (watchInterval) {
        clearInterval(watchInterval);
        watchInterval = undefined;
    }
    if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
    rttEnabled = false;
}

function decodeValue(rawHexStr: string, type: string, size: number): string {
    const rawInt = parseInt(rawHexStr, 16);
    if (isNaN(rawInt)) {
        return "Error";
    }
    if (type.includes('float') && size === 4) {
        const buf = Buffer.alloc(4);
        buf.writeUInt32LE(rawInt);
        let f = buf.readFloatLE();
        if (f === 0) { return '0'; }
        return parseFloat(f.toPrecision(6)).toString();
    }
    // 处理有符号类型（short/int8_t/int16_t/int32_t 等）
    let value = rawInt;
    if (!type.includes('unsigned') && !type.includes('uint')) {
        if (size === 1) {
            value = (value << 24) >> 24;
        } else if (size === 2) {
            value = (value << 16) >> 16;
        } else if (size === 4) {
            value = value | 0;
        }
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
        const val = input.toLowerCase().startsWith('0x') ? parseInt(input, 16) : parseInt(input, 10);
        return isNaN(val) ? null : '0x' + val.toString(16);
    } catch {
        return null;
    }
}

export function deactivate() {
    stopMonitoring();
}
