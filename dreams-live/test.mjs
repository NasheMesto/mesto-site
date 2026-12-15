import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDreams } from './server.mjs';
import { beginStroke, brushStep, taper } from './public/brushes.js';
import { createView, setView, worldPoint, SIZE } from './public/view.js';

test('zoom keeps its focal point and turns equal screen brushes into smaller world brushes', () => {
  const view = createView(), anchor = worldPoint(view, 400, 300);
  setView(view, 3, 400, 300);
  assert.deepEqual(worldPoint(view, 400, 300), anchor);
  const left = worldPoint(view, 400, 300), right = worldPoint(view, 430, 300);
  assert.ok(Math.abs(right[0] - left[0] - 10) < 1e-8);
  setView(view, 99, 0, 0, [SIZE * 2, SIZE * 2]);
  assert.equal(view.zoom, 6); assert.equal(view.x, SIZE - SIZE / 6);
  setView(view, 1); assert.equal(view.x, 0); assert.equal(view.y, 0);
  for (const brush of ['dust', 'frost', 'bloom', 'prism']) {
    const full = beginStroke(123), fine = beginStroke(123, 1 / 3);
    const big = [], small = [];
    for (let i = 1; i <= 50; i++) {
      big.push(...brushStep(full, { brush, color: '#d8c4ff' }, i * 8, 100, [(i - 1) * 8, 100], i * 8, 1000));
      small.push(...brushStep(fine, { brush, color: '#d8c4ff' }, i * 8 / 3, 100 / 3, [(i - 1) * 8 / 3, 100 / 3], i * 8 / 3, 1000));
    }
    assert.equal(big.length, small.length);
    for (let i = 0; i < big.length; i++) {
      assert.ok(Math.abs(big[i].x / 3 - small[i].x) < 1e-8);
      if (big[i].size) assert.ok(Math.abs(big[i].size / 3 - small[i].size) < 1e-8);
      assert.ok(Math.abs(big[i].anchorY / 3 - small[i].anchorY) < 1e-8);
    }
    if (brush === 'prism') assert.ok(big.some(m => m.type === 'prism'));
    if (brush === 'frost') assert.ok(big.some(m => m.type === 'frostHalo'));
  }
});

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
    assert.equal((await post('/api/points', { ...packet, points: [[.2, .3, 1, .01]] })).status, 400);
    assert.equal((await post('/api/points', { ...packet, points: [[.2, .3, 1, 2]] })).status, 400);
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 409);
    assert.equal((await post('/api/points', packet)).status, 200);
    assert.equal((await (await fetch(base + '/api/attempt', { headers: { Cookie: cookie } })).json()).session.seq, 1);
    assert.equal((await (await post('/api/points', packet)).json()).duplicate, true);
    assert.equal((await post('/api/points', { token: session.token, seq: 2, points: [[.5, .6, 1, .25], [.6, .7, 0, .25]] })).status, 200);
    const before = await (await fetch(base + '/api/history')).json(); assert.equal(before.events.length, 3);
    assert.equal(before.events.at(-1).points[0][3], .25);
    // SSE reconnect sends missed events only.
    const abort = new AbortController();
    const live = await fetch(base + '/api/events', { headers: { 'Last-Event-ID': '1' }, signal: abort.signal });
    const chunk = new TextDecoder().decode((await live.body.getReader().read()).value); assert.match(chunk, /"type":"points"/); assert.doesNotMatch(chunk, /"type":"join"/); abort.abort();
    await new Promise(resolve => setTimeout(resolve, 220));
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 403);
    await stop(); base = await start();
    const after = await (await fetch(base + '/api/history')).json(); assert.deepEqual(after.events, before.events);
    const res = await post('/api/join', {}); assert.equal(res.status, 200);
    const history = await (await fetch(base + '/api/history')).json(); assert.equal(history.events.at(-1).id, 4);
  } finally { if (server?.listening) await stop(); rmSync(dataDir, { recursive: true, force: true }); }
});
