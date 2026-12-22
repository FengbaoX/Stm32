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
