// One instance per logical watch. A TCP connection alone does not reset retries.
export type Phase = 'idle' | 'connecting' | 'online' | 'retry' | 'failed' | 'stale';
const labels = { idle: '停止', connecting: '连接中', online: '在线', retry: '等待重连', failed: '断开', stale: 'ELF 已变更' };

export class LinkHealth {
    phase: Phase = 'idle';
    attempts = 0;
    port = 0;
    target = '';
    adapter = '';
    speed = 0;
    requested = 0;
    private heartbeatAt = 0;
    private lastReply = 0;
    private connectedAt = 0;
    private batchAt = 0;
    private sampleAt = 0;
    private batches = 0;
    private latency = 0;
    hz = 0;
    ms = 0;
    fps = 0;
    lost = 0;
    received = 0;
    binary = false;

    connect(port: number, now: number) {
        this.phase = 'connecting';
        this.port = port;
        this.connectedAt = this.sampleAt = this.lastReply = now;
        this.heartbeatAt = 0;
        this.adapter = this.target = '';
        this.speed = this.hz = this.ms = this.batches = this.latency = 0;
        this.resetStream();
    }

    resetStream() {
        this.fps = this.lost = this.received = 0;
        this.binary = false;
    }

    reply(now: number) {
        this.lastReply = now;
        this.phase = 'online';
        if (now - this.connectedAt >= 5000) { this.attempts = 0; }
    }

    retry(limit: number): number | undefined {
        if (this.attempts >= limit) {
            this.phase = 'failed';
            return;
        }
        this.phase = 'retry';
        return Math.min(8000, 500 * 2 ** this.attempts++);
    }

    pulse(now: number): 'expired' | 'send' | 'wait' {
        if (now - this.lastReply >= 6000) { return 'expired'; }
        if (this.heartbeatAt && now - this.heartbeatAt < 1000) { return 'wait'; }
        this.heartbeatAt = now;
        return 'send';
    }

    beginBatch(now: number) { this.batchAt = now; }
    endBatch(now: number) {
        this.reply(now);
        this.batches++;
        this.latency += Math.max(0, now - this.batchAt);
    }

    describe(now: number, cpu: string, mode: string, rtt: string, active: boolean) {
        const elapsed = now - this.sampleAt;
        if (elapsed >= 1000) {
            this.hz = this.batches * 1000 / elapsed;
            this.ms = this.batches ? this.latency / this.batches : 0;
            this.batches = this.latency = 0;
            this.sampleAt = now;
        }
        const loss = this.binary && this.received
            ? (100 * this.lost / (this.lost + this.received)).toFixed(3) + '%' : '—';
        const dap = mode === 'text' ? 'mdw' : mode === 'batch' ? 'DAP ' + this.hz.toFixed(1) + ' Hz' : 'DAP 暂停';
        const phase = labels[this.phase];
        const text = this.phase === 'online'
            ? '$(pulse) ' + cpu + ' · ' + dap + ' · RTT ' + (active ? Math.round(this.fps) + ' fps' : rtt)
            : '$(debug-disconnect) Live Watch ' + phase;
        const tooltip = [
            phase + ' · Telnet ' + this.port + ' · 重试 ' + this.attempts,
            '探针驱动 ' + (this.adapter || '未知') + ' · 目标 ' + (this.target || '未知'),
            '时钟设置 ' + (this.requested ? this.requested + ' kHz' : '沿用目标') +
                ' · OpenOCD 报告 ' + (this.speed ? this.speed + ' kHz' : '未知'),
            'CPU ' + cpu + ' · ' + dap + ' · 批量响应 ' + (this.hz ? this.ms.toFixed(1) + ' ms' : '—'),
            'RTT ' + rtt + ' · 本次连接缺帧 ' + (this.binary ? this.lost : '—') + ' · 缺帧率 ' + loss,
            '点击查看连接日志'
        ].join('\n');
        return { text, tooltip };
    }
}
