import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import * as util from 'util';
import {
    analyzeMemoryUsage,
    findBuildLinkerScripts,
    findLinkerScripts,
    type MemoryRegionUsage,
    type MemoryUsageSnapshot
} from './memoryUsageCore';

const execFileAsync = util.promisify(cp.execFile);
let memoryUsagePanel: vscode.WebviewPanel | undefined;

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatBytes(value: number): string {
    const sign = value < 0 ? '-' : '';
    const bytes = Math.abs(value);
    if (bytes >= 1024 * 1024) {
        return `${sign}${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
    }
    if (bytes >= 1024) {
        return `${sign}${(bytes / 1024).toFixed(2)} KiB`;
    }
    return `${value} B`;
}

function regionClass(region: MemoryRegionUsage): string {
    if (region.percent >= 90) {
        return 'critical';
    }
    if (region.percent >= 75) {
        return 'warning';
    }
    return region.kind;
}

function sectionRows(region: MemoryRegionUsage): string {
    if (region.sections.length === 0) {
        return '<tr><td colspan="3">无已分配段</td></tr>';
    }
    return region.sections.map(section =>
        `<tr><td>${escapeHtml(section.name)}</td><td>0x${section.address.toString(16).padStart(8, '0')}</td><td>${formatBytes(section.size)}</td></tr>`
    ).join('');
}

function memoryHtml(snapshot: MemoryUsageSnapshot): string {
    const cards = snapshot.regions.map(region => {
        const percent = Math.max(0, region.percent);
        const barWidth = Math.max(0, Math.min(100, percent));
        const address = `0x${region.origin.toString(16).padStart(8, '0')} - 0x${(region.origin + region.length - 1).toString(16).padStart(8, '0')}`;
        return `<section class="card ${regionClass(region)}">
          <div class="head">
            <div><strong>${escapeHtml(region.name)}</strong><span class="kind">${region.kind === 'flash' ? 'Flash image' : 'Runtime RAM'}</span></div>
            <div class="percent">${percent.toFixed(1)}%</div>
          </div>
          <div class="bar"><i style="width:${barWidth}%"></i></div>
          <div class="usage">
            <span>已用 ${formatBytes(region.used)}</span>
            <span>剩余 ${formatBytes(region.free)}</span>
            <span>总计 ${formatBytes(region.length)}</span>
          </div>
          <div class="address">${address} · ${escapeHtml(region.attributes || 'no attributes')}</div>
          <details><summary>占用段</summary>
            <table><thead><tr><th>Section</th><th>Address</th><th>Size</th></tr></thead>
            <tbody>${sectionRows(region)}</tbody></table>
          </details>
        </section>`;
    }).join('');
    const warningHtml = snapshot.warnings.length > 0
        ? `<div class="warns"><strong>警告</strong><ul>${snapshot.warnings.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>`
        : '';

    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
    <style>
      :root{color-scheme:dark}
      body{margin:0;padding:18px;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);font:13px var(--vscode-font-family)}
      h1{font-size:20px;margin:0 0 14px}
      .meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 14px;margin-bottom:18px}
      .key{color:var(--vscode-descriptionForeground)}
      .value{font-family:var(--vscode-editor-font-family);word-break:break-all}
      .card{margin:12px 0;padding:14px;border:1px solid var(--vscode-panel-border);border-radius:8px;background:var(--vscode-sideBar-background)}
      .head{display:flex;align-items:center;justify-content:space-between;gap:12px}
      .kind{margin-left:10px;padding:2px 7px;border-radius:10px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);font-size:11px}
      .percent{font:600 20px var(--vscode-editor-font-family)}
      .bar{height:10px;margin:11px 0 8px;border-radius:5px;overflow:hidden;background:var(--vscode-progressBar-background)}
      .bar i{display:block;height:100%;background:var(--vscode-testing-iconPassed)}
      .warning .bar i{background:var(--vscode-editorWarning-foreground)}
      .critical .bar i{background:var(--vscode-errorForeground)}
      .usage{display:flex;gap:18px;flex-wrap:wrap;font-family:var(--vscode-editor-font-family)}
      .address{margin-top:7px;color:var(--vscode-descriptionForeground);font-family:var(--vscode-editor-font-family)}
      details{margin-top:10px}
      summary{cursor:pointer;color:var(--vscode-textLink-foreground)}
      table{width:100%;border-collapse:collapse;margin-top:8px;font-family:var(--vscode-editor-font-family)}
      th,td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--vscode-panel-border)}
      th{color:var(--vscode-descriptionForeground)}
      .warns{margin:12px 0;padding:10px 14px;border-left:3px solid var(--vscode-editorWarning-foreground);background:var(--vscode-textCodeBlock-background)}
    </style></head><body>
      <h1>Memory Usage</h1>
      <div class="meta">
        <div class="key">ELF</div><div class="value">${escapeHtml(snapshot.elfPath)}</div>
        <div class="key">Linker script</div><div class="value">${escapeHtml(snapshot.linkerScriptPath)}</div>
        <div class="key">objdump</div><div class="value">${escapeHtml(snapshot.objdumpPath)}</div>
      </div>
      ${warningHtml}
      ${cards}
    </body></html>`;
}

async function isExecutable(filePath: string): Promise<boolean> {
    try {
        await fs.promises.access(filePath, fs.constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

async function findOnPath(command: string): Promise<string | undefined> {
    try {
        const { stdout } = await execFileAsync('which', [command]);
        const result = stdout.trim().split(/\r?\n/)[0];
        return result || undefined;
    } catch {
        return undefined;
    }
}

async function resolveObjdump(configuredPath: string, toolchainPath: string, gdbPath: string): Promise<string> {
    const candidates: string[] = [];
    if (configuredPath) {
        candidates.push(configuredPath);
    }
    if (toolchainPath) {
        candidates.push(path.join(toolchainPath, 'arm-none-eabi-objdump'));
    }
    let resolvedGdb = gdbPath;
    if (gdbPath && !gdbPath.includes('/') && !gdbPath.includes('\\')) {
        resolvedGdb = (await findOnPath(gdbPath)) || gdbPath;
    }
    if (resolvedGdb.includes('/') || resolvedGdb.includes('\\')) {
        const gdbDirectory = path.dirname(resolvedGdb);
        candidates.push(
            path.join(gdbDirectory, 'objdump-multiarch'),
            path.join(gdbDirectory, 'arm-none-eabi-objdump'),
            path.join(gdbDirectory, 'objdump')
        );
    }
    try {
        for (const entry of await fs.promises.readdir('/opt', { withFileTypes: true })) {
            if (entry.isDirectory() && entry.name.startsWith('arm-gnu-toolchain-')) {
                candidates.push(path.join('/opt', entry.name, 'bin', 'arm-none-eabi-objdump'));
            }
        }
    } catch {
        // /opt is optional.
    }
    for (const candidate of candidates) {
        if (candidate && await isExecutable(candidate)) {
            return candidate;
        }
    }
    for (const command of ['objdump-multiarch', 'arm-none-eabi-objdump', 'objdump']) {
        const found = await findOnPath(command);
        if (found) {
            return found;
        }
    }
    throw new Error('未找到 ARM objdump。请设置 openocdLiveWatch.memoryUsage.objdumpPath 或 generator.armToolchainPath。');
}

export async function loadMemoryUsage(elfPath: string, workspaceRoot: string): Promise<MemoryUsageSnapshot> {
    if (!elfPath) {
        throw new Error('未找到 ELF 文件，请配置 openocdLiveWatch.elfPath。');
    }
    const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');
    const configuredLinker = configuration.get<string>('memoryUsage.linkerScript', '').trim();
    const objdumpPath = await resolveObjdump(
        configuration.get<string>('memoryUsage.objdumpPath', '').trim(),
        configuration.get<string>('generator.armToolchainPath', '').trim(),
        configuration.get<string>('gdbPath', 'arm-none-eabi-gdb').trim()
    );
    const linkerScriptPaths = configuredLinker
        ? [configuredLinker]
        : [
            ...await findBuildLinkerScripts(path.dirname(elfPath)),
            ...await findLinkerScripts(workspaceRoot)
        ].filter((item, index, all) => all.indexOf(item) === index);
    if (linkerScriptPaths.length === 0) {
        throw new Error('未找到 GNU 链接脚本（.ld/.lds）。');
    }
    return analyzeMemoryUsage({ elfPath, linkerScriptPaths, objdumpPath });
}

export function showMemoryUsage(snapshot: MemoryUsageSnapshot): void {
    if (!memoryUsagePanel) {
        memoryUsagePanel = vscode.window.createWebviewPanel(
            'openocdMemoryUsage',
            'MCU Memory Usage',
            vscode.ViewColumn.Beside,
            { enableScripts: false, retainContextWhenHidden: true }
        );
        memoryUsagePanel.onDidDispose(() => {
            memoryUsagePanel = undefined;
        });
    }
    memoryUsagePanel.title = `Memory: ${snapshot.regions.map(region => region.name).join(' / ') || 'MCU'}`;
    memoryUsagePanel.webview.html = memoryHtml(snapshot);
    memoryUsagePanel.reveal();
}
