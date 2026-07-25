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
        super(info.name, info.isExpandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        this.id = info.expr;
        this.info = info;

        let displayVal = info.value;
        if (info.enumMap && info.value !== "Waiting..." && info.value !== "Error" && !info.value.includes("Not Found")) {
            const intVal = parseInt(info.value, 10);
            if (info.enumMap[intVal]) {
                displayVal = `${info.value} [${info.enumMap[intVal]}]`;
            }
        }

        this.description = info.isExpandable ? `{...}  (${info.type})` : `${displayVal}  (${info.type})`;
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
let cycleAddrMap = new Map<number, VariableInfo[]>();
let queryIndex = 0;
const MAX_QUERIES_PER_CYCLE = 30;

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel('OpenOCD Live Watch');
    context.subscriptions.push(outputChannel);

    // 强制清理配置中的非法变量（包含 [ ]）
    const config = vscode.workspace.getConfiguration('openocdLiveWatch');
    const savedVars: string[] = config.get<string[]>('variables', []);
    const illegalVars = savedVars.filter(v => v.includes('[') || v.includes(']'));
    if (illegalVars.length > 0) {
        outputChannel.appendLine(`[ACTIVATE] 检测到非法变量名: ${illegalVars.join(', ')}，已自动移除。`);
        const cleaned = savedVars.filter(v => !v.includes('[') && !v.includes(']'));
        config.update('variables', cleaned, vscode.ConfigurationTarget.Workspace);
    }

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
            saveVariablesToConfig();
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
            saveVariablesToConfig();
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

async function saveVariablesToConfig() {
    const config = vscode.workspace.getConfiguration('openocdLiveWatch');
    await config.update('variables', watchList.map((v) => v.id), vscode.ConfigurationTarget.Workspace);
}

function loadAndResolveVariables() {
    const config = vscode.workspace.getConfiguration('openocdLiveWatch');
    const savedVars: string[] = config.get<string[]>('variables', []);
    
    // 再次清理非法变量（保险）
    const cleanedVars = savedVars.filter(v => !v.includes('[') && !v.includes(']'));
    if (cleanedVars.length !== savedVars.length) {
        outputChannel.appendLine(`[LOAD] 清理非法变量: ${savedVars.filter(v => v.includes('[') || v.includes(']')).join(', ')}`);
        config.update('variables', cleanedVars, vscode.ConfigurationTarget.Workspace);
    }

    watchList.length = 0;
    for (const varName of cleanedVars) {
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
    client = new net.Socket();
    let telnetBuffer = "";
    const interval = Math.max(200, pollMs ?? vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('pollInterval', 200));

    client.connect(port, '127.0.0.1', () => {
        outputChannel.appendLine(`[MONITOR] Telnet 连接成功 (127.0.0.1:${port})，轮询间隔 ${interval}ms...`);
        watchInterval = setInterval(() => {
            if (!client || client.destroyed) {
                return;
            }
            currentCycle++;
            // 收集所有叶子变量，建立地址映射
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
            // 轮询：每周期最多查 MAX_QUERIES_PER_CYCLE 个对齐地址
            const entries = [...cmds.entries()];
            const total = entries.length;
            if (total > 0) {
                if (queryIndex >= total) { queryIndex = 0; }
                const end = Math.min(queryIndex + MAX_QUERIES_PER_CYCLE, total);
                let buf = '';
                for (let i = queryIndex; i < end; i++) {
                    buf += entries[i][1];
                }
                client.write(buf);
                queryIndex = end >= total ? 0 : end;
            }
        }, interval);
    });

    client.on('error', (err) => {
        outputChannel.appendLine(`[MONITOR ERROR] ${err}`);
        if (retryCount > 0) {
            setTimeout(() => startMonitoring(port, retryCount - 1), 1000);
        } else if (watchInterval) {
            clearInterval(watchInterval);
        }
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
                            outputChannel.appendLine(`[UPDATE] ${item.expr}: ${item.value} -> ${parsedVal} (addr:${item.address})`);
                            item.value = parsedVal;
                            uiNeedsUpdate = true;
                        }
                    }
                }
            }
        }
        // 防抖：避免 TCP 分包导致连续多次全树刷新
        if (uiNeedsUpdate && !refreshTimer) {
            refreshTimer = setTimeout(() => {
                liveWatchProvider.refresh();
                refreshTimer = undefined;
            }, 50);
        }
    });
}

function stopMonitoring() {
    if (client) { 
        client.destroy(); 
        client = undefined; 
    }
    if (watchInterval) { 
        clearInterval(watchInterval); 
        watchInterval = undefined; 
    }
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
