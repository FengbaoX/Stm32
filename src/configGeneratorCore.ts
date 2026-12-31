import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    discoverCachedOpenOcdRuntime,
    expandPath,
    findOnPath,
    inferScriptsRoot,
    type OpenOcdRuntime
} from './openocdRuntime';

type JsonObject = Record<string, unknown>;

export interface ConfigGeneratorOptions {
    probe: string;
    interfaceConfig: string;
    targetConfig: string;
    device: string;
    request: 'launch' | 'attach';
    armToolchainPath?: string;
    profileName?: string;
    configuredGdbPath?: string;
    configuredElfPath?: string;
    configuredPort?: number;
    configuredOpenOcdExecutable?: string;
    configuredScriptsRoot?: string;
    bundledRuntime?: OpenOcdRuntime;
}

export interface ToolchainInfo {
    binPath: string;
    prefix: string;
    gdbPath: string;
    objdumpPath: string;
    nmPath: string;
    queryDriver: string;
    gdbFallbackWarning?: string;
}

export interface GeneratedProjectConfiguration {
    launchName: string;
    launchConfiguration: JsonObject;
    settings: JsonObject;
    elfRelativePath: string;
    serverPath: string;
    scriptsRoot: string;
    toolchain: ToolchainInfo;
}

export interface DetectedProjectMcu {
    family?: string;
    device?: string;
    targetConfig?: string;
}

interface CompileCommandFlags {
    defines: string[];
    includePaths: string[];
    compileFlags: string[];
    compiler: string;
}

interface ClangdProfile {
    fallbackFlags?: string[];
}

function uniqueSorted(values: Iterable<string>): string[] {
    return [...new Set(values)].sort();
}

function isJsonObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function workspacePath(value: string, root: string): string {
    const relative = path.relative(root, value);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
        return `\${workspaceFolder}/${relative.split(path.sep).join('/')}`;
    }
    return value;
}

function listFiles(root: string, maxDepth: number, predicate: (file: string) => boolean): string[] {
    const result: string[] = [];
    const walk = (directory: string, depth: number) => {
        if (depth > maxDepth) { return; }
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(directory, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.name === '.git' || entry.name === 'node_modules') { continue; }
            const candidate = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                walk(candidate, depth + 1);
            } else if (entry.isFile() && predicate(candidate)) {
                result.push(candidate);
            }
        }
    };
    walk(root, 0);
    return result;
}

export function stripJsonComments(text: string): string {
    let result = '';
    let inString = false;
    let escaped = false;
    let lineComment = false;
    let blockComment = false;

    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        const next = text[index + 1];
        if (lineComment) {
            if (char === '\n') {
                lineComment = false;
                result += char;
            }
            continue;
        }
        if (blockComment) {
            if (char === '*' && next === '/') {
                blockComment = false;
                index++;
            } else if (char === '\n') {
                result += char;
            }
            continue;
        }
        if (inString) {
            result += char;
            if (escaped) {
                escaped = false;
            } else if (char === '\\') {
                escaped = true;
            } else if (char === '"') {
                inString = false;
            }
            continue;
        }
        if (char === '"') {
            inString = true;
            result += char;
        } else if (char === '/' && next === '/') {
            lineComment = true;
            index++;
        } else if (char === '/' && next === '*') {
            blockComment = true;
            index++;
        } else {
            result += char;
        }
    }
    return result.replace(/,(\s*[}\]])/g, '$1');
}

export function parseJsonc<T>(content: string): T {
    return JSON.parse(stripJsonComments(content)) as T;
}

export function discoverCompileCommands(root: string): string | undefined {
    const candidates: string[] = [];
    const environmentBuild = process.env.CLANGD_BUILD_DIR;
    if (environmentBuild) {
        candidates.push(path.join(environmentBuild, 'compile_commands.json'));
    }
    candidates.push(
        path.join(root, 'compile_commands.json'),
        path.join(root, 'build', 'compile_commands.json'),
        path.join(root, 'build', 'Debug', 'compile_commands.json'),
        path.join(root, 'build', 'Release', 'compile_commands.json')
    );

    for (const buildDirectory of [
        path.join(root, 'build'),
        path.join(root, 'build', 'Debug'),
        path.join(root, 'build', 'Release')
    ]) {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(buildDirectory, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (entry.isDirectory()) {
                candidates.push(path.join(buildDirectory, entry.name, 'compile_commands.json'));
            }
        }
    }

    const seen = new Set<string>();
    for (const candidate of candidates) {
        const resolved = path.resolve(candidate);
        if (seen.has(resolved)) { continue; }
        seen.add(resolved);
        if (fs.existsSync(candidate)) { return candidate; }
    }
    return undefined;
}

function shellTokens(command: string): string[] {
    const tokens = command.match(/"[^"]*"|'[^']*'|\S+/g) || [];
    return tokens.map(token => {
        if ((token.startsWith('"') && token.endsWith('"')) ||
            (token.startsWith("'") && token.endsWith("'"))) {
            return token.slice(1, -1);
        }
        return token;
    });
}

export function parseCompileCommands(file: string | undefined): CompileCommandFlags {
    if (!file || !fs.existsSync(file)) {
        return { defines: [], includePaths: [], compileFlags: [], compiler: '' };
    }
    let entries: unknown;
    try {
        entries = JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch {
        return { defines: [], includePaths: [], compileFlags: [], compiler: '' };
    }
    if (!Array.isArray(entries)) {
        return { defines: [], includePaths: [], compileFlags: [], compiler: '' };
    }

    const defines: string[] = [];
    const includePaths: string[] = [];
    const compileFlags: string[] = [];
    let compiler = '';

    for (const entry of entries) {
        if (!isJsonObject(entry)) { continue; }
        let tokens: string[];
        if (typeof entry.command === 'string') {
            tokens = shellTokens(entry.command);
        } else if (Array.isArray(entry.arguments)) {
            tokens = entry.arguments.filter((item): item is string => typeof item === 'string');
        } else {
            continue;
        }

        if (!compiler) {
            const candidate = tokens.find(token => /(?:^|[/\\])(?:ccache[/\\])?(?:[^/\\]*gcc|[^/\\]*clang)(?:\.exe)?$/i.test(token));
            compiler = candidate || tokens[0] || '';
        }

        for (let index = 0; index < tokens.length; index++) {
            const token = tokens[index];
            if (token.startsWith('-D') && token.length > 2) {
                defines.push(token.slice(2));
            } else if (token.startsWith('-I') && token.length > 2) {
                includePaths.push(token.slice(2));
            } else if (token === '-I' && tokens[index + 1]) {
                includePaths.push(tokens[++index]);
            } else if (/^-(?:m|f|O)/.test(token)) {
                compileFlags.push(token);
            }
        }
    }

    return {
        defines: uniqueSorted(defines),
        includePaths: uniqueSorted(includePaths),
        compileFlags: uniqueSorted(compileFlags),
        compiler
    };
}

function discoverCmakeConfig(root: string): string | undefined {
    const candidates = [
        path.join(root, 'CMakeLists.txt'),
        path.join(root, 'cmake', 'CMakeLists.txt')
    ];
    return candidates.find(candidate => fs.existsSync(candidate));
}

function extractCmakeFlags(file: string | undefined): { defines: string[]; includePaths: string[] } {
    if (!file || !fs.existsSync(file)) {
        return { defines: [], includePaths: [] };
    }
    const text = fs.readFileSync(file, 'utf-8');
    const defines: string[] = [];
    const includePaths: string[] = [];
    for (const match of text.matchAll(/add_definitions\(([\s\S]*?)\)/g)) {
        for (const define of match[1].matchAll(/-D\w+/g)) { defines.push(define[0]); }
    }
    for (const match of text.matchAll(/include_directories\(([\s\S]*?)\)/g)) {
        for (const include of match[1].matchAll(/\$\{[^}]+\}|[^\s]+/g)) { includePaths.push(include[0]); }
    }
    return { defines: uniqueSorted(defines), includePaths: uniqueSorted(includePaths) };
}

function loadProfiles(root: string): Record<string, ClangdProfile> {
    const file = path.join(root, 'clangd_profiles.json');
    if (!fs.existsSync(file)) { return {}; }
    try {
        const value = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown;
        return isJsonObject(value) ? value as Record<string, ClangdProfile> : {};
    } catch {
        return {};
    }
}

export function detectElf(root: string, configuredElfPath?: string): string {
    if (configuredElfPath) {
        const expanded = expandPath(configuredElfPath, root);
        if (fs.existsSync(expanded) && fs.statSync(expanded).isFile()) {
            return workspacePath(expanded, root);
        }
    }

    const buildDirectory = path.join(root, 'build');
    const elfFiles = listFiles(buildDirectory, 8, file => file.toLowerCase().endsWith('.elf'))
        .map(file => {
            try {
                return { file, mtimeMs: fs.statSync(file).mtimeMs };
            } catch {
                return { file, mtimeMs: 0 };
            }
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (elfFiles.length > 0) {
        return workspacePath(elfFiles[0].file, root);
    }
    return '\${workspaceFolder}/build/Debug/111.elf';
}

const STM32_TARGETS: Record<string, string> = {
    C0: 'target/stm32c0x.cfg',
    C5: 'target/stm32c5x.cfg',
    F0: 'target/stm32f0x.cfg',
    F1: 'target/stm32f1x.cfg',
    F2: 'target/stm32f2x.cfg',
    F3: 'target/stm32f3x.cfg',
    F4: 'target/stm32f4x.cfg',
    F7: 'target/stm32f7x.cfg',
    G0: 'target/stm32g0x.cfg',
    G4: 'target/stm32g4x.cfg',
    H5: 'target/stm32h5x.cfg',
    H7: 'target/stm32h7x.cfg',
    L0: 'target/stm32l0.cfg',
    L1: 'target/stm32l1.cfg',
    L4: 'target/stm32l4x.cfg',
    L5: 'target/stm32l5x.cfg',
    U0: 'target/stm32u0x.cfg',
    U3: 'target/stm32u3x.cfg',
    U5: 'target/stm32u5x.cfg',
    WBA: 'target/stm32wbax.cfg',
    WB: 'target/stm32wbx.cfg',
    WL: 'target/stm32wlx.cfg'
};

function launchConfigEvidence(root: string): string {
    const file = path.join(root, '.vscode', 'launch.json');
    if (!fs.existsSync(file)) { return ''; }
    try {
        const content = fs.readFileSync(file, 'utf-8');
        if (!content.trim()) { return ''; }
        return JSON.stringify(parseJsonc<unknown>(content));
    } catch {
        return '';
    }
}

function familyFromDevice(device: string): string | undefined {
    const normalized = device.toUpperCase();
    if (!normalized.startsWith('STM32') || normalized.length < 7) { return undefined; }
    const three = normalized.substring(5, 8);
    if (STM32_TARGETS[three]) { return three; }
    return normalized.substring(5, 7);
}

function familyFromTarget(targetConfig: string): string | undefined {
    const normalized = targetConfig.toLowerCase();
    for (const [family, target] of Object.entries(STM32_TARGETS)) {
        if (target.toLowerCase() === normalized) { return family; }
    }
    const match = normalized.match(/stm32([a-z]{1,2}\d)[a-z0-9_-]*\.cfg/);
    return match ? match[1].toUpperCase() : undefined;
}

function deviceFallbackFromTarget(targetConfig: string): string | undefined {
    const family = familyFromTarget(targetConfig);
    return family ? `STM32${family}` : undefined;
}

export function detectProjectMcu(root: string, configuredElfPath?: string): DetectedProjectMcu {
    const iocFiles = listFiles(root, 2, file => file.toLowerCase().endsWith('.ioc'));
    // A generated launch.json can still describe another board. Prefer the
    // device selected in CubeMX when there is just one unambiguous project.
    if (iocFiles.length === 1) {
        try {
            const config = fs.readFileSync(iocFiles[0], 'utf8');
            const device = /^Mcu\.(?:CPN|Name|UserName)\s*=\s*(STM32[a-z0-9]+)/im.exec(config)?.[1].toUpperCase();
            const family = device && familyFromDevice(device);
            if (family && STM32_TARGETS[family]) {
                return { family, device, targetConfig: STM32_TARGETS[family] };
            }
        } catch { /* continue with build metadata */ }
    }
    const evidenceFiles = [
        ...iocFiles,
        path.join(root, 'CMakeLists.txt'),
        path.join(root, 'cmake', 'CMakeLists.txt'),
        ...listFiles(path.join(root, 'build'), 3, file =>
            path.basename(file) === 'CMakeCache.txt' ||
            path.basename(file) === 'CMakeLists.txt' ||
            path.basename(file) === 'compile_commands.json' ||
            file.toLowerCase().endsWith('.cmake')
        )
    ].filter(file => fs.existsSync(file));
    const text = `${root}\n${configuredElfPath || ''}\n${launchConfigEvidence(root)}\n` + evidenceFiles.map(file => {
        try {
            return `${file}\n${fs.readFileSync(file, 'utf-8').slice(0, 1_000_000)}`;
        } catch {
            return '';
        }
    }).join('\n').toLowerCase();
    const deviceMatches = [...text.matchAll(/(?:^|[^a-z0-9])stm32([a-z0-9]{4,14})(?![a-z0-9])/gi)]
        .map(match => `STM32${match[1].toUpperCase()}`)
        .sort((a, b) => b.length - a.length);
    for (const device of deviceMatches) {
        const family = familyFromDevice(device);
        if (family && STM32_TARGETS[family]) {
            return { family, device, targetConfig: STM32_TARGETS[family] };
        }
    }
    for (const [family, targetConfig] of Object.entries(STM32_TARGETS)) {
        if (text.includes(`stm32${family.toLowerCase()}`)) {
            return { family, targetConfig, device: `STM32${family}` };
        }
    }
    return {};
}

function normalizeConfigPath(value: string, directory: string): string {
    const normalized = value.replace(/\\/g, '/');
    return normalized.startsWith(`${directory}/`) ? normalized : `${directory}/${normalized}`;
}

function resolveConfiguredExecutable(value: string, root: string): string | undefined {
    const trimmed = value.trim();
    if (!trimmed) {
        return undefined;
    }
    if (!trimmed.includes('/') && !trimmed.includes('\\') && !path.isAbsolute(trimmed)) {
        return findOnPath(trimmed);
    }
    const expanded = expandPath(trimmed, root);
    return fs.existsSync(expanded) ? expanded : undefined;
}

function suggestGdbSettingValue(resolvedGdb: string): string {
    const baseName = path.basename(resolvedGdb).replace(/\.exe$/i, '');
    if (baseName.toLowerCase().includes('multiarch')) {
        return 'gdb-multiarch';
    }
    return findOnPath(baseName) ? baseName : resolvedGdb;
}

export function formatGdbFallbackWarning(configuredGdb: string, resolvedGdb: string): string {
    const suggested = suggestGdbSettingValue(resolvedGdb);
    return `openocdLiveWatch.gdbPath 配置为 "${configuredGdb}"，但当前机器找不到该 GDB；` +
        `已自动回退到 "${resolvedGdb}"。本次可以继续使用，` +
        `建议将 openocdLiveWatch.gdbPath 修改为 "${suggested}"。`;
}

function discoverStm32CubeBundleDirectories(): string[] {
    const roots = new Set<string>();
    if (process.env.CUBE_BUNDLE_PATH) {
        roots.add(process.env.CUBE_BUNDLE_PATH);
    }
    roots.add(path.join(os.homedir(), '.local', 'share', 'stm32cube', 'bundles'));
    roots.add(path.join(os.homedir(), 'AppData', 'Local', 'stm32cube', 'bundles'));

    const bundleNames = ['gnu-tools-for-stm32', 'gnu-gdb-for-stm32'];
    const directories: Array<{ name: string; bin: string }> = [];
    for (const root of roots) {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(root, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) { continue; }
            const matchingBundle = bundleNames.find(name =>
                entry.name === name || entry.name.startsWith(`${name}-`)
            );
            if (!matchingBundle) { continue; }
            try {
                const versions = fs.readdirSync(path.join(root, entry.name), { withFileTypes: true })
                    .filter(item => item.isDirectory())
                    .map(item => item.name)
                    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
                for (const version of versions) {
                    const bin = path.join(root, entry.name, version, 'bin');
                    if (fs.existsSync(bin)) {
                        directories.push({ name: entry.name, bin });
                    }
                }
            } catch {
                // Bundle layout varies; keep scanning.
            }
        }
    }
    return directories.sort((left, right) => {
        const gnuFirst = Number(left.name.startsWith('gnu-gdb')) - Number(right.name.startsWith('gnu-gdb'));
        return gnuFirst || right.bin.localeCompare(left.bin, undefined, { numeric: true });
    }).map(entry => entry.bin);
}

function resolveToolchain(root: string, options: ConfigGeneratorOptions): ToolchainInfo {
    const binCandidates: string[] = [];
    if (options.armToolchainPath) {
        binCandidates.push(expandPath(options.armToolchainPath, root));
    }
    if (options.configuredGdbPath && path.isAbsolute(options.configuredGdbPath)) {
        binCandidates.push(path.dirname(options.configuredGdbPath));
    }
    if (process.env.ARM_TOOLCHAIN_PATH) {
        binCandidates.push(process.env.ARM_TOOLCHAIN_PATH);
    }
    binCandidates.push(...discoverStm32CubeBundleDirectories());
    try {
        const optDirectories = fs.readdirSync('/opt', { withFileTypes: true })
            .filter(entry => entry.isDirectory() && entry.name.startsWith('arm-gnu-toolchain-'))
            .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
        for (const entry of optDirectories) {
            binCandidates.push(path.join('/opt', entry.name, 'bin'));
        }
    } catch {
        // /opt is optional.
    }
    const suffix = process.platform === 'win32' ? '.exe' : '';
    const configuredGdb = options.configuredGdbPath?.trim();
    const findAvailableGdb = (names: string[]): string | undefined => {
        for (const name of names) {
            for (const binPath of binCandidates) {
                const candidate = path.join(binPath, name + suffix);
                if (fs.existsSync(candidate)) {
                    return candidate;
                }
            }
            const onPath = findOnPath(name);
            if (onPath) {
                return onPath;
            }
        }
        return undefined;
    };
    let gdbPath: string | undefined;
    let missingConfiguredGdb = '';
    if (configuredGdb) {
        gdbPath = resolveConfiguredExecutable(configuredGdb, root);
        if (!gdbPath) {
            missingConfiguredGdb = configuredGdb;
        }
    }
    if (!gdbPath) {
        const configuredBase = configuredGdb
            ? path.basename(configuredGdb).replace(/\.exe$/i, '').toLowerCase()
            : '';
        const preferred = configuredBase.includes('multiarch')
            ? ['gdb-multiarch', 'arm-none-eabi-gdb']
            : ['arm-none-eabi-gdb', 'gdb-multiarch'];
        gdbPath = findAvailableGdb(preferred);
    }
    if (!gdbPath) {
        const requested = configuredGdb ? ' 当前配置为: ' + configuredGdb + '。' : '';
        throw new Error(
            '未找到可用的 GDB。请安装 gdb-multiarch 或 arm-none-eabi-gdb，' +
            '并检查 openocdLiveWatch.gdbPath。' + requested
        );
    }
    const gdbFallbackWarning = missingConfiguredGdb
        ? formatGdbFallbackWarning(missingConfiguredGdb, gdbPath)
        : undefined;

    const gdbName = path.basename(gdbPath).toLowerCase();
    const toolPairs: Array<[string, string]> = [];
    if (gdbName.includes('multiarch')) {
        toolPairs.push(
            ['objdump-multiarch' + suffix, 'nm-multiarch' + suffix],
            ['arm-none-eabi-objdump' + suffix, 'arm-none-eabi-nm' + suffix],
            ['objdump' + suffix, 'nm' + suffix]
        );
    } else {
        toolPairs.push(
            ['arm-none-eabi-objdump' + suffix, 'arm-none-eabi-nm' + suffix],
            ['objdump' + suffix, 'nm' + suffix]
        );
    }

    const toolDirectories = uniqueSorted([
        path.dirname(gdbPath),
        ...binCandidates,
        '/usr/bin',
        '/usr/local/bin'
    ]);
    let objdumpPath = '';
    let nmPath = '';
    for (const [objdumpName, nmName] of toolPairs) {
        for (const directory of toolDirectories) {
            const objCandidate = path.join(directory, objdumpName);
            const nmCandidate = path.join(directory, nmName);
            if (fs.existsSync(objCandidate) && fs.existsSync(nmCandidate)) {
                objdumpPath = objCandidate;
                nmPath = nmCandidate;
                break;
            }
        }
        if (objdumpPath) {
            break;
        }
        const pathObjdump = findOnPath(objdumpName);
        const pathNm = findOnPath(nmName);
        if (pathObjdump && pathNm) {
            objdumpPath = pathObjdump;
            nmPath = pathNm;
            break;
        }
    }
    if (!objdumpPath || !nmPath) {
        throw new Error(
            '未找到与 GDB 配套的 objdump/nm。请安装 binutils-multiarch，' +
            '或通过 openocdLiveWatch.generator.armToolchainPath 指定 ARM 工具链。'
        );
    }

    let queryDriver = '';
    for (const directory of toolDirectories) {
        const candidate = path.join(directory, 'arm-none-eabi-gcc' + suffix);
        if (fs.existsSync(candidate)) {
            queryDriver = candidate;
            break;
        }
    }
    queryDriver = queryDriver || findOnPath('arm-none-eabi-gcc') || ('arm-none-eabi-gcc' + suffix);
    const gccDirectory = queryDriver && fs.existsSync(queryDriver) ? path.dirname(queryDriver) : '';

    return {
        binPath: gccDirectory || path.dirname(objdumpPath),
        prefix: 'arm-none-eabi',
        gdbPath,
        objdumpPath,
        nmPath,
        queryDriver,
        gdbFallbackWarning
    };
}

function resolveRuntime(root: string, options: ConfigGeneratorOptions, targetConfig: string): OpenOcdRuntime {
    if (options.configuredOpenOcdExecutable) {
        let executable = expandPath(options.configuredOpenOcdExecutable, root);
        if (!path.isAbsolute(executable) && !executable.includes(path.sep)) {
            executable = findOnPath(executable) || executable;
        }
        const scriptsRoot = inferScriptsRoot(executable, options.configuredScriptsRoot, root);
        if (!scriptsRoot) {
            throw new Error('无法推断 OpenOCD scripts 目录，请设置 managedOpenOcd.scriptsRoot。');
        }
        return { executable, scriptsRoot, source: '用户配置（覆盖内置版本）' };
    }
    if (options.bundledRuntime) {
        return {
            ...options.bundledRuntime,
            source: '插件内置 OpenOCD 运行时'
        };
    }
    const cachedRuntime = discoverCachedOpenOcdRuntime();
    if (cachedRuntime) { return cachedRuntime; }
    const systemOpenOcd = findOnPath('openocd');
    const scriptsRoot = systemOpenOcd
        ? inferScriptsRoot(systemOpenOcd, options.configuredScriptsRoot, root)
        : undefined;
    if (systemOpenOcd && scriptsRoot) {
        return { executable: systemOpenOcd, scriptsRoot, source: 'PATH 中的系统 OpenOCD' };
    }
    throw new Error(
        '未找到可用的 OpenOCD。当前平台没有内置运行时，' +
        '请设置 managedOpenOcd.executable 与 scriptsRoot 使用外部 OpenOCD 版本。'
    );
}

function buildClangdSettings(
    root: string,
    options: ConfigGeneratorOptions,
    toolchain: ToolchainInfo,
    elfPath: string,
    targetConfig: string
): JsonObject {
    const workspace = '\${workspaceFolder}';
    const profiles = loadProfiles(root);
    const selectedProfile = options.profileName || process.env.CLANGD_PROFILE || 'default';
    const profile = profiles[selectedProfile] || {};
    const compileCommands = discoverCompileCommands(root);

    let flags: string[];
    let compileCommandsDir: string;
    let queryDriver = toolchain.queryDriver;
    if (compileCommands) {
        const parsed = parseCompileCommands(compileCommands);
        const defineFlags = parsed.defines.map(define => `-D${define}`);
        const includeFlags = parsed.includePaths.map(includePath =>
            `-I${workspacePath(expandPath(includePath, root), root).replace(/\$\{workspaceFolder\}/g, workspace)}`
        );
        const extraFlags = parsed.compileFlags.filter(flag => !['-g', '-O0', '-O2', '-O3'].includes(flag));
        flags = [...defineFlags, ...extraFlags, ...includeFlags];
        if (parsed.compiler) { queryDriver = parsed.compiler; }
        compileCommandsDir = workspacePath(path.dirname(compileCommands), root);
    } else {
        const cmakeFile = discoverCmakeConfig(root);
        const parsed = extractCmakeFlags(cmakeFile);
        flags = [
            ...parsed.defines.map(define => `-D${define.replace(/^-D/, '')}`),
            ...parsed.includePaths
                .filter(includePath => !includePath.startsWith('$'))
                .map(includePath => `-I${workspacePath(expandPath(includePath, root), root).replace(/\$\{workspaceFolder\}/g, workspace)}`)
        ];
        if (targetConfig.includes('stm32c5')) {
            flags.push(
                '-DSTM32C542xx',
                '-mcpu=cortex-m33',
                '-mfpu=fpv5-sp-d16',
                '-mfloat-abi=hard',
                '-mthumb',
                `-I${workspace}`
            );
        }
        compileCommandsDir = `${workspace}/build/Debug`;
    }

    if (profile.fallbackFlags) {
        flags = [...profile.fallbackFlags, ...flags];
    }
    flags = uniqueSorted(flags);
    flags.push(`--compile-commands-dir=${compileCommandsDir}`);

    return {
        'clangd.fallbackFlags': flags,
        'clangd.arguments': [
            `--compile-commands-dir=${compileCommandsDir}`,
            `--query-driver=${queryDriver}`
        ],
        'openocdLiveWatch.elfPath': elfPath,
        'openocdLiveWatch.gdbPath': toolchain.gdbPath,
        'openocdLiveWatch.port': options.configuredPort || 50002,
        'openocdLiveWatch.managedOpenOcd.autoStart': false
    };
}

export function buildProjectConfiguration(
    root: string,
    options: ConfigGeneratorOptions
): GeneratedProjectConfiguration {
    const detected = detectProjectMcu(root, options.configuredElfPath);
    const requestedTarget = options.targetConfig.trim();
    const automaticTarget = !requestedTarget || requestedTarget.toLowerCase() === 'auto';
    if (automaticTarget && !detected.targetConfig) {
        throw new Error(
            '无法自动识别 STM32 系列。请设置 openocdLiveWatch.generator.targetConfig，' +
            '或确保工程中有 .ioc、CMakeCache.txt、compile_commands.json 或带芯片名的 ELF 路径。'
        );
    }
    const targetConfig = normalizeConfigPath(
        automaticTarget ? detected.targetConfig! : requestedTarget,
        'target'
    );
    const interfaceConfig = normalizeConfigPath(options.interfaceConfig || 'interface/cmsis-dap.cfg', 'interface');
    const requestedDevice = options.device.trim();
    const device = !requestedDevice || requestedDevice.toLowerCase() === 'auto'
        ? detected.device || deviceFallbackFromTarget(targetConfig) || 'unknown'
        : requestedDevice;
    const runtime = resolveRuntime(root, options, targetConfig);
    const targetFile = path.join(runtime.scriptsRoot, targetConfig);
    if (!fs.existsSync(targetFile)) {
        throw new Error(`OpenOCD 运行时不含目标配置: ${targetFile}`);
    }
    const toolchain = resolveToolchain(root, options);
    const elfPath = detectElf(root, options.configuredElfPath);
    const launchName = `Debug with OpenOCD (${options.probe || 'cmsis-dap'})`;
    const openOcdLaunchCommands: string[] = [];
    if (interfaceConfig.includes('cmsis-dap')) {
        openOcdLaunchCommands.push('cmsis-dap quirk enable');
    }
    const launchConfiguration: JsonObject = {
        name: launchName,
        type: 'cortex-debug',
        request: options.request,
        cwd: '${workspaceFolder}',
        executable: elfPath,
        servertype: 'openocd',
        serverpath: runtime.executable,
        searchDir: [runtime.scriptsRoot],
        configFiles: [interfaceConfig, targetConfig],
        openOCDLaunchCommands: openOcdLaunchCommands,
        device,
        armToolchainPath: toolchain.binPath,
        toolchainPrefix: toolchain.prefix,
        gdbPath: toolchain.gdbPath,
        objdumpPath: toolchain.objdumpPath,
        runToEntryPoint: 'main',
        showDevDebugOutput: 'none'
    };

    return {
        launchName,
        launchConfiguration,
        settings: buildClangdSettings(root, options, toolchain, elfPath, targetConfig),
        elfRelativePath: elfPath,
        serverPath: runtime.executable,
        scriptsRoot: runtime.scriptsRoot,
        toolchain
    };
}

export function mergeLaunchConfiguration(existing: unknown, generated: JsonObject): JsonObject {
    const base = isJsonObject(existing) ? { ...existing } : {};
    const existingConfigurations = Array.isArray(base.configurations)
        ? base.configurations.filter(isJsonObject)
        : [];
    const generatedName = typeof generated.name === 'string' ? generated.name : '';
    const index = existingConfigurations.findIndex(configuration => configuration.name === generatedName);
    if (index >= 0) {
        existingConfigurations[index] = generated;
    } else {
        existingConfigurations.unshift(generated);
    }
    base.version = '0.2.0';
    base.configurations = existingConfigurations;
    return base;
}

export function mergeSettings(existing: unknown, generated: JsonObject): JsonObject {
    return {
        ...(isJsonObject(existing) ? existing : {}),
        ...generated
    };
}

/**
 * Cortex-Debug 会自行启动 OpenOCD，因此插件的 adapterSpeed 不能只下发给
 * 托管 OpenOCD，还需要传递给 Cortex-Debug 会话。
 *
 * 注意不能放进 openOCDLaunchCommands：该命令在 OpenOCD init 之前执行，
 * 部分芯片（例如 STM32C5）复位后只能以 500 kHz 完成首次 DPIDR 读取。
 * 这里改为 GDB 连接成功后的 preLaunch/preAttachCommands，在目标识别完成后升速。
 * 若用户已经显式配置 adapter speed，则保持原样。
 */
export function isStm32C5DebugConfiguration(configuration: Record<string, unknown>): boolean {
    const device = typeof configuration.device === 'string' ? configuration.device : '';
    if (/stm32c5/i.test(device)) {
        return true;
    }
    const configFiles = Array.isArray(configuration.configFiles)
        ? configuration.configFiles.filter((file): file is string => typeof file === 'string').join(' ')
        : '';
    return /stm32c5/i.test(configFiles);
}

export function applyOpenOcdAdapterSpeed(
    configuration: Record<string, unknown>,
    adapterSpeed: number
): Record<string, unknown> {
    const speed = Math.round(adapterSpeed);
    if (!Number.isFinite(speed) || speed <= 0) {
        return configuration;
    }
    if (configuration.type !== 'cortex-debug') {
        return configuration;
    }
    if (configuration.servertype && configuration.servertype !== 'openocd') {
        return configuration;
    }

    const openOcdLaunchCommands = Array.isArray(configuration.openOCDLaunchCommands)
        ? configuration.openOCDLaunchCommands.filter((command): command is string => typeof command === 'string')
        : [];
    if (openOcdLaunchCommands.some(command => /\badapter\s+speed(?:\s|$)/i.test(command))) {
        return configuration;
    }

    const commandProperty = configuration.request === 'attach'
        ? 'preAttachCommands'
        : 'preLaunchCommands';
    const existingCommands = Array.isArray(configuration[commandProperty])
        ? (configuration[commandProperty] as unknown[]).filter((command): command is string => typeof command === 'string')
        : [];
    if (existingCommands.some(command => /\badapter\s+speed(?:\s|$)/i.test(command))) {
        return configuration;
    }

    return {
        ...configuration,
        [commandProperty]: [...existingCommands, `monitor adapter speed ${speed}`]
    };
}

export function formatLaunchJson(configuration: JsonObject, generated: GeneratedProjectConfiguration): string {
    const header = [
        '// Generated by OpenOCD Live Watch.',
        `// OpenOCD: ${generated.serverPath}`,
        `// Scripts: ${generated.scriptsRoot}`,
        `// ELF: ${generated.elfRelativePath}`,
        ''
    ];
    return `${header.join('\n')}${JSON.stringify(configuration, null, 4)}\n`;
}
