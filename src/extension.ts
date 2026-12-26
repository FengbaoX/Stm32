import * as vscode from 'vscode';
import * as net from 'net';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as util from 'util';
import { ManagedOpenOcd } from './openocdManager';
import { generateProjectConfiguration } from './configGenerator';
import { ensureBundledOpenOcdRuntime } from './runtimeInstaller';
import {
    applyOpenOcdAdapterSpeed,
    detectProjectMcu,
    formatGdbFallbackWarning,
    isStm32C5DebugConfiguration
} from './configGeneratorCore';
import { findOnPath } from './openocdRuntime';
import { readOpenOcdInfo } from './mcuInfoCore';
import { showMcuInfo } from './mcuInfo';
import { loadMemoryUsage, showMemoryUsage } from './memoryUsage';
import { flashProgressMessage, runOpenOcdCommand, runOpenOcdFlash } from './flashCore';
import { normalizeHexColor, topLevelArrayLength } from './typeUtils';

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

interface VariableResolutionCache {
    elfPath: string;
    stamp: string;
    values: Map<string, VariableInfo | null>;
    pending: Map<string, Promise<VariableInfo | null>>;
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
let managedOpenOcd: ManagedOpenOcd | undefined;
let watchList: VariableInfo[] = [];
let liveWatchProvider: LiveWatchProvider;
let currentElfPath = "";
let variableResolutionCache: VariableResolutionCache | undefined;
const expandedNodes = new Set<string>();
let refreshTimer: NodeJS.Timeout | undefined;
// 常驻变量编辑器（createInputBox）：回车写入后保持打开，可连续修改，Esc 关闭
let valueEditor: vscode.InputBox | undefined;
let valueEditorNode: WatchItem | undefined;
let currentCycle = 0;
// Telnet 模式读取到的 32 位字缓存（支持跨字组装 64 位变量）
let wordCache = new Map<number, number>();
let queryIndex = 0;
const MAX_QUERIES_PER_CYCLE = 30;

// RTT 状态变量
let rttEnabled = false;
// 监控代次：stopMonitoring 时自增，用于让旧会话遗留的重连定时器失效
let monitorGeneration = 0;
let rttSocket: net.Socket | undefined;
let rttSetupSocket: net.Socket | undefined;

// RTT 波形数据
let waveformMaxPoints = 5000;
const waveformData = new Map<string, number[]>();
const waveformTimes = new Map<string, number[]>();
const waveformVars = new Set<string>();
const waveformDisabledVars = new Set<string>();
const waveformChannelColors = new Map<string, string>();
// 已推送到 WebView 的点数计数（增量推送，避免每帧全量序列化）
const waveformSentCount = new Map<string, number>();
let waveformPaused = false;
let waveformPanel: vscode.WebviewPanel | undefined;
let waveformTimer: NodeJS.Timeout | undefined;
let waveformWebviewReady = false;
let waveformFullSyncPending = true;
let rttPushFlagsAddress = 0;
let rttPushFlagWordCount = 1;
let rttVarIndices = new Map<string, number>();
let lastRTTFlagWords: number[] = [];
let waveformRefreshMs = 33;    // 波形 WebView 推送间隔 (ms)，可由 rtt.waveformRefreshMs 配置/工具栏实时调节
let firstRTTData = true;
let lastGdbFallbackWarning = '';

// LWB1 二进制流：magic + seq + timestamp_us + channel_mask + u32 values。
const RTT_BINARY_MAGIC = Buffer.from([0x4c, 0x57, 0x42, 0x31]);
const RTT_BINARY_HEADER_SIZE = 16;
const RTT_BINARY_MAX_CHANNELS = 32;

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel('OpenOCD Live Watch');
    context.subscriptions.push(outputChannel);
    const managedOpenOcdForSession = new ManagedOpenOcd(context, outputChannel);
    managedOpenOcd = managedOpenOcdForSession;
    let debugLaunchStartedAt: number | undefined;
    context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('cortex-debug', {
        resolveDebugConfiguration: async (_folder, debugConfiguration) => {
            if (debugConfiguration.type === 'cortex-debug') {
                debugLaunchStartedAt = Date.now();
                const stopped = await managedOpenOcdForSession.stop();
                if (stopped) {
                    outputChannel.appendLine(
                        '[OPENOCD] Cortex-Debug 启动前已停止插件托管 OpenOCD，释放探针'
                    );
                }

                const adapterSpeed = vscode.workspace
                    .getConfiguration('openocdLiveWatch')
                    .get<number>('adapterSpeed', 0);
                const source = debugConfiguration as unknown as Record<string, unknown>;
                const updated = applyOpenOcdAdapterSpeed(source, adapterSpeed);
                if (updated !== source) {
                    const targetName = isStm32C5DebugConfiguration(source) ? ' STM32C5 ' : 'Cortex-Debug ';
                    outputChannel.appendLine(
                        `[CONFIG]${targetName}连接目标后使用 adapter speed ${Math.round(adapterSpeed)} kHz`
                    );
                    return updated as unknown as vscode.DebugConfiguration;
                }
            }
            return debugConfiguration;
        }
    }));
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('openocdLiveWatch.gdbPath')) {
            lastGdbFallbackWarning = '';
        }
    }));
    context.subscriptions.push({
        dispose: () => {
            void managedOpenOcdForSession.dispose();
        }
    });

    let flashing = false;
    void vscode.commands.executeCommand('setContext', 'openocdLiveWatch.flashing', false);

    const runFirmwareFlash = async (resetAfter: boolean): Promise<void> => {
        if (flashing) {
            vscode.window.showInformationMessage('正在烧录，请等待当前操作完成。');
            return;
        }

        updateElfPath();
        if (!currentElfPath || !fs.existsSync(currentElfPath)) {
            const message = '未找到可烧录的 ELF 文件，请检查 openocdLiveWatch.elfPath。';
            outputChannel.appendLine(`[FLASH ERROR] ${message}`);
            vscode.window.showErrorMessage(message);
            return;
        }
        if (path.extname(currentElfPath).toLowerCase() === '.bin') {
            const message = 'BIN 文件需要烧录地址；当前按钮只支持 ELF、OUT、HEX 等带地址镜像。';
            outputChannel.appendLine(`[FLASH ERROR] ${message}`);
            vscode.window.showErrorMessage(message);
            return;
        }

        const elfPath = currentElfPath;
        const label = resetAfter ? '烧录并复位' : '烧录固件';
        const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
        const port = configuration.get<number>('port', 50002);
        const rttServerPort = configuration.get<number>('rtt.serverPort', 50003);
        const rttWasActive = rttEnabled;
        const resumeMonitoring = Boolean(client || watchInterval || rttEnabled);
        let managedOpenOcdOwned = false;
        let keepManagedOpenOcdForMonitoring = false;

        flashing = true;
        await vscode.commands.executeCommand('setContext', 'openocdLiveWatch.flashing', true);
        if (resumeMonitoring) {
            stopMonitoring();
        }
        outputChannel.appendLine(`[FLASH] ${label}: ${elfPath}`);

        try {
            await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `${label}: ${path.basename(elfPath)}`,
                    cancellable: false
                },
                async progress => {
                    progress.report({ message: '连接 OpenOCD...' });
                    await managedOpenOcdForSession.ensureRunning();
                    // 即便这次是复用已运行端口，只要底层进程由插件创建，烧录后仍可选择释放。
                    managedOpenOcdOwned = managedOpenOcdForSession.hasManagedProcess;
                    if (rttWasActive) {
                        progress.report({ message: '停止 RTT 轮询...' });
                        const cleanupCommands: Array<[string, string]> = [
                            [`rtt server stop ${rttServerPort}`, '停止 RTT 服务'],
                            ['rtt stop', '停止 RTT 轮询']
                        ];
                        for (const [command, operation] of cleanupCommands) {
                            try {
                                await runOpenOcdCommand(port, command, { timeoutMs: 3000, operation });
                            } catch (error) {
                                const message = error instanceof Error ? error.message : String(error);
                                outputChannel.appendLine(`[FLASH WARN] ${operation}失败，继续烧录: ${message}`);
                            }
                        }
                    }
                    progress.report({ message: resetAfter ? '烧录、校验并复位...' : '烧录并校验...' });

                    let consumed = 0;
                    let pending = '';
                    let lastPhase = '';
                    const handleOutput = (fullOutput: string) => {
                        if (fullOutput.length > consumed) {
                            pending += fullOutput.slice(consumed);
                            consumed = fullOutput.length;
                        }
                        const lines = pending.split('\n');
                        pending = lines.pop() || '';
                        for (const rawLine of lines) {
                            const line = rawLine.replace(/^>\s*/, '').trim();
                            if (!line || line === '>' || /^program\s/i.test(line)) {
                                continue;
                            }
                            outputChannel.appendLine(`[FLASH] ${line}`);
                        }
                        const phase = flashProgressMessage(fullOutput);
                        if (phase && phase !== lastPhase) {
                            lastPhase = phase;
                            progress.report({ message: phase });
                        }
                    };

                    const output = await runOpenOcdFlash(port, elfPath, resetAfter, {
                        onOutput: handleOutput,
                        workspaceFolder: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
                        onPathPrepared: (_originalPath, openOcdPath) => {
                            outputChannel.appendLine(`[FLASH] OpenOCD ASCII 路径: ${openOcdPath}`);
                        }
                    });
                    handleOutput(output);
                    const trailing = pending.replace(/^>\s*/, '').trim();
                    if (trailing && trailing !== '>') {
                        outputChannel.appendLine(`[FLASH] ${trailing}`);
                    }
                }
            );

            outputChannel.appendLine(`[FLASH] ${label}成功`);
            vscode.window.showInformationMessage(
                resetAfter
                    ? `烧录并复位成功: ${path.basename(elfPath)}`
                    : `烧录成功: ${path.basename(elfPath)}（目标保持暂停）`
            );
            if (resetAfter && resumeMonitoring) {
                keepManagedOpenOcdForMonitoring = true;
                setTimeout(() => {
                    void vscode.commands.executeCommand('openocd-live-watch.startWatch');
                }, 300);
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[FLASH ERROR] ${message}`);
            outputChannel.show(true);
            vscode.window.showErrorMessage(`${label}失败: ${message}`);
        } finally {
            if (managedOpenOcdOwned && !keepManagedOpenOcdForMonitoring) {
                const stopped = await managedOpenOcdForSession.stop();
                if (stopped) {
                    outputChannel.appendLine('[OPENOCD] 烧录结束，已停止插件托管 OpenOCD 并释放探针');
                }
            }
            flashing = false;
            void vscode.commands.executeCommand('setContext', 'openocdLiveWatch.flashing', false);
        }
    };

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

    loadWaveformVars();

    // 侧边栏可见时再解析变量；避免 VS Code 启动后立刻拉起一批 GDB，
    // 与首次调试启动争抢 CPU/磁盘。调试启动时也会在目标停住后统一解析一次。
    let initialMetadataLoading = false;
    let initialMetadataLoaded = false;
    const loadInitialMetadataIfNeeded = () => {
        if (initialMetadataLoaded || initialMetadataLoading || !currentElfPath) {
            return;
        }
        initialMetadataLoading = true;
        void (async () => {
            await loadAndResolveVariables([...waveformVars]);
            await exportRTTConfig();
            initialMetadataLoaded = true;
        })().catch(error => {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[LOAD WARN] 变量元数据加载失败: ${message}`);
        }).finally(() => {
            initialMetadataLoading = false;
        });
    };
    context.subscriptions.push(treeView.onDidChangeVisibility(event => {
        if (event.visible) {
            loadInitialMetadataIfNeeded();
        }
    }));
    if (treeView.visible) {
        loadInitialMetadataIfNeeded();
    }

    let pendingDebugWatchSession: vscode.DebugSession | undefined;
    let pendingDebugWatchTimer: NodeJS.Timeout | undefined;
    const clearPendingDebugWatch = () => {
        if (pendingDebugWatchTimer) {
            clearTimeout(pendingDebugWatchTimer);
            pendingDebugWatchTimer = undefined;
        }
        pendingDebugWatchSession = undefined;
    };
    const startWatchForDebugSession = (session: vscode.DebugSession) => {
        if (pendingDebugWatchSession !== session) {
            return;
        }
        pendingDebugWatchTimer = undefined;
        pendingDebugWatchSession = undefined;
        const startupMs = debugLaunchStartedAt === undefined ? undefined : Date.now() - debugLaunchStartedAt;
        debugLaunchStartedAt = undefined;
        outputChannel.appendLine(
            `[DEBUG] 调试目标已就绪，启动 Live Watch` +
            (startupMs === undefined ? '' : `（启动耗时 ${startupMs} ms）`)
        );
        void vscode.commands.executeCommand('openocd-live-watch.startWatch');
    };

    context.subscriptions.push(vscode.debug.onDidStartDebugSession((session) => {
        if (session.type === 'cortex-debug') {
            // 兜底：即使调试配置提供器的执行顺序发生变化，也释放插件托管探针。
            void managedOpenOcdForSession.stop();
            clearPendingDebugWatch();
            pendingDebugWatchSession = session;
            // 正常会在第一个栈帧出现（runToEntryPoint/main）时立即启动；
            // 8 秒兜底用于 attach 到运行中目标、尚未主动暂停的场景。
            pendingDebugWatchTimer = setTimeout(() => startWatchForDebugSession(session), 8000);
        }
    }));

    context.subscriptions.push(vscode.debug.onDidChangeActiveStackItem(stackItem => {
        if (!stackItem || !pendingDebugWatchSession) {
            return;
        }
        const session = vscode.debug.activeDebugSession;
        if (!session || session !== pendingDebugWatchSession) {
            return;
        }
        if (pendingDebugWatchTimer) {
            clearTimeout(pendingDebugWatchTimer);
        }
        // 等 Cortex-Debug 初始化栈视图完成后再启动，避免与首个 stop 事件争抢。
        pendingDebugWatchTimer = setTimeout(() => startWatchForDebugSession(session), 100);
    }));

    context.subscriptions.push(vscode.debug.onDidTerminateDebugSession((session) => {
        if (session.type === 'cortex-debug') {
            if (session === pendingDebugWatchSession) {
                clearPendingDebugWatch();
            }
            stopMonitoring();
            void managedOpenOcdForSession.stop();
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startOpenOcd', async () => {
        try {
            const result = await managedOpenOcdForSession.ensureRunning();
            vscode.window.showInformationMessage(result.message);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[OPENOCD ERROR] ${message}`);
            outputChannel.show(true);
            vscode.window.showErrorMessage(`OpenOCD 启动失败: ${message}`);
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand(
        'openocd-live-watch.flashFirmware',
        () => runFirmwareFlash(false)
    ));

    context.subscriptions.push(vscode.commands.registerCommand(
        'openocd-live-watch.flashAndReset',
        () => runFirmwareFlash(true)
    ));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.readMcuInfo', async () => {
        try {
            const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
            const port = configuration.get<number>('port', 50002);
            await managedOpenOcdForSession.ensureRunning();
            const snapshot = await readOpenOcdInfo(port);
            const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
            const detected = workspaceFolder
                ? detectProjectMcu(workspaceFolder, currentElfPath)
                : {};
            showMcuInfo(snapshot, {
                targetConfig: detected.targetConfig,
                device: detected.device,
                elfPath: currentElfPath
            });
            outputChannel.appendLine(`[MCU INFO] ${snapshot.version}`);
            outputChannel.appendLine(`[MCU INFO] DPIDR=${snapshot.dpidr}, core=${snapshot.cores.join(', ') || 'unknown'}`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[MCU INFO ERROR] ${message}`);
            outputChannel.show(true);
            vscode.window.showErrorMessage(`读取 MCU 信息失败: ${message}`);
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.showMemoryUsage', async () => {
        try {
            const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || path.dirname(currentElfPath);
            const snapshot = await loadMemoryUsage(currentElfPath, workspaceRoot);
            showMemoryUsage(snapshot);
            for (const region of snapshot.regions) {
                const percent = Number.isFinite(region.percent) ? region.percent.toFixed(1) : '?';
                outputChannel.appendLine(
                    `[MEMORY] ${region.name}: ${region.used}/${region.length} bytes (${percent}%), free=${region.free}`
                );
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[MEMORY ERROR] ${message}`);
            outputChannel.show(true);
            vscode.window.showErrorMessage(`读取内存占用失败: ${message}`);
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.generateConfig', async () => {
        const generated = await generateProjectConfiguration(context, outputChannel);
        if (generated) {
            updateElfPath();
            await loadAndResolveVariables([...waveformVars]);
            await exportRTTConfig();
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.installRuntime', async () => {
        try {
            const installed = await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: '准备内置 OpenOCD 运行时',
                    cancellable: false
                },
                progress => ensureBundledOpenOcdRuntime(context, outputChannel, progress)
            );
            if (!installed) {
                throw new Error(
                    '当前平台没有内置 OpenOCD 运行时。请通过 managedOpenOcd.executable ' +
                    '和 managedOpenOcd.scriptsRoot 指定外部 OpenOCD 版本。'
                );
            }
            const action = await vscode.window.showInformationMessage(
                installed.alreadyInstalled
                    ? `内置运行时已就绪: ${installed.destination}`
                    : `内置运行时已解压: ${installed.destination}`,
                '重新生成项目配置',
                '稍后'
            );
            if (action === '重新生成项目配置') {
                const generated = await generateProjectConfiguration(context, outputChannel);
                if (generated) {
                    updateElfPath();
                    await loadAndResolveVariables([...waveformVars]);
                    await exportRTTConfig();
                }
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            outputChannel.appendLine(`[RUNTIME ERROR] ${message}`);
            outputChannel.show(true);
            vscode.window.showErrorMessage(`准备内置 OpenOCD 运行时失败: ${message}`);
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.stopOpenOcd', async () => {
        const stopped = await managedOpenOcdForSession.stop();
        if (stopped) {
            vscode.window.showInformationMessage('插件托管的 OpenOCD 已停止。');
        } else {
            vscode.window.showInformationMessage('没有正在运行的插件托管 OpenOCD；外部 OpenOCD 未被关闭。');
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startWatch', async () => {
        updateElfPath();
        if (!currentElfPath) {
            vscode.window.showErrorMessage('未找到 ELF 文件，请检查配置路径。');
            return;
        }
        await loadAndResolveVariables([...waveformVars]);
        // 固件重编译后变量地址会变，启动时刷新 RTT 变量表
        await exportRTTConfig();
        const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
        const port = configuration.get<number>('port', 50002);
        const insideCortexDebug = vscode.debug.activeDebugSession?.type === 'cortex-debug';
        if (configuration.get<boolean>('managedOpenOcd.autoStart', false) && !insideCortexDebug) {
            try {
                await managedOpenOcdForSession.ensureRunning();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                outputChannel.appendLine(`[OPENOCD ERROR] ${message}`);
                outputChannel.show(true);
                vscode.window.showErrorMessage(`OpenOCD 启动失败: ${message}`);
                return;
            }
        } else if (insideCortexDebug) {
            outputChannel.appendLine('[OPENOCD] Cortex-Debug 会话运行中，不启动第二套插件托管 OpenOCD');
        }
        startMonitoring(port, 3);
        // rtt.enabled=true 且已配置波形变量时自动拉起 RTT 通道
        // （由 startRTTMode 内部自动检测固件是否链接 SEGGER_RTT）
        if (vscode.workspace.getConfiguration('openocdLiveWatch').get<boolean>('rtt.enabled', true) && waveformVars.size > 0) {
            outputChannel.appendLine('[RTT] rtt.enabled=true，自动启动 RTT 通道...');
            await startRTTMode(true);
        }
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
            waveformDisabledVars.delete(node.info.expr);
            saveWaveformVars();
            outputChannel.appendLine(`[WAVEFORM] 添加: ${node.info.expr} (共${waveformVars.size}个)`);
            await exportRTTConfig();
            if (waveformPanel) {
                waveformPanel.webview.postMessage(waveformInitMessage());
            } else {
                createOrShowWaveform();
            }
            updateWaveformTransportMode('新增波形变量');
        }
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

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.editVariable', (node: WatchItem) => {
        openValueEditor(node);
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

// 常驻编辑框：打开/复用一个 createInputBox，回车写入后保持打开，
// 可连续修改同一个变量或直接点击另一个变量的 Edit 切换目标，Esc 关闭。
function openValueEditor(node: WatchItem) {
    const info = node?.info;
    if (!info || info.isExpandable) { return; }

    if (!valueEditor) {
        const box = vscode.window.createInputBox();
        box.ignoreFocusOut = true;   // 点击树视图/其他位置时不消失，方便边看边改
        box.title = 'Live Watch 修改变量（回车写入，可继续输入；Esc 关闭）';
        box.onDidAccept(() => {
            const target = valueEditorNode;
            if (!target || !box.value.trim()) { return; }
            if (writeVariableValue(target.info, box.value)) {
                outputChannel.appendLine(`[EDIT] 写入 ${target.info.expr} = ${box.value.trim()}`);
                box.validationMessage = undefined;
                box.value = '';   // 清空以便连续输入，输入框保持打开
                valueEditorPrompt(target);
            } else {
                box.validationMessage = '写入失败：值格式无效或未连接调试会话';
            }
        });
        box.onDidHide(() => {
            if (valueEditor === box) { valueEditor = undefined; valueEditorNode = undefined; }
            box.dispose();
        });
        valueEditor = box;
    }

    valueEditorNode = node;
    const cur = info.value;
    valueEditor.value = (cur === '' || cur === 'Waiting...' || cur === 'Offline' || cur === 'Not Found' || cur === 'Error') ? '' : cur;
    valueEditor.valueSelection = [0, valueEditor.value.length];
    valueEditor.validationMessage = undefined;
    valueEditorPrompt(node);
    valueEditor.show();
}

// 在编辑框提示行显示变量名/类型/当前值（轮询刷新时同步更新）
function valueEditorPrompt(node: WatchItem) {
    if (valueEditor) {
        valueEditor.prompt = `${node.info.expr} (${node.info.type}) 当前值: ${node.info.value}`;
    }
}

// 按变量地址/类型/宽度写入内存；成功返回 true
function writeVariableValue(info: VariableInfo, newVal: string): boolean {
    if (!client || client.destroyed) {
        vscode.window.showWarningMessage('未连接调试会话，请先运行 "OpenOCD: Start Live Watch"。');
        return false;
    }
    const hexPayload = encodeValue(newVal, info.type, info.size);
    if (!hexPayload) { return false; }
    const addr = parseInt(info.address, 16);
    if (isNaN(addr)) { return false; }

    if (info.size === 8) {
        // 64 位变量拆成两个 32 位字写入
        const full = BigInt(hexPayload);
        const lo = full & 0xFFFFFFFFn;
        const hi = (full >> 32n) & 0xFFFFFFFFn;
        client.write(`mww 0x${addr.toString(16)} 0x${lo.toString(16)}\n`);
        client.write(`mww 0x${(addr + 4).toString(16)} 0x${hi.toString(16)}\n`);
    } else {
        const cmd = info.size === 1 ? 'mwb' : (info.size === 2 ? 'mwh' : 'mww');
        client.write(`${cmd} ${info.address} ${hexPayload}\n`);
    }

    // 乐观回显：立即更新树视图，实机真实值会在下一次轮询（≤200ms）覆盖
    try {
        info.value = decodeValue(BigInt(hexPayload), info.type, info.size);
        liveWatchProvider?.refresh();
    } catch { }
    return true;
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
        // 【性能优化】一次批量 GDB 调用解析全部波形变量，
        // 取代原先每个变量各起 2~3 个 GDB 进程（变量多时导出/启动明显变慢）
        const exprs = [...waveformVars];
        const infos = await getVariableInfosFromGDB(
            currentElfPath,
            exprs.map(e => ({ expr: e, name: e }))
        );
        const resolved = new Set<string>();
        for (const info of infos) {
            // RTT 服务端只按 1/2/4 字节读取，8 字节（double/64 位整数）暂不支持
            if (info && !info.isExpandable && info.address && info.size > 0 && info.size <= 4) {
                items.push({ name: info.expr, addr: info.address, size: info.size, type: info.type });
                resolved.add(info.expr);
            }
        }
        for (const expr of exprs) {
            if (!resolved.has(expr)) {
                outputChannel.appendLine(`[EXPORT] 警告: 无法解析波形变量 "${expr}"（或为 8 字节类型，RTT 暂不支持），已跳过`);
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
        '#define RTT_WATCH_FLAG_WORDS ((RTT_WATCH_COUNT + 31u) / 32u)',
        '#define RTT_WATCH_FLAG_SLOTS (RTT_WATCH_FLAG_WORDS ? RTT_WATCH_FLAG_WORDS : 1u)',
        '#include <stdint.h>',
        'extern volatile uint32_t rtt_watch_enabled_flags[RTT_WATCH_FLAG_SLOTS];',
        '',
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
        '#include "main.h"',
        '',
        '#define RTT_WATCH_BIN_HEADER_SIZE 16U',
        '#define RTT_WATCH_BIN_VALUE_SIZE  4U',
        '#define RTT_WATCH_BIN_MAX_CHANNELS 32U',
        '',
        'static uint8_t _rtt_bin_frame[RTT_WATCH_BIN_HEADER_SIZE +',
        '                              RTT_WATCH_BIN_VALUE_SIZE * RTT_WATCH_BIN_MAX_CHANNELS];',
        'static uint32_t _rtt_bin_seq;',
        'volatile uint32_t rtt_watch_enabled_flags[RTT_WATCH_FLAG_SLOTS];',
        '',
        'static void RTT_Watch_PutU32(uint8_t *p, uint32_t value) {',
        '    p[0] = (uint8_t)value;',
        '    p[1] = (uint8_t)(value >> 8);',
        '    p[2] = (uint8_t)(value >> 16);',
        '    p[3] = (uint8_t)(value >> 24);',
        '}',
        '',
        'static uint32_t RTT_Watch_TimestampUs(void) {',
        '#if defined(DWT) && defined(DWT_CTRL_CYCCNTENA_Msk)',
        '    if ((DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) != 0U) {',
        '        static uint32_t last_cycles;',
        '        static uint32_t wraps;',
        '        uint32_t now = DWT->CYCCNT;',
        '        if (now < last_cycles) { wraps++; }',
        '        last_cycles = now;',
        '        uint64_t cycles = ((uint64_t)wraps << 32) | now;',
        '        return (uint32_t)((cycles * 1000000ULL) / SystemCoreClock);',
        '    }',
        '#endif',
        '    return (uint32_t)(HAL_GetTick() * 1000ULL);',
        '}',
        '',
        'void RTT_Watch_Init(void) {',
        '    for (uint32_t i = 0; i < RTT_WATCH_FLAG_SLOTS; i++) {',
        '        rtt_watch_enabled_flags[i] = 0xFFFFFFFFu;',
        '    }',
        '    SEGGER_RTT_ConfigUpBuffer(0, "LiveWatch", NULL, 0, SEGGER_RTT_MODE_NO_BLOCK_SKIP);',
        '    uint8_t hello[RTT_WATCH_BIN_HEADER_SIZE] = {',
        '        \'L\', \'W\', \'B\', \'1\', 0U, 0U, 0U, 0U,',
        '        0U, 0U, 0U, 0U, 0U, 0U, 0U, 0U',
        '    };',
        '    SEGGER_RTT_Write(0, hello, sizeof(hello));',
        '}',
        '',
        'void RTT_Watch_Update(void) {',
        '    if (RTT_WATCH_COUNT == 0) { return; }',
        '    uint32_t mask = 0;',
        '    uint32_t channels = RTT_WATCH_COUNT < RTT_WATCH_BIN_MAX_CHANNELS',
        '                      ? RTT_WATCH_COUNT : RTT_WATCH_BIN_MAX_CHANNELS;',
        '    for (uint32_t i = 0; i < channels; i++) {',
        '        if ((rtt_watch_enabled_flags[i >> 5] & (1u << (i & 31))) != 0U) {',
        '            mask |= 1u << i;',
        '        }',
        '    }',
        '    if (mask == 0U) { return; }',
        '',
        '    _rtt_bin_frame[0] = \'L\';',
        '    _rtt_bin_frame[1] = \'W\';',
        '    _rtt_bin_frame[2] = \'B\';',
        '    _rtt_bin_frame[3] = \'1\';',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[4], ++_rtt_bin_seq);',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[8], RTT_Watch_TimestampUs());',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[12], mask);',
        '    uint32_t pos = RTT_WATCH_BIN_HEADER_SIZE;',
        '    for (uint32_t i = 0; i < channels; i++) {',
        '        if ((mask & (1u << i)) == 0U) { continue; }',
        '        const RTT_WatchItem* item = &_rtt_watch_items[i];',
        '        uint32_t raw = 0;',
        '        if (item->size == 1)      raw = *(uint8_t*)item->addr;',
        '        else if (item->size == 2) raw = *(uint16_t*)item->addr;',
        '        else                      raw = *(uint32_t*)item->addr;',
        '        RTT_Watch_PutU32(&_rtt_bin_frame[pos], raw);',
        '        pos += RTT_WATCH_BIN_VALUE_SIZE;',
        '    }',
        '    (void)SEGGER_RTT_Write(0, _rtt_bin_frame, pos);',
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
        const colors: Record<string, string> = {};
        for (const name of waveformVars) {
            const color = waveformChannelColors.get(name);
            if (color) { colors[name] = color; }
        }
        fs.writeFileSync(path.join(dir, 'waveform.json'), JSON.stringify({
            variables: [...waveformVars],
            disabledVariables: [...waveformDisabledVars],
            colors
        }), 'utf-8');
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
            for (const v of (data.disabledVariables || [])) {
                if (waveformVars.has(v)) { waveformDisabledVars.add(v); }
            }
            if (data.colors && typeof data.colors === 'object' && !Array.isArray(data.colors)) {
                for (const [name, value] of Object.entries(data.colors)) {
                    const color = normalizeHexColor(value);
                    if (waveformVars.has(name) && color) {
                        waveformChannelColors.set(name, color);
                    }
                }
            }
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

async function loadAndResolveVariables(extraExpressions: string[] = []) {
    const savedVars = loadWatchData();
    watchList.length = 0;

    // 监视变量和波形变量共用一次 GDB 批量解析；结果按 ELF 时间戳缓存，
    // 避免激活、Start Live Watch 和波形导出重复创建大量 GDB 进程。
    const expressions = [...new Set([...savedVars, ...extraExpressions])];
    const infos = await getVariableInfosFromGDB(
        currentElfPath,
        expressions.map(expr => ({ expr, name: expr }))
    );
    const resolved = new Map<string, VariableInfo>();
    for (const info of infos) {
        if (info) {
            resolved.set(info.expr, info);
        }
    }

    for (const varName of savedVars) {
        const info = resolved.get(varName);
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

interface GdbResolution {
    command: string;
    warning?: string;
}

// 从设置解析 GDB 可执行文件；配置无效时允许回退，但返回警告供界面提示。
function resolveGdbCommand(): GdbResolution {
    const configured = vscode.workspace.getConfiguration('openocdLiveWatch')
        .get<string>('gdbPath', 'arm-none-eabi-gdb')
        .trim();
    let configuredMissing = false;
    if (configured) {
        if (configured.includes('/') || configured.includes('\\') || path.isAbsolute(configured)) {
            if (fs.existsSync(configured)) {
                return { command: configured };
            }
        } else if (findOnPath(configured)) {
            return { command: configured };
        }
        configuredMissing = true;
    }
    const base = configured ? path.basename(configured).replace(/\.exe$/i, '').toLowerCase() : '';
    const preferred = base.includes('multiarch')
        ? ['gdb-multiarch', 'arm-none-eabi-gdb']
        : ['arm-none-eabi-gdb', 'gdb-multiarch'];
    for (const name of preferred) {
        const found = findOnPath(name);
        if (found) {
            return {
                command: found,
                warning: configuredMissing ? formatGdbFallbackWarning(configured, found) : undefined
            };
        }
    }
    return { command: configured || 'arm-none-eabi-gdb' };
}

function getGdbCommand(): string {
    const resolution = resolveGdbCommand();
    if (resolution.warning && resolution.warning !== lastGdbFallbackWarning) {
        lastGdbFallbackWarning = resolution.warning;
        outputChannel?.appendLine(`[GDB WARN] ${resolution.warning}`);
        void vscode.window.showWarningMessage(resolution.warning, '打开设置').then(selection => {
            if (selection === '打开设置') {
                void vscode.commands.executeCommand(
                    'workbench.action.openSettings',
                    'openocdLiveWatch.gdbPath'
                );
            }
        });
    }
    return resolution.command;
}

function getElfResolutionStamp(elfPath: string): string | undefined {
    if (!elfPath) {
        return undefined;
    }
    try {
        const stat = fs.statSync(elfPath);
        if (!stat.isFile()) {
            return undefined;
        }
        return `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    } catch {
        return undefined;
    }
}

function cloneResolvedVariableInfo(info: VariableInfo, name = info.name): VariableInfo {
    return {
        ...info,
        name,
        enumMap: info.enumMap ? { ...info.enumMap } : undefined,
        children: info.children?.map(child => cloneResolvedVariableInfo(child))
    };
}

/**
 * 统一走批量 GDB 查询，并按 ELF 文件指纹缓存结果。
 * 返回数组与 queries 一一对应；无法解析的项返回 null。
 */
async function getVariableInfosFromGDB(
    elfPath: string,
    queries: { expr: string; name: string }[]
): Promise<Array<VariableInfo | null>> {
    if (queries.length === 0) {
        return [];
    }

    const stamp = getElfResolutionStamp(elfPath);
    if (!stamp) {
        outputChannel.appendLine(`[GDB BATCH] ELF 不存在或不可读，跳过 ${queries.length} 个变量`);
        return queries.map(() => null);
    }

    let cache = variableResolutionCache;
    if (!cache || cache.elfPath !== elfPath || cache.stamp !== stamp) {
        cache = {
            elfPath,
            stamp,
            values: new Map(),
            pending: new Map()
        };
        variableResolutionCache = cache;
    }

    const missing = new Map<string, string>();
    for (const query of queries) {
        if (!cache.values.has(query.expr) &&
            !cache.pending.has(query.expr) &&
            !missing.has(query.expr)) {
            missing.set(query.expr, query.name);
        }
    }

    if (missing.size > 0) {
        const batchQueries = [...missing].map(([expr, name]) => ({ expr, name }));
        outputChannel.appendLine(`[GDB BATCH] 批量解析 ${batchQueries.length} 个变量...`);
        const batchPromise = (async () => {
            let infos: VariableInfo[] = [];
            try {
                infos = await getMultipleVariableInfoFromGDB(elfPath, batchQueries);
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                outputChannel.appendLine(`[GDB BATCH ERROR] ${message}`);
            }
            if (variableResolutionCache !== cache) {
                return;
            }
            const byExpression = new Map(infos.map(info => [info.expr, info]));
            for (const query of batchQueries) {
                cache.values.set(query.expr, byExpression.get(query.expr) ?? null);
                cache.pending.delete(query.expr);
            }
        })();

        for (const query of batchQueries) {
            cache.pending.set(query.expr, batchPromise.then(() => {
                if (variableResolutionCache !== cache) {
                    return null;
                }
                return cache.values.get(query.expr) ?? null;
            }));
        }
    }

    const resolved = await Promise.all(queries.map(query => {
        const cached = cache.values.get(query.expr);
        if (cached !== undefined) {
            return Promise.resolve(cached);
        }
        return cache.pending.get(query.expr) ?? Promise.resolve(null);
    }));

    return resolved.map((info, index) => info
        ? cloneResolvedVariableInfo(info, queries[index].name)
        : null);
}

async function getVariableInfoFromGDB(
    elfPath: string,
    expr: string,
    displayName: string
): Promise<VariableInfo | null> {
    if (expr.includes('[') || expr.includes(']')) {
        outputChannel.appendLine(`[REJECT] 非法表达式: ${expr}`);
        return null;
    }
    const [info] = await getVariableInfosFromGDB(elfPath, [{ expr, name: displayName }]);
    return info;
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
        const res = await execAsync(`${getGdbCommand()} -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 15000 });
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
            const dRes = await execAsync(`${getGdbCommand()} -batch -x "${tempFile}" "${elfPath}"`, { encoding: 'utf-8', timeout: 10000 });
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
    const arrayLength = topLevelArrayLength(parent.type);
    const isTopLevelArray = arrayLength !== undefined;
    
    if (isTopLevelArray) {
        const count = Math.min(arrayLength, 100);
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
                    const ptypeCmd = `${getGdbCommand()} -batch -ex "ptype ${derefExpr}" "${elfPath}"`;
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
    const batchedInfos = await getVariableInfosFromGDB(elfPath, queries);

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

function startTextPolling(port: number, pollMs?: number) {
    if (!client || client.destroyed || watchInterval) { return; }
    const interval = Math.max(
        200,
        pollMs ?? vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('pollInterval', 200)
    );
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
    outputChannel.appendLine(`[TEXT] Telnet mdw 文本轮询已启用（${interval}ms）`);
    if (port) { outputChannel.appendLine(`[TEXT] OpenOCD Telnet: 127.0.0.1:${port}`); }
}

function stopTextPolling(reason: string) {
    if (!watchInterval) { return; }
    clearInterval(watchInterval);
    watchInterval = undefined;
    outputChannel.appendLine(`[TEXT] Telnet mdw 文本轮询已暂停：${reason}`);
}

function startTelnetMode(port: number, retryCount = 0, pollMs?: number) {
    client = new net.Socket();
    client.setNoDelay(true);
    let telnetBuffer = "";

    client.connect(port, '127.0.0.1', () => {
        const speed = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('adapterSpeed', 0);
        if (speed > 0 && client) { client.write(`adapter speed ${speed}\n`); }
        outputChannel.appendLine(`[TELNET] 连接成功 (127.0.0.1:${port})${speed>0?', SWD='+speed+'kHz':''}`);
        startTextPolling(port, pollMs);
    });

    client.on('error', (err) => {
        outputChannel.appendLine(`[TELNET ERROR] ${err}`);
        if (retryCount > 0) {
            setTimeout(() => startMonitoring(port, retryCount - 1), 1000);
        } else {
            stopTextPolling('Telnet 连接错误');
        }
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
            refreshTimer = setTimeout(() => {
                liveWatchProvider.refresh();
                refreshTimer = undefined;
                // 编辑框打开时同步刷新提示行里的当前值
                if (valueEditor && valueEditorNode) { valueEditorPrompt(valueEditorNode); }
            }, 50);
        }
    });
}

async function startRTTMode(silent = false) {
    const gen = monitorGeneration;
    // RTT 已在运行：只清空缓存并刷新面板，避免重复执行 rtt setup/server start
    // （旧 server 仍占用 50003 时，重复 setup 会报 "Address already in use"）
    if (rttEnabled && rttSocket && !rttSocket.destroyed) {
        outputChannel.appendLine('[RTT] RTT 通道已在运行，仅刷新波形缓存');
        waveformData.clear();
        waveformTimes.clear();
        markWaveformFullSync();
        if (waveformPanel) {
            waveformPanel.webview.postMessage(waveformInitMessage(true));
        } else if (waveformVars.size > 0) {
            createOrShowWaveform();
        }
        ensureWaveformTimer();
        updateWaveformTransportMode('RTT 通道重新启用');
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
    markWaveformFullSync();
    rttEnabled = false;
    outputChannel.appendLine('[RTT] 波形缓存已清空');
    const rttCfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    const rttAddr = await getRTTSymbolAddress();
    if (!rttAddr) {
        const msg = 'RTT 模式需要固件链接 SEGGER_RTT（未找到 _SEGGER_RTT 符号）';
        if (silent) {
            outputChannel.appendLine(`[RTT] ${msg}，跳过自动启动`);
        } else {
            vscode.window.showErrorMessage(msg);
        }
        return;
    }

    rttSetupSocket = new net.Socket();
    rttSetupSocket.setNoDelay(true);
    const setupPort = rttCfg.get<number>('port', 50002);
    rttSetupSocket.connect(setupPort, '127.0.0.1', () => {
        if (!rttSetupSocket || rttSetupSocket.destroyed) { return; }
        const rttSpeed = rttCfg.get<number>('adapterSpeed', 0);
        if (rttSpeed > 0) { rttSetupSocket.write(`adapter speed ${rttSpeed}\n`); }
        rttSetupSocket.write(`rtt setup 0x${rttAddr.toString(16)} 0x1000 "SEGGER RTT"\n`);
        rttSetupSocket.write(`rtt start\n`);
        const rttPollMs = rttCfg.get<number>('rtt.pollInterval', 1);
        rttSetupSocket.write(`rtt polling_interval ${rttPollMs}\n`);
        const rttServerPort = rttCfg.get<number>('rtt.serverPort', 50003);
        // 先停止可能残留的旧 RTT server，避免 "Address already in use"
        rttSetupSocket.write(`rtt server stop ${rttServerPort}\n`);
        rttSetupSocket.write(`rtt server start ${rttServerPort} 0\n`);
        rttSetupAddr = rttAddr;
        outputChannel.appendLine(
            `[RTT] 初始化: setup @0x${rttAddr.toString(16)}, poll=${rttPollMs}ms, ` +
            `server=:${rttServerPort}${rttSpeed > 0 ? `, SWD=${rttSpeed}kHz` : ''}`
        );
        setTimeout(() => {
            if (rttSetupSocket) {
                rttSetupSocket.removeAllListeners();
                rttSetupSocket.destroy();
                rttSetupSocket = undefined;
            }
            if (gen !== monitorGeneration) { return; }   // 会话已停止，放弃连接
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
        const cmd = `${getGdbCommand()} -batch -ex "print/x (void*)&_SEGGER_RTT" "${currentElfPath}"`;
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

function waveformActiveForPush(): boolean {
    if (!rttEnabled || !waveformPanel || waveformPaused) { return false; }
    for (const name of waveformVars) {
        if (!waveformDisabledVars.has(name)) { return true; }
    }
    return false;
}

function waveformInitMessage(clear = false) {
    const colors: Record<string, string> = {};
    for (const name of waveformVars) {
        const color = waveformChannelColors.get(name);
        if (color) { colors[name] = color; }
    }
    return {
        type: 'init',
        names: [...waveformVars],
        disabledNames: [...waveformDisabledVars],
        colors,
        paused: waveformPaused,
        clear,
        refreshMs: waveformRefreshMs
    };
}

async function prepareRTTFlagControl(): Promise<void> {
    rttPushFlagsAddress = 0;
    rttPushFlagWordCount = 1;
    rttVarIndices.clear();
    lastRTTFlagWords = [];
    if (!currentElfPath) { return; }

    const manifestPath = watchDataDir() ? path.join(watchDataDir()!, 'rtt-watch.json') : '';
    if (manifestPath && fs.existsSync(manifestPath)) {
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
            const variables = Array.isArray(manifest.variables) ? manifest.variables : [];
            variables.forEach((item: { name?: unknown }, index: number) => {
                if (typeof item.name === 'string') {
                    rttVarIndices.set(item.name, index);
                }
            });
        } catch (error) {
            outputChannel.appendLine(`[RTT FLAGS] 无法读取推送清单: ${error}`);
        }
    }

    try {
        const command = `${getGdbCommand()} -batch -ex "print/x &rtt_watch_enabled_flags" -ex "print sizeof(rtt_watch_enabled_flags)" "${currentElfPath}"`;
        const { stdout } = await execAsync(command, { encoding: 'utf-8', timeout: 5000 });
        const addressMatch = stdout.match(/\$[0-9]+\s*=\s*(?:\([^)]*\)\s*)?(0x[0-9a-fA-F]+)/);
        const sizeMatches = [...stdout.matchAll(/\$[0-9]+\s*=\s*([0-9]+)/g)];
        if (!addressMatch || sizeMatches.length === 0) {
            outputChannel.appendLine('[RTT FLAGS] 固件未暴露 rtt_watch_enabled_flags，单变量推送开关不可用（请重新生成并烧录固件）');
            return;
        }
        rttPushFlagsAddress = parseInt(addressMatch[1], 16);
        const size = parseInt(sizeMatches[sizeMatches.length - 1][1], 10);
        rttPushFlagWordCount = Math.max(1, Math.ceil(size / 4));
        outputChannel.appendLine(
            `[RTT FLAGS] 推送位图 @0x${rttPushFlagsAddress.toString(16)}，` +
            `${rttPushFlagWordCount} 个 32 位字，${rttVarIndices.size} 个变量`
        );
    } catch {
        outputChannel.appendLine('[RTT FLAGS] 固件未暴露 rtt_watch_enabled_flags，单变量推送开关不可用（请重新生成并烧录固件）');
    }
}

function syncRTTFlagState(reason: string, forceAllOff = false): void {
    if (!rttPushFlagsAddress || !client || client.destroyed) { return; }
    const words = Array.from({ length: rttPushFlagWordCount }, () => 0);
    if (!forceAllOff && waveformActiveForPush()) {
        for (const [name, index] of rttVarIndices) {
            if (!waveformVars.has(name) || waveformDisabledVars.has(name)) { continue; }
            const word = index >> 5;
            if (word < words.length) {
                words[word] = (words[word] | (1 << (index & 31))) >>> 0;
            }
        }
    }
    if (words.length === lastRTTFlagWords.length &&
        words.every((word, index) => word === lastRTTFlagWords[index])) {
        return;
    }
    client.write(words.map((word, index) =>
        `mww 0x${(rttPushFlagsAddress + index * 4).toString(16)} 0x${word.toString(16)}\n`
    ).join(''));
    lastRTTFlagWords = words;
    outputChannel.appendLine(`[RTT FLAGS] ${reason}: ${words.map(word => `0x${word.toString(16)}`).join(', ')}`);
}

function updateWaveformTransportMode(reason: string): void {
    const active = waveformActiveForPush();
    syncRTTFlagState(reason);
    if (active) {
        stopTextPolling('RTT 波形推送运行中');
    } else if (client && !client.destroyed) {
        startTextPolling(vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002));
    }
}

// 通过 Telnet 重新执行 RTT setup/start/server，用于"已连接但无数据"时的自愈
async function reinitRTTServer(port: number): Promise<void> {
    const rttCfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    const setupPort = rttCfg.get<number>('port', 50002);
    const rttPollMs = rttCfg.get<number>('rtt.pollInterval', 1);
    const addr = rttSetupAddr;
    if (!addr) { return; }
    return new Promise<void>((resolve) => {
        const s = new net.Socket();
        s.setNoDelay(true);
        let done = false;
        const finish = () => {
            if (!done) { done = true; s.removeAllListeners(); s.destroy(); resolve(); }
        };
        s.setTimeout(3000);
        s.on('timeout', finish);
        s.on('error', () => finish());
        s.on('close', finish);
        s.connect(setupPort, '127.0.0.1', () => {
            const rttSpeed = rttCfg.get<number>('adapterSpeed', 0);
            if (rttSpeed > 0) { s.write(`adapter speed ${rttSpeed}\n`); }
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
    const gen = monitorGeneration;
    if (rttSocket) {
        rttSocket.removeAllListeners();
        rttSocket.destroy();
        rttSocket = undefined;
    }
    const sock = new net.Socket();
    sock.setNoDelay(true);
    rttSocket = sock;
    let rttBuf = '';
    let lastTs: number | undefined = undefined;
    let rttBinaryMode = false;
    let rttBinaryBuffer = Buffer.alloc(0);
    let rttTextProbe = Buffer.alloc(0);
    let lastBinaryTsRaw: number | undefined;
    let binaryTsBase = 0;
    let expectedBinarySeq: number | undefined;
    let binaryFrames = 0;
    let binaryLostFrames = 0;
    let binaryResyncs = 0;
    let binaryStatsAt = Date.now();
    let statsAt = Date.now();
    let statsFrames = 0;
    let cumulativeLost = 0;
    const frameVarNames = [...waveformVars];
    const floatBits = Buffer.alloc(4);
    const unknownLogged = new Set<string>();
    const knownLogged = new Set<string>();
    const emptyValueWarned = new Set<string>();
    const rttItems: { name: string; size: number; type: string }[] = [];
    const manifestPath = watchDataDir() ? path.join(watchDataDir()!, 'rtt-watch.json') : '';
    if (manifestPath && fs.existsSync(manifestPath)) {
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
            for (const item of (Array.isArray(manifest.variables) ? manifest.variables : [])) {
                if (typeof item?.name === 'string') {
                    rttItems.push({
                        name: item.name,
                        size: Number(item.size) || 4,
                        type: typeof item.type === 'string' ? item.type : ''
                    });
                }
            }
        } catch (error) {
            outputChannel.appendLine(`[RTT BIN] 无法读取变量清单: ${error}`);
        }
    }

    const decodeBinaryValue = (item: { size: number; type: string }, raw: number): number => {
        if (item.type.includes('float')) {
            floatBits.writeUInt32LE(raw >>> 0, 0);
            return floatBits.readFloatLE(0);
        }
        if (item.type.includes('unsigned') || item.type.includes('uint') || item.type.includes('bool')) {
            return raw >>> 0;
        }
        if (item.size === 1) {
            const value = raw & 0xff;
            return value >= 0x80 ? value - 0x100 : value;
        }
        if (item.size === 2) {
            const value = raw & 0xffff;
            return value >= 0x8000 ? value - 0x10000 : value;
        }
        return raw | 0;
    };

    const publishRttStats = (protocol: 'binary' | 'text'): void => {
        const now = Date.now();
        const elapsed = now - statsAt;
        if (elapsed < 500) { return; }
        const fps = statsFrames * 1000 / elapsed;
        waveformPanel?.webview.postMessage({
            type: 'stats',
            fps,
            lost: cumulativeLost,
            protocol
        });
        statsAt = now;
        statsFrames = 0;
    };

    const consumeBinaryData = (incoming: Buffer): void => {
        rttBinaryBuffer = Buffer.concat([rttBinaryBuffer, incoming]);
        if (rttBinaryBuffer.length > 256 * 1024) {
            rttBinaryBuffer = rttBinaryBuffer.subarray(rttBinaryBuffer.length - RTT_BINARY_HEADER_SIZE);
        }
        for (;;) {
            const magicAt = rttBinaryBuffer.indexOf(RTT_BINARY_MAGIC);
            if (magicAt < 0) {
                if (rttBinaryBuffer.length > 3) {
                    rttBinaryBuffer = rttBinaryBuffer.subarray(rttBinaryBuffer.length - 3);
                }
                return;
            }
            if (magicAt > 0) {
                rttBinaryBuffer = rttBinaryBuffer.subarray(magicAt);
            }
            if (rttBinaryBuffer.length < RTT_BINARY_HEADER_SIZE) { return; }

            const seq = rttBinaryBuffer.readUInt32LE(4);
            const tsRaw = rttBinaryBuffer.readUInt32LE(8);
            const mask = rttBinaryBuffer.readUInt32LE(12);
            const channelIndices: number[] = [];
            for (let index = 0; index < RTT_BINARY_MAX_CHANNELS; index++) {
                if (((mask >>> index) & 1) !== 0) { channelIndices.push(index); }
            }
            const frameSize = RTT_BINARY_HEADER_SIZE + channelIndices.length * 4;
            if (rttBinaryBuffer.length < frameSize) { return; }

            const frame = rttBinaryBuffer.subarray(0, frameSize);
            rttBinaryBuffer = rttBinaryBuffer.subarray(frameSize);

            // seq=0/mask=0 是固件启动握手帧，不计入采样统计。
            if (seq !== 0) {
                if (expectedBinarySeq !== undefined && seq !== expectedBinarySeq) {
                    const delta = (seq - expectedBinarySeq) >>> 0;
                    if (delta >= 0x80000000) {
                        // 窗口重连、重复帧或目标复位造成的序号回退，不计成 2^32 丢帧。
                        binaryResyncs++;
                    } else {
                        binaryLostFrames += delta;
                        cumulativeLost += delta;
                    }
                }
                expectedBinarySeq = (seq + 1) >>> 0;
                binaryFrames++;
                statsFrames++;
            }

            if (lastBinaryTsRaw !== undefined &&
                tsRaw < lastBinaryTsRaw &&
                (lastBinaryTsRaw - tsRaw) > 0x80000000) {
                binaryTsBase += 0x100000000;
            }
            lastBinaryTsRaw = tsRaw;
            lastTs = (binaryTsBase + tsRaw) / 1000;

            for (let slot = 0; slot < channelIndices.length; slot++) {
                const index = channelIndices[slot];
                const item = rttItems[index];
                if (!item || !waveformVars.has(item.name) || waveformDisabledVars.has(item.name)) {
                    continue;
                }
                const raw = frame.readUInt32LE(RTT_BINARY_HEADER_SIZE + slot * 4);
                if (!knownLogged.has(item.name)) {
                    knownLogged.add(item.name);
                    outputChannel.appendLine(`[RTT BIN] 波形变量已接收: "${item.name}"`);
                }
                pushToWaveform(item.name, decodeBinaryValue(item, raw), lastTs);
            }

            const now = Date.now();
            if (now - binaryStatsAt >= 2000) {
                const seconds = (now - binaryStatsAt) / 1000;
                outputChannel.appendLine(
                    `[RTT BIN] ${(binaryFrames / seconds).toFixed(1)} fps, ` +
                    `lost=${binaryLostFrames}, resync=${binaryResyncs}, cache=${rttBinaryBuffer.length}B`
                );
                binaryFrames = 0;
                binaryLostFrames = 0;
                binaryResyncs = 0;
                binaryStatsAt = now;
            }
            publishRttStats('binary');
        }
    };

    // 先注册数据处理器，再 connect，确保不丢失任何数据
    sock.on('data', (data: Buffer) => {
        if (!rttSocket || rttSocket !== sock) { return; }
        if (firstRTTData) {
            outputChannel.appendLine(`[RTT] 收到首批数据 (${data.length} 字节, hex=${data.toString('hex').substring(0, 64)})`);
            firstRTTData = false;
        }
        if (rttBinaryMode) {
            consumeBinaryData(data);
            return;
        }
        rttTextProbe = Buffer.concat([rttTextProbe, data]);
        const magicAt = rttTextProbe.indexOf(RTT_BINARY_MAGIC);
        if (magicAt >= 0) {
            rttBinaryMode = true;
            const firstBinary = rttTextProbe.subarray(magicAt);
            rttTextProbe = Buffer.alloc(0);
            outputChannel.appendLine('[RTT BIN] 检测到 LWB1 二进制协议，已启用原生数据解析');
            consumeBinaryData(firstBinary);
            return;
        }
        rttTextProbe = rttTextProbe.subarray(Math.max(0, rttTextProbe.length - 3));

        rttBuf += data.toString('utf-8');
        const lines = rttBuf.split('\n');
        rttBuf = lines.pop() || '';

        for (const line of lines) {
            if (line.startsWith('F:')) {
                statsFrames++;
                const parts = line.substring(2).split(':');
                const ts = parseFloat(parts[0]);
                if (!isNaN(ts)) { lastTs = ts; }
                for (let index = 1; index + 1 < parts.length; index += 2) {
                    const varIndex = parseInt(parts[index], 10);
                    const bits = parseInt(parts[index + 1], 16);
                    const name = frameVarNames[varIndex];
                    if (!name || !waveformVars.has(name) || isNaN(bits)) { continue; }
                    floatBits.writeUInt32LE(bits >>> 0, 0);
                    pushToWaveform(name, floatBits.readFloatLE(0), lastTs ?? Date.now());
                }
                publishRttStats('text');
                continue;
            }
            if (line.startsWith('TS:')) {
                statsFrames++;
                const ts = parseFloat(line.substring(3).trim());
                if (!isNaN(ts)) { lastTs = ts; }
                publishRttStats('text');
                continue;
            }
            // LWF:name=<8位十六进制> = IEEE-754 位模式（固件侧不依赖浮点 printf）
            if (line.startsWith('LWF:')) {
                const eqIdx = line.indexOf('=', 4);
                if (eqIdx === -1) { continue; }
                const name = line.substring(4, eqIdx).trim();
                const hex = line.substring(eqIdx + 1).trim();
                if (!name || !hex) { continue; }
                if (!waveformVars.has(name)) {
                    if (!unknownLogged.has(name)) {
                        unknownLogged.add(name);
                        outputChannel.appendLine(`[RTT] 未知变量: "${name}" (波形列表: ${[...waveformVars].join(', ')})`);
                    }
                    continue;
                }
                if (!knownLogged.has(name)) {
                    knownLogged.add(name);
                    outputChannel.appendLine(`[RTT] 波形变量已接收(float): "${name}" = 0x${hex}`);
                }
                const bits = parseInt(hex, 16);
                if (!isNaN(bits)) {
                    floatBits.writeUInt32LE(bits >>> 0, 0);
                    pushToWaveform(name, floatBits.readFloatLE(0), lastTs ?? Date.now());
                }
                continue;
            }
            if (line.startsWith('LW:')) {
                const eqIdx = line.indexOf('=', 3);
                if (eqIdx === -1) { continue; }
                const name = line.substring(3, eqIdx).trim();
                const value = line.substring(eqIdx + 1).trim();
                if (name && !value && waveformVars.has(name) && !emptyValueWarned.has(name)) {
                    // 值为空：多为 newlib-nano 未链接 -u _printf_float，%f/%g 输出为空
                    emptyValueWarned.add(name);
                    outputChannel.appendLine(`[RTT] "${name}" 数值为空：固件可能用旧版 rtt-watch.h（%.6g），或未链接 -u _printf_float。请重新编译烧录固件以使用 LWF: 十六进制格式。`);
                } else if (name && value) {
                    if (waveformVars.has(name)) {
                        if (!knownLogged.has(name)) {
                            knownLogged.add(name);
                            outputChannel.appendLine(`[RTT] 波形变量已接收: "${name}" = ${value}`);
                        }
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
            updateWaveformTransportMode('RTT 连接失败');
            if (attempt + 1 < RTT_MAX_CONNECT_ATTEMPTS) {
                // OpenOCD 的 rtt server 可能需要更长时间就绪，逐秒重试
                if (gen === monitorGeneration) {
                    setTimeout(() => { if (gen === monitorGeneration) { tryConnectRTTServer(port, attempt + 1); } }, 1000);
                }
            } else {
                outputChannel.appendLine('[RTT]   请确认 OpenOCD 版本支持 RTT，且 rtt server start 已成功执行');
                vscode.window.showWarningMessage('RTT 服务器不可用，请检查 OpenOCD 版本/RTT 配置');
            }
        } else {
            outputChannel.appendLine(`[RTT] Socket 错误: ${err}`);
            rttEnabled = false;
            updateWaveformTransportMode('RTT Socket 错误');
        }
    });

    sock.on('close', () => {
        // 连接建立后意外断开 → 自动重连（主动清理会先 removeAllListeners，不会进入此分支）
        if (rttSocket !== sock) { return; }
        if (rttEnabled) {
            outputChannel.appendLine(`[RTT] 连接意外断开，尝试重连 (${attempt + 1}/${RTT_MAX_CONNECT_ATTEMPTS})...`);
            rttEnabled = false;
            rttSocket = undefined;
            updateWaveformTransportMode('RTT 连接断开');
            if (attempt + 1 < RTT_MAX_CONNECT_ATTEMPTS) {
                if (gen === monitorGeneration) {
                    setTimeout(() => { if (gen === monitorGeneration) { tryConnectRTTServer(port, attempt + 1); } }, 1000);
                }
            }
        }
    });

    sock.on('connect', async () => {
        if (rttSocket !== sock) { return; }
        rttEnabled = true;
        firstRTTData = true;
        outputChannel.appendLine(`[RTT] TCP 通道已连接 (127.0.0.1:${port})`);
        if (waveformVars.size > 0) {
            markWaveformFullSync();
            if (waveformPanel) {
                // 面板已存在：扩展端刚清空缓存，通知 WebView 清空旧数据
                waveformPanel.webview.postMessage(waveformInitMessage(true));
            } else {
                createOrShowWaveform();
            }
            ensureWaveformTimer();
        }
        await prepareRTTFlagControl();
        updateWaveformTransportMode('RTT 已连接');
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
                updateWaveformTransportMode('RTT 自动重新初始化');
                tryConnectRTTServer(port);
                outputChannel.appendLine('[RTT] 自动重新初始化完成。若仍无数据请检查：');
                outputChannel.appendLine('[RTT]   1. 固件是否已重新编译并烧录（RTT_WATCH_COUNT 是否已更新）');
                outputChannel.appendLine('[RTT]   2. RTT_Watch_Update() 是否在周期性调用');
                outputChannel.appendLine('[RTT]   3. SEGGER_RTT_Conf.h 中 BUFFER_SIZE_UP 是否足够大（默认 512，高频可调到 1024～4096）');
                outputChannel.appendLine(
                    '[RTT]   4. SWD 频率是否过低（0 会沿用当前 target 默认速度，建议设置 4000~20000）'
                );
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
    if (!waveformPanel || !waveformWebviewReady || waveformVars.size === 0 || waveformPaused) { return; }
    if (waveformFullSyncPending) {
        waveformSentCount.clear();
        waveformFullSyncPending = false;
    }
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

function markWaveformFullSync(): void {
    waveformSentCount.clear();
    waveformFullSyncPending = true;
}

function getWaveformHTML(): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        *{box-sizing:border-box}
        html,body{height:100%;overscroll-behavior:none}
        body{margin:0;padding:0;background:#1e1e1e;color:#c8c8c8;font:12px "Segoe UI","Microsoft YaHei",Consolas,monospace;overflow:hidden;display:flex;flex-direction:column;height:100vh}
        #toolbar{display:flex;flex-direction:column;gap:5px;padding:5px 7px 6px;background:linear-gradient(180deg,#29292c,#232326);border-bottom:1px solid #3a3a3e;flex-shrink:0;position:relative;z-index:20}
        .toolbar-row{display:flex;align-items:center;gap:5px;min-width:0}
        .channels-row{min-height:25px}
        #varlist{display:flex;align-items:center;gap:5px;flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;white-space:nowrap;scrollbar-width:thin;scrollbar-color:#555 transparent;padding:1px 0 2px}
        #varlist::-webkit-scrollbar{height:4px}
        #varlist::-webkit-scrollbar-thumb{background:#555;border-radius:2px}
        #varlist:empty{display:none}
        #hint{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#888;font-size:11px}
        #controlsRow{flex-wrap:wrap;align-items:center;gap:5px}
        .tool-group{display:flex;align-items:center;gap:4px;height:26px;padding:0 5px;background:#2d2d31;border:1px solid #3e3e43;border-radius:5px;flex:0 0 auto}
        .lbl{color:#999;font-size:10px;white-space:nowrap}
        #toolbar button{height:22px;min-width:28px;background:#38383d;color:#d0d0d0;border:1px solid #505057;padding:0 8px;cursor:pointer;font:11px "Segoe UI","Microsoft YaHei",Consolas,monospace;border-radius:4px;white-space:nowrap}
        #toolbar button:hover{background:#48484f;border-color:#686870}
        #toolbar button:active{background:#252529}
        #toolbar button.ac{background:#0b5d91;border-color:#147bb8;color:#fff}
        #toolbar button.icon{width:26px;min-width:26px;padding:0}
        #toolbar select,#toolbar input{flex:0 0 auto;height:22px;background:#202023;color:#d0d0d0;border:1px solid #505057;border-radius:4px;font:11px Consolas,monospace}
        #toolbar select{padding:0 4px}
        #win{width:62px;text-align:right;padding:0 5px}
        #win:focus,#toolbar select:focus{outline:1px solid #147bb8;border-color:#147bb8}
        .chip{display:flex;align-items:center;gap:5px;height:23px;max-width:290px;background:#313136;padding:0 6px 0 5px;border:1px solid #45454b;border-left:3px solid var(--chip-color,#888);border-radius:4px;font-size:11px;cursor:pointer;user-select:none;flex:0 0 auto;white-space:nowrap}
        .chip:hover{background:#3b3b41;border-color:#606068;border-left-color:var(--chip-color,#888)}
        .chip.off{opacity:0.35}
        #toolbar .chip .color{width:14px;height:14px;min-width:14px;padding:0;border:1px solid rgba(255,255,255,.35);border-radius:50%;background:transparent;cursor:pointer;overflow:hidden;flex-shrink:0}
        #toolbar .chip .color:hover{border-color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.18)}
        #toolbar .chip .color::-webkit-color-swatch-wrapper{padding:0}
        #toolbar .chip .color::-webkit-color-swatch{border:0;border-radius:50%}
        .chip .name{max-width:190px;overflow:hidden;text-overflow:ellipsis;color:#ddd}
        .chip .val{color:#9cdcfe;font-size:10px;display:inline-block;width:52px;overflow:hidden;text-align:right;font-variant-numeric:tabular-nums}
        .chip .rm{cursor:pointer;margin-left:1px;opacity:0.4;font-weight:bold;line-height:1}
        .chip .rm:hover{opacity:1;color:#ff6b6b}
        .status-group{display:flex;align-items:center;gap:9px;margin-left:auto;min-width:0;color:#888;font-size:10px;white-space:nowrap;padding:0 2px}
        #xinfo,#yinfo,#info{display:inline-block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
        #xinfo{min-width:58px}
        #yinfo{min-width:135px;max-width:205px}
        #info{width:78px;text-align:right}
        #moreWrap{position:relative;flex:0 0 auto}
        #moreMenu{display:none;position:absolute;right:0;top:29px;min-width:156px;padding:4px;background:#2c2c31;border:1px solid #55555d;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.45);z-index:100}
        #moreMenu.open{display:flex;flex-direction:column;gap:2px}
        #moreMenu button{width:100%;height:26px;text-align:left;border-color:transparent;background:transparent;padding:0 8px}
        #moreMenu button:hover{background:#414148;border-color:#56565e}
        #moreMenu .danger:hover{background:#5a2929;border-color:#874040;color:#ffd3d3}
        @media(max-width:560px){
            #toolbar{padding:4px 6px 5px;gap:4px}
            .status-group{gap:6px}
            #info{display:none}
            #yinfo{max-width:150px}
        }
        canvas{flex:1;display:block;width:100%;min-height:0;cursor:crosshair;touch-action:none}
    </style></head><body>
    <div id="toolbar">
        <div class="toolbar-row channels-row">
            <div id="varlist"></div>
            <span id="hint" title="图内滚轮以光标为锚点同时缩放 X/Y；X 轴区域只缩放 X；Y 轴区域只缩放 Y；Shift=仅X，Ctrl=仅Y">图内=光标锚点X+Y　X轴=仅X　Y轴=仅Y　点击色点改颜色　点击通道=暂停推送</span>
        </div>
        <div id="controlsRow" class="toolbar-row">
            <div class="tool-group">
                <span class="lbl">窗口</span><input id="win" type="number" value="2000" min="20" step="100" title="时间窗宽度(ms)，即 X 缩放级别">
            </div>
            <div class="tool-group">
                <span class="lbl">刷新</span><select id="ref" title="波形刷新间隔(ms)"><option value="16">16ms</option><option value="33" selected>33ms</option><option value="50">50ms</option><option value="100">100ms</option><option value="200">200ms</option><option value="500">500ms</option></select>
            </div>
            <div class="tool-group">
                <button id="pauseBtn" class="icon" onclick="togglePause()" title="暂停/继续">⏸</button>
                <button class="icon" onclick="zoomReset()" title="复位（X 自动跟随 + Y 自动缩放）">↺</button>
                <button id="scaleBtn" class="ac" onclick="toggleAutoScale()" title="Y 轴自动缩放">Y自动</button>
                <button id="scrollBtn" class="ac" onclick="toggleAutoScroll()" title="自动跟随最新数据">跟随</button>
            </div>
            <div class="tool-group">
                <select id="ysrc" title="Y 自动取样范围"><option value="visible">Y:可见</option><option value="all" selected>Y:全量</option></select>
            </div>
            <div class="tool-group">
                <button id="cursorBtn" onclick="toggleMeasureCursors()" title="显示/隐藏测量游标">游标</button>
            </div>
            <div class="status-group">
                <span id="xinfo"></span>
                <span id="yinfo"></span>
                <span id="info"></span>
            </div>
            <div id="moreWrap">
                <button id="moreBtn" class="icon" onclick="toggleMoreMenu(event)" title="更多操作">⋯</button>
                <div id="moreMenu" role="menu">
                    <button onclick="exportCSV();closeMoreMenu()">⬇ 导出 CSV</button>
                    <button onclick="clearTimeline();closeMoreMenu()">清时间轴</button>
                    <button class="danger" onclick="clearAllWaveforms();closeMoreMenu()">清全部通道</button>
                    <button onclick="clearMarkers();closeMoreMenu()">清除标记</button>
                </div>
            </div>
        </div>
    </div>
    <canvas id="c" title="图内滚轮：以光标为锚点同时缩放 X/Y；X 轴区域：仅缩放 X；Y 轴区域：仅缩放 Y"></canvas>
    <script>
    // SerialWork 风格通道配色：QColor::fromHsv(i*360/16, 240, 210)
    const colors=["#d20c0c","#d2550c","#d2a10c","#bbd20c","#6fd20c","#27d20c","#0cd23e","#0cd286","#0cd2d2","#0c8ad2","#0c3ed2","#230cd2","#6f0cd2","#b80cd2","#d20ca1","#d20c58"];
    let channelColors={};
    let varNames=[], timeSeries={}, values={};
    let visFlags={}, lastVals={};
    let latestT=-Infinity;
    let autoScroll=true, autoScale=true;
    let viewW=2000;              // 当前时间窗宽度（X 缩放级别，跟随/非跟随共用）
    let baselineRatio=1.0;       // 跟随锚点：最新数据在视窗中的相对位置 0~1（SerialWork baselineRatio）
    let viewLeft=-1;             // 非跟随模式下的左边界
    // 手动 Y 轴范围（autoScale 关闭时生效；null 表示尚未手动设定）
    let viewVMin=null, viewVMax=null;
    let yRangeSource='all';      // Y 自动取样范围: 'all' 整个缓冲(默认，缩放X时Y不跳) | 'visible' 可见窗口
    let dataVersion=0, allRangeVersion=-1, allVMin=null, allVMax=null;
    let dragging=false, dragStartX=0, dragStartY=0, dragStartLeft=0, dragStartVMin=null, dragStartVMax=null;
    let cursorX=-1, cursorY=-1;
    let axisHover='';
    let paused=false;
    let renderPending=false;
    let markers=[];
    let measureCursorsVisible=false;
    let measure={x1:0.25,x2:0.75,y1:0.35,y2:0.65};
    let cursorDrag=null;
    let chipsKey='';
    let chipRefs=new Map();
    let pps=0, rttLost=0, statsSeenAt=0;
    let lastDataTime='';

    function channelColor(name){
        const custom=channelColors[name];
        if(custom)return custom;
        const idx=varNames.indexOf(name);
        return colors[(idx<0?0:idx)%colors.length];
    }
    function applyChannelColor(name,color,persist){
        if(!/^#[0-9a-fA-F]{6}$/.test(color))return;
        channelColors[name]=color.toLowerCase();
        const ref=chipRefs.get(name);
        if(ref){
            ref.el.style.setProperty('--chip-color',channelColors[name]);
            if(ref.color&&ref.color.value!==channelColors[name])ref.color.value=channelColors[name];
        }
        requestDraw();
        if(persist)vscode.postMessage({type:'setColor',name:name,color:channelColors[name]});
    }

    function resize(){
        const c=document.getElementById('c'),dpr=window.devicePixelRatio||1;
        const cw=c.clientWidth||window.innerWidth, ch=c.clientHeight||(window.innerHeight-40);
        c.width=Math.round(cw*dpr);c.height=Math.round(ch*dpr);
        const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
        requestDraw();
    }
    window.onresize=resize;resize();
    if(window.ResizeObserver){
        new ResizeObserver(resize).observe(document.getElementById('c'));
    }

    function canvasPoint(e){
        const c=document.getElementById('c'),r=c.getBoundingClientRect();
        const tr=c.getContext('2d').getTransform();
        const sx=Math.abs(tr.a)||1,sy=Math.abs(tr.d)||1;
        return {
            x:(e.clientX-r.left)*(c.width/(r.width||1))/sx,
            y:(e.clientY-r.top)*(c.height/(r.height||1))/sy
        };
    }

    function plotBounds(){
        const c=document.getElementById('c');
        const w=c.clientWidth||window.innerWidth,h=c.clientHeight||(window.innerHeight-40);
        const pl=55,pr=w-15,pt=10,pb=h-30;
        return {w:w,h:h,pl:pl,pr:pr,pt:pt,pb:pb,pw:pr-pl,ph:pb-pt};
    }
    function axisZone(p,b){
        if(p.x>=b.pl&&p.x<=b.pr&&p.y>b.pb)return 'x';
        if(p.x<b.pl&&p.y>=b.pt&&p.y<=b.pb)return 'y';
        return '';
    }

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
        const value=Math.abs(ms);
        if(value<10) return ms.toFixed(2)+'ms';
        if(value<100) return ms.toFixed(1)+'ms';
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

        // 显示窗口与缩放/拖拽/标记共用同一份计算（winRange），
        // 保证「看到的窗口」和「缩放的基准窗口」完全一致，否则滚动时画面会跳
        const win=winRange();
        const tLeft=win.tLeft,tRight=win.tRight;
        if(tRight<=tLeft)return;

        // Y 范围：手动范围（viewVMin/viewVMax）优先，否则按可见通道自动缩放 5% 边距
        const yr=viewRange(tLeft,tRight);
        if(!yr){ctx.fillStyle='#555';ctx.fillText('等待数据...',20,30);return;}
        const vmin=yr.min,vmax=yr.max;
        updateXInfo(tRight-tLeft);
        updateYInfo(vmin,vmax);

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
        // X 轴刻度：绝对时间 + 1/2/5×10^k 步长，网格线随数据一起滚动
        // （旧实现把刻度写成"相对左边界"的偏移，所以波形在动、X 轴却纹丝不动）
        const xspan=tRight-tLeft;
        if(xspan>0){
            const rawStep=xspan/6;
            const mag=Math.pow(10,Math.floor(Math.log10(rawStep)));
            const nm=rawStep/mag;
            const xstep=(nm<=1?1:nm<=2?2:nm<=5?5:10)*mag;
            const useSec=xstep>=1000;
            const kUnit=useSec?0.001:1;
            const dec=useSec?(xstep>=10000?0:1):(xstep>=1?0:(xstep>=0.1?1:2));
            const first=Math.ceil(tLeft/xstep)*xstep;
            for(let k=0;k<300;k++){
                const t=first+k*xstep;
                if(t>tRight+1e-9)break;
                const x=X(t);
                ctx.beginPath();ctx.moveTo(x,pt);ctx.lineTo(x,pb);ctx.stroke();
                ctx.fillText((t*kUnit).toFixed(dec)+(useSec?'s':'ms'),x-14,pb+12);
            }
        }
        ctx.fillStyle='#888';ctx.fillText('时间',w/2-12,h-4);

        // 通道曲线
        const GAP_MS=200;
        for(let vi=0;vi<vis.length;vi++){
            const name=vis[vi],d=values[name],ts=timeSeries[name];
            if(!d||!ts||d.length<2)continue;
            const color=channelColor(name);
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

        // 示波器测量游标：X1/X2 测时间，Y1/Y2 测幅值
        if(measureCursorsVisible){
            const cx1=pl+pw*measure.x1,cx2=pl+pw*measure.x2;
            const cy1=pt+ph*measure.y1,cy2=pt+ph*measure.y2;
            ctx.save();ctx.lineWidth=1;ctx.setLineDash([8,4]);
            ctx.strokeStyle='rgba(34,211,238,0.95)';
            ctx.beginPath();ctx.moveTo(cx1,pt);ctx.lineTo(cx1,pb);ctx.stroke();
            ctx.beginPath();ctx.moveTo(cx2,pt);ctx.lineTo(cx2,pb);ctx.stroke();
            ctx.strokeStyle='rgba(245,158,11,0.95)';
            ctx.beginPath();ctx.moveTo(pl,cy1);ctx.lineTo(pr,cy1);ctx.stroke();
            ctx.beginPath();ctx.moveTo(pl,cy2);ctx.lineTo(pr,cy2);ctx.stroke();
            ctx.setLineDash([]);

            const t1=tLeft+measure.x1*(tRight-tLeft);
            const t2=tLeft+measure.x2*(tRight-tLeft);
            const v1=vmax-measure.y1*(vmax-vmin);
            const v2=vmax-measure.y2*(vmax-vmin);
            const dt=Math.abs(t2-t1),dv=Math.abs(v2-v1);

            ctx.font='10px Consolas,monospace';
            ctx.fillStyle='rgba(20,30,34,0.94)';
            ctx.strokeStyle='rgba(34,211,238,0.9)';
            ctx.fillRect(pl+5,pt+5,208,34);ctx.strokeRect(pl+5,pt+5,208,34);
            ctx.fillStyle='#67e8f9';
            ctx.fillText('X1 '+fmtMs(t1),pl+10,pt+18);
            ctx.fillText('X2 '+fmtMs(t2),pl+88,pt+18);
            ctx.fillText('Δt '+fmtMs(dt),pl+166,pt+18);
            ctx.fillStyle='#bae6fd';ctx.fillText('拖动青色竖线调整时间游标',pl+10,pt+32);

            const ybw=206,ybx=pr-ybw-5;
            ctx.fillStyle='rgba(34,25,15,0.94)';
            ctx.strokeStyle='rgba(245,158,11,0.9)';
            ctx.fillRect(ybx,pt+5,ybw,34);ctx.strokeRect(ybx,pt+5,ybw,34);
            ctx.fillStyle='#fbbf24';
            ctx.fillText('Y1 '+v1.toFixed(3),ybx+5,pt+18);
            ctx.fillText('Y2 '+v2.toFixed(3),ybx+88,pt+18);
            ctx.fillText('ΔY '+dv.toFixed(3),ybx+170,pt+18);
            ctx.fillStyle='#fde68a';ctx.fillText('拖动黄色横线调整幅值游标',ybx+5,pt+32);

            ctx.fillStyle='#22d3ee';ctx.fillText('X1',cx1+4,pt+52);
            ctx.fillText('X2',cx2+4,pt+52);
            ctx.fillStyle='#f59e0b';ctx.fillText('Y1',pr-20,cy1-4);
            ctx.fillText('Y2',pr-20,cy2-4);
            ctx.restore();
        }

        // 双击标记（SerialWork 风格：红点 + 说明框）
        for(let mi=0;mi<markers.length;mi++){
            const mk=markers[mi],x=X(mk.x),y=Y(mk.y);
            ctx.fillStyle='#ff5050';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
            ctx.fillStyle='rgba(45,45,50,0.92)';ctx.strokeStyle='rgba(100,150,255,0.7)';
            const mw=140,mh=34;
            ctx.fillRect(x+6,y-mh-4,mw,mh);ctx.strokeRect(x+6,y-mh-4,mw,mh);
            ctx.fillStyle='#f0f0f0';ctx.font='10px Consolas,monospace';
            ctx.fillText('X: '+fmtMs(mk.x),x+12,y-mh+5);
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
            ctx.fillText('X: '+fmtMs(ct),cursorX+12,cursorY-8);
            ctx.fillText('Y: '+cv.toFixed(3),cursorX+12,cursorY+8);
        }
        // 坐标轴独立缩放时显示穿过鼠标位置的基准线，缩放过程中该线保持不动。
        if(axisHover==='x'&&cursorX>=pl&&cursorX<=pr){
            ctx.save();ctx.strokeStyle='rgba(34,211,238,0.72)';ctx.lineWidth=1;ctx.setLineDash([5,4]);
            ctx.beginPath();ctx.moveTo(cursorX,pt);ctx.lineTo(cursorX,pb);ctx.stroke();ctx.restore();
        }else if(axisHover==='y'&&cursorY>=pt&&cursorY<=pb){
            ctx.save();ctx.strokeStyle='rgba(245,158,11,0.72)';ctx.lineWidth=1;ctx.setLineDash([5,4]);
            ctx.beginPath();ctx.moveTo(pl,cursorY);ctx.lineTo(pr,cursorY);ctx.stroke();ctx.restore();
        }

        // 帧率来自 RTT 帧序号，与启用通道数无关；放在 X 轴刻度上方避免遮挡。
        const fmtLost=function(n){
            if(n>=1e9)return (n/1e9).toFixed(1)+'G';
            if(n>=1e6)return (n/1e6).toFixed(1)+'M';
            if(n>=1e4)return (n/1e3).toFixed(1)+'k';
            return String(n);
        };
        const rateText=Math.round(pps)+' pps'+(rttLost?' · L'+fmtLost(rttLost):'');
        const badgeY=Math.max(pt+4,h-49);
        ctx.fillStyle='rgba(50,50,50,0.85)';ctx.fillRect(w-128,badgeY,120,19);
        ctx.fillStyle=rttLost?'#ff8080':'#fff';ctx.font='10px Consolas,monospace';
        ctx.fillText(rateText,w-124,badgeY+13);

        if(lastDataTime){document.getElementById('info').textContent='最新: '+lastDataTime;}
    }

    // —— 交互：滚轮缩放 / 拖拽平移（自动跟随关闭时）/ 双击标记 ——
    const canvas=document.getElementById('c');
    canvas.onwheel=function(e){
        e.preventDefault();
        const b=plotBounds(),p=canvasPoint(e);
        // 按滚轮增量换算缩放系数：传统滚轮一格≈1.16x；触控板平滑滚动是小增量高频事件，
        // 若每帧固定 1.2x 会瞬间放大几十倍，观感就是画面在乱跳
        const dy=e.deltaY;
        let zf;
        if(dy===0)return;
        if(e.deltaMode===1)zf=dy>0?1.2:1/1.2;
        else zf=Math.pow(1.0015,dy);
        zf=Math.max(0.5,Math.min(2,zf));
        const mx=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
        const my=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
        const zone=axisZone(p,b);

        // X 轴区域：只缩放 X，Y 范围完全不变，鼠标下的时间点固定不动。
        if(zone==='x'){ zoomXAt(zf,mx,true); requestDraw(); return; }
        // Y 轴区域：只缩放 Y，X 范围完全不变，鼠标下的幅值点固定不动。
        if(zone==='y'){ zoomYAt(zf,my,true); requestDraw(); return; }

        // Ctrl/Cmd+滚轮：仅缩放 Y（可选，用于单独调幅值）
        if(e.ctrlKey||e.metaKey){ zoomYAt(zf,my,true); requestDraw(); return; }
        // Shift+滚轮：仅缩放 X（可选，用于单独调时间窗）
        if(e.shiftKey){ zoomXAt(zf,mx,true); requestDraw(); return; }

        // 图内滚轮：X、Y 都以光标为锚点同时缩放，鼠标下的采样点保持不动。
        zoomXAt(zf,mx,true);
        zoomYAt(zf,my,true);
        requestDraw();
    };
    // 当前视窗左右边界（唯一来源：draw / 缩放 / 拖拽 / 双击标记 全部用它）
    // 跟随模式：最新数据固定在视窗 baselineRatio 处，左边界按 SerialWork 规则不小于 0（宽度不变）
    // 非跟随模式：使用固定左边界 viewLeft；未设定时保持「最新数据贴右边界」
    function winRange(){
        if(!isFinite(latestT))return {tLeft:0,tRight:viewW};
        let left;
        if(autoScroll)left=latestT-viewW*baselineRatio;
        else left=(viewLeft<0)?Math.max(0,latestT-viewW):viewLeft;
        if(left<0)left=0;
        return {tLeft:left,tRight:left+viewW};
    }
    function curTLeft(){ return winRange().tLeft; }
    function curTRight(){ return winRange().tRight; }
    // X 轴缩放。anchorAtCursor=true 时严格保持鼠标下的时间位置不变；
    // 若与跟随锚点兼容则继续跟随，否则切换为手动窗口，避免锚点被 clamp 拉走。
    function zoomXAt(zf,mx,anchorAtCursor){
        const win=winRange();
        const newW=Math.min(600000,Math.max(20,viewW*zf));
        if(anchorAtCursor){
            const anchorT=win.tLeft+mx*(win.tRight-win.tLeft);
            const nextLeft=anchorT-mx*newW;
            viewW=newW;
            if(autoScroll){
                const nextRatio=(latestT-nextLeft)/newW;
                if(nextRatio>=0&&nextRatio<=1){
                    baselineRatio=nextRatio;
                }else{
                    autoScroll=false;
                    viewLeft=Math.max(0,nextLeft);
                    updateScrollBtn();
                }
            }else{
                viewLeft=Math.max(0,nextLeft);
            }
        }else if(autoScroll){
            viewW=newW;
        }else{
            const cT=win.tLeft+mx*(win.tRight-win.tLeft);
            viewW=newW;
            viewLeft=Math.max(0,cT-mx*newW);
        }
        updateWinBox();
    }
    // Y 轴缩放。anchorAtCursor=true 时以鼠标下的幅值点为锚点，并自动退出 Y 自动范围。
    function zoomYAt(zf,my,anchorAtCursor){
        const win=winRange();
        const vr=viewRange(win.tLeft,win.tRight);
        if(!vr)return;
        if(autoScale){
            if(!anchorAtCursor)return;
            viewVMin=vr.min;viewVMax=vr.max;
            autoScale=false;updateScaleBtn();
        }
        const curMin=viewVMin===null?vr.min:viewVMin;
        const curMax=viewVMax===null?vr.max:viewVMax;
        const nr=Math.max(1e-12,(curMax-curMin)*zf);
        if(anchorAtCursor){
            const cV=curMax-my*(curMax-curMin);
            viewVMax=cV+my*nr;
            viewVMin=viewVMax-nr;
        }else{
            const cV=(curMin+curMax)/2;
            viewVMin=cV-nr/2;viewVMax=cV+nr/2;
        }
    }
    canvas.onmousedown=function(e){
        const p=canvasPoint(e),b=plotBounds();
        if(measureCursorsVisible&&p.x>=b.pl&&p.x<=b.pr&&p.y>=b.pt&&p.y<=b.pb){
            const px1=b.pl+b.pw*measure.x1,px2=b.pl+b.pw*measure.x2;
            const py1=b.pt+b.ph*measure.y1,py2=b.pt+b.ph*measure.y2;
            const hits=[
                {kind:'x1',d:Math.abs(p.x-px1)},
                {kind:'x2',d:Math.abs(p.x-px2)},
                {kind:'y1',d:Math.abs(p.y-py1)},
                {kind:'y2',d:Math.abs(p.y-py2)}
            ].sort(function(a,c){return a.d-c.d;});
            if(hits[0].d<=8){cursorDrag=hits[0].kind;dragging=false;return;}
        }
        dragging=true;dragStartX=p.x;dragStartY=p.y;
        dragStartLeft=curTLeft();
        const vr=viewRange(dragStartLeft,curTRight());
        dragStartVMin=vr?vr.min:null;dragStartVMax=vr?vr.max:null;
    };
    canvas.onmouseup=function(){dragging=false;cursorDrag=null;};
    window.addEventListener('mouseup',function(){dragging=false;cursorDrag=null;});
    canvas.onmouseleave=function(){dragging=false;cursorDrag=null;cursorX=-1;cursorY=-1;axisHover='';canvas.style.cursor='crosshair';requestDraw();};
    canvas.onmousemove=function(e){
        const p=canvasPoint(e),b=plotBounds();
        cursorX=p.x;cursorY=p.y;
        axisHover=axisZone(p,b);
        if(cursorDrag){
            if(cursorDrag==='x1')measure.x1=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
            if(cursorDrag==='x2')measure.x2=Math.max(0,Math.min(1,(p.x-b.pl)/b.pw));
            if(cursorDrag==='y1')measure.y1=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
            if(cursorDrag==='y2')measure.y2=Math.max(0,Math.min(1,(p.y-b.pt)/b.ph));
            requestDraw();return;
        }
        if(dragging){
            const newLeft=dragStartLeft-(p.x-dragStartX)/b.pw*viewW;
            if(autoScroll){
                // 跟随模式：拖拽 = 调整锚点比例（最新数据始终留在视野内，clamp 0~1）
                baselineRatio=Math.max(0,Math.min(1,(latestT-newLeft)/viewW));
            }else{
                viewLeft=Math.max(0,newLeft);
            }
            // 仅「Y自动」关闭时允许拖拽平移 Y
            if(!autoScale&&dragStartVMin!==null){
                const dy=(p.y-dragStartY)/b.ph*(dragStartVMax-dragStartVMin);
                viewVMin=dragStartVMin+dy;viewVMax=dragStartVMax+dy;
            }
        }
        let cv=axisHover==='x'?'ew-resize':axisHover==='y'?'ns-resize':'crosshair';
        if(measureCursorsVisible&&p.x>=b.pl&&p.x<=b.pr&&p.y>=b.pt&&p.y<=b.pb){
            const px1=b.pl+b.pw*measure.x1,px2=b.pl+b.pw*measure.x2;
            const py1=b.pt+b.ph*measure.y1,py2=b.pt+b.ph*measure.y2;
            if(Math.min(Math.abs(p.x-px1),Math.abs(p.x-px2))<=8)cv='col-resize';
            else if(Math.min(Math.abs(p.y-py1),Math.abs(p.y-py2))<=8)cv='row-resize';
        }
        if(canvas.style.cursor!==cv)canvas.style.cursor=cv;
        requestDraw();
    };
    canvas.ondblclick=function(e){
        const p=canvasPoint(e),b=plotBounds();
        if(p.x<b.pl||p.x>b.pr||p.y<b.pt||p.y>b.pb)return;
        const tl=curTLeft(), tRange=viewW;
        const vr=calcVMinMax();
        if(!vr)return;
        const ct=tl+(p.x-b.pl)/b.pw*tRange;
        const cv=vr.max-(p.y-b.pt)/b.ph*(vr.max-vr.min);
        markers.push({x:ct,y:cv});
        requestDraw();
    };

    function calcVMinMax(){
        return viewRange(curTLeft(),curTRight());
    }

    // Y 自动取样范围 = 整个缓冲区（SerialWork 的做法）。按 dataVersion 缓存，避免每帧全量遍历。
    function allDataRange(){
        if(allRangeVersion!==dataVersion){
            allRangeVersion=dataVersion;
            let mn=Infinity,mx=-Infinity;
            for(let i=0;i<varNames.length;i++){
                const n=varNames[i];
                if(visFlags[n]===false)continue;
                const d=values[n];
                if(!d)continue;
                for(let k=0;k<d.length;k++){const v=d[k];if(v<mn)mn=v;if(v>mx)mx=v;}
            }
            allVMin=isFinite(mn)?mn:null;allVMax=isFinite(mx)?mx:null;
        }
        return allVMin===null?null:{min:allVMin,max:allVMax};
    }
    // 可见通道的 Y 范围：yRangeSource='all' 时取整个缓冲，否则取 [tl,tr] 可见窗口
    function dataVMinMax(tl,tr){
        if(yRangeSource==='all')return allDataRange();
        const vis=varNames.filter(function(n){return visFlags[n]!==false;});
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
    // 实际绘制用范围：手动（autoScale 关闭且已设定）优先，否则自动（5% 边距）
    function effectiveVMinMax(tl,tr){
        if(!autoScale&&viewVMin!==null&&viewVMax!==null)return {min:viewVMin,max:viewVMax};
        const r=dataVMinMax(tl,tr);
        if(!r)return null;
        if(autoScale){const m=((r.max-r.min)||1)*0.05;return {min:r.min-m,max:r.max+m};}
        return r;
    }
    function viewRange(tl,tr){
        const r=effectiveVMinMax(tl,tr);
        if(!r)return null;
        if(r.max<=r.min)return {min:r.min-1,max:r.max+1};
        return r;
    }
    function updateYInfo(vmin,vmax){
        const el=document.getElementById('yinfo');
        if(!el)return;
        const t=(autoScale?('Y自动'+(yRangeSource==='all'?'/全量 ':'/可见 ')):'Y手动 ')+vmin.toFixed(2)+' ~ '+vmax.toFixed(2);
        if(el.textContent!==t)el.textContent=t;
    }
    function updateXInfo(span){
        const el=document.getElementById('xinfo');
        if(!el)return;
        const t='X '+Math.round(span)+'ms';
        if(el.textContent!==t)el.textContent=t;
    }

    // 暂停按钮：状态变化时同步切换图标（⏸/▶）、标题与高亮
    function updatePauseBtn(){
        const b=document.getElementById('pauseBtn');
        if(!b)return;
        b.textContent=paused?'▶':'⏸';
        b.className=paused?'ac':'';
        b.title=paused?'继续':'暂停';
    }
    function togglePause(){paused=!paused;vscode.postMessage({type:'togglePause'});updatePauseBtn();}
    function zoomReset(){autoScroll=true;baselineRatio=1.0;viewLeft=-1;autoScale=true;viewVMin=null;viewVMax=null;updateScrollBtn();updateScaleBtn();requestDraw();}
    function updateScaleBtn(){document.getElementById('scaleBtn').className=autoScale?'ac':'';}
    function toggleAutoScale(){
        autoScale=!autoScale;
        if(!autoScale){
            // 关闭自动缩放：以当前显示的 Y 范围作为手动初始范围，避免画面跳变
            const r=dataVMinMax(curTLeft(),curTRight());
            if(r){const m=((r.max-r.min)||1)*0.05;viewVMin=r.min-m;viewVMax=r.max+m;}
        }
        updateScaleBtn();requestDraw();
    }
    // 跟随开关：开启时按当前画面反推锚点比例（不跳变），关闭时把当前窗口固化成 viewLeft/viewW
    function toggleAutoScroll(){
        if(autoScroll){
            viewLeft=curTLeft();
            autoScroll=false;
        }else{
            baselineRatio=Math.max(0,Math.min(1,(latestT-curTLeft())/viewW));
            autoScroll=true;
        }
        updateScrollBtn();requestDraw();
    }
    function updateScrollBtn(){document.getElementById('scrollBtn').className=autoScroll?'ac':'';}
    function updateWinBox(){const wi=document.getElementById('win');if(wi)wi.value=Math.round(viewW);}
    function toggleVis(name){
        visFlags[name]=visFlags[name]===false?true:false;
        vscode.postMessage({type:'visibility',name:name,visible:visFlags[name]!==false});
        dataVersion++;updateChips();requestDraw();
    }
    function clearMarkers(){markers=[];requestDraw();}
    function resetLocalTimeline(){
        values={};timeSeries={};lastVals={};latestT=-Infinity;viewLeft=-1;
        allRangeVersion=-1;allVMin=null;allVMax=null;pps=0;rttLost=0;statsSeenAt=0;lastDataTime='';
        dataVersion++;
    }
    function clearTimeline(){
        resetLocalTimeline();vscode.postMessage({type:'clear'});
        requestDraw();updateChips();
    }
    function clearAllWaveforms(){
        if(!confirm('清除所有波形通道和采样数据？'))return;
        resetLocalTimeline();markers=[];varNames=[];visFlags={};channelColors={};chipsKey='';chipRefs.clear();
        vscode.postMessage({type:'clearAll'});
        requestDraw();updateChips();
    }
    function updateCursorBtn(){const b=document.getElementById('cursorBtn');if(b)b.className=measureCursorsVisible?'ac':'';}
    function toggleMeasureCursors(){
        measureCursorsVisible=!measureCursorsVisible;
        if(!measureCursorsVisible)cursorDrag=null;
        updateCursorBtn();requestDraw();
    }
    function closeMoreMenu(){
        const menu=document.getElementById('moreMenu');
        if(menu)menu.classList.remove('open');
    }
    function toggleMoreMenu(ev){
        if(ev)ev.stopPropagation();
        const menu=document.getElementById('moreMenu');
        if(menu)menu.classList.toggle('open');
    }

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
        // 仅在变量集合变化时重建 DOM。此前每帧 data 更新都重建 innerHTML，
        // 元素在 mousedown/mouseup 之间被替换导致 click 丢失，表现为"更新时点不动/隐藏不了"。
        const key=varNames.join('\u0001');
        if(key!==chipsKey){
            chipsKey=key;chipRefs=new Map();
            d.innerHTML='';
            for(let i=0;i<varNames.length;i++){
                const n=varNames[i];
                const div=document.createElement('div');
                div.className='chip';
                div.title='点击暂停/启用该变量（同时停发对应 RTT 数据）；点击左侧色点修改通道颜色';
                const initialColor=channelColor(n);
                div.style.setProperty('--chip-color',initialColor);
                const colorInput=document.createElement('input');
                colorInput.type='color';colorInput.className='color';colorInput.value=initialColor;
                colorInput.title='修改通道颜色';colorInput.setAttribute('aria-label','修改 '+n+' 的颜色');
                colorInput.addEventListener('click',function(ev){ev.stopPropagation();});
                colorInput.addEventListener('mousedown',function(ev){ev.stopPropagation();});
                colorInput.addEventListener('input',function(){applyChannelColor(n,colorInput.value,false);});
                colorInput.addEventListener('change',function(){applyChannelColor(n,colorInput.value,true);});
                div.appendChild(colorInput);
                const label=document.createElement('span');
                label.className='name';label.textContent=n;
                div.appendChild(label);
                const val=document.createElement('span');val.className='val';div.appendChild(val);
                const rm=document.createElement('span');rm.className='rm';rm.textContent='x';div.appendChild(rm);
                div.addEventListener('click',function(){toggleVis(n);});
                rm.addEventListener('click',function(ev){ev.stopPropagation();rmv(n);});
                d.appendChild(div);
                chipRefs.set(n,{el:div,val:val,color:colorInput});
            }
        }
        // 只更新数值文本与隐藏状态，不触碰 DOM 结构
        for(let i=0;i<varNames.length;i++){
            const n=varNames[i],ref=chipRefs.get(n);
            if(!ref)continue;
            const cls=visFlags[n]===false?'chip off':'chip';
            if(ref.el.className!==cls)ref.el.className=cls;
            const v=(lastVals[n]!==undefined)?lastVals[n].toFixed(3):'--';
            if(ref.val.textContent!==v)ref.val.textContent=v;
            const color=channelColor(n);
            if(ref.el.style.getPropertyValue('--chip-color')!==color)ref.el.style.setProperty('--chip-color',color);
            if(ref.color&&ref.color.value!==color)ref.color.value=color;
        }
    }
    function rmv(name){vscode.postMessage({type:'remove',name:name});}

    const vscode=acquireVsCodeApi();
    window.addEventListener('message',function(e){
        const msg=e.data;
        if(msg.type==='init'){
            varNames=msg.names;
            channelColors={};
            if(msg.colors&&typeof msg.colors==='object'&&!Array.isArray(msg.colors)){
                for(const [name,color] of Object.entries(msg.colors)){
                    if(/^#[0-9a-fA-F]{6}$/.test(String(color)))channelColors[name]=String(color).toLowerCase();
                }
            }
            if(msg.clear){values={};timeSeries={};lastVals={};latestT=-Infinity;dataVersion++;}
            if(Array.isArray(msg.disabledNames)){
                const disabled=new Set(msg.disabledNames);
                for(const name of varNames){visFlags[name]=!disabled.has(name);}
            }
            for(const key of Object.keys(values)){if(!varNames.includes(key)){delete values[key];}}
            for(const key of Object.keys(timeSeries)){if(!varNames.includes(key)){delete timeSeries[key];}}
            if(typeof msg.paused==='boolean'){paused=msg.paused;updatePauseBtn();}
            dataVersion++;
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
                }
                lastDataTime=new Date().toLocaleTimeString();
                dataVersion++;
                updateChips();
                requestDraw();
            }
        }
        if(msg.type==='stats'){
            pps=Number.isFinite(msg.fps)?msg.fps:0;
            rttLost=Number.isFinite(msg.lost)?msg.lost:0;
            statsSeenAt=Date.now();
            requestDraw();
        }
        if(msg.type==='paused'){paused=msg.paused;updatePauseBtn();if(!paused)requestDraw();}
    });

    // 后端每 500 ms 用固件序号统计一次；超过 1.5 s 没有统计则显示 0。
    setInterval(function(){
        if(statsSeenAt&&Date.now()-statsSeenAt>1500)pps=0;
        if(!paused)requestDraw();
    },1000);

    document.getElementById('win').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=20){viewW=Math.min(600000,v);requestDraw();}
    });

    document.getElementById('ysrc').addEventListener('change',function(){
        yRangeSource=this.value==='all'?'all':'visible';
        requestDraw();
    });

    document.getElementById('ref').addEventListener('change',function(){
        const v=parseInt(this.value);
        if(v&&v>=16){vscode.postMessage({type:'setRefresh',ms:v});}
    });

    document.addEventListener('click',function(e){
        const wrap=document.getElementById('moreWrap');
        if(wrap&&!wrap.contains(e.target))closeMoreMenu();
    });
    document.addEventListener('keydown',function(e){
        if(e.key==='Escape')closeMoreMenu();
    });

    // 工具栏上的下拉框/输入框不允许被滚轮改值：避免光标停在工具栏时"滚轮居然在改配置"
    document.addEventListener('wheel',function(e){
        const t=e.target;
        if(t&&(t.tagName==='SELECT'||t.tagName==='INPUT'))e.preventDefault();
    },{passive:false});

    requestDraw();
    updateChips();
    updatePauseBtn();
    updateCursorBtn();
    updateWinBox();
    vscode.postMessage({type:'ready'});
    </script></body></html>`;
}

function createOrShowWaveform(): void {
    waveformMaxPoints = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.waveformMaxPoints', 5000);
    waveformRefreshMs = Math.max(16, Math.min(1000, vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.waveformRefreshMs', 100)));
    if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
    if (waveformPanel) {
        waveformPanel.reveal();
        ensureWaveformTimer();
        updateWaveformTransportMode('波形面板显示');
        return;
    }
    // 全新面板：WebView 状态为空，重置推送计数以便首帧发送全量数据
    waveformWebviewReady = false;
    markWaveformFullSync();

    waveformPanel = vscode.window.createWebviewPanel('rttWaveform', 'RTT 波形', vscode.ViewColumn.Two, { enableScripts: true, retainContextWhenHidden: true });
    // 必须先注册消息监听，再加载 HTML。页面可能在两条语句之间立即发出 ready，
    // 如果先设置 html 就会偶发漏掉 ready，导致首帧数据被前端丢弃。
    waveformPanel.webview.onDidReceiveMessage(msg => {
        if (msg.type === 'ready') {
            // WebView 已就绪，补发 init（HTML 加载完成前发送的 init 可能丢失）。
            // 同时重置推送计数：加载期间发送的数据消息会被丢弃，但计数已推进，
            // 必须清零才能让下一次推送把缓冲区的全量数据补发给前端。
            waveformWebviewReady = true;
            markWaveformFullSync();
            waveformPanel?.webview.postMessage(waveformInitMessage(true));
            ensureWaveformTimer();
            pushWaveformToWebView();
        }
        if (msg.type === 'togglePause') {
            waveformPaused = !waveformPaused;
            if (!waveformPaused) {
                // 恢复时强制全量刷新：暂停期间扩展端缓冲区可能已截断，增量计数与前端错位
                markWaveformFullSync();
            }
            waveformPanel?.webview.postMessage({ type: 'paused', paused: waveformPaused });
            outputChannel.appendLine(`[WAVEFORM] ${waveformPaused ? '暂停' : '继续'}`);
            if (!waveformPaused) {
                pushWaveformToWebView();
            }
            updateWaveformTransportMode(waveformPaused ? '波形暂停' : '波形继续');
        }
        if (msg.type === 'visibility' && typeof msg.name === 'string' && typeof msg.visible === 'boolean') {
            if (msg.visible) {
                waveformDisabledVars.delete(msg.name);
            } else {
                waveformDisabledVars.add(msg.name);
            }
            saveWaveformVars();
            updateWaveformTransportMode(`变量 ${msg.name} ${msg.visible ? '启用' : '暂停'}`);
        }
        if (msg.type === 'setColor' && typeof msg.name === 'string') {
            const color = normalizeHexColor(msg.color);
            if (color && waveformVars.has(msg.name)) {
                waveformChannelColors.set(msg.name, color);
                saveWaveformVars();
                outputChannel.appendLine(`[WAVEFORM] 通道 ${msg.name} 颜色: ${color}`);
            }
        }
        if (msg.type === 'setRefresh' && typeof msg.ms === 'number') {
            waveformRefreshMs = Math.max(16, Math.min(1000, Math.round(msg.ms)));
            if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
            ensureWaveformTimer();
            outputChannel.appendLine(`[WAVEFORM] 刷新间隔 ${waveformRefreshMs}ms`);
        }
        if (msg.type === 'clear') {
            // WebView "清除数据"：清空扩展端缓冲并让前端重置
            waveformData.clear();
            waveformTimes.clear();
            markWaveformFullSync();
            waveformPanel?.webview.postMessage(waveformInitMessage(true));
        }
        if (msg.type === 'clearAll') {
            waveformVars.clear();
            waveformDisabledVars.clear();
            waveformChannelColors.clear();
            waveformData.clear();
            waveformTimes.clear();
            waveformSentCount.clear();
            saveWaveformVars();
            void exportRTTConfig();
            waveformPanel?.webview.postMessage(waveformInitMessage(true));
            updateWaveformTransportMode('清空全部波形');
        }
        if (msg.type === 'remove' && msg.name) {
            waveformVars.delete(msg.name);
            waveformDisabledVars.delete(msg.name);
            waveformChannelColors.delete(msg.name);
            waveformData.delete(msg.name);
            waveformTimes.delete(msg.name);
            waveformSentCount.delete(msg.name);
            saveWaveformVars();
            void exportRTTConfig();
            waveformPanel?.webview.postMessage(waveformInitMessage());
            updateWaveformTransportMode(`移除变量 ${msg.name}`);
        }
    });
    
    waveformPanel.onDidDispose(() => { 
        waveformPanel = undefined; 
        waveformWebviewReady = false;
        if (waveformTimer) { clearInterval(waveformTimer); waveformTimer = undefined; }
        updateWaveformTransportMode('波形面板关闭');
    });
    
    waveformPanel.webview.html = getWaveformHTML();
    ensureWaveformTimer();
    updateWaveformTransportMode('波形面板创建');
}

// 确保波形推送定时器在运行。面板用 retainContextWhenHidden 常驻，但
// stopMonitoring() 会清掉定时器；若之后只在已存在的面板上补发 init，
// 数据会一直堆在缓冲区却没人推给前端 → 表现为"有 RTT 数据但无波形"。
function ensureWaveformTimer(): void {
    if (!waveformPanel || waveformTimer) { return; }
    waveformTimer = setInterval(() => {
        if (!waveformPanel || !waveformWebviewReady || waveformPaused) { return; }
        pushWaveformToWebView();
    }, waveformRefreshMs);
}

function stopMonitoring() {
    // 【稳定性优化】完全清理所有的事件句柄和定时器，防内存泄漏
    syncRTTFlagState('停止监控', true);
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
    monitorGeneration++;
    // 清空波形缓存，防止下次启动时混入旧数据
    waveformData.clear();
    waveformTimes.clear();
    markWaveformFullSync();
    wordCache.clear();
    rttPushFlagsAddress = 0;
    rttPushFlagWordCount = 1;
    rttVarIndices.clear();
    lastRTTFlagWords = [];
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

export async function deactivate(): Promise<void> {
    stopMonitoring();
    valueEditor?.dispose();
    await managedOpenOcd?.dispose();
    managedOpenOcd = undefined;
}
