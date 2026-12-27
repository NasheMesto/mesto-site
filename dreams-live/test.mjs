import { normalizeNoteAppearance, noteAppearance } from './public/note-appearance.js';
import { notePlacement } from './public/notes-layout.js';
import { NotesStore, NOTE_RESET } from './notes.mjs';
import { randomUUID } from 'node:crypto';
import { historyAt } from './public/history.js';
import { fadingWeights, retirementOpacity, retireOverflow } from './public/fading.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDreams, runtimeConfig, liveEvents } from './server.mjs';
import { beginStroke, brushStep, taper, describeAura, prismHues } from './public/brushes.js';
import { createStrokeSmoother } from './public/smoothing.js';
import { InkField, INK_LIFETIME } from './field.mjs';
import { createView, setView, worldPoint, SIZE } from './public/view.js';
import { chooseArea, AREA_ZOOM } from './areas.mjs';
import { createDelivery } from './public/delivery.js';

test('prism labels describe the two rendered hues, including the former green peach', () => {
  assert.equal(describeAura({ brush: 'prism', color: '#e1d0ff' }).name, 'Призма · розовый + жёлтый');
  assert.equal(describeAura({ brush: 'prism', color: '#ffc6b5' }).name, 'Призма · лаймовый + бирюзовый');
  assert.equal(describeAura({ brush: 'prism', color: '#b5eee5' }).name, 'Призма · синий + розовый');
  for (const color of ['#e1d0ff', '#ffc6b5', '#b5eee5']) {
    const [a, b] = prismHues(color); assert.ok(Math.abs((b - a + 360) % 360 - 90) < 1e-8);
  }
  assert.equal(describeAura({ brush: 'frost', color: '#b5eee5', name: 'Мятная морозная свежесть' }).name, 'Мятная морозная свежесть');
});

test('lightweight smoothing reduces alternating jitter, preserves endpoints and stays bounded', () => {
  const smoother = createStrokeSmoother(); smoother.start(0, 0);
  const output = [];
  for (let i = 1; i <= 30; i++) {
    const points = smoother.push(i * 10, i % 2 ? 3 : -3);
    assert.ok(points.length <= 12); output.push(...points);
  }
  assert.ok(Math.max(...output.map(p => Math.abs(p[1]))) < 2.5, 'input jitter is 3px in each direction');
  const tail = smoother.finish(); assert.deepEqual(tail.at(-1), [300, -3]);
  smoother.start(800, 400);
  assert.ok(smoother.push(820, 410).every(p => p[0] >= 800), 'a separate stroke never joins the previous one');
  const full = createStrokeSmoother(), zoomed = createStrokeSmoother(); full.start(0, 0); zoomed.start(0, 0);
  for (const [x, y] of [[30, 10], [70, 35], [110, 5]]) {
    const a = full.push(x, y, 1), b = zoomed.push(x / 6, y / 6, 1 / 6);
    assert.equal(a.length, b.length);
    a.forEach((p, i) => p.forEach((value, k) => assert.ok(Math.abs(value / 6 - b[i][k]) < 1e-8)));
  }
});

test('crowded ink clears quickly, preserves fresh ink and stops with room to draw', () => {
  const sparse = new InkField({ time: 0, clock: 0 });
  for (let i = 0; i < 100; i++) sparse.paint(`same-${i}`, [[.4, .4, 1], [.45, .4, 2]], 'neon', 0);
  assert.equal(sparse.advance(1000).rate, 1); assert.ok(sparse.coverage < .05, 'overlapping marks are not counted as new screen area');
  const full = new InkField({ time: 0, clock: 0 });
  for (let row = 0; row <= 40; row++) full.paint(`row-${row}`, [[0, row / 40, 1], [1, row / 40, 2]], 'cloud', 0);
  assert.ok(full.advance(1000).coverage > .7); assert.equal(full.rate, 30);
  full.advance(19000); full.paint('fresh', [[.5, .5, 1], [.51, .5, 2]], 'neon');
  const oldClock = full.clock; full.advance(20000); assert.equal(full.clock - oldClock, 30000);
  full.advance(21000);
  assert.ok(full.clock > INK_LIFETIME); assert.equal(full.rate, 1); assert.ok(full.coverage < .05);
  assert.ok([...full.cells].some(expiry => expiry > full.clock), 'newer ink survives when older ink disappears');
});


test('clearing keeps going near its trigger and stops after 35 percent background is free', () => {
  const field = new InkField({ time: 0, clock: 0 });
  const occupy = fraction => { field.cells.fill(0); field.cells.fill(INK_LIFETIME, 0, Math.round(field.cells.length * fraction)); };
  occupy(.69); assert.equal(field.advance(1000).rate, 1);
  occupy(.75); assert.equal(field.advance(2000).rate, 30);
  occupy(.68); assert.equal(field.advance(3000).rate, 30);
  occupy(.64); assert.equal(field.advance(4000).rate, 1);
  occupy(.68); assert.equal(field.advance(5000).rate, 1);
});

test('crowded decay clock is shared through SSE and survives a server restart', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dreams-decay-')), now = Date.now(), events = [];
  let id = 0, server;
  events.push({ type: 'join', id: ++id, time: now - 10000, session: 'background', aura: { brush: 'cloud', color: '#d9b5ff', name: 'Облака' }, seed: 1, until: null });
  for (let row = 0; row <= 40; row++) events.push({ type: 'points', id: ++id, time: now - 9000, session: 'background', seq: row + 1, points: [[0, row / 40, 1], [1, row / 40, 2]] });
  writeFileSync(path.join(dataDir, 'events.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
  const start = async () => { server = createDreams({ dataDir }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return `http://127.0.0.1:${server.address().port}`; };
  const stop = async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); };
  try {
    let base = await start();
    const config = await (await fetch(base + '/api/config')).json(); assert.equal(config.decay.rate, 30); assert.ok(config.decay.coverage > .5);
    const abort = new AbortController(), stream = await fetch(base + '/api/events', { signal: abort.signal });
    const chunk = new TextDecoder().decode((await stream.body.getReader().read()).value);
    const ready = JSON.parse(chunk.match(/event: ready\ndata: ([^\n]+)/)[1]); abort.abort();
    assert.equal(ready.decay.rate, 30);
    const headers = { 'Content-Type': 'application/json' };
    const joined = await (await fetch(base + '/api/join', { method: 'POST', headers, body: '{}' })).json();
    assert.equal((await fetch(base + '/api/points', { method: 'POST', headers, body: JSON.stringify({ token: joined.token, seq: 1, points: [[.2, .3, 1], [.3, .4, 2]] }) })).status, 200);
    const compressedHistory = await fetch(base + '/api/history'); assert.equal(compressedHistory.headers.get('content-encoding'), 'gzip');
    const before = await compressedHistory.json(), last = before.events.at(-1);
    const plainHistory = await fetch(base + '/api/history', { headers: { 'Accept-Encoding': 'identity' } });
    assert.equal(plainHistory.headers.get('content-encoding'), null); assert.deepEqual((await plainHistory.json()).events, before.events);
    assert.equal(last.decayRate, 30); assert.ok(Number.isFinite(last.decayTime)); assert.equal(last.points.at(-1)[2], 2);
    await stop(); base = await start();
    const restored = await (await fetch(base + '/api/config')).json();
    assert.equal(restored.decay.rate, 30); assert.ok(restored.decay.clock >= last.decayTime); assert.ok(restored.decay.coverage > .5);
  } finally { if (server?.listening) await stop(); rmSync(dataDir, { recursive: true, force: true }); }
});

test('changing a brush drains all previous points before replacing the aura', async () => {
  const packets = [];
  const delivery = createDelivery({ send: async p => { packets.push(structuredClone(p)); return { ok: true }; } });
  delivery.reset('old');
  for (let i = 0; i < 55; i++) delivery.enqueue([i / 100, .2, i ? 0 : 1]);
  await delivery.drain();
  assert.equal(packets.length, 2); assert.equal(packets.flatMap(p => p.points).length, 55);
  assert.deepEqual(packets.map(p => p.seq), [1, 2]);
  delivery.reset('new'); delivery.enqueue([.5, .6, 1]); await delivery.drain();
  assert.equal(packets.at(-1).token, 'new'); assert.equal(packets.at(-1).seq, 1);
});

test('event drawing is unlimited, and independent random brush/color changes retain the area and history', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dreams-free-'));
  const server = createDreams({ dataDir, world: 'event' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const realNow = Date.now;
  try {
    const first = await fetch(base + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const cookie = first.headers.get('set-cookie').split(';')[0], headers = { 'Content-Type': 'application/json', Cookie: cookie };
    let current = await first.json(); const area = current.area;
    assert.equal(current.until, null); assert.equal(current.unlimited, true);
    Date.now = () => realNow() + 61000;
    const saved = await fetch(base + '/api/points', { method: 'POST', headers, body: JSON.stringify({ token: current.token, seq: 1, points: [[.2, .3, 1]] }) });
    assert.equal(saved.status, 200, 'still drawing after the former minute limit');
    for (let i = 0; i < 12; i++) {
      const kind = i % 2 ? 'color' : 'brush', previous = current;
      const changed = await fetch(base + '/api/change', { method: 'POST', headers, body: JSON.stringify({ token: current.token, kind }) });
      assert.equal(changed.status, 200); current = await changed.json();
      if (kind === 'brush') { assert.notEqual(current.aura.brush, previous.aura.brush); assert.equal(current.aura.color, previous.aura.color); }
      else { assert.equal(current.aura.brush, previous.aura.brush); assert.notEqual(current.aura.color, previous.aura.color); }
      assert.deepEqual(current.area, area); assert.equal(current.until, null);
    }
    const bootstrap = await (await fetch(base + '/api/bootstrap', { headers })).json();
    assert.equal(bootstrap.cooldown, 0); assert.equal(bootstrap.retryAt, 0); assert.equal(bootstrap.session.token, current.token);
    const history = await (await fetch(base + '/api/history')).json();
    assert.equal(history.events[1].type, 'points'); assert.equal(history.events[1].seq, 1);
    assert.equal(history.events.filter(e => e.type === 'join').length, 13);
  } finally {
    Date.now = realNow; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); rmSync(dataDir, { recursive: true, force: true });
  }
});

test('live stream drops retired ink, keeps needed aura seeds, and leaves replay history intact', () => {
  const now = 1000000;
  const events = [
    { id: 1, type: 'join', session: 'retired', until: 100 },
    { id: 2, type: 'points', session: 'retired', time: 100 },
    { id: 3, type: 'join', session: 'recent', until: 200 },
    { id: 4, type: 'points', session: 'recent', time: now - 500 },
    { id: 5, type: 'join', session: 'active', until: now + 500 },
  ];
  assert.deepEqual(liveEvents(events, now).map(e => e.id), [3, 4, 5]);
  assert.equal(events.length, 5);
});

test('drawing survives repeated network failures and retries the same packet before later points', async () => {
  let time = 0, failures = 4, ended = 0; const packets = [];
  const outbox = createDelivery({ now: () => time, expired: () => ended++, send: async packet => {
    packets.push(structuredClone(packet));
    if (failures-- > 0) throw new Error('slow connection');
    return { ok: true };
  } });
  outbox.reset('first'); outbox.enqueue([.2, .3, 1, 1 / 6]);
  await outbox.flush(); outbox.enqueue([.3, .4, 0, 1 / 6]);
  for (let i = 0; i < 4; i++) { time += 5000; await outbox.flush(); }
  assert.equal(ended, 0); assert.equal(packets.length, 5);
  for (const packet of packets) assert.deepEqual(packet, packets[0]);
  await outbox.flush(); assert.equal(packets.at(-1).seq, 2);
  assert.deepEqual(packets.at(-1).points, [[.3, .4, 0, 1 / 6]]);
});

test('late expired response from a previous aura cannot finish the new attempt', async () => {
  let reply, ended = 0; const tokens = [];
  const outbox = createDelivery({ expired: () => ended++, send: packet => {
    tokens.push(packet.token);
    return tokens.length === 1 ? new Promise(resolve => { reply = resolve; }) : Promise.resolve({ ok: true });
  } });
  outbox.reset('old'); outbox.enqueue([.2, .3, 1]);
  const pending = outbox.flush();
  outbox.reset('new'); outbox.enqueue([.3, .4, 1]);
  reply({ ok: false, status: 403 }); await pending; await outbox.flush();
  assert.equal(ended, 0); assert.deepEqual(tokens, ['old', 'new']);
});

test('sequence recovery retains unsaved points and expiration only ends its own attempt', async () => {
  let time = 0, count = 0; const packets = [], ended = [];
  const outbox = createDelivery({ now: () => time, expired: token => ended.push(token), send: async packet => {
    packets.push(structuredClone(packet)); count++;
    if (count === 1) return { ok: false, status: 409, json: async () => ({ expected: 4 }) };
    return { ok: count === 2, status: 403 };
  } });
  outbox.reset('current'); outbox.enqueue([.2, .3, 1]); await outbox.flush();
  time = 5000; await outbox.flush();
  assert.equal(packets[1].seq, 4); assert.deepEqual(packets[1].points, packets[0].points);
  outbox.enqueue([.3, .4, 0]); await outbox.flush();
  assert.deepEqual(ended, ['current']);
});

test('sandbox and event use separate journals and reject each other\'s sessions', async () => {
  const dataRoot = mkdtempSync(path.join(tmpdir(), 'dreams-worlds-'));
  const sandboxConfig = runtimeConfig({ DREAMS_WORLD: 'sandbox', DREAMS_TEST_MODE: '1' }, dataRoot);
  const eventConfig = runtimeConfig({ DREAMS_WORLD: 'event', DREAMS_TEST_MODE: '1' }, dataRoot);
  assert.notEqual(sandboxConfig.dataDir, eventConfig.dataDir); assert.equal(eventConfig.testMode, false);
  const sandbox = createDreams(sandboxConfig), event = createDreams(eventConfig);
  await new Promise(resolve => sandbox.listen(0, '127.0.0.1', resolve));
  await new Promise(resolve => event.listen(0, '127.0.0.1', resolve));
  const testUrl = `http://127.0.0.1:${sandbox.address().port}`, eventUrl = `http://127.0.0.1:${event.address().port}`;
  try {
    const jsonHeaders = { 'Content-Type': 'application/json' };
    const joined = await (await fetch(testUrl + '/api/join', { method: 'POST', headers: jsonHeaders, body: '{}' })).json();
    const packet = { token: joined.token, seq: 1, points: [[.2, .2, 1, 1 / 6], [.3, .3, 0, 1 / 6]] };
    assert.equal((await fetch(testUrl + '/api/points', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(packet) })).status, 200);
    assert.equal((await (await fetch(testUrl + '/api/history')).json()).events.length, 2);
    assert.equal((await (await fetch(eventUrl + '/api/history')).json()).events.length, 0);
    assert.equal((await fetch(eventUrl + '/api/points', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(packet) })).status, 403);
    assert.equal((await (await fetch(eventUrl + '/api/config')).json()).world, 'event');
    assert.equal((await (await fetch(testUrl + '/api/config')).json()).world, 'sandbox');
  } finally {
    for (const server of [sandbox, event]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    rmSync(dataRoot, { recursive: true, force: true });
  }
});

test('starting areas avoid recent ink and reserve distinct patches for simultaneous visitors', () => {
  const now = Date.now(), first = chooseArea([], [], now, () => 0);
  assert.equal(first.zoom, 6);
  const next = chooseArea([], [first], now, () => 0);
  assert.notDeepEqual(next, first);
  const ink = [{ type: 'points', time: now, points: [[.02, .02, 1], [.15, .15, 0]] }];
  assert.notDeepEqual(chooseArea(ink, [], now, () => 0), first);
  assert.deepEqual(chooseArea([{ ...ink[0], time: now - 600001 }], [], now, () => 0), first);
  const areas = [];
  for (let i = 0; i < AREA_ZOOM ** 2; i++) areas.push(chooseArea([], areas, now, () => 0));
  assert.equal(new Set(areas.map(a => `${a.column}:${a.row}`)).size, 36);
});

test('zoom keeps its focal point and turns equal screen brushes into smaller world brushes', () => {
  const view = createView(), anchor = worldPoint(view, 400, 300);
  setView(view, 3, 400, 300);
  assert.deepEqual(worldPoint(view, 400, 300), anchor);
  const left = worldPoint(view, 400, 300), right = worldPoint(view, 430, 300);
  assert.ok(Math.abs(right[0] - left[0] - 10) < 1e-8);
  setView(view, 99, 0, 0, [SIZE * 2, SIZE * 2]);
  assert.equal(view.zoom, 24); assert.equal(view.x, SIZE - SIZE / 24);
  setView(view, 1); assert.equal(view.x, 0); assert.equal(view.y, 0);
  for (const brush of ['dust', 'frost', 'bloom', 'prism', 'cloud', 'liquid', 'fire', 'lightning', 'neon']) {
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
    if (['cloud', 'liquid', 'fire'].includes(brush)) assert.ok(big.some(m => m.type === brush));
    if (brush === 'lightning') assert.ok(big.some(m => m.electric));
    if (brush === 'neon') {
      assert.ok(big.some(m => m.type === 'curl'));
      for (let i = 0; i < big.length; i++) if (big[i].points) {
        assert.equal(big[i].points.length, small[i].points.length);
        big[i].points.forEach((p, j) => p.forEach((v, k) => assert.ok(Math.abs(v / 3 - small[i].points[j][k]) < 1e-8)));
      }
    }
    if (brush === 'frost') { assert.ok(big.some(m => m.frost)); assert.ok(big.every(m => m.type === 'line')); }
  }
});

test('new branches start at the hand path, and star clusters alternate with sparse gaps', () => {
  const generate = brush => {
    const stroke = beginStroke(375); stroke.length = 2000;
    return Array.from({ length: 200 }, (_, i) => brushStep(stroke, { brush, color: '#c8bbff' }, i * 8, 100, [i * 8 - 8, 100], i * 8, 1000)).flat();
  };
  const curls = generate('neon').filter(m => m.type === 'curl');
  assert.ok(curls.length > 20);
  for (const m of curls) assert.deepEqual(m.points[0], [m.anchorX, m.anchorY]);
  const left = curls.filter(m => m.points[1][1] < m.anchorY).length, right = curls.length - left;
  assert.ok(Math.max(left, right) > Math.min(left, right) * 2, 'one side carries the main rhythm');
  const reaches = curls.map(m => Math.max(...m.points.map(p => Math.hypot(p[0] - m.anchorX, p[1] - m.anchorY))));
  assert.ok(Math.max(...reaches) > Math.min(...reaches) * 3, 'small curls alternate with large accents');
  const lightning = generate('lightning').filter(m => m.electric);
  const groups = Map.groupBy ? Map.groupBy(lightning, m => m.at) : lightning.reduce((map, m) => map.set(m.at, [...(map.get(m.at) || []), m]), new Map());
  for (const group of groups.values()) {
    const root = group[0]; assert.equal(root.px, root.anchorX); assert.equal(root.py, root.anchorY);
    for (const m of group.slice(1)) assert.ok(group.some(parent => parent.x === m.px && parent.y === m.py));
  }
  const stars = generate('dust').filter(m => m.type === 'star');
  const counts = new Map(); for (const m of stars) counts.set(m.at, (counts.get(m.at) || 0) + 1);
  assert.ok(Math.max(...counts.values()) >= 4); assert.ok(counts.size < 150);
  for (const brush of ['cloud', 'fire', 'dust', 'liquid']) assert.ok(generate(brush).filter(m => !m.spread).every(m => m.opacity <= .025));
  for (const brush of ['lightning', 'neon']) assert.ok(generate(brush).filter(m => !m.spread).every(m => m.opacity >= .15));
  const neonStems = generate('neon').filter(m => !m.spread);
  assert.ok(neonStems.every(m => m.neon));
  assert.ok(Math.max(...neonStems.map(m => m.width)) > Math.min(...neonStems.map(m => m.width)) * 3);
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
  assert.ok(roots.length > 100 && roots.length < 320, 'moderate branching between the sparse and original brushes');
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
    const bootstrap = await (await fetch(base + '/api/bootstrap', { headers: { Cookie: cookie } })).json();
    assert.equal(bootstrap.session.token, session.token); assert.equal(bootstrap.duration, 200);
    assert.equal(bootstrap.retryAt, session.until + 1000); assert.ok(bootstrap.serverTime);
    assert.equal(bootstrap.events, undefined, 'entry does not wait for the canvas journal');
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
    const reader = live.body.getReader(); let chunk = '';
    while (!chunk.includes('"type":"points"')) chunk += new TextDecoder().decode((await reader.read()).value);
    assert.match(chunk, /"type":"points"/); assert.doesNotMatch(chunk, /"type":"join"/);
    assert.ok(chunk.indexOf('event: ready') < chunk.indexOf('"type":"points"'), 'ready arrives before historical geometry'); abort.abort();
    await new Promise(resolve => setTimeout(resolve, 220));
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 403);
    await stop(); base = await start();
    const after = await (await fetch(base + '/api/history')).json(); assert.deepEqual(after.events, before.events);
    const res = await post('/api/join', {}); assert.equal(res.status, 200);
    const history = await (await fetch(base + '/api/history')).json(); assert.equal(history.events.at(-1).id, 4);
  } finally { if (server?.listening) await stop(); rmSync(dataDir, { recursive: true, force: true }); }
});

test('unlimited mode allows immediate fresh auras without accumulating active slots', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dreams-mode-'));
  const server = createDreams({ dataDir, testMode: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const landing = await fetch(base + '/api/landing'), cookie = landing.headers.get('set-cookie').split(';')[0], info = await landing.json();
    assert.equal(info.testMode, true); assert.equal(info.cooldown, 0); assert.equal(info.duration, 0); assert.equal(info.unlimited, true);
    const otherRes = await fetch(base + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const other = await otherRes.json();
    let old;
    for (let i = 0; i < 15; i++) {
      const res = await fetch(base + '/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
      assert.equal(res.status, 200, 'no cooldown or accumulated active slots for the same tester');
      const data = await res.json(); assert.equal(data.cooldown, 0); assert.equal(data.area.zoom, 6); assert.notDeepEqual(data.area, other.area);
      assert.equal(data.until, null); assert.equal(data.unlimited, true);
      if (old) {
        const expired = await fetch(base + '/api/points', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: old.token, seq: 1, points: [[.2, .2, 1, 1 / 24]] }) });
        assert.equal(expired.status, 403);
      }
      old = data;
    }
    const packet = { token: old.token, seq: 1, points: [[.2, .2, 1, 1 / 24]] };
    assert.equal((await fetch(base + '/api/points', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet) })).status, 200);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); rmSync(dataDir, { recursive: true, force: true }); }
});


test('aging crossfades blur layers continuously and retires overflow without deleting a batch', () => {
  let previous = fadingWeights(1);
  for (let step = 1; step <= 1000; step++) {
    const weights = fadingWeights(1 - step / 1000);
    assert.ok(Math.abs(weights.reduce((a, b) => a + b) - 1) < 1e-10);
    weights.forEach((weight, i) => assert.ok(Math.abs(weight - previous[i]) < .005));
    previous = weights;
  }
  const marks = Array.from({length: 100001}, () => ({}));
  retireOverflow(marks, 1000);
  assert.equal(marks.length, 100001, 'no hard splice of old drawings');
  assert.equal(retirementOpacity(marks[0], 1000), 1);
  assert.equal(retirementOpacity(marks[0], 2500), .5);
  assert.equal(retirementOpacity(marks[0], 4000), 0);
  assert.equal(retirementOpacity(marks.at(-1), 4000), 1);
  retireOverflow(marks, 2000); assert.equal(marks[0].retireAt, 1000, 'fade is not restarted every frame');
});

test('guest seeking rebuilds visible past ink with the recorded fade clock and excludes future strokes', () => {
  const events = [
    {type:'join',time:0,session:'old'}, {type:'points',time:10,session:'old',decayTime:10,decayRate:1},
    {type:'join',time:100,session:'fresh'}, {type:'points',time:200,session:'fresh',decayTime:500000,decayRate:30},
    {type:'decay',time:1000,decayTime:700000,decayRate:1}, {type:'points',time:2000,session:'fresh',decayTime:701000,decayRate:1},
  ];
  const early = historyAt(events, 50); assert.equal(early.next,2); assert.deepEqual(early.events.map(e=>e.session),['old','old']);
  const later = historyAt(events, 1500); assert.equal(later.next,5); assert.equal(later.decay.clock,700500);
  assert.deepEqual(later.events.map(e=>e.session),['fresh','fresh']);
  assert.equal(historyAt(events,2000).events.filter(e=>e.type==='points').length,2);
  assert.equal(events.length,6,'seeking never modifies the event journal');
});


test('notes cooldown grows from one to ten minutes, survives restart, and resets after an hour', () => {
  const dir = mkdtempSync(path.join(tmpdir(),'dreams-notes-')); let now = 100000;
  const file = path.join(dir,'notes.jsonl'); let store = new NotesStore(file,{now:()=>now});
  const send = () => store.submit('device-a',{requestId:randomUUID(),text:'Доброй ночи'});
  try {
    for (let i=1;i<=12;i++) {
      const result=send(); assert.equal(result.status,201); assert.equal(result.state.retryAt-now,Math.min(10,i)*60000);
      assert.equal(send().status,429);
      store=new NotesStore(file,{now:()=>now}); assert.equal(store.state('device-a').retryAt,result.state.retryAt);
      now=result.state.retryAt;
    }
    now+=NOTE_RESET; const reset=send(); assert.equal(reset.state.retryAt-now,60000);
    assert.equal(store.submit('device-b',{requestId:randomUUID(),text:'У каждого своя пауза'}).status,201);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('notes retries are idempotent, validate text, paginate, and never publish device identifiers', () => {
  const dir=mkdtempSync(path.join(tmpdir(),'dreams-notes-'));const store=new NotesStore(path.join(dir,'notes.jsonl'),{testMode:true});
  try {
    const requestId=randomUUID(),body={requestId,text:'<script>hello</script>'};
    const first=store.submit('private-device',body),again=store.submit('private-device',body);
    assert.equal(first.note.id,again.note.id);assert.equal(again.duplicate,true);assert.equal(store.notes.length,1);
    assert.equal(first.note.text,body.text);assert.equal('device' in first.note,false);assert.equal('requestId' in first.note,false);
    for(const text of ['', ' '.repeat(10),'x'.repeat(241),Array(10).fill('строка').join('\n')])assert.equal(store.submit('private-device',{requestId:randomUUID(),text}).status,400);
    for(let i=0;i<105;i++)store.submit('private-device',{requestId:randomUUID(),text:'Записка '+i});
    const recent=store.page();assert.equal(recent.notes.length,100);assert.equal(recent.hasMore,true);
    const old=store.page(recent.notes[0].id);assert.equal(old.notes.length,6);assert.equal(old.hasMore,false);
    assert.equal(new Set([...old.notes,...recent.notes].map(n=>n.id)).size,106);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('notes API shares posts through SSE, enforces per-browser cooldown and keeps drawing history separate',async()=>{
  const dataDir=mkdtempSync(path.join(tmpdir(),'dreams-notes-api-'));let server=createDreams({dataDir,world:'event',testMode:false});
  const start=async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));return `http://127.0.0.1:${server.address().port}`;};
  const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
  try {
    let base=await start();const initial=await fetch(base+'/api/notes');const cookie=initial.headers.get('set-cookie').split(';')[0];
    assert.equal((await initial.json()).notes.length,0);
    const body={requestId:randomUUID(),text:'Встречаемся у общего сна'};
    const post=()=>fetch(base+'/api/notes',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
    assert.equal((await post()).status,201);assert.equal((await post()).status,200);
    const blocked=await fetch(base+'/api/notes',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({requestId:randomUUID(),text:'Ещё одна'})});assert.equal(blocked.status,429);
    assert.equal((await fetch(base+'/api/notes',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://other.test'},body:JSON.stringify(body)})).status,403);
    const abort=new AbortController();const stream=await fetch(base+'/api/notes/events',{signal:abort.signal});
    const reader=stream.body.getReader();const chunk=new TextDecoder().decode((await reader.read()).value);assert.ok(chunk.includes(body.text));assert.ok(!chunk.includes(cookie.split('=')[1]));abort.abort();
    assert.equal((await (await fetch(base+'/api/history')).json()).events.length,0,'notes never enter the drawing replay');
    await stop();server=createDreams({dataDir,world:'event',testMode:false});base=await start();
    const restored=await(await fetch(base+'/api/notes',{headers:{Cookie:cookie}})).json();assert.equal(restored.notes.length,1);assert.ok(restored.state.retryAt>restored.state.serverTime);
    assert.equal((await fetch(base+'/notes')).status,200);assert.equal((await fetch(base+'/notes.js')).status,200);
  } finally {await stop();rmSync(dataDir,{recursive:true,force:true});}
});


test('paper pile overlaps, keeps old placement stable and places every new note above older notes',()=>{
  const notes=Array.from({length:50},(_,i)=>({id:i+1,style:(i*198491317)>>>0}));
  for(const [width,height] of [[1264,620],[374,694]]){
    const placements=notes.map(n=>notePlacement(n,width,height));let overlaps=0;
    for(let i=0;i<placements.length;i++){
      const a=placements[i];assert.deepEqual(a,notePlacement(notes[i],width,height));assert.equal(a.z,notes[i].id);
      assert.ok(a.x>=0&&a.y>=0&&a.x+a.size<=width&&a.y+a.size<=height);
      for(let j=0;j<i;j++){const b=placements[j];if(a.x<b.x+b.size&&a.x+a.size>b.x&&a.y<b.y+b.size&&a.y+a.size>b.y)overlaps++;}
    }
    assert.ok(overlaps>60,'notes should form overlapping layers, not separated rows');
    const old=notePlacement(notes[0],width,height);notePlacement({id:51,style:123},width,height);assert.deepEqual(notePlacement(notes[0],width,height),old);
  }
});


test('note appearance is whitelisted, persisted, published and does not move existing sheets',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'dreams-note-style-'));const file=path.join(dir,'notes.jsonl');
  try {
    const store=new NotesStore(file,{testMode:true}),appearance={color:'blue',texture:'grid',font:'type'};
    const made=store.submit('a',{requestId:randomUUID(),text:'Моя собственная записка',appearance});
    assert.equal(made.status,201);assert.deepEqual(made.note.appearance,appearance);
    const restored=new NotesStore(file,{testMode:true});assert.deepEqual(restored.page().notes[0].appearance,appearance);
    assert.equal(noteAppearance(made.note).paper,'#89c5d6');
    for(const invalid of [{color:'url(evil)',texture:'grid',font:'type'},{color:'blue',texture:'script',font:'type'},{color:'blue',texture:'grid',font:'https://other'},[],null]) {
      assert.equal(normalizeNoteAppearance(invalid),null);assert.equal(store.submit('a',{requestId:randomUUID(),text:'Нет',appearance:invalid}).status,400);
    }
    const old={id:23,style:17};const original=notePlacement(old,1200,700),custom=notePlacement({...old,appearance},1200,700);
    for(const key of ['x','y','size','angle','z'])assert.equal(original[key],custom[key]);
    assert.deepEqual(noteAppearance(old),{color:'auto',texture:'plain',font:'hand',paper:'#b6cd82',family:noteAppearance({appearance:{color:'yellow',texture:'plain',font:'hand'}}).family});
    assert.equal('appearance' in store.submit('old-client',{requestId:randomUUID(),text:'Без оформления'}).note,false);
  } finally {rmSync(dir,{recursive:true,force:true});}
});


test('English defaults and language formatting preserve note text and numeric values',async()=>{
 const {t,getLanguage,systemLanguage}=await import('./public/i18n.js');assert.equal(getLanguage(),'en');
 assert.equal(t('Следующая через 1:23','en'),'Next note in 1:23');assert.equal(t('Рисовать','th'),'วาด');assert.equal(t('Рисовать','ru'),'Рисовать');
 assert.equal(t('Прочитать записку: Привет','en'),'Read note: Привет');assert.equal(systemLanguage('th-TH'),'th');assert.equal(t('Призма · жёлтый + розовый','en'),'Prism · yellow + pink');
});
test('translation is cached across restart, deduplicated and respects the free quota',async()=>{
 const {NoteTranslations}=await import('./note-translation.mjs');const dir=mkdtempSync(path.join(tmpdir(),'dreams-translate-'));let calls=0;
 const request=async()=>{calls++;return {ok:true,json:async()=>({responseStatus:200,responseData:{translatedText:'Hello friend'}})};};
 try{const file=path.join(dir,'translations.jsonl'),store=new NoteTranslations(file,{request});
 const [a,b]=await Promise.all([store.translate('Привет, друг','en'),store.translate('Привет, друг','en')]);assert.equal(a.text,b.text);assert.equal(calls,1);
 const restored=new NoteTranslations(file,{request});assert.equal((await restored.translate('Привет, друг','en')).text,'Hello friend');assert.equal(calls,1);
 assert.equal((await restored.translate('Hello','en')).original,true);await assert.rejects(restored.translate('Hi','../../bad'),/language/);
 restored.day=new Date().toISOString().slice(0,10);restored.used=4900;await assert.rejects(restored.translate('Привет','th'),/translation_limit/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('image review hides pending images, requires organiser auth and publishes approved originals once',async()=>{
 const {needsReview}=await import('./image-notes.mjs');
 const prediction=unsafe=>[{className:'Porn',probability:unsafe?.8:.01},{className:'Hentai',probability:.01},{className:'Sexy',probability:.01},{className:'Neutral',probability:unsafe?.1:.9},{className:'Drawing',probability:.01}];
 assert.equal(needsReview(prediction(true)),true);assert.equal(needsReview(prediction(false)),false);assert.equal(needsReview([]),true);
 const dir=mkdtempSync(path.join(tmpdir(),'dreams-images-'));let unsafe=true;
 const server=createDreams({dataDir:dir,testMode:true,imageClassifier:async()=>({jpeg:Buffer.from('safe-test-placeholder'),predictions:prediction(unsafe)})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 let cookie='';const post=async(route,body,token)=>{const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});if(r.headers.get('set-cookie')?.startsWith('dreams='))cookie=r.headers.get('set-cookie').split(';')[0];return r;};
 try{
 const body={requestId:randomUUID(),text:'Safe test text',image:'data:image/jpeg;base64,YQ==',appearance:{color:'black',texture:'kraft',font:'sans'}};
 assert.equal((await post('/api/notes',body)).status,202);assert.equal((await post('/api/notes',body)).status,202);
 assert.equal((await (await fetch(base+'/api/notes')).json()).total,0);assert.equal((await fetch(base+'/api/notes/review')).status,401);
 assert.equal((await post('/api/notes/review/login',{token:'я'.repeat(43)})).status,401);
 const token=readFileSync(path.join(dir,'organiser-access.txt'),'utf8').trim();const archive=await (await fetch(base+'/api/notes/review',{headers:{Authorization:'Bearer '+token}})).json();assert.equal(archive.entries.length,1);assert.equal('device' in archive.entries[0],false);
 const id=archive.entries[0].id;assert.equal((await fetch(base+'/api/notes/image/'+id)).status,404);assert.equal((await post('/api/notes/review/approve',{id})).status,401);
 assert.equal((await post('/api/notes/review/approve',{id},token)).status,201);assert.equal((await post('/api/notes/review/approve',{id},token)).status,200);assert.equal((await fetch(base+'/api/notes/image/'+id)).status,200);
 unsafe=false;const accepted=await post('/api/notes',{requestId:randomUUID(),text:'',image:'data:image/jpeg;base64,Yg=='});assert.equal(accepted.status,201);assert.ok((await accepted.json()).note.image);
 assert.equal((await (await fetch(base+'/api/notes')).json()).total,2);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});}
});


test('note board zoom holds the focal point, bounds panning and normalises note positions',async()=>{
 const {BOARD_WIDTH,BOARD_HEIGHT,fitScale,clampCamera,zoomCamera,boardPoint,positionPixels,relativePosition}=await import('./public/notes-board.js');
 for(const [w,h]of [[1200,600],[360,500],[2400,1600]]){
  const fit=clampCamera({scale:fitScale(w,h),x:0,y:0},w,h);assert.ok(fit.scale>0&&fit.scale<=1);
  const initial=clampCamera({scale:1,x:-500,y:-300},w,h),x=w/2,y=h/2,point=boardPoint(initial,x,y),zoomed=zoomCamera(initial,1.25,x,y,w,h),after=boardPoint(zoomed,x,y);
  if(w<BOARD_WIDTH&&h<BOARD_HEIGHT){assert.ok(Math.abs(point.x-after.x)<1e-8);assert.ok(Math.abs(point.y-after.y)<1e-8);}
  const end=clampCamera({scale:100,x:1e9,y:-1e9},w,h);assert.equal(end.scale,3);assert.ok(end.x<=Math.max(0,(w-BOARD_WIDTH*3)/2));
 }
 const position={x:.37,y:.81},pixels=positionPixels(position,195),back=relativePosition(pixels.x,pixels.y,195);assert.ok(Math.abs(back.x-position.x)<1e-10);assert.ok(Math.abs(back.y-position.y)<1e-10);
 assert.deepEqual(relativePosition(-1e8,1e8,195),{x:0,y:1});
});
test('only the owning browser may move notes, shared positions survive restart and SSE reconnect',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'dreams-note-moves-'));let server=createDreams({dataDir:dir,testMode:true});
 const start=async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));return `http://127.0.0.1:${server.address().port}`;};
 const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 try{let base=await start();const a=await fetch(base+'/api/notes'),cookieA=a.headers.get('set-cookie').split(';')[0],b=await fetch(base+'/api/notes'),cookieB=b.headers.get('set-cookie').split(';')[0];
 const post=(route,body,cookie)=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 const created=await(await post('/api/notes',{requestId:randomUUID(),text:'Move my own note'},cookieA)).json(),id=created.note.id;
 assert.deepEqual((await(await fetch(base+'/api/notes',{headers:{Cookie:cookieA}})).json()).ownedIds,[id]);assert.deepEqual((await(await fetch(base+'/api/notes',{headers:{Cookie:cookieB}})).json()).ownedIds,[]);
 assert.equal((await post('/api/notes/move',{id,position:{x:.2,y:.4},device:cookieA},cookieB)).status,403);
 for(const position of [{x:-1,y:.4},{x:.2,y:Infinity},{x:.1},{x:'1',y:.2}])assert.equal((await post('/api/notes/move',{id,position},cookieA)).status,400);
 const abort=new AbortController(),stream=await fetch(base+'/api/notes/events?after='+id,{signal:abort.signal}),reader=stream.body.getReader();await reader.read();
 assert.equal((await post('/api/notes/move',{id,position:{x:.2,y:.4}},cookieA)).status,200);
 const event=new TextDecoder().decode((await reader.read()).value);assert.ok(event.includes('event: move'));assert.ok(event.includes('"x":0.2'));assert.ok(!event.includes(cookieA));abort.abort();
 await stop();server=createDreams({dataDir:dir,testMode:true});base=await start();const restored=await(await fetch(base+'/api/notes',{headers:{Cookie:cookieB}})).json();assert.equal(restored.total,1);assert.deepEqual(restored.notes[0].position,{x:.2,y:.4});assert.deepEqual(restored.ownedIds,[]);
 const reconnectAbort=new AbortController(),reconnected=await fetch(base+'/api/notes/events?after='+id,{signal:reconnectAbort.signal});const snapshot=new TextDecoder().decode((await reconnected.body.getReader().read()).value);assert.ok(snapshot.includes('event: layout'));assert.ok(snapshot.includes('"x":0.2'));reconnectAbort.abort();
 assert.equal((await(await fetch(base+'/api/history')).json()).events.length,0);
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});

test('Bangkok opening is a single instant and applies only to the event', () => {
  const config = runtimeConfig({DREAMS_WORLD:'event'});
  assert.equal(new Date(config.startAt).toISOString(), '2026-12-27T09:00:00.000Z');
  assert.equal(runtimeConfig({DREAMS_WORLD:'sandbox'}).startAt, 0);
});

test('opening resets cooldown, retires retries, preserves ids and movement history across restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dreams-start-'));
  try {
    const file = path.join(dir,'notes.jsonl');
    let now = 999, resets = 0;
    const config = {startAt:1000,now:()=>now,onStart:()=>resets++};
    const store = new NotesStore(file,config);
    const old = {requestId:randomUUID(), text:'before'};
    assert.equal(store.submit('guest',old).status,201);
    assert.equal(store.page().total,1);
    const archived = readFileSync(file,'utf8');
    now++;
    assert.equal(store.page().total,0);
    assert.equal(store.submit('guest',old).status,409);
    assert.equal(store.submit('guest',{requestId:randomUUID(),text:'after'}).note.id,2);
    assert.equal(store.move('guest',{id:1,position:{x:0,y:1}}).status,404);
    for (const x of [0.1,0.8]) {
      now++;
      assert.equal(store.move('guest',{id:2,position:{x,y:0}}).status,200);
    }
    assert.equal(resets,1);
    const recovered = new NotesStore(file,config);
    assert.equal(recovered.page().total,1);
    assert.equal(recovered.page().notes[0].position.x,.8);
    assert.equal(recovered.submit('guest',old).status,409);
    assert.deepEqual(recovered.timeline,store.timeline);
    assert.deepEqual(recovered.timeline.map(e=>e.position?.x),[undefined,.1,.8]);
    assert.equal(JSON.stringify(recovered.timeline).includes('guest'),false);
    assert.ok(readFileSync(file,'utf8').startsWith(archived));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('live cutover broadcasts to an open wall and replays only festival activity, including a carried brush', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dreams-live-start-'));
  const startAt = Date.now()+1300;
  const server = createDreams({dataDir:dir,startAt});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base = 'http://127.0.0.1:'+server.address().port;
  const request = async (path, body) => (await fetch(base+'/api/'+path,body ?
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})).json();
  const abort = new AbortController();
  try {
    const {token} = await request('join',{});
    const ink = seq => request('points',{token,seq,points:[[.2,.3,1],[.4,.5,2]]});
    await ink(1);
    await request('notes',{requestId:randomUUID(),text:'pre-festival'});
    assert.equal((await request('notes')).total,1);
    assert.deepEqual((await request('notes/history')).events,[]);
    assert.deepEqual((await request('history')).events,[]);
    const stream = await fetch(base+'/api/notes/events',{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(5000)])});
    const reader = stream.body.getReader();
    let received = '';
    while (!received.includes('event: epoch\ndata: '+startAt)) received += new TextDecoder().decode((await reader.read()).value);
    assert.match(received,/pre-festival/);
    abort.abort();
    assert.equal((await request('notes')).total,0);
    await ink(2);
    const after = await request('history');
    assert.deepEqual(after.events.map(e=>e.type),['join','points']);
    assert.equal(after.events[1].seq,2);
    assert.ok(after.events.every(e=>e.time>=startAt));
    const plain = await (await fetch(base+'/api/history',{headers:{'Accept-Encoding':'identity'}})).json();
    assert.deepEqual(plain.events,after.events);
    await request('notes',{requestId:randomUUID(),text:'festival'});
    const replay = await request('notes/history');
    assert.deepEqual(replay.events.map(e=>e.text),['festival']);
    assert.doesNotMatch(JSON.stringify(replay),/requestId|device|pre-festival/);
    assert.equal((await fetch(base+'/notes/replay')).status,200);
  } finally { abort.abort(); server.closeAllConnections(); await new Promise(r=>server.close(r)); rmSync(dir,{recursive:true,force:true}); }
});
