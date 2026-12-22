import * as cp from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as util from 'util';

const execFileAsync = util.promisify(cp.execFile);

export interface LinkerMemoryRegion {
    name: string;
    origin: number;
    length: number;
    attributes: string;
}

export interface ElfSection {
    name: string;
    size: number;
    vma: number;
    lma: number;
    fileOffset: number;
    flags: string;
}

export interface MemorySectionUsage {
    name: string;
    size: number;
    address: number;
}

export interface MemoryRegionUsage extends LinkerMemoryRegion {
    kind: 'flash' | 'ram';
    used: number;
    free: number;
    percent: number;
    sections: MemorySectionUsage[];
}

export interface MemoryUsageSnapshot {
    elfPath: string;
    linkerScriptPath: string;
    objdumpPath: string;
    regions: MemoryRegionUsage[];
    warnings: string[];
}

function parseNumber(value: string): number | null {
    const text = value.trim().replace(/_/g, '');
    const match = text.match(/^(0x[0-9a-f]+|\d+)([kmg])?$/i);
    if (!match) {
        return null;
    }
    const base = Number.parseInt(match[1], match[1].toLowerCase().startsWith('0x') ? 16 : 10);
    if (!Number.isFinite(base)) {
        return null;
    }
    const suffix = match[2]?.toLowerCase();
    const multiplier = suffix === 'g' ? 1024 ** 3 : suffix === 'm' ? 1024 ** 2 : suffix === 'k' ? 1024 : 1;
    return base * multiplier;
}

export function parseLinkerMemoryRegions(text: string): LinkerMemoryRegion[] {
    const regions: LinkerMemoryRegion[] = [];
    const blocks = [...text.matchAll(/\bMEMORY\s*\{([\s\S]*?)\}/gi)];
    const pattern = /^\s*([A-Za-z_][\w.$-]*)\s*(?:\(([^)]*)\))?\s*:\s*(?:ORIGIN|org)\s*=\s*([^,\n]+)\s*,\s*(?:LENGTH|len)\s*=\s*([^\s,]+)/gmi;

    for (const block of blocks) {
        for (const match of block[1].matchAll(pattern)) {
            const origin = parseNumber(match[3]);
            const length = parseNumber(match[4]);
            if (origin === null || length === null || length <= 0) {
                continue;
            }
            regions.push({
                name: match[1],
                origin,
                length,
                attributes: (match[2] || '').toLowerCase()
            });
        }
    }
    return regions;
}

export function parseObjdumpSections(text: string): ElfSection[] {
    const sections: ElfSection[] = [];
    const pattern = /^\s*\d+\s+(\S+)\s+([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+(\S+)\s*$/;
    let current: ElfSection | undefined;

    for (const line of text.split(/\r?\n/)) {
        const match = line.match(pattern);
        if (match) {
            current = {
                name: match[1],
                size: Number.parseInt(match[2], 16),
                vma: Number.parseInt(match[3], 16),
                lma: Number.parseInt(match[4], 16),
                fileOffset: Number.parseInt(match[5], 16),
                flags: ''
            };
            sections.push(current);
        } else if (current && /\b(?:ALLOC|CONTENTS|READONLY|CODE|DATA)\b/.test(line)) {
            current.flags = `${current.flags} ${line.trim()}`.trim();
        }
    }
    return sections;
}

function isFlashRegion(region: LinkerMemoryRegion): boolean {
    const writable = region.attributes.includes('w');
    if (region.attributes.length > 0) {
        return !writable;
    }
    return region.origin < 0x20000000;
}

function sectionContribution(
    section: ElfSection,
    address: number,
    requireContents: boolean
): MemorySectionUsage | null {
    if (section.size === 0 || !section.flags.includes('ALLOC')) {
        return null;
    }
    if (requireContents && !section.flags.includes('CONTENTS')) {
        return null;
    }
    return { name: section.name, size: section.size, address };
}

export function calculateMemoryUsage(
    regions: LinkerMemoryRegion[],
    sections: ElfSection[]
): MemoryRegionUsage[] {
    return regions.map(region => {
        const kind: 'flash' | 'ram' = isFlashRegion(region) ? 'flash' : 'ram';
        const end = region.origin + region.length;
        const contributions = sections
            .map(section => {
                const address = kind === 'flash' ? section.lma : section.vma;
                if (address < region.origin || address >= end) {
                    return null;
                }
                return sectionContribution(section, address, kind === 'flash');
            })
            .filter((item): item is MemorySectionUsage => item !== null);
        const used = contributions.reduce((total, item) => total + item.size, 0);
        return {
            ...region,
            kind,
            used,
            free: region.length - used,
            percent: region.length > 0 ? (used * 100) / region.length : 0,
            sections: contributions.sort((a, b) => b.size - a.size)
        };
    }).sort((a, b) => a.origin - b.origin);
}

async function readElfSections(objdumpPath: string, elfPath: string): Promise<ElfSection[]> {
    const { stdout } = await execFileAsync(objdumpPath, ['-h', elfPath], {
        maxBuffer: 4 * 1024 * 1024
    });
    return parseObjdumpSections(stdout);
}

function scoreUsage(regions: MemoryRegionUsage[]): number {
    return regions.reduce((score, region) => score + (region.used > 0 ? 1_000_000 : 0) + region.used, 0);
}

export async function analyzeMemoryUsage(options: {
    elfPath: string;
    linkerScriptPaths: string[];
    objdumpPath: string;
}): Promise<MemoryUsageSnapshot> {
    const sections = await readElfSections(options.objdumpPath, options.elfPath);
    let best:
        | { path: string; regions: MemoryRegionUsage[] }
        | undefined;
    const warnings: string[] = [];

    for (const linkerScriptPath of options.linkerScriptPaths) {
        try {
            const text = await fs.readFile(linkerScriptPath, 'utf8');
            const definitions = parseLinkerMemoryRegions(text);
            if (definitions.length === 0) {
                continue;
            }
            const regions = calculateMemoryUsage(definitions, sections);
            if (!best || scoreUsage(regions) > scoreUsage(best.regions)) {
                best = { path: linkerScriptPath, regions };
            }
        } catch (error) {
            warnings.push(`${linkerScriptPath}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    if (!best) {
        throw new Error('未找到可解析的 GNU 链接脚本 MEMORY 区域。可设置 openocdLiveWatch.memoryUsage.linkerScript。');
    }

    return {
        elfPath: options.elfPath,
        linkerScriptPath: best.path,
        objdumpPath: options.objdumpPath,
        regions: best.regions,
        warnings
    };
}

const SKIP_DIRECTORIES = new Set(['.git', '.svn', '.hg', 'node_modules', 'out', 'dist', 'build']);

export async function findLinkerScripts(root: string, maxDepth = 8): Promise<string[]> {
    const result: string[] = [];
    let visited = 0;

    async function walk(directory: string, depth: number): Promise<void> {
        if (depth > maxDepth || visited > 20_000) {
            return;
        }
        let entries;
        try {
            entries = await fs.readdir(directory, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            visited++;
            if (visited > 20_000) {
                return;
            }
            const fullPath = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (!SKIP_DIRECTORIES.has(entry.name)) {
                    await walk(fullPath, depth + 1);
                }
            } else if (entry.isFile() && /\.(?:ld|lds)$/i.test(entry.name)) {
                result.push(fullPath);
            }
        }
    }

    await walk(root, 0);
    return result;
}

export async function findBuildLinkerScripts(buildDirectory: string, maxDepth = 5): Promise<string[]> {
    const result = new Set<string>();
    const buildFilePattern = /^(?:build|rules).*\.ninja$|^link\.txt$/i;

    async function walk(directory: string, depth: number): Promise<void> {
        if (depth > maxDepth) {
            return;
        }
        let entries;
        try {
            entries = await fs.readdir(directory, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const fullPath = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (entry.name !== '.git' && entry.name !== 'node_modules') {
                    await walk(fullPath, depth + 1);
                }
                continue;
            }
            if (!entry.isFile() || !buildFilePattern.test(entry.name)) {
                continue;
            }
            let text: string;
            try {
                text = await fs.readFile(fullPath, 'utf8');
            } catch {
                continue;
            }
            const matches = [
                ...text.matchAll(/(?:^|[\s"'])-T\s*(?:"([^"]+\.ld)"|'([^']+\.ld)'|([^\s"']+\.ld))/g),
                ...text.matchAll(/-Wl,-T,?\s*(?:"([^"]+\.ld)"|'([^']+\.ld)'|([^\s"']+\.ld))/g)
            ];
            for (const match of matches) {
                const linkerPath = match[1] || match[2] || match[3];
                if (!linkerPath) {
                    continue;
                }
                const resolved = path.isAbsolute(linkerPath)
                    ? linkerPath
                    : path.resolve(path.dirname(fullPath), linkerPath);
                try {
                    await fs.access(resolved);
                    result.add(resolved);
                } catch {
                    // The linker script can be generated later or belong to another target.
                }
            }
        }
    }

    await walk(buildDirectory, 0);
    return [...result];
}
