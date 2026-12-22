import * as vscode from 'vscode';
import type { McuInfoSnapshot } from './mcuInfoCore';

export interface McuProjectContext {
    targetConfig?: string;
    device?: string;
    elfPath?: string;
}

let mcuInfoPanel: vscode.WebviewPanel | undefined;

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function infoHtml(snapshot: McuInfoSnapshot, context: McuProjectContext): string {
    const rows = [
        ['OpenOCD', snapshot.version],
        ['DPIDR', snapshot.dpidr],
        ['Core', snapshot.cores.join(', ') || 'Unknown'],
        ['Target', context.targetConfig || 'Auto / Unknown'],
        ['Device', context.device || 'Unknown'],
        ['ELF', context.elfPath || 'Unknown'],
        ['Read at', snapshot.timestamp]
    ];
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
    <style>
      :root{color-scheme:dark}
      body{margin:0;padding:18px;background:var(--vscode-editor-background);color:var(--vscode-editor-foreground);font:13px var(--vscode-font-family)}
      h1{font-size:20px;margin:0 0 14px}
      .grid{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin-bottom:18px}
      .key{color:var(--vscode-descriptionForeground)}
      .value{font-family:var(--vscode-editor-font-family);word-break:break-all}
      pre{padding:12px;background:var(--vscode-textCodeBlock-background);border:1px solid var(--vscode-panel-border);overflow:auto;white-space:pre-wrap;line-height:1.45}
      h2{font-size:14px;margin:16px 0 8px}
    </style></head><body>
      <h1>MCU Information</h1>
      <div class="grid">${rows.map(([key, value]) =>
        `<div class="key">${escapeHtml(key)}</div><div class="value">${escapeHtml(value)}</div>`
      ).join('')}</div>
      <h2>OpenOCD output</h2>
      <pre>${escapeHtml(snapshot.raw.trim())}</pre>
    </body></html>`;
}

export function showMcuInfo(snapshot: McuInfoSnapshot, context: McuProjectContext): void {
    if (!mcuInfoPanel) {
        mcuInfoPanel = vscode.window.createWebviewPanel(
            'openocdMcuInfo',
            'MCU Information',
            vscode.ViewColumn.Beside,
            { enableScripts: false, retainContextWhenHidden: true }
        );
        mcuInfoPanel.onDidDispose(() => {
            mcuInfoPanel = undefined;
        });
    }
    mcuInfoPanel.title = `MCU: ${context.device || snapshot.cores[0] || 'Information'}`;
    mcuInfoPanel.webview.html = infoHtml(snapshot, context);
    mcuInfoPanel.reveal();
}
