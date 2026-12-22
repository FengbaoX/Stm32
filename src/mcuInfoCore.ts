import * as net from 'net';

export interface McuInfoSnapshot {
    raw: string;
    version: string;
    dpidr: string;
    cores: string[];
    timestamp: string;
}

function stripControlSequences(value: string): string {
    return value
        .replace(/\xff[\xfb-\xfe][^\xff]?/g, '')
        .replace(/\xff\xff/g, '')
        .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
        .replace(/\x00/g, '')
        .replace(/\r/g, '');
}

function parseSnapshot(raw: string): McuInfoSnapshot {
    const lines = raw.split('\n');
    const version = lines.find(line =>
        /Open On-Chip Debugger/i.test(line) && /\d+\.\d+/.test(line)
    )?.trim() || lines.find(line => /Open On-Chip Debugger/i.test(line))?.trim() || 'Unknown';
    const dpidr = raw.match(/DPIDR:(0x[0-9a-fA-F]+)/i)?.[1]
        || raw.match(/(?:SWD\s+)?DPIDR\s+(0x[0-9a-fA-F]+)/i)?.[1]
        || 'Unknown';
    const cores = [...new Set(
        [...raw.matchAll(/\b(?:Cortex-[A-Z0-9]+|cortex_[a-z0-9]+|RISC-V[^\r\n,]*)/gi)]
            .map(match => {
                const core = match[0].trim();
                return core.toLowerCase().startsWith('cortex_')
                    ? `Cortex-${core.substring(7).toUpperCase()}`
                    : core;
            })
    )];
    return {
        raw,
        version,
        dpidr,
        cores,
        timestamp: new Date().toLocaleString()
    };
}

export function readOpenOcdInfo(port: number, timeoutMs = 8000): Promise<McuInfoSnapshot> {
    const commands = [
        'version',
        'targets',
        'dap names',
        'foreach d [dap names] { echo DPIDR:[$d dpreg 0] }',
        'dap info',
        'flash list',
        'cmsis-dap info'
    ];

    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: '127.0.0.1', port });
        let content = '';
        let settled = false;
        const finish = (error?: Error) => {
            if (settled) { return; }
            settled = true;
            socket.removeAllListeners();
            socket.destroy();
            if (error) {
                reject(error);
            } else {
                resolve(parseSnapshot(stripControlSequences(content)));
            }
        };

        socket.setTimeout(timeoutMs, () => {
            finish(new Error(`读取 MCU 信息超时（${timeoutMs}ms），Telnet 端口 ${port}`));
        });
        socket.once('error', error => finish(error));
        socket.on('data', data => {
            // OpenOCD's Telnet server starts with binary IAC negotiation bytes.
            // latin1 preserves every byte so they can be stripped before UTF-8 content is parsed.
            content += stripControlSequences(data.toString('latin1'));
            const cleaned = stripControlSequences(content);
            const promptCount = (cleaned.match(/(?:^|\n)> /g) || []).length;
            // Initial prompt + one prompt after each command response.
            if (promptCount >= commands.length + 1) {
                if (settled) { return; }
                settled = true;
                socket.removeAllListeners();
                socket.destroy();
                resolve(parseSnapshot(cleaned));
            }
        });
        socket.once('connect', () => {
            socket.write(`${commands.join('\n')}\n`);
        });
    });
}
