import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDreams } from './server.mjs';
import { beginStroke, brushStep, taper } from './public/brushes.js';

test('brushes taper at both ends and keep seeded, sparse, varied decoration', () => {
  const stroke = beginStroke(123); stroke.length = 800;
  assert.ok(taper(stroke, 0) < .1);
  assert.ok(taper(stroke, 800) < .1);
  assert.ok(taper(stroke, 400) > .95);
  assert.ok(taper(stroke, 25) < taper(stroke, 50));
  assert.ok(taper(stroke, 775) < taper(stroke, 750));
  const generate = brush => {
    const s = beginStroke(123), geometry = [];
    s.length = 1600;
    for (let i = 1; i <= 200; i++) geometry.push(...brushStep(s, { brush, color: '#b5eee5' }, i * 8, 100, [(i - 1) * 8, 100], i * 8, 1000));
    return geometry;
  };
  const frost = generate('frost'), dust = generate('dust');
  assert.deepEqual(frost, generate('frost'));
  const roots = frost.filter(m => m.spread && m.px === m.anchorX && m.py === m.anchorY);
  assert.ok(roots.length > 50 && roots.length < 240, 'fewer roots than the old 400 uniform branches');
  const lengths = roots.map(m => Math.hypot(m.x - m.px, m.y - m.py));
  assert.ok(Math.max(...lengths) > Math.min(...lengths) * 2);
  const groups = new Map(); for (const m of roots) groups.set(m.at, (groups.get(m.at) || 0) + 1);
  assert.ok([...groups.values()].includes(1), 'asymmetric branches');
  assert.ok([...groups.values()].includes(2), 'paired branches');
  const stars = dust.filter(m => m.type === 'star');
  assert.ok(stars.length > 40 && stars.length < 300, 'fewer than the old 800 particles');
  assert.ok(new Set(stars.map(m => m.size.toFixed(1))).size > 12);
});

test('shared drawing: validation, deduplication, replay after restart, session limits', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dreams-test-'));
  let server;
  const start = async () => { server = createDreams({ dataDir, duration: 200, cooldown: 1000 }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return `http://127.0.0.1:${server.address().port}`; };
  const stop = async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); };
  try {
    let base = await start();
    const post = (url, data, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await fetch(base + '/wall')).status, 200);
    assert.equal((await fetch(base + '/data/events.jsonl')).status, 404);
    assert.equal((await post('/api/join', {}, { Origin: 'https://other.test' })).status, 403);
    const join = await post('/api/join', {}), cookie = join.headers.get('set-cookie').split(';')[0], session = await join.json();
    assert.equal(join.status, 200); assert.ok(session.aura.name);
    const restored = await (await fetch(base + '/api/attempt', { headers: { Cookie: cookie } })).json();
    assert.equal(restored.session.token, session.token);
    assert.equal(restored.session.until, session.until);
    assert.equal((await (await fetch(base + '/api/attempt')).json()).session, null);
    assert.equal((await post('/api/join', {}, { Cookie: cookie })).status, 429);
    const packet = { token: session.token, seq: 1, points: [[.2, .3, 1], [.4, .5, 0]] };
    assert.equal((await post('/api/points', { ...packet, points: [[2, .3, 1]] })).status, 400);
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 409);
    assert.equal((await post('/api/points', packet)).status, 200);
    assert.equal((await (await fetch(base + '/api/attempt', { headers: { Cookie: cookie } })).json()).session.seq, 1);
    assert.equal((await (await post('/api/points', packet)).json()).duplicate, true);
    const before = await (await fetch(base + '/api/history')).json(); assert.equal(before.events.length, 2);
    // SSE reconnect sends missed events only.
    const abort = new AbortController();
    const live = await fetch(base + '/api/events', { headers: { 'Last-Event-ID': '1' }, signal: abort.signal });
    const chunk = new TextDecoder().decode((await live.body.getReader().read()).value); assert.match(chunk, /"type":"points"/); assert.doesNotMatch(chunk, /"type":"join"/); abort.abort();
    await new Promise(resolve => setTimeout(resolve, 220));
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 403);
    await stop(); base = await start();
    const after = await (await fetch(base + '/api/history')).json(); assert.deepEqual(after.events, before.events);
    const res = await post('/api/join', {}); assert.equal(res.status, 200);
    const history = await (await fetch(base + '/api/history')).json(); assert.equal(history.events.at(-1).id, 3);
  } finally { if (server?.listening) await stop(); rmSync(dataDir, { recursive: true, force: true }); }
});
