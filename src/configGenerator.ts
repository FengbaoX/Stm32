import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    buildProjectConfiguration,
    formatLaunchJson,
    mergeLaunchConfiguration,
    mergeSettings,
    parseJsonc,
    type GeneratedProjectConfiguration
} from './configGeneratorCore';
import { ensureBundledOpenOcdRuntime, isLegacyPluginRuntimePath } from './runtimeInstaller';

function readJsoncFile(file: string): unknown {
    if (!fs.existsSync(file)) { return undefined; }
    try {
        const content = fs.readFileSync(file, 'utf-8');
        // VS Code 在用户删除后又打开该文件时可能留下 0 字节文件。
        // 这应视为“没有配置”，而不是 JSON 语法错误。
        if (!content.trim()) { return undefined; }
        return parseJsonc<unknown>(content);
    } catch (error) {
        throw new Error(`无法解析 ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
}

export async function generateProjectConfiguration(
    context: vscode.ExtensionContext,
    output: vscode.OutputChannel
): Promise<GeneratedProjectConfiguration | undefined> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
        vscode.window.showErrorMessage('请在项目工作区中运行配置生成命令。');
        return undefined;
    }
    const root = workspaceFolder.uri.fsPath;
    const configuration = vscode.workspace.getConfiguration('openocdLiveWatch');

    try {
        let configuredOpenOcdExecutable = configuration.get<string>('managedOpenOcd.executable', '');
        let configuredScriptsRoot = configuration.get<string>('managedOpenOcd.scriptsRoot', '');
        if (configuredOpenOcdExecutable.trim() &&
            isLegacyPluginRuntimePath(context, configuredOpenOcdExecutable, root)) {
            output.appendLine(
                `[RUNTIME] 检测到旧版插件写入的运行时路径，改用内置版本: ${configuredOpenOcdExecutable}`
            );
            configuredOpenOcdExecutable = '';
            if (configuredScriptsRoot.trim() &&
                isLegacyPluginRuntimePath(context, configuredScriptsRoot, root)) {
                configuredScriptsRoot = '';
            }
        }
        const installedRuntime = configuredOpenOcdExecutable.trim()
            ? undefined
            : await ensureBundledOpenOcdRuntime(context, output);
        const generated = buildProjectConfiguration(root, {
            probe: configuration.get<string>('generator.probe', 'cmsis-dap'),
            interfaceConfig: configuration.get<string>('generator.interfaceConfig', 'interface/cmsis-dap.cfg'),
            targetConfig: configuration.get<string>('generator.targetConfig', 'auto'),
            device: configuration.get<string>('generator.device', 'auto'),
            request: configuration.get<'launch' | 'attach'>('generator.request', 'launch'),
            armToolchainPath: configuration.get<string>('generator.armToolchainPath', ''),
            profileName: configuration.get<string>('generator.profileName', ''),
            configuredGdbPath: configuration.get<string>('gdbPath', ''),
            configuredElfPath: configuration.get<string>('elfPath', ''),
            configuredPort: configuration.get<number>('port', 50002),
            configuredOpenOcdExecutable,
            configuredScriptsRoot,
            bundledRuntime: installedRuntime ? {
                executable: installedRuntime.executable,
                scriptsRoot: installedRuntime.scriptsRoot,
                source: '插件内置 OpenOCD 运行时'
            } : undefined
        });

        const confirmation = await vscode.window.showWarningMessage(
            '将更新项目的 Cortex-Debug 和 Live Watch 配置。其他 launch 配置会保留。',
            {
                modal: true,
                detail:
                    `OpenOCD: ${generated.serverPath}\n` +
                    `Scripts: ${generated.scriptsRoot}\n` +
                    `ELF: ${generated.elfRelativePath}\n\n` +
                    '写入 .vscode/launch.json 和 .vscode/settings.json。'
            },
            '生成'
        );
        if (confirmation !== '生成') { return undefined; }

        const vscodeDirectory = path.join(root, '.vscode');
        const launchPath = path.join(vscodeDirectory, 'launch.json');
        const settingsPath = path.join(vscodeDirectory, 'settings.json');
        const existingLaunch = readJsoncFile(launchPath);
        const existingSettings = readJsoncFile(settingsPath);
        const mergedLaunch = mergeLaunchConfiguration(existingLaunch, generated.launchConfiguration);
        const mergedSettings = mergeSettings(existingSettings, generated.settings);

        fs.mkdirSync(vscodeDirectory, { recursive: true });
        fs.writeFileSync(launchPath, formatLaunchJson(mergedLaunch, generated), 'utf-8');
        fs.writeFileSync(settingsPath, `${JSON.stringify(mergedSettings, null, 2)}\n`, 'utf-8');

        output.appendLine(`[CONFIG] 已生成 ${launchPath}`);
        output.appendLine(`[CONFIG] OpenOCD: ${generated.serverPath}`);
        output.appendLine(`[CONFIG] ELF: ${generated.elfRelativePath}`);
        output.appendLine(`[CONFIG] Toolchain: ${generated.toolchain.binPath}`);
        const gdbFallbackWarning = generated.toolchain.gdbFallbackWarning;
        if (gdbFallbackWarning) {
            output.appendLine(`[CONFIG WARN] ${gdbFallbackWarning}`);
        }

        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(launchPath));
        await vscode.window.showTextDocument(document, { preview: true });
        if (gdbFallbackWarning) {
            const action = await vscode.window.showWarningMessage(
                `配置已生成，但 GDB 使用了自动回退。${gdbFallbackWarning}`,
                '打开设置'
            );
            if (action === '打开设置') {
                await vscode.commands.executeCommand(
                    'workbench.action.openSettings',
                    'openocdLiveWatch.gdbPath'
                );
            }
        } else {
            vscode.window.showInformationMessage('Cortex-Debug 和 Live Watch 配置已生成，按 F5 即可开始调试。');
        }
        return generated;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        output.appendLine(`[CONFIG ERROR] ${message}`);
        output.show(true);
        vscode.window.showErrorMessage(`生成调试配置失败: ${message}`);
        return undefined;
    }
}
