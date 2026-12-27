import type { VariableInfo } from './variableModel';

// 从字缓存中按字节组装变量值（支持跨 32 位字的 64 位变量）
export function readItemValue(item: Pick<VariableInfo, 'address' | 'size' | 'type'>, wordCache: ReadonlyMap<number, number>): string | null {
    const a = parseInt(item.address, 16);
    if (isNaN(a) || item.size <= 0 || item.size > 8) { return null; }
    if (item.size === 4 && (a & 3) === 0) {
        const word = wordCache.get(a);
        return word === undefined ? null : decodeValue(BigInt(word), item.type, 4);
    }
    let value = 0n;
    for (let i = 0; i < item.size; i++) {
        const addr = a + i;
        const word = wordCache.get((addr & ~3) >>> 0);
        if (word === undefined) { return null; }
        value |= BigInt((word >> ((addr & 3) * 8)) & 0xFF) << BigInt(i * 8);
    }
    return decodeValue(value, item.type, item.size);
}

export function decodeValue(value: bigint, type: string, size: number): string {
    if (type.includes('float') && size === 4) {
        const buf = Buffer.alloc(4);
        buf.writeUInt32LE(Number(value & 0xFFFFFFFFn));
        let f = buf.readFloatLE();
        if (f === 0) { return '0'; }
        return parseFloat(f.toPrecision(6)).toString();
    }
    if (type.includes('double') && size === 8) {
        const buf = Buffer.alloc(8);
        buf.writeBigUInt64LE(value & 0xFFFFFFFFFFFFFFFFn);
        let d = buf.readDoubleLE();
        if (d === 0) { return '0'; }
        return parseFloat(d.toPrecision(9)).toString();
    }
    // bool / _Bool → true/false
    if (type === 'bool' || type === '_Bool' || type.includes('bool')) {
        return value === 0n ? 'false' : 'true';
    }
    // char（非 unsigned char / uint8_t）→ 数值 + 可打印字符
    if (size === 1 && /\bchar\b/.test(type) && !type.includes('unsigned')) {
        const v = Number(value & 0xFFn);
        const sv = v >= 0x80 ? v - 0x100 : v;
        if (sv >= 0x20 && sv <= 0x7e) { return `${sv} '${String.fromCharCode(sv)}'`; }
        return String(sv);
    }
    const isUnsigned = type.includes('unsigned') || type.includes('uint');
    if (isUnsigned) {
        return value.toString();
    }
    // 有符号扩展
    if (size === 1) {
        const v = Number(value & 0xFFn);
        return String(v >= 0x80 ? v - 0x100 : v);
    } else if (size === 2) {
        const v = Number(value & 0xFFFFn);
        return String(v >= 0x8000 ? v - 0x10000 : v);
    } else if (size === 4) {
        const v = Number(value & 0xFFFFFFFFn);
        return String(v >= 0x80000000 ? v - 0x100000000 : v);
    } else if (size === 8) {
        const v = value & 0xFFFFFFFFFFFFFFFFn;
        return (v & 0x8000000000000000n) ? String(v - 0x10000000000000000n) : String(v);
    }
    return value.toString();
}

export function encodeValue(input: string, type: string, size: number): string | null {
    try {
        if (type.includes('float') && size === 4) {
            const buf = Buffer.alloc(4);
            if (!input.trim() || !Number.isFinite(Math.fround(Number(input)))) { return null; }
            buf.writeFloatLE(Number(input));
            return '0x' + buf.readUInt32LE().toString(16);
        }
        if (type.includes('double') && size === 8) {
            const buf = Buffer.alloc(8);
            if (!input.trim() || !Number.isFinite(Number(input))) { return null; }
            buf.writeDoubleLE(Number(input));
            return '0x' + buf.readBigUInt64LE().toString(16);
        }
        const trimmed = input.trim();
        if (/\b(?:bool|_Bool)\b/.test(type) && /^(true|false)$/i.test(trimmed)) {
            return trimmed.toLowerCase() === 'true' ? '0x1' : '0x0';
        }
        if (!trimmed) { return null; }
        const raw = BigInt(trimmed);
        if (size === 1) { return '0x' + (raw & 0xFFn).toString(16); }
        if (size === 2) { return '0x' + (raw & 0xFFFFn).toString(16); }
        if (size === 4) { return '0x' + (raw & 0xFFFFFFFFn).toString(16); }
        if (size === 8) { return '0x' + (raw & 0xFFFFFFFFFFFFFFFFn).toString(16); }
        return null;
    } catch {
        return null;
    }
}

const floatBits = Buffer.alloc(4);
export const decodeBinaryValue = (item: { size: number; type: string }, raw: number): number => {
    if (item.type.includes('float')) {
        floatBits.writeUInt32LE(raw >>> 0, 0);
        return floatBits.readFloatLE(0);
    }
    if (item.type.includes('unsigned') || item.type.includes('uint') || item.type.includes('bool')) {
        return raw >>> 0;
    }
    if (item.size === 1) {
        const value = raw & 0xff;
        return value >= 0x80 ? value - 0x100 : value;
    }
    if (item.size === 2) {
        const value = raw & 0xffff;
        return value >= 0x8000 ? value - 0x10000 : value;
    }
    return raw | 0;
};
