import * as assert from 'node:assert/strict';
import { LinkHealth } from '../linkHealth';

suite('Link health', () => {
    test('caps retries, resets only after sustained replies', () => {
        const link = new LinkHealth();
        for (const delay of [500, 1000, 2000, 4000, 8000, 8000, undefined]) {
            link.connect(50006, 10);
            link.reply(120);
            assert.equal(link.retry(6), delay);
        }
        assert.equal(link.phase, 'failed');
        link.connect(4444, 20);
        link.reply(5500);
        assert.equal(link.retry(6), 500);
        assert.equal(link.retry(0), undefined);
    });

    test('rate limits heartbeat and detects silence', () => {
        const link = new LinkHealth();
        link.connect(4444, 50);
        assert.equal(link.pulse(50), 'send');
        assert.equal(link.pulse(1049), 'wait');
        assert.equal(link.pulse(1050), 'send');
        link.reply(1111);
        assert.equal(link.pulse(7110), 'send');
        assert.equal(link.pulse(7111), 'expired');
    });

    test('reports completed batches and frame gaps separately', () => {
        const link = new LinkHealth();
        link.connect(50006, 0);
        link.beginBatch(100);
        link.endBatch(120);
        link.binary = true;
        link.received = 990;
        link.lost = 10;
        const info = link.describe(1000, 'running', 'batch', '采样中', true);
        assert.match(info.tooltip, /1\.000%/);
        assert.match(info.tooltip, /20\.0 ms/);
        assert.match(info.text, /1\.0 Hz/);
        link.resetStream();
        assert.doesNotMatch(link.describe(2000, 'halted', 'text', '暂停', false).tooltip, /%/);
    });
});
