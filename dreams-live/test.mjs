import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDreams } from './server.mjs';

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
    assert.equal((await post('/api/join', {}, { Cookie: cookie })).status, 429);
    const packet = { token: session.token, seq: 1, points: [[.2, .3, 1], [.4, .5, 0]] };
    assert.equal((await post('/api/points', { ...packet, points: [[2, .3, 1]] })).status, 400);
    assert.equal((await post('/api/points', { ...packet, seq: 2 })).status, 409);
    assert.equal((await post('/api/points', packet)).status, 200);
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
