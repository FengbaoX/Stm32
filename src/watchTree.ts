import * as vscode from 'vscode';
import type { VariableInfo } from './variableModel';

export class LiveWatchProvider implements vscode.TreeDataProvider<WatchItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<WatchItem | WatchItem[] | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    constructor(public watchList: VariableInfo[], private readonly childrenOf: (parent: VariableInfo) => Promise<VariableInfo[]>) { }

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    private notifications = 0;
    private leafRequests = 0;

    treeStats(): string {
        return `notify=${this.notifications} getLeaf=${this.leafRequests}`;
    }

    private readonly nodes = new WeakMap<VariableInfo, WatchItem>();

    private node(info: VariableInfo, root: boolean): WatchItem {
        let item = this.nodes.get(info);
        if (!item) {
            item = new WatchItem(info, root);
            this.nodes.set(info, item);
        }
        return item;
    }

    refreshValues(changed: VariableInfo[]): void {
        const items: WatchItem[] = [];
        for (const info of changed) {
            const item = this.nodes.get(info);
            if (item) { items.push(item); }
        }
        if (items.length) {
            this.notifications++;
            this._onDidChangeTreeData.fire(items);
        }
    }

    getTreeItem(element: WatchItem): vscode.TreeItem {
        // VS Code can reuse an expanded child without calling getChildren again.
        if (!element.info.isExpandable) { this.leafRequests++; }
        return new WatchItem(element.info, element.isRoot);
    }

    getChildren(element?: WatchItem): Thenable<WatchItem[]> {
        if (!element) {
            return Promise.resolve(this.watchList.map((v) => this.node(v, true)));
        }

        if (!element.info.children) {
            return vscode.window.withProgress(
                { location: vscode.ProgressLocation.Window, title: `解析 ${element.info.name}...` },
                async () => {
                    element.info.children = await this.childrenOf(element.info);
                    return element.info.children.map((v) => this.node(v, false));
                }
            );
        }
        return Promise.resolve(element.info.children.map((v) => this.node(v, false)));
    }
}

export class WatchItem extends vscode.TreeItem {
    public readonly info: VariableInfo;

    constructor(info: VariableInfo, public readonly isRoot: boolean) {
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
