import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface OpenOcdRuntime {
    executable: string;
    scriptsRoot: string;
    source: string;
}

export function expandPath(value: string, workspaceFolder?: string): string {
    let expanded = value.trim().replace(/\$\{workspaceFolder\}/g, workspaceFolder || '');
    if (expanded === '~') {
        expanded = os.homedir();
    } else if (expanded.startsWith('~/') || expanded.startsWith('~\\')) {
        expanded = path.join(os.homedir(), expanded.slice(2));
    }
    if (!path.isAbsolute(expanded) && workspaceFolder) {
        expanded = path.join(workspaceFolder, expanded);
    }
    return path.normalize(expanded);
}

export function findOnPath(command: string): string | undefined {
    const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const extensions = process.platform === 'win32'
        ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
        : [''];

    for (const entry of pathEntries) {
        for (const extension of extensions) {
            const candidate = path.join(entry, `${command}${extension}`);
            try {
                if (fs.statSync(candidate).isFile()) {
                    return candidate;
                }
            } catch {
                // Try the next PATH entry.
            }
        }
    }
    return undefined;
}

export function executableExists(file: string): boolean {
    try {
        if (!fs.statSync(file).isFile()) { return false; }
        if (process.platform !== 'win32') {
            fs.accessSync(file, fs.constants.X_OK);
        }
        return true;
    } catch {
        return false;
    }
}

function standaloneRuntimeBases(): string[] {
    const home = os.homedir();
    const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
    const localAppData = process.env.LOCALAPPDATA;
    return [
        path.join(dataHome, 'openocd-live-watch'),
        localAppData ? path.join(localAppData, 'OpenOCD Live Watch') : '',
        path.join(home, 'Library', 'Application Support', 'OpenOCD Live Watch')
    ].filter(Boolean);
}

function readRuntime(root: string, source: string): OpenOcdRuntime | undefined {
    const executable = path.join(root, 'bin', process.platform === 'win32' ? 'openocd.exe' : 'openocd');
    const scriptsRoot = path.join(root, 'openocd', 'scripts');
    if (!executableExists(executable) ||
        !fs.existsSync(path.join(scriptsRoot, 'target', 'stm32c5x.cfg'))) {
        return undefined;
    }
    return { executable, scriptsRoot, source };
}

export function discoverCachedOpenOcdRuntime(): OpenOcdRuntime | undefined {
    const explicitRoot = process.env.OPENOCD_LIVE_WATCH_RUNTIME_ROOT?.trim();
    if (explicitRoot) {
        const runtime = readRuntime(expandPath(explicitRoot), 'OPENOCD_LIVE_WATCH_RUNTIME_ROOT');
        if (runtime) { return runtime; }
    }

    const candidates: { root: string; mtimeMs: number; source: string }[] = [];
    const runtimeBases = standaloneRuntimeBases().map(base => ({
        base,
        source: 'OpenOCD Live Watch cached runtime'
    }));
    for (const { base, source } of runtimeBases) {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(base, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() ||
                (!entry.name.startsWith('openocd-') && !entry.name.startsWith('stm32c5-'))) {
                continue;
            }
            const root = path.join(base, entry.name);
            try {
                candidates.push({ root, mtimeMs: fs.statSync(root).mtimeMs, source });
            } catch {
                // The runtime may have been replaced while scanning.
            }
        }
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const candidate of candidates) {
        const runtime = readRuntime(candidate.root, candidate.source);
        if (runtime) { return runtime; }
    }
    return undefined;
}

export function inferScriptsRoot(executable: string, requested?: string, workspaceFolder?: string): string | undefined {
    if (requested) {
        const scriptsRoot = expandPath(requested, workspaceFolder);
        return fs.existsSync(scriptsRoot) ? scriptsRoot : undefined;
    }

    const executableDir = path.dirname(executable);
    const candidates = [
        path.resolve(executableDir, '..', 'openocd', 'scripts'),
        path.resolve(executableDir, '..', 'share', 'openocd', 'scripts'),
        '/usr/share/openocd/scripts',
        '/usr/local/share/openocd/scripts'
    ];
    let fallback: string | undefined;
    for (const candidate of candidates) {
        if (!fs.existsSync(candidate)) { continue; }
        fallback ||= candidate;
        if (fs.existsSync(path.join(candidate, 'target', 'stm32c5x.cfg'))) {
            return candidate;
        }
    }
    return fallback;
}
