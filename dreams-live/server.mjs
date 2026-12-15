import http from 'node:http';
import { randomUUID, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chooseArea } from './areas.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
export const auras = [
  { name: 'Лавандовая космическая пыльца', brush: 'dust', color: '#d9b5ff' },
  { name: 'Мятная морозная свежесть', brush: 'frost', color: '#b5eee5' },
  { name: 'Персиковое цветение', brush: 'bloom', color: '#ffc6b5' },
  { name: 'Голубая космическая пыльца', brush: 'dust', color: '#b9daff' },
  { name: 'Розовая морозная свежесть', brush: 'frost', color: '#f5bfdf' },
  { name: 'Сиреневое цветение', brush: 'bloom', color: '#d8c4ff' },
  { name: 'Перламутровая призма', brush: 'prism', color: '#e1d0ff' },
  { name: 'Розовый свет преломления', brush: 'prism', color: '#ffd1e9' },
  { name: 'Лавандовые облака', brush: 'cloud', color: '#d7c8ff' },
  { name: 'Персиковая невесомость', brush: 'cloud', color: '#ffdac9' },
  { name: 'Бирюзовый жидкий сон', brush: 'liquid', color: '#a6efdf' },
  { name: 'Сиреневый лунный нектар', brush: 'liquid', color: '#c8bbff' },
  { name: 'Персиковое пламя', brush: 'fire', color: '#ffbd9c' },
  { name: 'Розовый огонёк', brush: 'fire', color: '#ffb6d5' },
  { name: 'Голубая молния', brush: 'lightning', color: '#b9ddff' },
  { name: 'Лиловый разряд', brush: 'lightning', color: '#dcc1ff' },
  { name: 'Мятные радужные завитки', brush: 'neon', color: '#b9f7de' },
  { name: 'Розовая неоновая радуга', brush: 'neon', color: '#ffc1e6' },
];

export function runtimeConfig(env = process.env, dataRoot = path.join(root, 'data')) {
  const world = env.DREAMS_WORLD || (env.DREAMS_TEST_MODE === '1' ? 'sandbox' : 'event');
  if (!['sandbox', 'event'].includes(world)) throw new Error('DREAMS_WORLD must be sandbox or event');
  return { world, testMode: world === 'sandbox' && env.DREAMS_TEST_MODE !== '0', dataDir: path.join(dataRoot, world) };
}
export function liveEvents(events, now = Date.now()) {
  const recent = events.filter(e => e.type === 'points' && e.time > now - 600000);
  const needed = new Set(recent.map(e => e.session));
  return events.filter(e => e.type === 'join' ? needed.has(e.session) || e.until > now : e.type === 'points' && e.time > now - 600000);
}
export function createDreams({ testMode = false, world = testMode ? 'sandbox' : 'event', dataDir = path.join(root, 'data', world), duration = 60000, cooldown = 60000 } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const journal = path.join(dataDir, 'events.jsonl');
  let events = [];
  if (existsSync(journal)) {
    const lines = readFileSync(journal, 'utf8').split('\n').filter(Boolean);
    events = lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  }
  let nextId = events.at(-1)?.id || 0;
  const clients = new Set(), sessions = new Map(), visitors = new Map();
  const visitorCookie = req => req.headers.cookie?.match(/(?:^|; )dreams=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const cookieFor = (req, res) => {
    const visitor = visitorCookie(req) || randomUUID();
    res.setHeader('Set-Cookie', `dreams=${visitor}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`);
    return visitor;
  };
  const freeArea = () => chooseArea(events, [...sessions.values()].filter(s => s.until > Date.now()).map(s => s.area));
  function publish(data) {
    const event = { ...data, id: ++nextId, time: Date.now() };
    appendFileSync(journal, JSON.stringify(event) + '\n');
    events.push(event);
    for (const res of clients) res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
    return event;
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'self'");
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.method === 'POST') {
      // Same-origin JSON requests only; no cross-site writes to a public installation.
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) return json(403, { error: 'origin' });
      if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'json_required' });
      let raw = '', body;
      try {
        for await (const part of req) { raw += part; if (raw.length > 24000) { json(413, { error: 'too_large' }); req.destroy(); return; } }
        body = JSON.parse(raw);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'invalid_json' });
      } catch { return json(400, { error: 'invalid_json' }); }
      if (url.pathname === '/api/join') {
        const visitor = cookieFor(req, res);
        const previous = visitors.get(visitor);
        if (!testMode && previous && Date.now() < previous.until + cooldown) return json(429, { error: 'rest', retryAt: previous.until + cooldown });
        if (testMode && previous) previous.until = Math.min(previous.until, Date.now());
        const active = [...sessions.values()].filter(s => s.until > Date.now()).length;
        if (active >= 12) return json(429, { error: 'busy', retryAt: Date.now() + 5000 });
        const area = freeArea();
        const token = randomUUID(), aura = auras[randomInt(auras.length)];
        const startedAt = Date.now();
        const session = { token, until: startedAt + duration, startedAt, aura, area, world, testMode, cooldown: testMode ? 0 : cooldown, seed: randomInt(2147483647), seq: 0, lastAt: 0, count: 0, stroke: 0 };
        sessions.set(token, session); visitors.set(visitor, session);
        publish({ type: 'join', session: token, aura, seed: session.seed, until: session.until });
        return json(200, { ...session, serverTime: Date.now() });
      }
      if (url.pathname === '/api/points') {
        const session = sessions.get(body.token);
        if (!session || Date.now() >= session.until) return json(403, { error: 'expired' });
        if (!Number.isSafeInteger(body.seq) || body.seq < 1) return json(400, { error: 'sequence' });
        if (body.seq <= session.seq) return json(200, { duplicate: true });
        if (body.seq !== session.seq + 1) return json(409, { error: 'sequence', expected: session.seq + 1 });
        if (!Array.isArray(body.points) || !body.points.length || body.points.length > 48 || !body.points.every(p => Array.isArray(p) && (p.length === 3 || p.length === 4) && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1 && (p[2] === 0 || p[2] === 1) && (p.length === 3 || (p[3] >= 1 / 24 && p[3] <= 1)))) return json(400, { error: 'points' });
        if (session.count + body.points.length > Math.ceil(duration / 1000) * 80 + 64) return json(429, { error: 'limit' });
        session.count += body.points.length; session.seq = body.seq;
        publish({ type: 'points', session: body.token, seq: body.seq, points: body.points });
        return json(200, { ok: true });
      }
      return json(404, { error: 'not_found' });
    }
    if (req.method !== 'GET') return json(405, { error: 'method' });
    if (['/api/landing', '/api/config', '/api/bootstrap'].includes(url.pathname)) {
      const visitor = url.pathname === '/api/config' ? visitorCookie(req) : cookieFor(req, res);
      const active = visitors.get(visitor), serverTime = Date.now();
      return json(200, { world, testMode, cooldown: testMode ? 0 : cooldown, duration,
        ...(url.pathname === '/api/bootstrap' ? { serverTime, session: active && active.until > serverTime ? active : null, retryAt: !testMode && active ? active.until + cooldown : 0 } : {}) });
    }
    if (url.pathname === '/api/attempt') {
      const cookie = visitorCookie(req);
      const active = visitors.get(cookie);
      return json(200, { session: active && active.until > Date.now() ? active : null, retryAt: !testMode && active ? active.until + cooldown : 0, serverTime: Date.now() });
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      // Announce readiness before history; retired ink is only needed by replay.
      res.write(`event: ready\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`);
      const after = Number(req.headers['last-event-id'] || url.searchParams.get('after') || 0);
      for (const event of liveEvents(events)) if (event.id > after) res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (url.pathname === '/api/history') return json(200, { events, auras });
    if (url.pathname === '/api/health') return json(200, { ok: true, world, viewers: clients.size, events: events.length });
    const files = { '/': 'index.html', '/wall': 'index.html', '/replay': 'index.html', '/app.js': 'app.js', '/brushes.js': 'brushes.js', '/view.js': 'view.js', '/delivery.js': 'delivery.js', '/style.css': 'style.css' };
    const file = files[url.pathname];
    if (!file) return json(404, { error: 'not_found' });
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(readFileSync(path.join(root, 'public', file)));
  });
  const heartbeat = setInterval(() => {
    for (const res of clients) { if (res.writableLength > 2e6) { clients.delete(res); res.destroy(); } else res.write(': heartbeat\n\n'); }
    for (const [key, value] of sessions) if (Date.now() > value.until + cooldown + 60000) sessions.delete(key);
    for (const [key, value] of visitors) if (Date.now() > value.until + cooldown + 60000) visitors.delete(key);
  }, 10000);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317), host = process.env.HOST || '127.0.0.1';
  const config = runtimeConfig();
  createDreams(config).listen(port, host, () => console.log(`Dreams: http://${host}:${port} · экран /wall · история /replay · ${config.world} · ${config.testMode ? 'тест без ожидания' : 'ивент с паузой'}`));
}
