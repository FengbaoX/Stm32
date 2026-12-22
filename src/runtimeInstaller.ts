import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { expandPath } from './openocdRuntime';
import {
    bundledRuntimeArchivePath,
    ensureExtractedBundledRuntime,
    runtimePlatformKey,
    type BundledRuntimeInfo
} from './openocdBundleCore';

export type InstalledOpenOcdRuntime = BundledRuntimeInfo;

const runtimePromises = new Map<string, Promise<InstalledOpenOcdRuntime | undefined>>();

export function bundledOpenOcdArchivePath(context: vscode.ExtensionContext): string {
    return bundledRuntimeArchivePath(context.extensionPath, runtimePlatformKey());
}

export function hasBundledOpenOcdArchive(context: vscode.ExtensionContext): boolean {
    return fs.existsSync(bundledOpenOcdArchivePath(context));
}

export function isLegacyPluginRuntimePath(
    context: vscode.ExtensionContext,
    configuredExecutable: string,
    workspaceFolder?: string
): boolean {
    const executable = expandPath(configuredExecutable, workspaceFolder);
    const normalized = executable.replace(/\\/g, '/');
    if (/(?:^|\/)globalStorage\/[^/]+\/runtimes\/stm32c5-[^/]+(?:\/|$)/i.test(normalized)) {
        return true;
    }
    const runtimeRoot = path.join(context.globalStorageUri.fsPath, 'runtimes');
    const relative = path.relative(runtimeRoot, executable);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        return false;
    }
    return relative.split(path.sep)[0]?.startsWith('stm32c5-') ?? false;
}

export function ensureBundledOpenOcdRuntime(
    context: vscode.ExtensionContext,
    output: vscode.OutputChannel,
    progress?: vscode.Progress<{ message?: string; increment?: number }>
): Promise<InstalledOpenOcdRuntime | undefined> {
    const key = `${context.extensionPath}|${context.globalStorageUri.fsPath}|${runtimePlatformKey()}`;
    const cached = runtimePromises.get(key);
    if (cached) {
        return cached;
    }

    const pending = ensureExtractedBundledRuntime(
        context.extensionPath,
        context.globalStorageUri.fsPath,
        {
            log: line => output.appendLine(line),
            progress: message => progress?.report({ message })
        }
    ).then(runtime => {
        if (!runtime) {
            output.appendLine(
                `[RUNTIME] 当前平台 ${runtimePlatformKey()} 没有内置 STM32C5 OpenOCD，` +
                '可使用 managedOpenOcd.executable/scriptsRoot 指定外部版本。'
            );
        }
        return runtime;
    });

    runtimePromises.set(key, pending);
    void pending.catch(() => runtimePromises.delete(key));
    return pending;
}
