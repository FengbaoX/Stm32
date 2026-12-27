import * as cp from 'child_process';
import * as util from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { VariableInfo } from './variableModel';
import { topLevelArrayLength } from './typeUtils';

const execFileAsync = util.promisify(cp.execFile);

interface VariableResolutionCache {
    elfPath: string;
    stamp: string;
    values: Map<string, VariableInfo | null>;
    pending: Map<string, Promise<VariableInfo | null>>;
}

export function getElfResolutionStamp(elfPath: string): string | undefined {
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

export function createVariableResolver(command: () => string, log: (message: string) => void) {
    let variableResolutionCache: VariableResolutionCache | undefined;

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
            log(`[GDB BATCH] ELF 不存在或不可读，跳过 ${queries.length} 个变量`);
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
            log(`[GDB BATCH] 批量解析 ${batchQueries.length} 个变量...`);
            const batchPromise = (async () => {
                let infos: VariableInfo[] = [];
                try {
                    infos = await getMultipleVariableInfoFromGDB(elfPath, batchQueries);
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    log(`[GDB BATCH ERROR] ${message}`);
                }
                if (variableResolutionCache !== cache || getElfResolutionStamp(elfPath) !== stamp) {
                    if (variableResolutionCache === cache) { variableResolutionCache = undefined; }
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
            log(`[REJECT] 非法表达式: ${expr}`);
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
            const res = await execFileAsync(command(), ['-batch', '-x', tempFile, elfPath], { encoding: 'utf-8', timeout: 15000 });
            out = res.stdout;
        } catch (e: any) {
            out = e.stdout || "";
            log(`[BATCH ERROR]: ${e}`);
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
                const dRes = await execFileAsync(command(), ['-batch', '-x', tempFile, elfPath], { encoding: 'utf-8', timeout: 10000 });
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
        log(`[RESOLVE] 准备解析: ${parent.expr} (type=${parent.type})`);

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
                        const ptypeCmd = ['-batch', '-ex', `ptype ${derefExpr}`, elfPath];
                        const { stdout: ptypeOutput } = await execFileAsync(command(), ptypeCmd, { encoding: 'utf-8', timeout: 10000 });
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

        log(`[BATCH RESOLVE] 正在批量获取 ${queries.length} 个子成员信息...`);
        const batchedInfos = await getVariableInfosFromGDB(elfPath, queries);

        for (const childInfo of batchedInfos) {
            if (childInfo) {
                children.push(childInfo);
            }
        }

        log(`[RESOLVE DONE] 成功展开 ${children.length} 个子成员`);
        return children;
    }

    return {
        getVariableInfoFromGDB, getVariableInfosFromGDB, resolveChildren,
        clear() { variableResolutionCache = undefined; }
    };
}
