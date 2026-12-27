export interface VariableInfo {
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

export function getAllResolvedLeafs(list: VariableInfo[], expandedNodes: ReadonlySet<string>): VariableInfo[] {
    let result: VariableInfo[] = [];
    for (const item of list) {
        if (item.isExpandable) {
            if (item.children && expandedNodes.has(item.expr)) {
                result.push(...getAllResolvedLeafs(item.children, expandedNodes));
            }
        } else {
            result.push(item);
        }
    }
    return result;
}
