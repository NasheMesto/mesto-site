import { ImageNotes } from './image-notes.mjs';
import { NoteTranslations } from './note-translation.mjs';
import { normalizeNoteAppearance } from './public/note-appearance.js';
import { NotesStore } from './notes.mjs';
import { gzip } from 'node:zlib';
import http from 'node:http';
import { randomUUID, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chooseArea } from './areas.mjs';
import { InkField, INK_LIFETIME } from './field.mjs';
import { describeAura } from './public/brushes.js';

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
].map(describeAura);
const brushNames = { dust: 'Космическая пыльца', frost: 'Морозная свежесть', bloom: 'Цветение', prism: 'Призма', cloud: 'Облака', liquid: 'Пузыри', fire: 'Огонь', lightning: 'Молния', neon: 'Радужные завитки' };
const palette = [
  ['лаванда', '#d9b5ff'], ['мята', '#b5eee5'], ['персик', '#ffc6b5'], ['небо', '#b9daff'],
  ['роза', '#f5bfdf'], ['сирень', '#d8c4ff'], ['перламутр', '#e1d0ff'], ['лимон', '#f6e6a4'],
];
export function changeAura(previous, kind) {
  const brushes = Object.keys(brushNames).filter(b => b !== previous.brush);
  const colors = palette.filter(([, color]) => color !== previous.color);
  const brush = kind === 'brush' ? brushes[randomInt(brushes.length)] : previous.brush;
  const [shade, color] = kind === 'color' ? colors[randomInt(colors.length)] : palette.find(([, c]) => c === previous.color) || ['свет', previous.color];
  return describeAura({ brush, color, name: `${brushNames[brush]} · ${shade}` });
}

export const FESTIVAL_START = Date.parse('2026-12-27T16:00:00+07:00');

export function drawingHistory(events, startAt) {
  if (!startAt) return events;
  const current = events.filter(e => e.time >= startAt);
  // A guest may keep drawing with a brush picked before opening.
  // Carry only the brush metadata needed to replay new strokes.
  const needed = new Set(current.filter(e => e.type === 'points').map(e => e.session));
  const carried = events.filter(e => e.type === 'join' && e.time < startAt && needed.has(e.session))
    .map(e => ({...e, time:startAt}));
  return carried.concat(current);
}
export function runtimeConfig(env = process.env, dataRoot = path.join(root, 'data')) {
  const world = env.DREAMS_WORLD || (env.DREAMS_TEST_MODE === '1' ? 'sandbox' : 'event');
  if (!['sandbox', 'event'].includes(world)) throw new Error('DREAMS_WORLD must be sandbox or event');
  return { world, startAt: world === 'event' ? FESTIVAL_START : 0, testMode: world === 'sandbox' && env.DREAMS_TEST_MODE !== '0', dataDir: path.join(dataRoot, world) };
}
export function liveEvents(events, now = Date.now()) {
  const recent = events.filter(e => e.type === 'points' && e.time > now - 600000);
  const needed = new Set(recent.map(e => e.session));
  return events.filter(e => e.type === 'join' ? needed.has(e.session) || e.until > now || (e.until === null && e.time > now - 120000) : e.type === 'points' && e.time > now - 600000);
}
export function createDreams({ startAt = 0, testMode = false, world = testMode ? 'sandbox' : 'event', dataDir = path.join(root, 'data', world), duration = 0, cooldown = 0, imageClassifier, translationRequest } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const journal = path.join(dataDir, 'events.jsonl');
  const noteClients = new Set();
  const announceEpoch = (res, epoch) => res.write('event: epoch\ndata: ' + epoch + '\n\n');
  const notes = new NotesStore(path.join(dataDir, 'notes.jsonl'), {
    testMode, startAt,
    onStart(epoch) { for (const res of noteClients) announceEpoch(res, epoch); }
  });
  const images=new ImageNotes(dataDir,{classify:imageClassifier}), translations=new NoteTranslations(path.join(dataDir,'translations.jsonl'),{request:translationRequest});
  const moveRate=new Map(), noteJobs=new Map(), translationRate=new Map(), loginRate=new Map();
  const broadcastNote=note=>{for(const viewer of noteClients)viewer.write(`id: ${note.id}\ndata: ${JSON.stringify(note)}\n\n`);};
  let events = [];
  if (existsSync(journal)) {
    const lines = readFileSync(journal, 'utf8').split('\n').filter(Boolean);
    events = lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
  }
  let nextId = events.at(-1)?.id || 0;
  const timed = events.findLast(e => Number.isFinite(e.decayTime));
  const field = new InkField({ time: timed?.time ?? Date.now(), clock: timed?.decayTime ?? Date.now(), rate: timed?.decayRate ?? 1 });
  const pastAuras = new Map();
  for (const e of events) {
    if (e.type === 'join') pastAuras.set(e.session, e.aura);
    if (e.type === 'points' && (e.decayTime ?? e.time) + INK_LIFETIME > field.clock) field.paint(e.session, e.points, pastAuras.get(e.session)?.brush, e.decayTime ?? e.time);
  }
  field.advance(Date.now());
  let publishedRate = timed?.decayRate ?? 1, lastFieldBroadcast = 0;
  const clients = new Set(), sessions = new Map(), visitors = new Map();
  const visitorCookie = req => req.headers.cookie?.match(/(?:^|; )dreams=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const cookieFor = (req, res) => {
    const visitor = visitorCookie(req) || randomUUID();
    res.setHeader('Set-Cookie', `dreams=${visitor}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
    return visitor;
  };
  const isActive = s => s && (s.until === null || s.until > Date.now());
  const recentActive = s => isActive(s) && s.lastAt > Date.now() - 120000;
  const freeArea = () => chooseArea(events.filter(e => e.type !== 'points' || field.clock - (e.decayTime ?? e.time) < INK_LIFETIME), [...sessions.values()].filter(recentActive).map(s => s.area));
  function publish(data) {
    const event = { ...data, id: ++nextId, time: Date.now() };
    appendFileSync(journal, JSON.stringify(event) + '\n');
    events.push(event);
    for (const res of clients) res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
    return event;
  }
  const server = http.createServer(async (req, res) => {
    notes.advance();
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'self'");
    const reviewToken=req.headers.authorization?.replace(/^Bearer /,'')||req.headers.cookie?.match(/(?:^|; )dreams_review=([A-Za-z0-9_-]+)(?:;|$)/)?.[1];
    const reviewAllowed=()=>images.authorised(reviewToken);
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
    if (req.method === 'POST') {
      // Same-origin JSON requests only; no cross-site writes to a public installation.
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) return json(403, { error: 'origin' });
      if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'json_required' });
      let parts=[], bytes=0, body;
      try {
        for await (const part of req) { bytes+=part.length; if (bytes > (url.pathname==='/api/notes'?1650000:24000)) { json(413, { error: 'too_large' }); req.destroy(); return; } parts.push(part); }
        body = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'invalid_json' });
      } catch { return json(400, { error: 'invalid_json' }); }
      notes.advance();
      if(url.pathname==='/api/notes/move'){
        const device=cookieFor(req,res),now=Date.now(),recent=(moveRate.get(device)||[]).filter(t=>now-t<10000);if(recent.length>=20)return json(429,{error:'move_rate'});recent.push(now);moveRate.set(device,recent);
        let result;try{result=notes.move(device,body);}catch{return json(503,{error:'notes_unavailable'});}
        if(result.status===200)for(const viewer of noteClients)viewer.write(`event: move\ndata: ${JSON.stringify({id:result.id,position:result.position})}\n\n`);
        return json(result.status,result);
      }
      if(url.pathname==='/api/notes/review/login'){
        const ip=req.socket.remoteAddress,now=Date.now(),recent=(loginRate.get(ip)||[]).filter(t=>now-t<60000);if(recent.length>=5)return json(429,{error:'rate'});recent.push(now);loginRate.set(ip,recent);
        if(!images.authorised(body.token))return json(401,{error:'unauthorised'});
        res.setHeader('Set-Cookie',`dreams_review=${images.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${req.headers.origin?.startsWith('https:')?'; Secure':''}`);return json(200,{ok:true});
      }
      if(url.pathname==='/api/notes/review/approve'){
        if(!reviewAllowed())return json(401,{error:'unauthorised'});const entry=images.entries.get(body.id);if(!entry)return json(404,{error:'not_found'});
        if (notes.epoch && entry.time < notes.epoch) return json(409,{error:'before_start'});
        const result=notes.submit(entry.device,{requestId:entry.requestId,text:entry.text,appearance:entry.appearance,image:entry.id},{force:true});
        if(result.status===201)broadcastNote(result.note);if(result.status<300&&!entry.approved)images.approved(entry.id);return json(result.status,result);
      }
      if(url.pathname==='/api/notes/translate'){
        const device=cookieFor(req,res),now=Date.now(),recent=(translationRate.get(device)||[]).filter(t=>now-t<60000);if(recent.length>=8)return json(429,{error:'translation_rate'});recent.push(now);translationRate.set(device,recent);
        const note=notes.notes.find(n=>n.id===body.id);if(!note||!note.text)return json(404,{error:'not_found'});
        try{return json(200,await translations.translate(note.text,body.target,body.source));}catch(error){return json(error.message==='language'?400:503,{error:error.message});}
      }
      if (url.pathname === '/api/notes') {
        const device = cookieFor(req, res),key=device+':'+body.requestId;
        if(typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||typeof body.text!=='string'||body.text.length>240||body.text.split('\n').length>8||(!body.text.trim()&&!body.image)||body.appearance!==undefined&&!normalizeNoteAppearance(body.appearance))return json(400,{error:'text'});
        if(noteJobs.has(key)){const r=await noteJobs.get(key);return json(r.status,r);}
        const task=(async()=>{
          if(notes.requests.has(key))return notes.submit(device,body);
          const pending=images.pending(device,body.requestId);if(pending)return {status:202,queued:true,state:notes.state(device)};
          const state=notes.state(device);if(state.retryAt>state.serverTime)return {status:429,error:'cooldown',state};
          let clean={...body};
          if(body.image){
            try{const image=await images.inspect(body.image,device);if(image.review){images.archive(device,body,image);return {status:202,queued:true,state};}clean.image=image.id;}
            catch(error){return {status:error.message==='image_format'||error.message==='format'?400:503,error:error.message,state};}
          }
          notes.advance();
          if (state.epoch !== notes.epoch) return {status:409,error:'before_start'};
          try{const r=notes.submit(device,clean);if(r.status===201)broadcastNote(r.note);return r;}catch{return {status:503,error:'notes_unavailable'};}
        })();
        noteJobs.set(key,task);try{const result=await task;return json(result.status,result);}finally{noteJobs.delete(key);}
      }
      if (url.pathname === '/api/join' || url.pathname === '/api/change') {
        const visitor = cookieFor(req, res);
        const previous = visitors.get(visitor);
        const changing = url.pathname === '/api/change';
        if (changing && (!isActive(previous) || previous.token !== body.token)) return json(403, { error: 'expired' });
        if (changing && !['brush', 'color'].includes(body.kind)) return json(400, { error: 'change_kind' });
        if (!changing && duration > 0 && !testMode && previous && Date.now() < previous.until + cooldown) return json(429, { error: 'rest', retryAt: previous.until + cooldown });
        const active = [...sessions.values()].filter(s => s !== previous && recentActive(s)).length;
        if (active >= 12) return json(429, { error: 'busy', retryAt: Date.now() + 5000 });
        const area = changing ? previous.area : freeArea();
        const token = randomUUID(), aura = changing ? changeAura(previous.aura, body.kind) : auras[randomInt(auras.length)];
        const startedAt = Date.now();
        if (previous) { previous.until = startedAt; field.tips.delete(previous.token); }
        const session = { token, until: duration ? startedAt + duration : null, startedAt, aura, area, world, testMode, unlimited: !duration, cooldown: testMode ? 0 : cooldown, seed: randomInt(2147483647), seq: 0, lastAt: startedAt, budgetAt: startedAt, budget: 320, count: 0, stroke: 0 };
        sessions.set(token, session); visitors.set(visitor, session);
        publish({ type: 'join', session: token, aura, seed: session.seed, until: session.until });
        return json(200, { ...session, serverTime: Date.now() });
      }
      if (url.pathname === '/api/points') {
        const session = sessions.get(body.token);
        if (!isActive(session)) return json(403, { error: 'expired' });
        if (!Number.isSafeInteger(body.seq) || body.seq < 1) return json(400, { error: 'sequence' });
        if (body.seq <= session.seq) return json(200, { duplicate: true });
        if (body.seq !== session.seq + 1) return json(409, { error: 'sequence', expected: session.seq + 1 });
        if (!Array.isArray(body.points) || !body.points.length || body.points.length > 48 || !body.points.every(p => Array.isArray(p) && (p.length === 3 || p.length === 4) && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1 && [0, 1, 2].includes(p[2]) && (p.length === 3 || (p[3] >= 1 / 24 && p[3] <= 1)))) return json(400, { error: 'points' });
        if (duration && session.count + body.points.length > Math.ceil(duration / 1000) * 80 + 64) return json(429, { error: 'limit' });
        if (!duration) {
          session.budget = Math.min(320, session.budget + (Date.now() - session.budgetAt) * .08); session.budgetAt = Date.now();
          if (session.budget < body.points.length) return json(429, { error: 'rate' });
          session.budget -= body.points.length;
        }
        session.lastAt = Date.now();
        session.count += body.points.length; session.seq = body.seq;
        field.advance(Date.now()); field.paint(body.token, body.points, session.aura.brush);
        publish({ type: 'points', session: body.token, seq: body.seq, points: body.points, decayTime: field.clock, decayRate: field.rate });
        return json(200, { ok: true });
      }
      return json(404, { error: 'not_found' });
    }
    if (req.method !== 'GET') return json(405, { error: 'method' });
    if (['/api/landing', '/api/config', '/api/bootstrap'].includes(url.pathname)) {
      const visitor = url.pathname === '/api/config' ? visitorCookie(req) : cookieFor(req, res);
      const active = visitors.get(visitor), serverTime = Date.now();
      return json(200, { world, startAt, testMode, cooldown: duration && !testMode ? cooldown : 0, duration, unlimited: !duration, decay: field.advance(serverTime),
        ...(url.pathname === '/api/bootstrap' ? { serverTime, session: isActive(active) ? active : null, retryAt: duration && !testMode && active ? active.until + cooldown : 0 } : {}) });
    }
    if (url.pathname === '/api/notes') {
      const device = cookieFor(req, res), before = Number(url.searchParams.get('before'));
      return json(200, { ...notes.page(before > 0 ? before : Infinity), ownedIds:notes.ownedIds(device), state: notes.state(device), world, testMode, limit: 240 });
    }
    if (url.pathname === '/api/notes/history') {
      return json(200, {startAt, serverTime:Date.now(), events:startAt && !notes.epoch ? [] : notes.timeline});
    }
    if (url.pathname === '/api/notes/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
      const after = Number(req.headers['last-event-id'] || url.searchParams.get('after') || 0);
      if (startAt) announceEpoch(res, notes.epoch);
      for (const note of notes.page().notes) if (note.id > after) res.write(`id: ${note.id}\ndata: ${JSON.stringify(note)}\n\n`);
      res.write(`event: layout\ndata: ${JSON.stringify(notes.notes.filter(n=>n.position).map(n=>({id:n.id,position:n.position})))}\n\n`);
      noteClients.add(res); req.on('close', () => noteClients.delete(res)); return;
    }
    if(url.pathname==='/api/notes/review'){
      if(!reviewAllowed())return json(401,{error:'unauthorised'});
      return json(200,{entries:[...images.entries.values()].reverse().map(({device,requestId,...entry})=>entry)});
    }
    if(url.pathname.startsWith('/api/notes/image/')){
      const id=url.pathname.slice('/api/notes/image/'.length);if(!/^[a-f0-9-]{36}$/.test(id))return json(404,{error:'not_found'});
      if(!notes.notes.some(n=>n.image===id)&&!(reviewAllowed()&&images.entries.has(id)))return json(404,{error:'not_found'});
      try{const bytes=readFileSync(images.file(id));res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private, no-store'});return res.end(bytes);}catch{return json(404,{error:'not_found'});}
    }
    if (url.pathname === '/api/attempt') {
      const cookie = visitorCookie(req);
      const active = visitors.get(cookie);
      return json(200, { session: isActive(active) ? active : null, retryAt: duration && !testMode && active ? active.until + cooldown : 0, serverTime: Date.now() });
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      // Announce readiness before history; retired ink is only needed by replay.
      res.write(`event: ready\ndata: ${JSON.stringify({ time: Date.now(), decay: field.advance(Date.now()) })}\n\n`);
      const after = Number(req.headers['last-event-id'] || url.searchParams.get('after') || 0);
      for (const event of liveEvents(events)) if (event.id > after) res.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (url.pathname === '/api/history') {
      const history = { events:drawingHistory(events, startAt), auras, startAt };
      if (startAt) history.serverTime = Date.now();
      if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return json(200, history);
      const body = JSON.stringify(history);
      gzip(body, { level: 3 }, (error, packed) => {
        if (res.destroyed) return;
        if (error) return json(500, { error: 'history_compression' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Cache-Control': 'no-store', 'Content-Length': packed.length });
        res.end(packed);
      });
      return;
    }
    if (url.pathname === '/api/health') return json(200, { ok: true, world, startAt, festivalLive: !!notes.epoch, viewers: clients.size, events: events.length, coverage: field.coverage, fadeRate: field.rate });
    const files = { '/notes/replay':'notes.html', '/notes-replay.js':'notes-replay.js', '/notes-board.js':'notes-board.js', '/notes/review':'notes-review.html','/notes-review.js':'notes-review.js', '/i18n.js':'i18n.js','/translations.js':'translations.js','/languages.css':'languages.css', '/paper-linen-v2.png':'paper-linen-v2.png', '/paper-linen.png':'paper-linen.png', '/notes': 'notes.html', '/note-appearance.js': 'note-appearance.js', '/notes-layout.js': 'notes-layout.js', '/notes.js': 'notes.js', '/notes.css': 'notes.css', '/': 'index.html', '/wall': 'index.html', '/replay': 'index.html', '/app.js': 'app.js', '/brushes.js': 'brushes.js', '/view.js': 'view.js', '/delivery.js': 'delivery.js', '/smoothing.js': 'smoothing.js', '/fading.js': 'fading.js', '/history.js': 'history.js', '/style.css': 'style.css' };
    const file = files[url.pathname];
    if (!file) return json(404, { error: 'not_found' });
    res.writeHead(200, { 'Content-Type': file.endsWith('.png') ? 'image/png' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(readFileSync(path.join(root, 'public', file)));
  });
  let openingTimer;
  function scheduleOpening() {
    notes.advance();
    if (startAt && !notes.epoch) {
      openingTimer = setTimeout(scheduleOpening, Math.max(1, Math.min(86400000, startAt - Date.now())));
      openingTimer.unref();
    }
  }
  scheduleOpening();
  const heartbeat = setInterval(() => {
    for (const res of noteClients) { if (res.writableLength > 2e6) { noteClients.delete(res); res.destroy(); } else res.write(': heartbeat\n\n'); }
    for (const res of clients) { if (res.writableLength > 2e6) { clients.delete(res); res.destroy(); } else res.write(': heartbeat\n\n'); }
    for (const [key, value] of sessions) if (value.until === null ? Date.now() - value.lastAt > 86400000 : Date.now() > value.until + cooldown + 60000) sessions.delete(key);
    for (const [key, value] of visitors) if (value.until === null ? Date.now() - value.lastAt > 86400000 : Date.now() > value.until + cooldown + 60000) visitors.delete(key);
  }, 10000);
  heartbeat.unref();
  const decayTimer = setInterval(() => {
    const state = field.advance(Date.now());
    if (state.rate !== publishedRate) {
      publish({ type: 'decay', decayTime: state.clock, decayRate: state.rate, coverage: state.coverage }); publishedRate = state.rate;
    }
    if (state.time - lastFieldBroadcast >= 5000) {
      lastFieldBroadcast = state.time;
      for (const res of clients) res.write(`event: atmosphere\ndata: ${JSON.stringify(state)}\n\n`);
    }
  }, 1000);
  decayTimer.unref();
  server.on('close', () => { clearTimeout(openingTimer); images.close(); clearInterval(heartbeat); clearInterval(decayTimer); });
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317), host = process.env.HOST || '127.0.0.1';
  const config = runtimeConfig();
  createDreams(config).listen(port, host, () => console.log(`Dreams: http://${host}:${port} · экран /wall · история /replay · ${config.world} · ${config.testMode ? 'тест без ожидания' : 'ивент с паузой'}`));
}
