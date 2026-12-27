import * as assert from 'node:assert/strict';
import { LatestWords, PollBudget } from '../concurrentWatch';

suite('Concurrent watch', () => {
    test('only reuses fresh matching words and handles zero and narrow values', () => {
        const cache = new LatestWords();
        const leaf = { expr: 'INS.v', address: '0x20000004', size: 1 };
        const channel = { name: leaf.expr, address: 0x20000004, size: 1 };
        cache.put(channel, 0xffffffff, 0);
        assert.equal(cache.get(leaf, 299), 255);
        assert.equal(cache.get({ ...leaf, size: 4 }, 100), undefined);
        assert.equal(cache.get({ ...leaf, address: '0x20000008' }, 100), undefined);
        assert.equal(cache.get({ ...leaf, expr: 'other' }, 100), undefined);
        assert.equal(cache.get(leaf, 300), undefined);
        cache.put(channel, 0, 301);
        assert.equal(cache.get(leaf, 302), 0);
        cache.clear();
        assert.equal(cache.get(leaf, 303), undefined);
    });
    test('isolated gaps do not throttle, successive gaps back off and then recover', () => {
        const p = new PollBudget();
        p.observe(2500);
        p.observe(0);
        assert.equal(p.factor, 1);
        for (let i = 0; i < 8; i++) { p.observe(1); }
        assert.equal(p.factor, 8);
        assert.ok(p.due(100, 50, true));
        assert.ok(!p.due(800, 50, true));
        assert.ok(p.due(900, 50, true));
        assert.ok(p.due(950, 50, false));
        for (let i = 0; i < 18; i++) { p.observe(0); }
        assert.equal(p.factor, 1);
        assert.ok(p.due(1000, 200, true));
        assert.ok(!p.due(1100, 200, true));
        p.reset();
        assert.ok(p.due(1100, 200, true));
    });
});
