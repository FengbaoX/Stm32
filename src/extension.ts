import * as vscode from 'vscode';
import { LatestWords, PollBudget } from './concurrentWatch';
import { LinkHealth } from './linkHealth';
import * as net from 'net';
import { RTT_MAGIC, RttFrameReader, RttSequence, rttHeaderReady } from './rttCore';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { getWaveformHTML } from './waveformView';
import { TelnetSession } from './telnetTransport';
import { writeRttFirmware, type FirmwareChannel } from './rttFirmware';
import { createVariableResolver, getElfResolutionStamp } from './gdbResolver';
import { getAllResolvedLeafs, type VariableInfo } from './variableModel';
import { LiveWatchProvider, WatchItem } from './watchTree';
import { decodeValue, encodeValue, readItemValue, decodeBinaryValue } from './valueCodec';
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
import { firmwareFiles, checkImage } from './firmwareFiles';
import { FlashTiming, flashProgressMessage, runOpenOcdFlash, type FlashCommandOptions, stripOpenOcdTelnetControls } from './flashCore';
import { normalizeHexColor } from './typeUtils';
import { buildMemoryReadRanges, batchCommands, parseBatchLine, c5Cpu, treeUpdateDelay } from './watchPollingCore';
import {
    describeDebugSession, launchTelnetPort, rttDataPort,
    inferDebugSessionDescriptor,
    OFFICIAL_DEBUG_TYPES,
    type DebugSessionDescriptor
} from './debugSessionCore';

const execFileAsync = util.promisify(cp.execFile);

let outputChannel: vscode.OutputChannel;

const latestWords = new LatestWords();
const pollBudget = new PollBudget();
let concurrentWatch = true;
let adaptivePolling = true;

function configureWatch() {
    const cfg = vscode.workspace.getConfiguration('openocdLiveWatch');
    concurrentWatch = cfg.get<boolean>('rtt.concurrentWatch', true);
    adaptivePolling = cfg.get<boolean>('rtt.adaptivePolling', true);
    pollBudget.reset();
    latestWords.clear();
}

let link = new LinkHealth();
let linkBar: vscode.StatusBarItem | undefined;
let telnet: TelnetSession | undefined;
let retryTimer: NodeJS.Timeout | undefined;
let streamRetry: NodeJS.Timeout | undefined;
let textRetry: NodeJS.Timeout | undefined;
let monitorElf: string | undefined;
let watchStart = 0;

function renderLink() {
    if (!linkBar) { return; }
    if (link.phase === 'idle') { linkBar.hide(); return; }
    const active = Boolean(lastRttSample && Date.now() - lastRttSample < 1500 && waveformActiveForPush());
    const state = active ? '采样中' : !rttEnabled ? '未连接' : !waveformActiveForPush() ? '暂停' :
        probeWaiting || probeTimer ? '等待控制块' : '等待数据';
    const info = link.describe(performance.now(), cpuState, activePollingMode ?? '', state, active);
    linkBar.text = info.text;
    linkBar.tooltip = info.tooltip + (rttDataPortActive ? '\nRTT TCP ' + rttDataPortActive : '');
    linkBar.show();
}

function checkElf(): boolean {
    if (!monitorElf || monitorElf === elfIdentity()) { return true; }
    rttPushFlagsAddress = 0;
    stopMonitoring();
    link.phase = 'stale';
    renderLink();
    const warning = 'ELF 文件已变更，已停止旧地址读写。请确认板上固件版本后重新启动 Live Watch。';
    outputChannel.appendLine('[ELF] ' + warning);
    void vscode.window.showWarningMessage(warning);
    return false;
}

function elfIdentity() {
    const stamp = getElfResolutionStamp(currentElfPath);
    return stamp && currentElfPath + '|' + stamp;
}

let client: net.Socket | undefined;
let watchInterval: NodeJS.Timeout | undefined;
let managedOpenOcd: ManagedOpenOcd | undefined;
let watchList: VariableInfo[] = [];
let liveWatchProvider: LiveWatchProvider;
let currentElfPath = "";
const resolver = createVariableResolver(() => getGdbCommand(), message => outputChannel.appendLine(message));
let activeDebugSessionDescriptor: DebugSessionDescriptor | undefined;
let activePollingMode: 'batch' | 'text' | undefined;
let batchDapUnavailable = false;
let requestId = 0;
let batchId = 0;
const pendingReads = new Map<number, number>();
const pendingWrites = new Map<number, NodeJS.Timeout>();
let batchTotal = 0;
let batchErrors = 0;
let lastBatchStatus = '';
let batchDapTimeoutTimer: NodeJS.Timeout | undefined;
const expandedNodes = new Set<string>();
let targetPrefix = '';
let cpuState = 'unknown';
let verboseSamples = false;
let nextSampleAt = 0;
let sampleRounds = 0;
const dirtyValues = new Set<VariableInfo>();
let lastTreeUpdate = 0;
let refreshTimer: NodeJS.Timeout | undefined;
// 常驻变量编辑器（createInputBox）：回车写入后保持打开，可连续修改，Esc 关闭
let valueEditor: vscode.InputBox | undefined;
let valueEditorNode: WatchItem | undefined;
// Telnet 模式读取到的 32 位字缓存（支持跨字组装 64 位变量）
let wordCache = new Map<number, number>();
let queryIndex = 0;
const MAX_QUERIES_PER_CYCLE = 30;
// RTT 状态变量
let rttEnabled = false;
let lastRttSample = 0;
let rttHealthTimer: NodeJS.Timeout | undefined;
let rttRestarts = 0;
let rttDataPortActive = 0;
function clearRttHealthTimer() {
    clearTimeout(rttHealthTimer);
    rttHealthTimer = undefined;
}

let rttPollingActive: boolean | undefined;
let probeTimer: NodeJS.Timeout | undefined;
let probeId = 0;
let probeWaiting = false;
let rttStartupAt = 0;
let rttProbeWarning = false;

function cancelRttProbe() {
    clearTimeout(probeTimer);
    probeTimer = undefined;
    probeWaiting = false;
    probeId++;
}

// The MCU may sit at main for seconds. Hold at most one 12-byte read in flight.
// Only start draining the up-buffer after the TCP receiver is attached.
function probeRttHeader() {
    if (!client || client.destroyed || !rttSetupAddr || !waveformActiveForPush() || probeWaiting) { return; }
    probeWaiting = true;
    const id = ++probeId;
    client.write(`set olw_cb "OLWCB:${id}:[catch {${targetPrefix}read_memory 0x${rttSetupAddr.toString(16)} 32 3} olw_words]:$olw_words"\n`);
    probeTimer = setTimeout(() => {
        if (probeWaiting && id === probeId) { startRttReader('探测超时，兼容模式'); }
    }, 500);
}

function startRttReader(reason: string) {
    cancelRttProbe();
    if (!client || client.destroyed || !waveformActiveForPush()) { return; }
    const poll = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.pollInterval', 1);
    client.write(`rtt start\nrtt polling_interval ${poll}\n`);
    rttPollingActive = true;
    lastRTTFlagWords = [];
    syncRTTFlagState(reason);
    outputChannel.appendLine(`[RTT] ${reason}，已启动读取，轮询间隔 ${poll} ms`);
}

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
let pendingPanelSend: object | undefined;
let rttPushFlagsAddress = 0;
let rttPushFlagWordCount = 1;
let rttVarIndices = new Map<string, number>();
let lastRTTFlagWords: number[] = [];
let waveformRefreshMs = 33;    // 波形 WebView 推送间隔 (ms)，可由 rtt.waveformRefreshMs 配置/工具栏实时调节

let lastGdbFallbackWarning = '';

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel('OpenOCD Live Watch');
    context.subscriptions.push(outputChannel);
    linkBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 25);
    linkBar.command = 'openocd-live-watch.diagnose';
    context.subscriptions.push(linkBar, vscode.commands.registerCommand(linkBar.command, () => {
        renderLink();
        outputChannel.appendLine('[LINK] ' + (link.phase === 'idle' ? '监控未启动' : linkBar?.tooltip));
        outputChannel.show(true);
    }));
    const managedOpenOcdForSession = new ManagedOpenOcd(context, outputChannel);
    managedOpenOcd = managedOpenOcdForSession;
    let debugLaunchStartedAt: number | undefined;
    const releaseManagedOpenOcdBeforeDebug = async (sessionLabel: string): Promise<void> => {
        debugLaunchStartedAt = Date.now();
        if (!activeDebugSessionDescriptor) { stopMonitoring(); }
        const stopped = await managedOpenOcdForSession.stop();
        if (stopped) {
            outputChannel.appendLine(
                `[OPENOCD] ${sessionLabel} 启动前已停止插件托管 OpenOCD，释放探针`
            );
        }
    };
    context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('cortex-debug', {
        resolveDebugConfiguration: async (_folder, debugConfiguration) => {
            if (debugConfiguration.type === 'cortex-debug') {
                if (flashing) { vscode.window.showWarningMessage('正在烧录，请完成后再启动调试'); return undefined; }
                await releaseManagedOpenOcdBeforeDebug('Cortex-Debug');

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
    for (const debugType of OFFICIAL_DEBUG_TYPES) {
        try {
            context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider(debugType, {
                resolveDebugConfiguration: async (_folder, debugConfiguration) => {
                    if (debugConfiguration.type === debugType) {
                        if (flashing) { vscode.window.showWarningMessage('正在烧录，请完成后再启动调试'); return undefined; }
                        await releaseManagedOpenOcdBeforeDebug(debugType);
                    }
                    return debugConfiguration;
                }
            }));
        } catch (error) {
            outputChannel.appendLine(
                `[OPENOCD] 无法注册 ${debugType} 配置提供器（该调试扩展可能未安装）: ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
        }
    }
    const refreshDiagnostics = () => {
        verboseSamples = vscode.workspace.getConfiguration('openocdLiveWatch').get<boolean>('diagnostics', false);
    };
    refreshDiagnostics();
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('openocdLiveWatch.rtt.concurrentWatch') ||
            event.affectsConfiguration('openocdLiveWatch.rtt.adaptivePolling')) {
            configureWatch();
            if (client && !client.connecting) { updateWaveformTransportMode('并行设置变更'); }
        }
        if (event.affectsConfiguration('openocdLiveWatch.diagnostics')) { refreshDiagnostics(); }
        if (event.affectsConfiguration('openocdLiveWatch.gdbPath')) {
            lastGdbFallbackWarning = '';
            resolver.clear();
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
        const debugDescriptor = activeDebugSessionDescriptor;
        if (debugDescriptor && debugDescriptor.ownsProbe && debugDescriptor.kind !== 'cortex-debug') {
            outputChannel.appendLine('[FLASH] 探针正由 ' + describeDebugSession(debugDescriptor) + ' 使用，请结束调试后再使用独立烧录按钮');
            vscode.window.showWarningMessage(
                `${describeDebugSession(debugDescriptor)} 正在占用探针，请先结束该调试会话再烧录。`
            );
            return;
        }

        const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
        const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
        const label = resetAfter ? '烧录并复位' : '烧录固件';
        let managedOpenOcdOwned = false;
        let keepManagedOpenOcdForMonitoring = false;
        flashing = true;
        try {
            await vscode.commands.executeCommand('setContext', 'openocdLiveWatch.flashing', true);
            if (debugDescriptor?.kind === 'cortex-debug' && watchedSession?.configuration.servertype &&
                watchedSession.configuration.servertype !== 'openocd') {
                throw new Error('当前 Cortex-Debug 会话未使用 OpenOCD，请先结束该会话');
            }
            const configured = configuration.get<string>('elfPath', '');
            const {files, missing} = firmwareFiles(workspace, configured);
            let elfPath = files.length === 1 && !missing ? files[0] : '';
            if (!elfPath) {
                if (missing) { outputChannel.appendLine(`[FLASH] 配置路径无效或未找到镜像 ${missing}`); }
                if (files.length) {
                    const selected = await vscode.window.showQuickPick(
                        [...files.map(file => ({label: path.basename(file), description: file, file})),
                            {label: '选择其他固件…', description: '', file: ''}],
                        {placeHolder: '请选择本次要烧录的固件，核对工程和构建目录'});
                    if (!selected) { return; }
                    elfPath = selected.file;
                }
                if (!elfPath) {
                    const selected = await vscode.window.showOpenDialog({
                        title: '选择已编译的 STM32 固件', canSelectMany: false,
                        filters: { 'STM32 固件': ['elf', 'out', 'axf', 'hex', 'ihex'] }
                    });
                    if (!selected?.length) { return; }
                    elfPath = selected[0].fsPath;
                }
            }
            checkImage(elfPath);
            const timing = new FlashTiming();
            const imageStamp = getElfResolutionStamp(elfPath);
            const sameImage = elfPath === currentElfPath;
            await resolveSessionPorts();
            if (debugDescriptor !== activeDebugSessionDescriptor) { throw new Error('调试会话已改变，请重新发起烧录'); }
            const port = activeOpenOcdTelnetPort(configuration.get<number>('port', 50002));
            const target = configuration.get<string>('managedOpenOcd.targetConfig', 'auto').trim();
            const detected = workspace ? detectProjectMcu(workspace, elfPath) : {};
            const expectedC5 = /stm32c5/i.test(target) ||
                ((!target || target.toLowerCase() === 'auto') && detected.family === 'C5');
            const rttWasActive = rttEnabled;
            const direct = !debugDescriptor && !managedOpenOcdForSession.runningOrStarting &&
                !watchInterval && !rttEnabled && !rttSetupSocket && !rttSocket &&
                (!client || client.destroyed) && configuration.get<string>('standaloneFlashMode', 'direct') === 'direct';
            const route = direct ? '一次性 OpenOCD（不使用 Telnet）' : 'Telnet=' + port;
            const resumeMonitoring = Boolean(client || watchInterval || rttEnabled) && sameImage && !missing && files.length === 1;
            clearPendingDebugWatch();
            if (monitorElf && monitorElf !== elfIdentity()) { rttPushFlagsAddress = 0; }
            stopMonitoring();
            const generation = monitorGeneration;
            outputChannel.appendLine(`[FLASH] ${label} ${elfPath} MCU=${detected.device || '未知'} target=${target} ${route} OS=${process.platform}-${process.arch}`);
            const checkSession = () => {
                if (generation !== monitorGeneration || debugDescriptor !== activeDebugSessionDescriptor) {
                    throw new Error('调试会话已改变，取消本次烧录');
                }
                if (!imageStamp || imageStamp !== getElfResolutionStamp(elfPath)) {
                    throw new Error('固件在准备期间发生变化，请等待编译完成后重新烧录');
                }
            };
            await vscode.window.withProgress(
                {
                    location: vscode.ProgressLocation.Notification,
                    title: `${label}: ${path.basename(elfPath)}`,
                    cancellable: false
                },
                async progress => {
                    progress.report({ message: direct ? '准备独立烧录...' : '连接 OpenOCD...' });
                    if (!direct && !debugDescriptor?.ownsProbe) { await managedOpenOcdForSession.ensureRunning(elfPath); }
                    // 即便这次是复用已运行端口，只要底层进程由插件创建，烧录后仍可选择释放。
                    managedOpenOcdOwned = !direct && managedOpenOcdForSession.hasManagedProcess;
                    checkSession();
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
                            timing.observe(line);
                            outputChannel.appendLine(`[FLASH] ${line}`);
                        }
                        const phase = flashProgressMessage(fullOutput);
                        if (phase && phase !== lastPhase) {
                            lastPhase = phase;
                            progress.report({ message: phase });
                        }
                    };

                    const flashOptions: FlashCommandOptions = {
                        onOutput: handleOutput,
                        expectedC5,
                        adapterSpeed: configuration.get<number>('adapterSpeed', 0),
                        c5FlashSpeed: configuration.get<number>('c5FlashSpeed', 0),
                        stopRtt: rttWasActive,
                        beforeProgram: checkSession,
                        log: message => outputChannel.appendLine('[FLASH] ' + message),
                        workspaceFolder: managedOpenOcdOwned ? workspace : undefined,
                        onPathPrepared: (_originalPath, openOcdPath) => {
                            outputChannel.appendLine(`[FLASH] OpenOCD ASCII 路径: ${openOcdPath}`);
                        }
                    };
                    const output = direct
                        ? await managedOpenOcdForSession.programOnce(elfPath, resetAfter, flashOptions)
                        : await runOpenOcdFlash(port, elfPath, resetAfter, flashOptions);
                    handleOutput(output);
                    const trailing = pending.replace(/^>\s*/, '').trim();
                    if (trailing && trailing !== '>') {
                        timing.observe(trailing);
                        outputChannel.appendLine(`[FLASH] ${trailing}`);
                    }
                }
            );

            outputChannel.appendLine(`[FLASH] ${timing.summary()}`);
            outputChannel.appendLine(`[FLASH] ${label}成功`);
            vscode.window.showInformationMessage(
                resetAfter
                    ? `烧录并复位成功: ${path.basename(elfPath)}`
                    : `烧录成功: ${path.basename(elfPath)}（目标保持暂停）`
            );
            if (resetAfter && resumeMonitoring && generation === monitorGeneration) {
                keepManagedOpenOcdForMonitoring = true;
                setTimeout(() => {
                    if (generation === monitorGeneration && debugDescriptor === activeDebugSessionDescriptor) {
                        void vscode.commands.executeCommand('openocd-live-watch.startWatch');
                    }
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

    liveWatchProvider = new LiveWatchProvider(watchList, parent => resolver.resolveChildren(parent, currentElfPath));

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

    let watchedSession: vscode.DebugSession | undefined;
    const configuredTelnet = () => vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002);
    const launchPorts = new Map<string, number>();
    const sessionPorts = new Map<string, Record<string, unknown>>();
    const syncPorts = (session: vscode.DebugSession) => {
        const descriptor = activeDebugSessionDescriptor;
        if (watchedSession?.id !== session.id || descriptor?.kind !== 'cortex-debug') { return; }
        const pvtPorts = sessionPorts.get(session.id) ?? session.configuration.pvtPorts;
        const resolved = inferDebugSessionDescriptor({ ...session.configuration, type: session.type, pvtPorts }, configuredTelnet());
        const port = launchPorts.get(session.id);
        if (port) { resolved.ports.telnet = port; }
        descriptor.ports = resolved.ports;
    };
    context.subscriptions.push(vscode.debug.registerDebugAdapterTrackerFactory('cortex-debug', {
        createDebugAdapterTracker(session) {
            return {
                onDidSendMessage(message) {
                    if (message?.event !== 'output' || typeof message.body?.output !== 'string') { return; }
                    const port = launchTelnetPort(message.body.output);
                    if (port) { launchPorts.set(session.id, port); syncPorts(session); }
                },
                onExit() { launchPorts.delete(session.id); sessionPorts.delete(session.id); }
            };
        }
    }));
    context.subscriptions.push(vscode.debug.onDidReceiveDebugSessionCustomEvent(({session, event, body}) => {
        if (session.type !== 'cortex-debug' ||
            (event !== 'custom-event-post-start-server' && event !== 'custom-event-post-start-gdb')) { return; }
        if (body?.info?.pvtPorts?.telnetPort) {
            sessionPorts.set(session.id, body.info.pvtPorts);
            syncPorts(session);
        }
    }));
    const resolveSessionPorts = async () => {
        const session = watchedSession;
        if (session?.type !== 'cortex-debug') { return; }
        if (!sessionPorts.has(session.id) && !launchPorts.has(session.id)) {
            try {
                const args = await Promise.race([
                    session.customRequest('get-arguments'),
                    new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), 1000))
                ]);
                if (session !== watchedSession) { return; }
                if (args?.pvtPorts?.telnetPort) { sessionPorts.set(session.id, args.pvtPorts); }
            } catch { /* Older adapters may not support get-arguments. */ }
        }
        if (session !== watchedSession) { return; }
        syncPorts(session);
        const source = launchPorts.has(session.id) ? '启动命令' :
            sessionPorts.has(session.id) ? '会话分配' : '配置';
        outputChannel.appendLine(`[DEBUG] Cortex-Debug Telnet=${activeDebugSessionDescriptor?.ports.telnet}（${source}）`);
    };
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
        const sessionName = activeDebugSessionDescriptor
            ? describeDebugSession(activeDebugSessionDescriptor)
            : session.type;
        outputChannel.appendLine(
            `[DEBUG] ${sessionName} 目标已就绪，启动 Live Watch` +
            (startupMs === undefined ? '' : `（启动耗时 ${startupMs} ms）`)
        );
        void vscode.commands.executeCommand('openocd-live-watch.startWatch');
    };

    context.subscriptions.push(vscode.debug.onDidStartDebugSession((session) => {
        const descriptor = inferDebugSessionDescriptor(
            { ...session.configuration, type: session.type }, configuredTelnet()
        );
        if (descriptor.kind === 'unknown') { return; }
        stopMonitoring();
        watchedSession = session;
        if (waveformPaused && descriptor.pluginShouldStartWatch) {
            waveformPaused = false;
            waveformPanel?.webview.postMessage({ type: 'paused', paused: false });
            outputChannel.appendLine('[RTT] 新调试会话已解除上一次波形暂停');
        }
        activeDebugSessionDescriptor = descriptor;
        syncPorts(session);
        outputChannel.appendLine(`[DEBUG] 检测到 ${describeDebugSession(descriptor)} 会话`);

        clearPendingDebugWatch();
        // 无论哪种调试会话都会占用探针，统一释放插件托管 OpenOCD。
        void managedOpenOcdForSession.stop();

        if (descriptor.pluginShouldStartWatch) {
            pendingDebugWatchSession = session;
            // 正常会在第一个栈帧出现（runToEntryPoint/main）时立即启动；
            // 8 秒兜底用于 attach 到运行中目标、尚未主动暂停的场景。
            pendingDebugWatchTimer = setTimeout(() => startWatchForDebugSession(session), 8000);
        } else {
            outputChannel.appendLine(
                `[DEBUG] ${describeDebugSession(descriptor)} 不提供 OpenOCD Telnet 通道，` +
                '插件不会自动启动 Live Watch'
            );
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
        // 等调试器初始化栈视图完成后再启动，避免与首个 stop 事件争抢。
        pendingDebugWatchTimer = setTimeout(() => startWatchForDebugSession(session), 100);
    }));

    context.subscriptions.push(vscode.debug.onDidTerminateDebugSession((session) => {
        launchPorts.delete(session.id);
        sessionPorts.delete(session.id);
        if (session.id !== watchedSession?.id) { return; }
        watchedSession = undefined;
        if (session === pendingDebugWatchSession) {
            clearPendingDebugWatch();
        }
        stopMonitoring();
        const descriptor = activeDebugSessionDescriptor;
        activeDebugSessionDescriptor = undefined;
        if (session.type === 'cortex-debug') {
            void managedOpenOcdForSession.stop();
        } else if (descriptor) {
            outputChannel.appendLine(
                `[DEBUG] ${describeDebugSession(descriptor)} 已结束，官方 GDB Server 由官方扩展负责关闭`
            );
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startOpenOcd', async () => {
        if (flashing) { vscode.window.showInformationMessage('正在烧录，请稍后再试'); return; }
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
        if (flashing) { vscode.window.showInformationMessage('正在烧录，请稍后再试'); return; }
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
        if (flashing) { vscode.window.showInformationMessage('正在烧录，请稍后再试'); return; }
        if (managedOpenOcdForSession.hasManagedProcess && !activeDebugSessionDescriptor) {
            stopMonitoring();
        }
        const stopped = await managedOpenOcdForSession.stop();
        if (stopped) {
            vscode.window.showInformationMessage('插件托管的 OpenOCD 已停止。');
        } else {
            vscode.window.showInformationMessage('没有正在运行的插件托管 OpenOCD；外部 OpenOCD 未被关闭。');
        }
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.stopWatch', () => {
        clearPendingDebugWatch();
        stopMonitoring();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startWatch', async () => {
        if (flashing) { return; }
        stopMonitoring();
        const start = ++watchStart;
        updateElfPath();
        if (!currentElfPath) {
            vscode.window.showErrorMessage('未找到 ELF 文件，请检查配置路径。');
            return;
        }
        const debugDescriptor = activeDebugSessionDescriptor;
        if (debugDescriptor && !debugDescriptor.supportsOpenOcdTransport) {
            vscode.window.showWarningMessage(
                `当前 ${describeDebugSession(debugDescriptor)} 不提供 OpenOCD Telnet，` +
                '无法启动插件实时监控，请使用该调试器自带的变量视图。'
            );
            return;
        }
        const startingElf = elfIdentity();
        await loadAndResolveVariables([...waveformVars]);
        if (start !== watchStart) { return; }
        // 固件重编译后变量地址会变，启动时刷新 RTT 变量表
        await exportRTTConfig();
        const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
        await resolveSessionPorts();
        if (start !== watchStart || debugDescriptor !== activeDebugSessionDescriptor) { return; }
        const port = activeOpenOcdTelnetPort(configuration.get<number>('port', 50002));
        const insideDebugger = Boolean(debugDescriptor?.ownsProbe);
        if (configuration.get<boolean>('managedOpenOcd.autoStart', false) && !insideDebugger) {
            try {
                await managedOpenOcdForSession.ensureRunning();
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                outputChannel.appendLine(`[OPENOCD ERROR] ${message}`);
                outputChannel.show(true);
                vscode.window.showErrorMessage(`OpenOCD 启动失败: ${message}`);
                return;
            }
        } else if (insideDebugger) {
            outputChannel.appendLine(
                `[OPENOCD] ${debugDescriptor ? describeDebugSession(debugDescriptor) : '调试器'} ` +
                `会话运行中，复用其 OpenOCD Telnet ${port}`
            );
        }
        if (start !== watchStart || debugDescriptor !== activeDebugSessionDescriptor) { return; }
        if (!startingElf || startingElf !== elfIdentity()) {
            vscode.window.showWarningMessage('解析过程中 ELF 发生变化，请重新启动监控');
            return;
        }
        startMonitoring(port, configuration.get<number>('reconnectAttempts', 8));
    }));

    context.subscriptions.push(vscode.commands.registerCommand('openocd-live-watch.startRTT', async () => {
        if (flashing) { return; }
        outputChannel.appendLine('[RTT] 手动启动 RTT 通道...');
        const session = watchedSession;
        await resolveSessionPorts();
        if (session === watchedSession) { await startRTTMode(); }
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
            if (!rttEnabled && !rttSocket && !rttSetupSocket && client && !client.destroyed &&
                vscode.workspace.getConfiguration('openocdLiveWatch').get<boolean>('rtt.enabled', true)) {
                await startRTTMode(true);
            }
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
        const info = await resolver.getVariableInfoFromGDB(currentElfPath, varName, varName);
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
                outputChannel.appendLine(`[EDIT] 请求写入 ${target.info.expr} = ${box.value.trim()}`);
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

// 返回 true 表示已提交，等待 OpenOCD 确认
function writeVariableValue(info: VariableInfo, newVal: string): boolean {
    if (!client || client.destroyed) {
        vscode.window.showWarningMessage('未连接调试会话，请先运行 "OpenOCD: Start Live Watch"。');
        return false;
    }
    if (!checkElf()) { return false; }
    const hexPayload = encodeValue(newVal, info.type, info.size);
    if (!hexPayload) { return false; }
    const addr = parseInt(info.address, 16);
    if (!/^(?:0x)?[0-9a-f]+$/i.test(info.address) || addr <= 0x100 || addr + info.size > 0x100000000) { return false; }
    const id = ++requestId;
    const cmd = info.size === 1 ? 'mwb' : (info.size === 2 ? 'mwh' : 'mww');
    const full = BigInt(hexPayload);
    let script = `${targetPrefix}${cmd} 0x${addr.toString(16)} 0x${(full & 0xffffffffn).toString(16)}`;
    if (info.size === 8) {
        script += `; ${targetPrefix}mww 0x${(addr + 4).toString(16)} 0x${(full >> 32n).toString(16)}`;
    }
    pendingWrites.set(id, setTimeout(() => {
        pendingWrites.delete(id);
        outputChannel.appendLine(`[EDIT #${id}] ${info.expr} 写入结果未知，确认超时，请检查读回值`);
    }, 2000));
    outputChannel.appendLine(`[EDIT #${id}] ${info.expr} @ ${info.address}`);
    client.write(`set olw_ack "OLWW${id}:[catch {${script}} olw_e]:$olw_e"\n`);
    return true;
}

function updateElfPath() {
    const cfg = vscode.workspace.getConfiguration('openocdLiveWatch').get<string>('elfPath', '');
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
    const {files, missing, explicit} = firmwareFiles(root, cfg);
    currentElfPath = !missing && files.length === 1 ? files[0] : '';
    if (explicit && !missing && files.length > 1) {
        // Preserve directory-based watch configurations. Flash selection
        // always uses the unfiltered list and requires an explicit choice.
        const stamp = (file: string) => fs.statSync(file, {throwIfNoEntry: false})?.mtimeMs ?? 0;
        currentElfPath = files.sort((a, b) => stamp(b) - stamp(a))[0];
        outputChannel.appendLine('[AUTO-DETECT] 监控目录最新镜像 ' + currentElfPath);
        return;
    }
    if (missing) { outputChannel.appendLine('[WARN] 固件路径无效 ' + missing); }
    if (files.length > 1) {
        outputChannel.appendLine('[WARN] 找到多份固件，请给 openocdLiveWatch.elfPath 指定文件。单次烧录可在列表选择。');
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

function activeOpenOcdTelnetPort(fallback: number): number {
    const descriptor = activeDebugSessionDescriptor;
    if (descriptor?.supportsOpenOcdTransport && descriptor.ports.telnet) {
        return descriptor.ports.telnet;
    }
    return fallback;
}

let exportGeneration = 0;
async function exportRTTConfig() {
    const generation = ++exportGeneration;
    const elf = currentElfPath;
    const dir = watchDataDir();
    if (!dir) { return; }
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    // 直接从当前 ELF 重新解析每个波形变量的地址/大小/类型，
    // 不依赖树视图缓存 —— 固件重编译后链接布局变化会导致缓存地址失效
    const items: FirmwareChannel[] = [];
    if (waveformVars.size > 0 && currentElfPath) {
        // 【性能优化】一次批量 GDB 调用解析全部波形变量，
        // 取代原先每个变量各起 2~3 个 GDB 进程（变量多时导出/启动明显变慢）
        const exprs = [...waveformVars];
        const infos = await resolver.getVariableInfosFromGDB(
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

    if (generation !== exportGeneration || elf !== currentElfPath) { return; }
    writeRttFirmware(dir, items);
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
    watchLoadGeneration++;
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

let watchLoadGeneration = 0;
async function loadAndResolveVariables(extraExpressions: string[] = []) {
    const generation = ++watchLoadGeneration;
    const savedVars = loadWatchData();

    // 监视变量和波形变量共用一次 GDB 批量解析；结果按 ELF 时间戳缓存，
    // 避免激活、Start Live Watch 和波形导出重复创建大量 GDB 进程。
    const expressions = [...new Set([...savedVars, ...extraExpressions])];
    const infos = await resolver.getVariableInfosFromGDB(
        currentElfPath,
        expressions.map(expr => ({ expr, name: expr }))
    );
    if (generation !== watchLoadGeneration) { return; }
    watchList.length = 0;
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

function startMonitoring(port: number, retryCount = 0, pollMs?: number) {
    stopMonitoring();
    configureWatch();
    monitorElf = elfIdentity();
    startTelnetMode(port, retryCount, pollMs);
}

function pollLeaves(interval: number) {
    const now = performance.now();
    const streaming = Boolean(lastRttSample && Date.now() - lastRttSample < 300 && waveformActiveForPush());
    const leaves = getAllResolvedLeafs(watchList, expandedNodes);
    // Keep the tree cache fresh even when all leaves are streamed, a DAP
    // request is outstanding or the adaptive budget skips this tick.
    if (concurrentWatch && streaming) { refreshWatchValuesFromCache(leaves, true); }
    if (!pollBudget.due(now, interval, streaming)) { return []; }
    if (!concurrentWatch || !streaming) { return leaves; }
    return leaves.filter(item => latestWords.get(item, now) === undefined);
}

function startTextPolling(port: number, pollMs?: number) {
    if (!client || client.destroyed || watchInterval) { return; }
    activePollingMode = 'text';
    // Re-probe only after a quiet interval. Some OpenOCD builds lack read_memory.
    textRetry = setTimeout(() => {
        if (activePollingMode !== 'text') { return; }
        stopTextPolling('重新检测批量读支持');
        batchDapUnavailable = false;
        startBatchDapPolling(port, pollMs);
    }, 30000);
    const interval = Math.max(
        200,
        pollMs ?? vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('pollInterval', 200)
    );
    watchInterval = setInterval(() => {
        if (!client || client.destroyed) { return; }
        const leafs = pollLeaves(interval);
        const cmds = new Map<number, string>();
        for (const range of buildMemoryReadRanges(leafs)) {
            for (let i = 0; i < range.count; i++) {
                const addr = range.base + i * 4;
                cmds.set(addr, `${targetPrefix}mdw 0x${addr.toString(16)}\n`);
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

function refreshWatchValuesFromCache(leaves = getAllResolvedLeafs(watchList, expandedNodes), onlyStream = false) {
    const now = performance.now();
    for (const item of leaves) {
        const raw = concurrentWatch ? latestWords.get(item, now) : undefined;
        if (onlyStream && raw === undefined) { continue; }
        const parsedVal = raw === undefined ? readItemValue(item, wordCache) : decodeValue(BigInt(raw), item.type, item.size);
        if (parsedVal !== null && item.value !== parsedVal) {
            item.value = parsedVal;
            dirtyValues.add(item);
        }
    }
    if (dirtyValues.size && !refreshTimer) {
        refreshTimer = setTimeout(() => {
            refreshTimer = undefined;
            const changed = [...dirtyValues];
            dirtyValues.clear();
            lastTreeUpdate = performance.now();
            liveWatchProvider.refreshValues(changed);
            // 编辑框打开时同步刷新提示行里的当前值
            if (valueEditor && valueEditorNode) { valueEditorPrompt(valueEditorNode); }
        }, treeUpdateDelay(lastTreeUpdate, performance.now()));
    }
}

function startBatchDapPolling(port: number, pollMs?: number) {
    if (!client || client.destroyed || watchInterval) { return; }
    if (batchDapUnavailable) {
        startTextPolling(port, pollMs);
        return;
    }
    activePollingMode = 'batch';
    batchDapUnavailable = false;
    const interval = Math.max(
        50,
        pollMs ?? vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('pollInterval', 100)
    );
    watchInterval = setInterval(() => {
        if (!client || client.destroyed) { return; }
        const leaves = pollLeaves(interval);
        if (pendingReads.size) { return; }
        const ranges = buildMemoryReadRanges(leaves);
        if (!ranges.length) { return; }
        batchId = ++requestId;
        batchErrors = 0;
        batchTotal = ranges.length;
        for (const range of ranges) { pendingReads.set(range.base, range.count); }
        link.beginBatch(performance.now());
        client.write(batchCommands(batchId, ranges, targetPrefix));
        batchDapTimeoutTimer = setTimeout(() => {
            const missing = [...pendingReads.keys()].slice(0, 5).map(a => '0x' + a.toString(16));
            batchDapUnavailable = true;
            stopTextPolling(`批量读超时，未返回 ${pendingReads.size}/${batchTotal} 组 ${missing}，回退 mdw`);
            startTextPolling(port, pollMs);
        }, 1500);
    }, interval);
    outputChannel.appendLine(`[DAP] OpenOCD 批量 DAP 轮询已启用（${interval}ms）`);
    if (port) { outputChannel.appendLine(`[DAP] OpenOCD Telnet: 127.0.0.1:${port}`); }
}

function stopTextPolling(reason: string) {
    clearTimeout(textRetry);
    if (!watchInterval) { return; }
    pendingReads.clear();
    clearTimeout(batchDapTimeoutTimer);
    clearInterval(watchInterval);
    watchInterval = undefined;
    outputChannel.appendLine(
        `[${activePollingMode === 'batch' ? 'DAP' : 'TEXT'}] ` +
        `变量轮询已暂停：${reason}`
    );
    activePollingMode = undefined;
}

function startTelnetMode(port: number, retryCount = 0, pollMs?: number) {
    const speed = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('adapterSpeed', 0);
    const connected = () => {
        outputChannel.appendLine(`[TELNET] 连接成功 (127.0.0.1:${port})`);
        startBatchDapPolling(port, pollMs);
        if (waveformVars.size && vscode.workspace.getConfiguration('openocdLiveWatch').get<boolean>('rtt.enabled', true)) {
            outputChannel.appendLine('[RTT] Telnet 已连接，自动启动波形通道');
            void startRTTMode(true);
        }
    };
    const closed = () => {
        stopMonitoring(true);
        const next = monitorGeneration;
        const delay = link.retry(retryCount);
        renderLink();
        if (delay === undefined) {
            outputChannel.appendLine(`[TELNET] 重试结束，请核对 OpenOCD 端口 ${port} 后重新启动 Live Watch`);
            return;
        }
        outputChannel.appendLine(`[TELNET] ${delay} ms 后重连 (${link.attempts}/${retryCount})`);
        retryTimer = setTimeout(async () => {
            if (next !== monitorGeneration || !checkElf()) { return; }
            if (!activeDebugSessionDescriptor && vscode.workspace.getConfiguration('openocdLiveWatch').get<boolean>('managedOpenOcd.autoStart', false)) {
                try { await managedOpenOcd?.ensureRunning(); }
                catch (err) { outputChannel.appendLine('[OPENOCD] 恢复失败 ' + String(err)); }
            }
            if (next === monitorGeneration && checkElf()) {
                startTelnetMode(activeOpenOcdTelnetPort(port), retryCount, pollMs);
            }
        }, delay);
    };
    const receive = (lines: string[]) => {
        let cacheUpdated = false;
        for (const trimmed of lines) {
            const speed = /^adapter speed:\s*(\d+)\s*kHz/i.exec(trimmed);
            if (speed) { link.speed = Number(speed[1]); continue; }
            if (/^OLWP:[\w.-]+$/.test(trimmed)) { link.adapter = trimmed.slice(5); continue; }
            const header = /^OLWCB:(\d+):(\d+):(.*)$/.exec(trimmed);
            if (header) {
                if (!probeWaiting || Number(header[1]) !== probeId) { continue; }
                clearTimeout(probeTimer);
                probeWaiting = false;
                if (header[2] !== '0') {
                    startRttReader('使用 OpenOCD 控制块搜索');
                } else if (rttHeaderReady(header[3])) {
                    startRttReader('控制块已就绪');
                } else {
                    if (Date.now() - rttStartupAt > 3000 && !rttProbeWarning) {
                        outputChannel.appendLine('[RTT] 等待固件初始化控制块，请确认 CPU 已继续运行并调用 RTT_Watch_Init');
                        rttProbeWarning = true;
                    }
                    probeTimer = setTimeout(probeRttHeader, 20);
                }
                continue;
            }
            if (/^rtt: (No control block|Control block found|Searching for control block)/i.test(trimmed)) {
                outputChannel.appendLine(`[RTT SETUP] ${trimmed}`);
                continue;
            }
            const target = /^OLWT:([^:]*):(.*)$/.exec(trimmed);
            if (target) {
                const cpu = c5Cpu(target[1], target[2].split(/\s+/));
                link.target = cpu || target[1];
                link.reply(performance.now());
                targetPrefix = cpu ? cpu + ' ' : '';
                outputChannel.appendLine(`[TARGET] current=${target[1]} names=${target[2]} memory=${cpu || 'current'} ELF=${currentElfPath}`);
                continue;
            }
            const state = /^OLWS:(\d+):(.*)$/.exec(trimmed);
            if (state) {
                link.reply(performance.now());
                cpuState = state[1] === '0' ? state[2].slice(0, 32) : 'unknown';
                continue;
            }
            const ack = /^OLWW(\d+):(\d+):(.*)$/.exec(trimmed);
            if (ack) {
                const id = Number(ack[1]);
                if (pendingWrites.has(id)) {
                    clearTimeout(pendingWrites.get(id));
                    pendingWrites.delete(id);
                    outputChannel.appendLine(`[EDIT #${id}] ` +
                        (ack[2] === '0' ? 'OpenOCD 已执行，以读回值为准' : '写入失败 ' + ack[3]));
                }
                continue;
            }
            if (activePollingMode === 'batch') {
                const group = parseBatchLine(trimmed, batchId, pendingReads);
                if (!group) { continue; }
                const count = pendingReads.get(group.base)!;
                pendingReads.delete(group.base);
                if (group.error) {
                    if (!batchErrors && lastBatchStatus !== `error:${group.base}`) {
                        outputChannel.appendLine(`[DAP] 0x${group.base.toString(16)} ${group.error}`);
                        lastBatchStatus = `error:${group.base}`;
                    }
                    batchErrors++;
                    for (let i = 0; i < count; i++) { wordCache.delete(group.base + i * 4); }
                } else {
                    group.words.forEach((word, i) => wordCache.set(group.base + i * 4, word));
                }
                if (!pendingReads.size) {
                    clearTimeout(batchDapTimeoutTimer);
                    cacheUpdated = true;
                    link.endBatch(performance.now());
                    sampleRounds++;
                    if (verboseSamples && Date.now() >= nextSampleAt) {
                        nextSampleAt = Date.now() + 3000;
                        const leaves = getAllResolvedLeafs(watchList, expandedNodes);
                        const priority = leaves.filter(v => /\.Angle$|\.Gyro\[0\]$|^uwTick$/.test(v.expr));
                        const selected = [...new Set([...priority, ...leaves])].slice(0, 6);
                        const details = selected.map(v => {
                            const word = wordCache.get((parseInt(v.address, 16) & ~3) >>> 0);
                            const hex = word === undefined ? '?' : '0x' + word.toString(16).padStart(8, '0');
                            return `${v.expr}@${v.address} raw=${hex} value=${readItemValue(v, wordCache) ?? '?'}`;
                        });
                        outputChannel.appendLine(`[SAMPLE] #${sampleRounds} CPU=${cpuState} ${liveWatchProvider.treeStats()} ${details.join(' | ')}`);
                    }
                    if (batchErrors === batchTotal) {
                        batchDapUnavailable = true;
                        stopTextPolling('所有区间读取失败，回退 mdw');
                        startTextPolling(port, pollMs);
                    } else if (!batchErrors && lastBatchStatus !== String(batchTotal)) {
                        lastBatchStatus = String(batchTotal);
                        outputChannel.appendLine(`[DAP] 批量读取成功 ${batchTotal}/${batchTotal} 组`);
                    }
                }
                continue;
            }
            if (activePollingMode !== 'text') { continue; }
            const match = trimmed.match(/^(0x[0-9a-f]+):\s+((?:(?:0x)?[0-9a-f]+\s+)*(?:0x)?[0-9a-f]+)$/i);
            if (!match) { continue; }
            link.reply(performance.now());
            const baseAddr = parseInt(match[1], 16);
            if (isNaN(baseAddr)) { continue; }
            const words = match[2].trim().split(/\s+/);
            for (let wi = 0; wi < words.length; wi++) {
                const wv = parseInt(words[wi], 16);
                if (!isNaN(wv)) {
                    wordCache.set(baseAddr + wi * 4, wv);
                    cacheUpdated = true;
                }
            }
        }
        if (cacheUpdated) { refreshWatchValuesFromCache(); }
    };
    telnet = new TelnetSession(port, speed, link, {
        valid: checkElf, target: () => targetPrefix, connected, closed, receive, render: renderLink,
        error: err => outputChannel.appendLine(`[TELNET ERROR] ${err.message}`)
    });
    client = telnet.socket;
}

let rttLaunch = 0;
async function startRTTMode(silent = false) {
    clearTimeout(streamRetry);
    const launch = ++rttLaunch;
    const gen = monitorGeneration;
    const debugDescriptor = activeDebugSessionDescriptor;
    if (debugDescriptor && !debugDescriptor.supportsOpenOcdTransport) {
        const message = `${describeDebugSession(debugDescriptor)} 不提供 OpenOCD Telnet，` +
            '插件无法在此会话中启动 RTT，请使用该调试器自带的数据通道。';
        if (silent) {
            outputChannel.appendLine(`[RTT] ${message}`);
        } else {
            vscode.window.showWarningMessage(message);
        }
        return;
    }
    if (!silent && waveformPaused) {
        waveformPaused = false;
        waveformPanel?.webview.postMessage({ type: 'paused', paused: false });
    }
    // RTT 已在运行：只清空缓存并刷新面板，避免重复执行 rtt setup/server start
    // （旧 server 仍占用 50003 时，重复 setup 会报 "Address already in use"）
    if (rttEnabled && rttSocket && !rttSocket.destroyed && lastRttSample && Date.now() - lastRttSample < 3000) {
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
    clearRttHealthTimer();
    cancelRttProbe();
    rttPollingActive = undefined;
    rttRestarts = 0;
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
    if (launch !== rttLaunch || gen !== monitorGeneration) { return; }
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
    const setupPort = activeOpenOcdTelnetPort(rttCfg.get<number>('port', 50002));
    const setup = rttSetupSocket;
    outputChannel.appendLine(`[RTT] Telnet=${setupPort} paused=${waveformPaused} channels=${waveformVars.size}`);
    const reserved = activeDebugSessionDescriptor?.ports ?? { telnet: setupPort };
    const preferred = rttCfg.get<number>('rtt.serverPort', 50003);
    let candidate = rttDataPort(preferred, reserved);
    let attempts = 0;
    let pending = '';
    let bindError = false;
    const current = () => gen === monitorGeneration && rttSetupSocket === setup;
    const finish = (error?: string) => {
        if (!current()) { return; }
        rttSetupSocket = undefined;
        setup.destroy();
        if (error) {
            outputChannel.appendLine(`[RTT] ${error}`);
            vscode.window.showWarningMessage(error);
        }
    };
    const bind = () => {
        bindError = false;
        attempts++;
        // The status from this OpenOCD instance is authoritative. TCP connect alone
        // may reach a stale RTT server or a completely different application.
        setup.write(`set olw_port "OLWPORT:${candidate}:[catch {rtt server start ${candidate} 0} olw_err]:$olw_err"\n`);
    };
    setup.setTimeout(4500, () => finish('OpenOCD 未确认 RTT 端口，已取消数据连接'));
    setup.on('error', err => finish(`RTT 初始化失败 ${err.message}`));
    setup.on('close', () => finish('OpenOCD 在确认 RTT 端口之前断开'));
    setup.on('data', data => {
        pending += data.toString('latin1');
        const lines = pending.split('\n');
        pending = lines.pop() || '';
        for (const raw of lines) {
            if (!current()) { return; }
            const line = stripOpenOcdTelnetControls(raw).trim().replace(/^>\s*/, '');
            if (/^(?:rtt:|Listening on port|Error:)|couldn't bind|address already in use/i.test(line)) {
                outputChannel.appendLine(`[RTT SETUP] ${line}`);
            }
            if (/couldn't bind|could not bind|address already in use/i.test(line)) { bindError = true; }
            const ack = /^OLWPORT:(\d+):(\d+):(.*)$/.exec(line);
            if (!ack || Number(ack[1]) !== candidate) { continue; }
            if (bindError || ack[2] !== '0') {
                if (attempts >= 8 || (!bindError && !/bind|in use/i.test(ack[3]))) {
                    finish(`OpenOCD 无法启动 RTT 服务 ${candidate} ${ack[3]}`);
                    return;
                }
                const old = candidate;
                candidate = rttDataPort(candidate === 65535 ? 49152 : candidate + 1, reserved);
                outputChannel.appendLine(`[RTT] 端口 ${old} 绑定失败，改试 ${candidate}`);
                bind();
                continue;
            }
            outputChannel.appendLine(`[RTT] OpenOCD 已确认波形服务端口 ${candidate}，Telnet=${setupPort}`);
            finish();
            tryConnectRTTServer(candidate);
            return;
        }
    });
    setup.connect(setupPort, '127.0.0.1', () => {
        if (!current()) { return; }
        if (rttDataPortActive) {
            setup.write(`rtt server stop ${rttDataPortActive}\n`);
            rttDataPortActive = 0;
        }
        rttSetupAddr = rttAddr;
        setup.write(`rtt setup 0x${rttAddr.toString(16)} 0x1000 "SEGGER RTT"\n`);
        if (!client || client.destroyed) { setup.write('rtt start\n'); }
        setup.write(`rtt polling_interval ${rttCfg.get<number>('rtt.pollInterval', 1)}\n`);
        bind();
    });
}

async function getRTTSymbolAddress(): Promise<number> {
    if (!currentElfPath) { return 0; }
    try {
        const cmd = ['-batch', '-ex', 'print/x (void*)&_SEGGER_RTT', currentElfPath];
        const { stdout: output } = await execFileAsync(getGdbCommand(), cmd, { encoding: 'utf-8', timeout: 5000 });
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

async function prepareRTTFlagControl(sock: net.Socket): Promise<void> {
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
        const command = ['-batch', '-ex', 'print/x &rtt_watch_enabled_flags', '-ex', 'print sizeof(rtt_watch_enabled_flags)', currentElfPath];
        const { stdout } = await execFileAsync(getGdbCommand(), command, { encoding: 'utf-8', timeout: 5000 });
        if (rttSocket !== sock) { return; }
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
        `${targetPrefix}mww 0x${(rttPushFlagsAddress + index * 4).toString(16)} 0x${word.toString(16)}\n`
    ).join(''));
    lastRTTFlagWords = words;
    outputChannel.appendLine(`[RTT FLAGS] ${reason}: ${words.map(word => `0x${word.toString(16)}`).join(', ')}`);
}

function updateWaveformTransportMode(reason: string): void {
    const active = waveformActiveForPush();
    for (const name of waveformDisabledVars) { latestWords.remove(name); }
    if (!active) {
        latestWords.clear();
        pollBudget.reset();
        clearRttHealthTimer();
        cancelRttProbe();
        syncRTTFlagState(reason);
        if (rttEnabled && client && !client.destroyed && rttPollingActive) {
            client.write('rtt stop\n');
        }
        rttPollingActive = false;
        lastRttSample = 0;
    } else {
        if (rttSocket && !rttHealthTimer && rttDataPortActive) {
            monitorRttSamples(rttSocket, rttDataPortActive);
        }
        if (!rttPollingActive && !probeTimer && client && !client.destroyed) {
            rttStartupAt = Date.now();
            rttProbeWarning = false;
            probeRttHeader();
        } else if (rttPollingActive) {
            syncRTTFlagState(reason);
        }
    }
    if (!concurrentWatch && active && lastRttSample && Date.now() - lastRttSample < 3000) {
        stopTextPolling('RTT 波形推送运行中');
    } else if (client && !client.destroyed) {
        startBatchDapPolling(activeOpenOcdTelnetPort(
            vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002)
        ));
    }
}

function monitorRttSamples(sock: net.Socket, port: number) {
    const gen = monitorGeneration;
    clearRttHealthTimer();
    let started = Date.now();
    const check = () => {
        if (gen !== monitorGeneration || rttSocket !== sock) { return; }
        rttHealthTimer = undefined;
        if (!waveformActiveForPush()) { return; }
        if (probeTimer) {
            started = Date.now();
            rttHealthTimer = setTimeout(check, 500);
            return;
        }
        const elapsed = Date.now() - Math.max(started, lastRttSample);
        if (elapsed < 3000) {
            rttHealthTimer = setTimeout(check, Math.max(500, 3000 - elapsed));
            return;
        }
        outputChannel.appendLine(`[RTT] 未收到有效采样，TCP 接收 ${sock.bytesRead} B，WebView ready=${waveformWebviewReady}`);
        lastRttSample = 0;
        latestWords.clear();
        pollBudget.reset();
        if (client && !client.destroyed) {
            startBatchDapPolling(activeOpenOcdTelnetPort(
                vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('port', 50002)));
        }
        // OpenOCD may have searched before firmware initialized SEGGER_RTT.
        // Retry discovery on the same target without touching the bound TCP service.
        if (client && !client.destroyed && rttSetupAddr) {
            const poll = vscode.workspace.getConfiguration('openocdLiveWatch').get<number>('rtt.pollInterval', 1);
            client.write(`rtt stop\nrtt setup 0x${rttSetupAddr.toString(16)} 0x1000 "SEGGER RTT"\nrtt start\nrtt polling_interval ${poll}\n`);
            lastRTTFlagWords = [];
            syncRTTFlagState('重新检测控制块');
            outputChannel.appendLine(`[RTT] 保持端口 ${port}，重新检测控制块 @0x${rttSetupAddr.toString(16)}`);
        }
        rttHealthTimer = setTimeout(check, ++rttRestarts < 4 ? 3000 : 10000);
    };
    rttHealthTimer = setTimeout(check, 3000);
}

function tryConnectRTTServer(port: number, attempt = 0): void {
    clearRttHealthTimer();
    cancelRttProbe();
    lastRttSample = 0;
    rttDataPortActive = port;
    rttPollingActive = undefined;
    const gen = monitorGeneration;
    const launch = rttLaunch;
    link.resetStream();
    latestWords.clear();
    pollBudget.reset();
    if (rttSocket) {
        rttSocket.removeAllListeners();
        rttSocket.destroy();
        rttSocket = undefined;
    }
    const sock = new net.Socket();
    sock.setNoDelay(true);
    rttSocket = sock;
    let firstRTTData = true;
    let rttBuf = '';
    let lastTs: number | undefined = undefined;
    let rttBinaryMode = false;
    const reader = new RttFrameReader();
    let rttTextProbe = Buffer.alloc(0);
    let lastBinaryTsRaw: number | undefined;
    let binaryTsBase = 0;
    const sequence = new RttSequence();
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
    const rttItems: { name: string; address: number; size: number; type: string }[] = [];
    const manifestPath = watchDataDir() ? path.join(watchDataDir()!, 'rtt-watch.json') : '';
    if (manifestPath && fs.existsSync(manifestPath)) {
        try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
            for (const item of (Array.isArray(manifest.variables) ? manifest.variables : [])) {
                if (typeof item?.name === 'string') {
                    rttItems.push({
                        name: item.name,
                        address: parseInt(item.addr, 16),
                        size: Number(item.size) || 4,
                        type: typeof item.type === 'string' ? item.type : ''
                    });
                }
            }
        } catch (error) {
            outputChannel.appendLine(`[RTT BIN] 无法读取变量清单: ${error}`);
        }
    }

    const publishRttStats = (protocol: 'binary' | 'text'): void => {
        const now = Date.now();
        const elapsed = now - statsAt;
        if (elapsed < 500) { return; }
        const fps = statsFrames * 1000 / elapsed;
        link.fps = fps;
        link.received += statsFrames;
        if (concurrentWatch && adaptivePolling && protocol === 'binary' && waveformActiveForPush() &&
            pollBudget.observe(cumulativeLost - link.lost)) {
            outputChannel.appendLine(`[DAP] 根据 RTT 缺帧调整轮询间隔，倍率 ×${pollBudget.factor}`);
        }
        link.lost = cumulativeLost;
        link.binary = protocol === 'binary';
        waveformPanel?.webview.postMessage({
            type: 'stats',
            fps,
            lost: cumulativeLost,
            protocol
        });
        statsAt = now;
        statsFrames = 0;
    };

    const acceptFrame = (seq: number, tsRaw: number, mask: number, frame: Buffer, offset: number) => {
        if (seq === 0 && mask === 0) {
            latestWords.clear();
            pollBudget.reset();
            sequence.reset();
            return;
        }
        const delta = sequence.next(seq);
        if (delta < 0) { binaryResyncs++; }
        if (delta > 0) {
            if (!cumulativeLost) {
                outputChannel.appendLine(`[RTT BIN] 首次序号缺口 ${delta} 帧，当前序号 ${seq}，时间戳 ${tsRaw} us`);
            }
            binaryLostFrames += delta;
            cumulativeLost += delta;
        }
        binaryFrames++;
        statsFrames++;

        if (lastBinaryTsRaw !== undefined &&
            tsRaw < lastBinaryTsRaw &&
            (lastBinaryTsRaw - tsRaw) > 0x80000000) {
            binaryTsBase += 0x100000000;
        }
        lastBinaryTsRaw = tsRaw;
        lastTs = (binaryTsBase + tsRaw) / 1000;

        for (let bits = mask; bits; bits &= bits - 1) {
            const index = 31 - Math.clz32(bits & -bits);
            const raw = frame.readUInt32LE(offset);
            offset += 4;
            const item = rttItems[index];
            if (!item || !waveformVars.has(item.name) || waveformDisabledVars.has(item.name)) {
                continue;
            }
            if (!knownLogged.has(item.name)) {
                knownLogged.add(item.name);
                outputChannel.appendLine(`[RTT BIN] 波形变量已接收: "${item.name}"`);
            }
            if (concurrentWatch && rttEnabled && waveformPanel && !waveformPaused) {
                latestWords.put(item, raw, performance.now());
            }
            pushToWaveform(item.name, decodeBinaryValue(item, raw), lastTs);
        }

    };

    const consumeBinaryData = (incoming: Buffer) => {
        reader.feed(incoming, acceptFrame);
        if (binaryFrames) {
            const now = Date.now();
            if (now - binaryStatsAt >= 2000) {
                const seconds = (now - binaryStatsAt) / 1000;
                outputChannel.appendLine(
                    `[RTT BIN] ${(binaryFrames / seconds).toFixed(1)} fps, ` +
                    `lost=${binaryLostFrames}, resync=${binaryResyncs}, cache=${reader.pendingBytes}B`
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
            outputChannel.appendLine(`[RTT] 收到首批数据 (${data.length} 字节, hex=${data.subarray(0, 32).toString('hex')})`);
            firstRTTData = false;
        }
        if (rttBinaryMode) {
            consumeBinaryData(data);
            return;
        }
        rttTextProbe = Buffer.concat([rttTextProbe, data]);
        const magicAt = rttTextProbe.indexOf(RTT_MAGIC);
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
        if (rttBuf.length > 65536) { rttBuf = ''; }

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

    sock.on('error', err => {
        if (rttSocket === sock) { outputChannel.appendLine(`[RTT] Socket 错误 ${err.message}`); }
    });
    sock.on('close', () => {
        if (rttSocket !== sock || gen !== monitorGeneration) { return; }
        const next = lastRttSample ? 0 : attempt + 1;
        rttEnabled = false;
        rttSocket = undefined;
        updateWaveformTransportMode('RTT 连接断开');
        if (next >= RTT_MAX_CONNECT_ATTEMPTS) {
            outputChannel.appendLine('[RTT] 重连已停止，可使用 Start RTT Channel 重新建立服务');
            return;
        }
        outputChannel.appendLine(`[RTT] 数据连接中断，重试 ${next + 1}/${RTT_MAX_CONNECT_ATTEMPTS}`);
        streamRetry = setTimeout(() => {
            if (gen === monitorGeneration && launch === rttLaunch && !rttSocket) {
                tryConnectRTTServer(port, next);
            }
        }, Math.min(4000, 500 * 2 ** next));
    });

    sock.on('connect', async () => {
        if (rttSocket !== sock) { return; }
        rttEnabled = true;
        rttStartupAt = Date.now();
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
        updateWaveformTransportMode('TCP 接收器就绪');
        await prepareRTTFlagControl(sock);
        if (gen !== monitorGeneration || rttSocket !== sock) { return; }
        updateWaveformTransportMode('RTT 已连接');
        if (!waveformActiveForPush()) {
            outputChannel.appendLine(`[RTT] 未启用推送 paused=${waveformPaused} 变量=${waveformVars.size} 已禁用=${waveformDisabledVars.size}`);
        }
    });

    sock.connect(port, '127.0.0.1');
}

function pushToWaveform(name: string, val: number, ts?: number): void {
    if (!Number.isFinite(val) || !rttEnabled || !waveformPanel || waveformPaused || waveformDisabledVars.has(name)) { return; }
    const first = !lastRttSample;
    lastRttSample = Date.now();
    if (first) {
        cancelRttProbe();
        rttPollingActive = true;
        rttRestarts = 0;
        outputChannel.appendLine(`[RTT] 收到有效采样 ${name}=${val} WebView ready=${waveformWebviewReady} 等待=${Date.now()-rttStartupAt}ms`);
        if (!concurrentWatch) { stopTextPolling('RTT 有效采样已到达'); }
        else { outputChannel.appendLine('[DAP] RTT 与变量树并行，优先复用新鲜的同地址采样'); }
        if (!rttHealthTimer && rttSocket) { monitorRttSamples(rttSocket, rttDataPortActive); }
    }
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
    if (pendingPanelSend || waveformPanel?.visible === false) { return; }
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
    const token = {};
    pendingPanelSend = token;
    const complete = (sent: boolean) => {
        if (pendingPanelSend !== token) { return; }
        pendingPanelSend = undefined;
        if (!sent) { markWaveformFullSync(); }
    };
    try {
        Promise.resolve(waveformPanel.webview.postMessage({ type: 'data', data }))
            .then(sent => complete(sent !== false), () => complete(false));
    } catch {
        complete(false);
    }
}

function markWaveformFullSync(): void {
    pendingPanelSend = undefined;
    waveformSentCount.clear();
    waveformFullSyncPending = true;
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
            outputChannel.appendLine('[WAVEFORM] WebView 已就绪');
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
            latestWords.remove(msg.name);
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
    
    waveformPanel.onDidChangeViewState(({ webviewPanel }) => {
        if (webviewPanel.visible && webviewPanel === waveformPanel) {
            markWaveformFullSync();
            pushWaveformToWebView();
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

function stopMonitoring(reconnecting = false) {
    latestWords.clear();
    pollBudget.reset();
    clearTimeout(textRetry);
    clearTimeout(retryTimer);
    clearTimeout(streamRetry);
    if (!reconnecting) {
        watchStart++;
        monitorElf = undefined;
        link = new LinkHealth();
        renderLink();
        valueEditor?.hide();
    }
    // 【稳定性优化】完全清理所有的事件句柄和定时器，防内存泄漏
    clearRttHealthTimer();
    cancelRttProbe();
    lastRttSample = 0;
    if (rttDataPortActive && client && !client.destroyed) {
        client.write(`rtt server stop ${rttDataPortActive}\n`);
    }
    rttDataPortActive = 0;
    rttSetupAddr = 0;
    syncRTTFlagState('停止监控', true);
    telnet?.dispose();
    telnet = undefined;
    client = undefined;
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
    activePollingMode = undefined;
    batchDapUnavailable = false;
    pendingReads.clear();
    for (const timer of pendingWrites.values()) { clearTimeout(timer); }
    pendingWrites.clear();
    lastBatchStatus = '';
    if (batchDapTimeoutTimer) {
        clearTimeout(batchDapTimeoutTimer);
        batchDapTimeoutTimer = undefined;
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
    rttPollingActive = undefined;
    monitorGeneration++;
    // 清空波形缓存，防止下次启动时混入旧数据
    waveformData.clear();
    waveformTimes.clear();
    markWaveformFullSync();
    targetPrefix = '';
    cpuState = 'unknown';
    lastTreeUpdate = 0;
    nextSampleAt = sampleRounds = 0;
    dirtyValues.clear();
    wordCache.clear();
    rttPushFlagsAddress = 0;
    rttPushFlagWordCount = 1;
    rttVarIndices.clear();
    lastRTTFlagWords = [];
    outputChannel.appendLine(reconnecting ? '[MONITOR] 已释放断开连接的资源' : '[MONITOR] 监控已停止，资源已释放');
}

export async function deactivate(): Promise<void> {
    stopMonitoring();
    valueEditor?.dispose();
    await managedOpenOcd?.dispose();
    managedOpenOcd = undefined;
}
