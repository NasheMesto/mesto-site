const $ = id => document.getElementById(id);
const canvas = $('canvas'), ctx = canvas.getContext('2d', { alpha: false });
const wall = location.pathname === '/wall', replay = location.pathname === '/replay';
document.body.classList.toggle('wall', wall);
$('intro').hidden = wall || replay; $('wall-controls').hidden = !wall; $('replay-controls').hidden = !replay;
const W = 1080, people = new Map(), marks = [];
let session = null, deadline = 0, connected = false, clock = Date.now(), timeOffset = 0, replayClock = null;
let drawing = false, newStroke = true, queue = [], seq = 0, sending = false, lastSample = 0, retryAt = 0;
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const rgba = (color, alpha) => `rgba(${rgb(color).join(',')},${alpha})`;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function mark(m) { marks.push(m); if (marks.length > 22000) marks.splice(0, 1000); }
function createStep(p, x, y, t) {
  const random = rng(p.seed + ++p.steps * 7919), color = p.aura.color;
  const previous = p.last || [x, y], angle = Math.atan2(y - previous[1], x - previous[0]);
  mark({ type: 'line', x, y, px: previous[0], py: previous[1], color, born: t, width: 1.4 });
  if (p.aura.brush === 'dust') {
    for (let i = 0; i < 4; i++) {
      const spread = (random() - .5) * 38;
      mark({ type: 'star', x: x + Math.cos(angle + Math.PI / 2) * spread, y: y + Math.sin(angle + Math.PI / 2) * spread, color, born: t, size: 1 + random() * 3.5, phase: random() * 6, drift: (random() - .5) * 12 });
    }
  } else if (p.aura.brush === 'frost') {
    for (const side of [-1, 1]) {
      const branch = angle + side * (.55 + random() * .65), length = 12 + random() * 32;
      const ex = x + Math.cos(branch) * length, ey = y + Math.sin(branch) * length;
      mark({ type: 'line', x: ex, y: ey, px: x, py: y, color, born: t, width: .9, grow: 1000 });
      for (let j = 1; j <= 3; j++) for (const fork of [-1, 1]) {
        const f = j / 4, sx = x + (ex - x) * f, sy = y + (ey - y) * f, a = branch + fork * .65, l = length * (1 - f) * .48;
        mark({ type: 'line', px: sx, py: sy, x: sx + Math.cos(a) * l, y: sy + Math.sin(a) * l, color, born: t + 180, width: .65, grow: 1500 });
      }
    }
  } else if (p.steps % 4 === 0) {
    mark({ type: 'flower', x: x + (random() - .5) * 30, y: y + (random() - .5) * 30, color, born: t, size: 7 + random() * 12, phase: random() * 6 });
  }
}
function pointsFor(p, points, t) {
  for (const [nx, ny, down] of points) {
    const x = nx * W, y = ny * W;
    if (down) p.last = null;
    const last = p.last || [x, y], distance = Math.hypot(x - last[0], y - last[1]);
    const n = Math.min(100, Math.max(1, Math.ceil(distance / 7)));
    for (let i = 1; i <= n; i++) { const xx = last[0] + (x - last[0]) * i / n, yy = last[1] + (y - last[1]) * i / n; createStep(p, xx, yy, t); p.last = [xx, yy]; }
    p.tip = [x, y]; p.tipAt = t;
  }
}
function accept(e) {
  if (e.type === 'join' && !people.has(e.session)) people.set(e.session, { ...e, steps: 0, last: null });
  if (e.type === 'points') {
    const p = people.get(e.session);
    if (p && e.session !== session?.token) pointsFor(p, e.points, e.time);
  }
}
const mist = ctx.createRadialGradient(620, 490, 30, 540, 540, 820);
mist.addColorStop(0, '#1b182d'); mist.addColorStop(1, '#0c0e18');
function render() {
  const now = replayClock ?? Date.now() + timeOffset; clock = now;
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = mist; ctx.fillRect(0, 0, W, W);
  ctx.save(); ctx.filter = 'blur(7px)'; ctx.font = '200 156px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#d7c7ff'; ctx.globalAlpha = .10;
  ctx.fillText(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(now), W / 2, 205); ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  for (const m of marks) {
    const age = now - m.born;
    if (age < 0) continue;
    const fade = Math.max(0, 1 - age / 600000);
    if (fade <= 0) continue;
    ctx.globalAlpha = fade;
    if (m.type === 'line') {
      const grow = Math.min(1, age / (m.grow || 1));
      ctx.strokeStyle = rgba(m.color, .72); ctx.lineWidth = m.width; ctx.beginPath(); ctx.moveTo(m.px, m.py); ctx.lineTo(m.px + (m.x - m.px) * grow, m.py + (m.y - m.py) * grow); ctx.stroke();
    } else if (m.type === 'star') {
      const x = m.x + Math.sin(age / 2400 + m.phase) * Math.min(age / 800, 1) * 5, y = m.y + Math.min(age / 2000, 1) * m.drift;
      const r = m.size * (.6 + .4 * Math.sin(now / 900 + m.phase));
      ctx.fillStyle = rgba(m.color, .18); ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(x, y, Math.max(.5, r / 2), 0, Math.PI * 2); ctx.fill();
      if (m.size > 3) { ctx.strokeStyle = rgba(m.color, .7); ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(x - r * 2, y); ctx.lineTo(x + r * 2, y); ctx.moveTo(x, y - r * 2); ctx.lineTo(x, y + r * 2); ctx.stroke(); }
    } else {
      const size = m.size * Math.min(1, age / 1500);
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.phase + Math.sin(age / 4000) * .1);
      for (let i = 0; i < 5; i++) { ctx.rotate(Math.PI * 2 / 5); ctx.fillStyle = rgba(m.color, .18); ctx.strokeStyle = rgba(m.color, .55); ctx.lineWidth = .7; ctx.beginPath(); ctx.ellipse(0, size * .55, size * .35, size * .75, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#ffe1ae'; ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  for (const p of people.values()) {
    if (!p.tip || now > p.until || now - p.tipAt > 2400) continue;
    const [x, y] = p.tip;
    ctx.strokeStyle = p.aura.color; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 11 + Math.sin(now / 200) * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    ctx.font = '14px system-ui'; const width = ctx.measureText(p.aura.name).width + 24;
    const lx = Math.max(8, Math.min(W - width - 8, x + 18)), ly = Math.max(28, y - 16);
    ctx.fillStyle = '#1a1829e8'; ctx.beginPath(); ctx.roundRect(lx, ly - 22, width, 32, 14); ctx.fill(); ctx.strokeStyle = rgba(p.aura.color, .35); ctx.stroke();
    ctx.fillStyle = p.aura.color; ctx.textAlign = 'left'; ctx.fillText(p.aura.name, lx + 12, ly);
  }
  ctx.textAlign = 'center'; ctx.font = '18px system-ui'; ctx.fillStyle = '#b9a5d2'; ctx.fillText('D R E A M S', W / 2, W - 38);
  if (session) {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); $('timer').textContent = String(left).padStart(2, '0');
    if (!left && $('intro').hidden) finish();
  }
  requestAnimationFrame(render);
}
function finish() {
  drawing = false; $('hint').textContent = 'ТВОЙ СЛЕД ОСТАЛСЯ В ОБЩЕМ СНЕ';
  $('intro').hidden = false; $('intro').querySelector('h1').textContent = 'Теперь ты часть сна.';
  $('intro').querySelector('p').textContent = 'Посмотри, как другие ауры продолжают твою историю.';
  $('start').textContent = 'Получить новую ауру'; retryAt = Date.now() + 60000;
  session = null; queue = [];
}
if (!replay) {
  const stream = new EventSource('/api/events');
  stream.onmessage = e => accept(JSON.parse(e.data));
  stream.addEventListener('ready', e => { timeOffset = JSON.parse(e.data).time - Date.now(); connected = true; $('connection').textContent = 'Общий сон · онлайн'; });
  stream.onerror = () => { connected = false; drawing = false; newStroke = true; $('connection').textContent = 'Возвращаем связь…'; };
}
$('start').onclick = async () => {
  if (!connected) { $('message').textContent = 'Подожди подключения к общему сну.'; return; }
  if (Date.now() < retryAt) { $('message').textContent = `Ещё ${Math.ceil((retryAt - Date.now()) / 1000)} сек. — пока посмотри на общий сон.`; return; }
  $('start').disabled = true;
  try {
    const res = await fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const data = await res.json();
    if (!res.ok) { retryAt = data.retryAt || 0; throw new Error(data.error === 'busy' ? 'Сейчас рисуют другие. Попробуй через несколько секунд.' : 'Дай другим оставить след. Твоя следующая аура скоро появится.'); }
    session = data; deadline = Date.now() + data.until - data.serverTime; seq = 0; queue = []; newStroke = true;
    // The join event may arrive before or after the HTTP response.
    if (!people.has(data.token)) people.set(data.token, { ...data, steps: 0, last: null });
    $('intro').hidden = true; $('aura').textContent = data.aura.name; $('aura').style.color = data.aura.color; $('hint').textContent = 'РИСУЙ ПАЛЬЦЕМ · УЗОР ВЫРАСТЕТ ЗА ТОБОЙ';
  } catch (e) { $('message').textContent = e.message; } finally { $('start').disabled = false; }
};
function sample(e, first = false) {
  if (!session || !connected || Date.now() >= deadline) return;
  if (!first && performance.now() - lastSample < 25) return;
  lastSample = performance.now();
  const rect = canvas.getBoundingClientRect(), p = [Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)), Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)), newStroke ? 1 : 0];
  newStroke = false; queue.push(p); const person = people.get(session.token); if (person) pointsFor(person, [p], Date.now() + timeOffset);
}
canvas.onpointerdown = e => { if (!session || !connected || drawing || replay || wall) return; drawing = true; newStroke = true; canvas.setPointerCapture(e.pointerId); sample(e, true); };
canvas.onpointermove = e => { if (drawing) sample(e); };
canvas.onpointerup = canvas.onpointercancel = () => { drawing = false; newStroke = true; };
setInterval(async () => {
  if (sending || !session || !queue.length || !connected) return;
  sending = true; const token = session.token, batch = queue.splice(0, 48), packet = { token, seq: ++seq, points: batch };
  try {
    let acknowledged = false;
    for (let attempt = 0; attempt < 3 && !acknowledged; attempt++) {
      try { const res = await fetch('/api/points', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), signal: AbortSignal.timeout(2500) }); if (!res.ok) { if (res.status === 403) finish(); throw new Error('send'); } acknowledged = true; } catch { if (attempt === 2) throw new Error('connection'); }
    }
  } catch { if (session?.token === token) { $('message').textContent = 'Связь прервалась. Этот след мог сохраниться не полностью.'; finish(); } }
  finally { sending = false; }
}, 90);

// Each recording part is a complete playable video, not an arbitrary codec chunk.
let recorder = null, recording = false, directory = null, part = 0, segmentTimer, recordStart = 0;
const activeRecorders = new Set();
const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4'].find(type => window.MediaRecorder?.isTypeSupported(type));
function recordPart(stream) {
  const chunks = [], current = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
  recorder = current; activeRecorders.add(current); const number = ++part;
  current.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  current.onerror = () => { recording = false; clearTimeout(segmentTimer); $('record-status').textContent = 'Ошибка записи. Проверь сохранённые части.'; $('record').textContent = 'Начать запись'; stream.getTracks().forEach(t => t.stop()); };
  current.onstop = async () => {
    const file = `dreams-${new Date(recordStart).toISOString().replaceAll(':', '-')}-${String(number).padStart(3, '0')}.${mime.includes('mp4') ? 'mp4' : 'webm'}`;
    const blob = new Blob(chunks, { type: mime });
    try {
      if (directory) { const handle = await directory.getFileHandle(file, { create: true }), writer = await handle.createWritable(); await writer.write(blob); await writer.close(); }
      else { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = file; link.textContent = `Скачать часть ${number}`; $('downloads').append(link); }
      $('record-status').textContent = `${recording ? 'Идёт запись · ' : ''}сохранена часть ${number}${directory ? ' · в выбранную папку' : ' · скачай по ссылкам ниже'}`;
    } catch { recording = false; $('record-status').textContent = 'Не удалось сохранить видео. Сохрани резервную копию.'; const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = file; link.textContent = 'Скачать резервную копию'; $('downloads').append(link); }
    activeRecorders.delete(current);
    if (!recording && !activeRecorders.size) { stream.getTracks().forEach(t => t.stop()); $('record').textContent = 'Начать запись'; }
  };
  current.start(1000);
  segmentTimer = setTimeout(() => {
    if (!recording) return;
    // Start the next complete video before stopping this one: 250 ms overlap.
    recordPart(stream);
    setTimeout(() => { if (current.state === 'recording') current.stop(); }, 250);
  }, 60000);
}
$('record').onclick = async () => {
  if (recording) { recording = false; clearTimeout(segmentTimer); for (const item of activeRecorders) if (item.state === 'recording') item.stop(); return; }
  if (!mime) { $('record-status').textContent = 'Запись недоступна в этом браузере. Открой экран в Chrome.'; return; }
  try { directory = $('save-disk').checked && window.showDirectoryPicker ? await window.showDirectoryPicker({ mode: 'readwrite' }) : null; } catch { return; }
  recordStart = Date.now(); part = 0; recording = true; $('record').textContent = 'Остановить запись'; $('record-status').textContent = 'Идёт запись · оставь экран открытым'; recordPart(canvas.captureStream(30));
};
window.addEventListener('beforeunload', e => { if (recording) { e.preventDefault(); e.returnValue = ''; } });
$('fullscreen').onclick = () => document.documentElement.requestFullscreen();

let replayRun = 0;
async function playHistory() {
  const run = ++replayRun; $('play').disabled = true;
  try {
    const res = await fetch('/api/history'), data = await res.json();
    people.clear(); marks.length = 0;
    if (!data.events.length) { $('replay-status').textContent = 'Пока нет следов'; return; }
    const start = data.events[0].time, end = data.events.at(-1).time + 4000, speed = Number($('speed').value), began = performance.now(); let i = 0;
    function tick() {
      if (run !== replayRun) return;
      replayClock = Math.min(end, start + (performance.now() - began) * speed);
      while (i < data.events.length && data.events[i].time <= replayClock) accept(data.events[i++]);
      $('replay-status').textContent = `Следы: ${i} / ${data.events.length}`;
      if (replayClock < end) requestAnimationFrame(tick);
    }
    tick();
  } finally { $('play').disabled = false; }
}
$('play').onclick = playHistory; if (replay) { $('connection').textContent = 'Память вечера'; playHistory(); }
render();
