export function topLevelArrayLength(type: string): number | undefined {
    const trimmed = type.trim();
    // Only consecutive bracket groups at the end belong to the declared variable.
    // This avoids treating struct members such as `int16_t ch[4]` as the outer array.
    const suffix = trimmed.match(/((?:\[\d+\])+)\s*$/)?.[1];
    const firstDimension = suffix?.match(/\[(\d+)\]/)?.[1];
    if (firstDimension === undefined) { return undefined; }
    const length = parseInt(firstDimension, 10);
    return Number.isFinite(length) ? length : undefined;
}

export function normalizeHexColor(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const trimmed = value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
        return trimmed.toLowerCase();
    }
    const short = trimmed.match(/^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/);
    if (short) {
        return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
    }
    return undefined;
}
