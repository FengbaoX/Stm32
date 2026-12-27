export type DebugSessionKind =
    | 'cortex-debug'
    | 'official-openocd'
    | 'official-generic'
    | 'official-stlink'
    | 'official-jlink'
    | 'unknown';

export interface DebugSessionPorts {
    telnet?: number;
    tcl?: number;
    gdb?: number;
}

export interface DebugSessionDescriptor {
    type: string;
    kind: DebugSessionKind;
    serverExe?: string;
    ports: DebugSessionPorts;
    ownsProbe: boolean;
    supportsOpenOcdTransport: boolean;
    pluginShouldStartWatch: boolean;
}

export const OFFICIAL_DEBUG_TYPES = [
    'stgdbtarget',
    'openocdgdbtarget',
    'stlinkgdbtarget',
    'jlinkgdbtarget'
] as const;

export const DEFAULT_OFFICIAL_OPENOCD_PORTS: Required<DebugSessionPorts> = {
    telnet: 4444,
    tcl: 6666,
    gdb: 3333
};

function toInt(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 65536) {
        return Math.trunc(value);
    }
    if (typeof value === 'string' && /^\d{1,5}$/.test(value.trim())) {
        const parsed = Number.parseInt(value.trim(), 10);
        if (parsed > 0 && parsed < 65536) {
            return parsed;
        }
    }
    return undefined;
}

function serverParameterValue(parameters: unknown, parameterName: string): string | undefined {
    if (!Array.isArray(parameters)) {
        return undefined;
    }
    for (let index = 0; index < parameters.length; index++) {
        const current = String(parameters[index] ?? '').trim();
        if (current === parameterName) {
            const next = String(parameters[index + 1] ?? '').trim();
            if (next && !next.startsWith('-')) {
                return next;
            }
        }
        const combined = current.split(/\s+/);
        if (combined[0] === parameterName && combined[1]) {
            return combined[1];
        }
    }
    return undefined;
}

function portFromServerParameter(
    parameters: unknown,
    parameterName: string,
    fallback?: number
): number | undefined {
    return toInt(serverParameterValue(parameters, parameterName)) ?? fallback;
}

// Cortex-Debug emits the actual OpenOCD command line before the server starts.
export function launchTelnetPort(output: string): number | undefined {
    if (!/Launching gdb-server:/i.test(output)) { return; }
    const matches = [...output.matchAll(/\btelnet(?:_|\s+)port\s+(\d+)\b/gi)];
    return toInt(matches.at(-1)?.[1]);
}

export function rttDataPort(preferred: number, ports: DebugSessionPorts): number {
    const reserved = [ports.telnet, ports.gdb, ports.tcl];
    let candidate = preferred;
    while (reserved.includes(candidate)) {
        candidate = candidate === 65535 ? 49152 : candidate + 1;
    }
    return candidate;
}

export function inferDebugSessionDescriptor(
    configuration: Record<string, unknown>,
    fallbackTelnetPort = 50002
): DebugSessionDescriptor {
    const type = typeof configuration.type === 'string' ? configuration.type : '';
    const serverExe = typeof configuration.serverExe === 'string'
        ? configuration.serverExe.trim()
        : undefined;
    const isOpenOcd = !serverExe || serverExe === 'openocd';

    if (type === 'cortex-debug') {
        const allocated = configuration.pvtPorts as Record<string, unknown> | undefined;
        return {
            type,
            kind: 'cortex-debug',
            serverExe,
            ports: {
                telnet: toInt(allocated?.telnetPort) ?? toInt(configuration.telnetPort) ?? fallbackTelnetPort,
                tcl: toInt(allocated?.tclPort) ?? toInt(configuration.tclPort),
                gdb: toInt(allocated?.gdbPort) ?? toInt(configuration.gdbPort)
            },
            ownsProbe: true,
            supportsOpenOcdTransport: true,
            pluginShouldStartWatch: true
        };
    }

    if (type === 'stlinkgdbtarget') {
        return {
            type,
            kind: 'official-stlink',
            serverExe,
            ports: {},
            ownsProbe: true,
            supportsOpenOcdTransport: false,
            pluginShouldStartWatch: false
        };
    }

    if (type === 'jlinkgdbtarget') {
        return {
            type,
            kind: 'official-jlink',
            serverExe,
            ports: {},
            ownsProbe: true,
            supportsOpenOcdTransport: false,
            pluginShouldStartWatch: false
        };
    }

    if (type === 'openocdgdbtarget' || (type === 'stgdbtarget' && isOpenOcd)) {
        const parameters = configuration.serverParameters;
        return {
            type,
            kind: 'official-openocd',
            serverExe,
            ports: {
                telnet: portFromServerParameter(
                    parameters,
                    'telnet_port',
                    DEFAULT_OFFICIAL_OPENOCD_PORTS.telnet
                ),
                tcl: portFromServerParameter(
                    parameters,
                    'tcl_port',
                    DEFAULT_OFFICIAL_OPENOCD_PORTS.tcl
                ),
                gdb: toInt(configuration.serverPort) ??
                    portFromServerParameter(
                        parameters,
                        'gdb_port',
                        DEFAULT_OFFICIAL_OPENOCD_PORTS.gdb
                    )
            },
            ownsProbe: true,
            supportsOpenOcdTransport: true,
            pluginShouldStartWatch: true
        };
    }

    if (type === 'stgdbtarget') {
        return {
            type,
            kind: 'official-generic',
            serverExe,
            ports: {},
            ownsProbe: true,
            supportsOpenOcdTransport: false,
            pluginShouldStartWatch: false
        };
    }

    return {
        type,
        kind: 'unknown',
        serverExe,
        ports: {},
        ownsProbe: false,
        supportsOpenOcdTransport: false,
        pluginShouldStartWatch: false
    };
}

export function describeDebugSession(descriptor: DebugSessionDescriptor): string {
    if (descriptor.kind === 'cortex-debug') {
        return 'Cortex-Debug';
    }
    if (descriptor.kind === 'official-openocd') {
        return `官方 OpenOCD (${descriptor.type})`;
    }
    if (descriptor.kind === 'official-stlink') {
        return `官方 ST-Link DAP (${descriptor.type})`;
    }
    if (descriptor.kind === 'official-jlink') {
        return `官方 J-Link DAP (${descriptor.type})`;
    }
    if (descriptor.kind === 'official-generic') {
        return `官方通用 GDB Server (${descriptor.type})`;
    }
    return `未知调试会话 (${descriptor.type || 'unknown'})`;
}
