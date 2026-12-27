import * as net from 'net';
import { stripOpenOcdTelnetControls } from './flashCore';
import { LinkHealth } from './linkHealth';

export class TelnetLines {
    private tail = '';

    accept(chunk: Buffer) {
        const lines = (this.tail + chunk.toString('latin1')).split('\n');
        this.tail = lines.pop() || '';
        if (this.tail.length > 1024 * 1024) { throw new Error('OpenOCD 响应超出单行限制'); }
        return lines.map(line => stripOpenOcdTelnetControls(line).trim().replace(/^>\s*/, '')).filter(Boolean);
    }
}

interface SessionHooks {
    valid(): boolean;
    target(): string;
    connected(): void;
    receive(lines: string[]): void;
    render(): void;
    error(err: Error): void;
    closed(): void;
}

// Transport owns the socket, parser and heartbeat. The caller owns retry
// policy and decides whether this session still belongs to the current ELF.
export class TelnetSession {
    readonly socket = new net.Socket();
    private timer?: NodeJS.Timeout;
    private disposed = false;

    constructor(port: number, speed: number, link: LinkHealth, hooks: SessionHooks) {
        const sock = this.socket;
        const parser = new TelnetLines();
        link.connect(port, performance.now());
        link.requested = speed;
        hooks.render();
        sock.setNoDelay(true);
        const pulse = () => {
            if (this.disposed || sock.destroyed || !hooks.valid()) { return; }
            const action = link.pulse(performance.now());
            if (action === 'expired') {
                sock.destroy(new Error('OpenOCD 心跳超时'));
                return;
            }
            if (action === 'send') {
                sock.write('set olw_state "OLWS:[catch {' + (hooks.target() || '[target current] ') + 'curstate} olw_v]:$olw_v"\n');
            }
            hooks.render();
        };
        sock.setTimeout(4500, () => sock.destroy(new Error('Telnet 连接超时')));
        sock.on('error', err => {
            if (!this.disposed) { hooks.error(err); }
        });
        sock.once('close', () => {
            clearInterval(this.timer);
            if (!this.disposed) { hooks.closed(); }
        });
        sock.on('data', data => {
            if (this.disposed) { return; }
            let lines: string[];
            try { lines = parser.accept(data); }
            catch (err) { sock.destroy(err as Error); return; }
            if (lines.length) { hooks.receive(lines); }
        });
        sock.connect(port, '127.0.0.1', () => {
            if (this.disposed || !hooks.valid()) { return; }
            sock.setTimeout(0);
            sock.write(speed > 0 ? `adapter speed ${speed}\n` : 'adapter speed\n');
            sock.write('set olw_probe "OLWP:[adapter name]"\nset olw_target "OLWT:[target current]:[target names]"\n');
            this.timer = setInterval(pulse, 1000);
            pulse();
            if (!this.disposed) { hooks.connected(); }
        });
    }

    dispose() {
        this.disposed = true;
        clearInterval(this.timer);
        this.socket.destroy();
    }
}
