import * as fs from 'fs';
import * as path from 'path';
import { expandPath } from './openocdRuntime';

const linked = /\.(elf|axf|out)$/i;

function images(dir: string, depth: number, result: string[]) {
    if (depth < 0 || result.length >= 100) { return; }
    let files: fs.Dirent[];
    try { files = fs.readdirSync(dir, {withFileTypes: true}); }
    catch { return; }
    for (const file of files) {
        const full = path.join(dir, file.name);
        if (file.isDirectory() && !/^(?:CMakeFiles|node_modules|\.git)$/i.test(file.name)) {
            images(full, depth - 1, result);
        } else if (file.isFile() && linked.test(file.name)) {
            result.push(full);
        }
    }
}

export function firmwareFiles(root: string, configured: string) {
    const value = configured.trim().replace(/^"(.+)"$/, '$1').replace(/\\/g, '/');
    const files: string[] = [];
    let missing = '';
    let explicit = false;
    if (value && (root || path.isAbsolute(value))) {
        const file = expandPath(value, root);
        try {
            const stat = fs.statSync(file);
            if (stat.isFile()) { return { files: [file], missing, explicit: true }; }
            if (stat.isDirectory()) {
                explicit = true;
                images(file, 8, files);
                if (!files.length) { missing = file; }
            }
        } catch { missing = file; }
    }
    if (root && !files.length) {
        for (const dir of ['build', 'Debug', 'Release', 'MDK-ARM', 'out']) {
            images(path.join(root, dir), 8, files);
        }
        images(root, 0, files);
    }
    return { files: [...new Set(files)].sort(), missing, explicit };
}

export function checkImage(file: string) {
    if (/\.bin$/i.test(file)) { throw new Error('BIN 需要指定烧录地址，请选择带地址的 ELF、AXF、OUT 或 HEX'); }
    if (!linked.test(file) && !/\.(i?hex)$/i.test(file)) {
        throw new Error('不支持该镜像类型，请选择 ELF、AXF、OUT 或 HEX 文件');
    }
    const fd = fs.openSync(file, 'r');
    const header = Buffer.alloc(32);
    try { fs.readSync(fd, header, 0, header.length, 0); }
    finally { fs.closeSync(fd); }
    if (linked.test(file) && (header.readUInt32BE(0) !== 0x7f454c46 || header[4] !== 1 ||
        header[5] !== 1 || header.readUInt16LE(18) !== 40)) {
        throw new Error('镜像不是有效的 32 位小端 ARM ELF，请重新编译 STM32 工程');
    }
    if (/\.(i?hex)$/i.test(file) && !/^:[0-9a-f]{10}/i.test(header.toString('ascii'))) {
        throw new Error('HEX 文件格式异常，请重新编译工程');
    }
    if (!fs.statSync(file).size) { throw new Error('固件文件为空'); }
}
