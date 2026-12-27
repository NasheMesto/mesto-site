import { t, getLanguage, systemLanguage } from './i18n.js';
import { historyAt } from './history.js';
import { beginStroke, brushStep, taper, rng, prismHues, describeAura } from './brushes.js';
import { createView, setView, worldPoint, MAX_ZOOM } from './view.js';
import { createDelivery } from './delivery.js';
import { createStrokeSmoother } from './smoothing.js';
import { fadingWeights, retirementOpacity, retireOverflow } from './fading.js';
const $ = id => document.getElementById(id);
const canvas = $('canvas'), screenCtx = canvas.getContext('2d', { alpha: false });
let ctx = screenCtx;
const wall = location.pathname === '/wall', replay = location.pathname === '/replay';
document.body.classList.toggle('wall', wall);
document.body.classList.toggle('replay', replay);
$('draw-own').hidden = !wall;
$('intro').hidden = wall || replay; $('wall-controls').hidden = !wall; $('replay-controls').hidden = !replay;
const W = 1080, people = new Map(), marks = [];
const INK_LIFETIME = 600000;
let decay = { time: 0, clock: 0, rate: 1, coverage: 0 };
function applyDecay(state, force = false) {
  if (state && Number.isFinite(state.time) && Number.isFinite(state.clock) && (force || state.time >= decay.time)) decay = { ...state, rate: state.rate || 1 };
}
const decayAt = time => decay.time ? decay.clock + Math.max(0, time - decay.time) * decay.rate : time;
const fadeAge = (m, time) => Math.max(0, decayAt(time) - (m.fadeBorn ?? m.born));
const perfEnabled = new URLSearchParams(location.search).has('perf');
let perfReport = null, perfFrames = 0, perfDrawMs = 0, perfLast = performance.now();
if (perfEnabled) { perfReport = document.createElement('output'); perfReport.id = 'perf-report'; perfReport.className = 'perf-hud'; document.body.append(perfReport); }

const view = createView(), touches = new Map();
let startBusy = false;
let pinch = null, mousePan = null, testMode = false, eventCooldown = 60000, hintShown = false, hintAt = 0, hintHideAt = 0, closedAttempt = false;
let handMode = false, spaceHeld = false, world = 'unknown';
$('record').disabled = true;
const recordLabel = () => world === 'sandbox' ? 'Записать тест' : 'Записать ивент';
const connectionLabel = () => world === 'sandbox' ? (testMode ? 'Песочница · без ожидания' : 'Песочница · тест') : 'Общий сон · ивент';
async function bootstrap() {
  for (;;) {
    try {
      const response = await fetch('/api/bootstrap', { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('bootstrap');
      return await response.json();
    } catch {
      $('connection').textContent = 'Подключение медленное · пробуем снова…';
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
}
$('start').disabled = true;
const configReady = bootstrap().then(config => {
  if (!['sandbox', 'event'].includes(config.world)) throw new Error('world');
  world = config.world; testMode = config.testMode; eventCooldown = config.cooldown;
  if (!replay) applyDecay(config.decay);
  document.body.dataset.world = world; $('record').textContent = recordLabel(); $('record').disabled = false;
  timeOffset = config.serverTime - Date.now();
  $('connection').textContent = connectionLabel();
  if (!wall && !replay) {
    if (config.session) activate(config.session, config.serverTime);
    else if (config.retryAt > config.serverTime) {
      closedAttempt = true; retryAt = Date.now() + config.retryAt - config.serverTime;
      showRest();
    }
    $('start').disabled = false; refreshCountdown();
  }
}).catch(() => { $('connection').textContent = 'Не удалось подключиться'; });
$('zoom-controls').hidden = wall || replay;
if (window.matchMedia('(pointer: fine)').matches) $('discover-gesture').textContent = 'Отдали холст колёсиком.';
let session = null, deadline = 0, connected = false, clock = Date.now(), timeOffset = 0, replayClock = null;
let drawing = false, newStroke = true, lastSample = 0, lastDrawPoint = null, retryAt = 0;
let savingRetry = false;
const delivery = createDelivery({
  send: packet => fetch('/api/points', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet), signal: AbortSignal.timeout(10000) }),
  expired: token => { if (session?.token === token) finish(); },
  retry: () => { savingRetry = true; $('connection').textContent = 'Сохраняем след · повторяем отправку…'; },
  recovered: () => { if (savingRetry) { savingRetry = false; $('connection').textContent = connectionLabel(); } },
});
const colorCache = new Map();
const rgb = hex => { if (!colorCache.has(hex)) colorCache.set(hex, [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))); return colorCache.get(hex); };
const rgba = (color, alpha) => `rgba(${rgb(color).join(',')},${alpha})`;
let lastPrune = 0;
function mark(m) { marks.push(m); }
function pointsFor(p, points, t, paintClock = decayAt(t)) {
  const append = (x, y) => {
    const last = p.last, distance = Math.hypot(x - last[0], y - last[1]), start = p.stroke.length;
    p.stroke.length += distance;
    // Fixed distance sampling avoids density changes caused by input event frequency.
    while (distance > 0 && p.stroke.next <= p.stroke.length) {
      const f = (p.stroke.next - start) / distance, xx = last[0] + (x - last[0]) * f, yy = last[1] + (y - last[1]) * f;
      for (const m of brushStep(p.stroke, p.aura, xx, yy, p.previousMark, p.stroke.next, t)) { m.fadeBorn = paintClock + m.born - t; mark(m); }
      p.previousMark = [xx, yy]; p.stroke.next += 8 * p.stroke.scale;
    }
    p.last = [x, y];
  };
  for (const [nx, ny, down, scale = 1] of points) {
    const x = nx * W, y = ny * W;
    if (down === 1 || !p.smoother || p.stroke.scale !== scale) {
      if (p.smoother) for (const point of p.smoother.finish(p.stroke.scale)) append(...point);
      p.last = p.previousMark = [x, y];
      p.stroke = beginStroke(p.seed + (p.strokeCount = (p.strokeCount || 0) + 1) * 104729, scale);
      p.smoother = createStrokeSmoother(); p.smoother.start(x, y);
    } else for (const point of p.smoother.push(x, y, scale)) append(...point);
    if (down === 2) { for (const point of p.smoother.finish(scale)) append(...point); p.smoother = null; }
    p.tip = [x, y]; p.tipAt = t;
  }
}
function accept(e) {
  if (e.type === 'decay') applyDecay({ time: e.time, clock: e.decayTime, rate: e.decayRate, coverage: e.coverage });
  if (e.type === 'join' && !people.has(e.session)) people.set(e.session, { ...e, aura: describeAura(e.aura), steps: 0, last: null });
  if (e.type === 'points') {
    if (Number.isFinite(e.decayTime)) applyDecay({ time: e.time, clock: e.decayTime, rate: e.decayRate, coverage: decay.coverage });
    const p = people.get(e.session);
    if (p && e.session !== session?.token) pointsFor(p, e.points, e.time, e.decayTime ?? e.time);
  }
}
const mist = ctx.createRadialGradient(620, 490, 30, 540, 540, 820);
mist.addColorStop(0, '#1b182d'); mist.addColorStop(1, '#0c0e18');
// Frost softness follows exactly the grown branches, with no cloud-shaped patches.
const frostMask = document.createElement('canvas'), blurred = document.createElement('canvas');
const featheredMask = document.createElement('canvas');
frostMask.width = frostMask.height = blurred.width = blurred.height = featheredMask.width = featheredMask.height = 540;
const maskCtx = frostMask.getContext('2d'), blurCtx = blurred.getContext('2d'), featherCtx = featheredMask.getContext('2d');
let frostAt = -Infinity, frostView = '', hasFrost = false;
function visibleMark(m) {
  const margin = 100 * (m.scale || 1);
  return m.anchorX >= view.x - margin && m.anchorX <= view.x + W / view.zoom + margin && m.anchorY >= view.y - margin && m.anchorY <= view.y + W / view.zoom + margin;
}
function frostOverlay(now) {
  const viewKey = `${view.zoom}:${view.x}:${view.y}`;
  if (viewKey === frostView && now >= frostAt && now - frostAt < 100) { compositeFrost(); return; }
  frostAt = now; frostView = viewKey;
  maskCtx.setTransform(1, 0, 0, 1, 0, 0); maskCtx.clearRect(0, 0, 540, 540);
  maskCtx.setTransform(view.zoom / 2, 0, 0, view.zoom / 2, -view.x * view.zoom / 2, -view.y * view.zoom / 2);
  maskCtx.lineCap = 'round'; maskCtx.strokeStyle = '#dfefff';
  let count = 0;
  for (const m of marks) {
    if (!m.frost || m.type !== 'line' || !visibleMark(m)) continue;
    const age = now - m.born;
    const faded = fadeAge(m, now);
    if (age <= 0 || faded >= INK_LIFETIME) continue;
    const edge = taper(m.stroke, m.at), grow = Math.min(1, age / (m.grow || 1)), spread = m.spread ? edge : 1;
    const px = m.anchorX + (m.px - m.anchorX) * spread, py = m.anchorY + (m.py - m.anchorY) * spread;
    const x = m.anchorX + (m.x - m.anchorX) * spread, y = m.anchorY + (m.y - m.anchorY) * spread;
    const scale = m.scale || 1;
    maskCtx.globalAlpha = .48 * m.opacity * retirementOpacity(m, now) * (1 - faded / INK_LIFETIME) * (.2 + .8 * edge);
    maskCtx.lineWidth = (m.width + 2.2 * scale) * (.3 + .7 * edge);
    maskCtx.beginPath(); maskCtx.moveTo(px, py); maskCtx.lineTo(px + (x - px) * grow, py + (y - py) * grow); maskCtx.stroke(); count++;
  }
  hasFrost = count > 0;
  if (!hasFrost) return;
  featherCtx.clearRect(0, 0, 540, 540); featherCtx.filter = 'blur(.8px)'; featherCtx.drawImage(frostMask, 0, 0); featherCtx.filter = 'none';
  blurCtx.setTransform(1, 0, 0, 1, 0, 0); blurCtx.clearRect(0, 0, 540, 540);
  blurCtx.globalCompositeOperation = 'source-over'; blurCtx.filter = 'blur(1.25px)'; blurCtx.drawImage(canvas, 0, 0, 540, 540); blurCtx.filter = 'none';
  blurCtx.globalCompositeOperation = 'destination-in'; blurCtx.drawImage(featheredMask, 0, 0);
  compositeFrost();
}
function compositeFrost() {
  if (!hasFrost) return;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = .6; ctx.drawImage(blurred, 0, 0, W, W);
  ctx.globalAlpha = .23; ctx.drawImage(featheredMask, 0, 0, W, W); ctx.restore();
}
// Expensive filters and flower paths are drawn once into reusable sprites.
const clockFace = document.createElement('canvas'); clockFace.width = W; clockFace.height = 250;
const clockCtx = clockFace.getContext('2d'), clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
let clockMinute = null;
function paintClock(now) {
  const minute = Math.floor(now / 60000);
  if (minute !== clockMinute) {
    clockMinute = minute; clockCtx.clearRect(0, 0, W, 250); clockCtx.filter = 'blur(7px)'; clockCtx.font = '200 156px system-ui'; clockCtx.textAlign = 'center'; clockCtx.fillStyle = '#d7c7ff'; clockCtx.globalAlpha = .10;
    clockCtx.fillText(clockFormat.format(now), W / 2, 205);
  }
  ctx.drawImage(clockFace, 0, 0);
}
const prismColors = new Map();
function coloredPrism(color) {
  if (prismColors.has(color)) return prismColors.get(color);
  const image = document.createElement('canvas'); image.width = 144; image.height = 80;
  const p = image.getContext('2d'); p.translate(72, 40);
  // Both edge hues move together; the central facets always stay white.
  const hue = prismHues(color)[0], edge = (offset, light = 68) => `hsl(${hue + offset} 92% ${light}%)`;
  const spectrum = p.createLinearGradient(-64, 0, 64, 0);
  for (const [stop, tint] of [[0, edge(0)], [.2, edge(0, 85)], [.4, '#fff'], [.6, '#fff'], [.8, edge(90, 85)], [1, edge(90)]]) spectrum.addColorStop(stop, tint);
  p.beginPath(); p.moveTo(-64, 0); p.lineTo(-9.6, -11.52); p.lineTo(64, 0); p.lineTo(9.6, 11.52); p.closePath();
  p.fillStyle = spectrum; p.globalAlpha = .32; p.filter = 'blur(3px)'; p.fill(); p.filter = 'none'; p.globalAlpha = 1; p.fill();
  p.save(); p.clip();
  const facets = p.createLinearGradient(0, -11.52, 0, 11.52);
  facets.addColorStop(0, edge(0)); facets.addColorStop(.38, 'rgba(255,255,255,0)'); facets.addColorStop(.62, 'rgba(255,255,255,0)'); facets.addColorStop(1, edge(90));
  p.fillStyle = facets; p.fillRect(-64, -12, 128, 24); p.restore();
  p.strokeStyle = '#fff'; p.globalAlpha = .82; p.lineWidth = .8; p.beginPath(); p.moveTo(-23, 0); p.lineTo(23, 0); p.moveTo(0, -25.6); p.lineTo(0, 25.6); p.stroke();
  prismColors.set(color, image); return image;
}
const flowerSprites = new Map();
function flowerSprite(color) {
  if (flowerSprites.has(color)) return flowerSprites.get(color);
  const image = document.createElement('canvas'); image.width = image.height = 128; const pen = image.getContext('2d'); pen.translate(64, 64);
  for (let i = 0; i < 5; i++) { pen.rotate(Math.PI * 2 / 5); pen.fillStyle = rgba(color, .18); pen.strokeStyle = rgba(color, .55); pen.lineWidth = 1.4; pen.beginPath(); pen.ellipse(0, 17.6, 11.2, 24, 0, 0, Math.PI * 2); pen.fill(); pen.stroke(); }
  pen.fillStyle = '#ffe1ae'; pen.beginPath(); pen.arc(0, 0, 1.8, 0, Math.PI * 2); pen.fill(); flowerSprites.set(color, image); return image;
}
const auraSprites = new Map();
function auraSprite(type, color, variant) {
  const key = `${type}:${color}:${variant}`;
  if (auraSprites.has(key)) return auraSprites.get(key);
  const image = document.createElement('canvas'); image.width = image.height = 160;
  const p = image.getContext('2d'), random = rng(913 + variant * 37);
  p.translate(80, 80); p.lineCap = p.lineJoin = 'round';
  if (type === 'cloud') {
    for (let i = 0; i < 4; i++) {
      const x = (random() - .5) * 64, y = (random() - .5) * 32, r = 17 + random() * 23;
      const g = p.createRadialGradient(x - 3, y - 6, 0, x, y, r);
      g.addColorStop(0, rgba(color, .32)); g.addColorStop(.55, rgba(color, .11)); g.addColorStop(1, rgba(color, 0));
      p.fillStyle = g; p.fillRect(x - r, y - r, r * 2, r * 2);
    }
  } else if (type === 'liquid') {
    const r = 25 + random() * 19, ry = r * (variant % 4 === 0 ? .77 : .94 + random() * .12);
    const g = p.createRadialGradient(-r * .3, -ry * .35, 1, 0, 0, r);
    g.addColorStop(0, rgba(color, .12)); g.addColorStop(.7, rgba(color, .05)); g.addColorStop(1, rgba(color, .6));
    p.fillStyle = g; p.beginPath(); p.ellipse(0, 0, r, ry, 0, 0, Math.PI * 2); p.fill();
    p.strokeStyle = rgba(color, .7); p.lineWidth = .7; p.stroke();
    p.strokeStyle = '#effffa99'; p.lineWidth = .8 + random(); p.beginPath(); p.ellipse(0, 0, r * .78, ry * .8, 0, Math.PI * 1.1, Math.PI * (1.4 + random() * .2)); p.stroke();
    if (variant % 3 === 0) { p.fillStyle = rgba(color, .25); p.beginPath(); p.arc(r + 8, 15, 3 + random() * 6, 0, 7); p.fill(); }
  } else if (type === 'fire') {
    const g = p.createLinearGradient(0, 30, 0, -60);
    const channels = rgb(color), low = Math.min(...channels), range = Math.max(...channels) - low || 1;
    const flame = '#' + channels.map(v => Math.round(40 + (v - low) / range * 165).toString(16).padStart(2, '0')).join('');
    g.addColorStop(0, rgba(flame, 0)); g.addColorStop(.3, rgba(flame, .85)); g.addColorStop(.7, rgba(flame, .65)); g.addColorStop(1, rgba(flame, 0));
    p.fillStyle = g; p.beginPath(); p.moveTo(-22, 27); p.bezierCurveTo(-42, -6, 10, -24, -10 + random() * 24, -64); p.bezierCurveTo(49, -23, 26, 7, 22, 27); p.closePath(); p.fill();
    p.fillStyle = rgba(color, .45); p.beginPath(); p.moveTo(-9, 20); p.quadraticCurveTo(-16, -5, 5, -27); p.quadraticCurveTo(3, -3, 13, 20); p.fill();
    for (let i = 0; i < 3; i++) { p.fillStyle = rgba(color, .7); p.beginPath(); p.arc((random() - .5) * 65, -35 - random() * 24, 1 + random(), 0, 7); p.fill(); }
  } else {
    p.beginPath();
    if (type === 'lightning') {
      p.moveTo(-63, 0);
      for (let i = 1; i <= 9; i++) p.lineTo(-63 + i * 14, i === 9 ? 0 : (random() - .5) * 36);
      p.moveTo(-12, 0); p.lineTo(-1, -28); p.lineTo(10, -20); p.lineTo(18, -45);
      p.moveTo(20, 3); p.lineTo(35, 30); p.lineTo(47, 25);
      p.strokeStyle = color;
    } else {
      const g = p.createLinearGradient(-60, -30, 60, 30);
      ['#ffb4e0', '#ffd3a0', '#b8f1da', '#a9d5ff', '#e0adff'].forEach((c, i) => g.addColorStop(i / 4, c));
      p.strokeStyle = g; p.moveTo(-65, 0); p.bezierCurveTo(-32, -42, 35, -44, 25, 0); p.bezierCurveTo(12, 40, -24, 18, -8, 2); p.bezierCurveTo(10, -16, 33, 32, 65, 0);
    }
    p.globalAlpha = .15; p.lineWidth = 10; p.stroke();
    p.globalAlpha = .4; p.lineWidth = 4; p.stroke();
    p.globalAlpha = 1; p.lineWidth = 1.3; p.stroke();
    if (type === 'lightning') { p.strokeStyle = '#eff6ff'; p.lineWidth = .65; p.stroke(); }
  }
  auraSprites.set(key, image); return image;
}
// Blur old ink in two cached half-resolution layers, never per particle.
const agingLayers = [1.5, 4].map(blur => {
  const raw = document.createElement('canvas'), soft = document.createElement('canvas');
  raw.width = raw.height = soft.width = soft.height = W / 2;
  return { raw, soft, pen: raw.getContext('2d'), output: soft.getContext('2d'), blur };
});
let agingAt = -Infinity, agingView = '';
function drawMark(m, now, fade) {
  const age = now - m.born;
    const edge = taper(m.stroke, m.at);
    ctx.globalCompositeOperation = m.neon || ['cloud', 'fire', 'liquid'].includes(m.type) ? 'source-over' : 'lighter';
    ctx.globalAlpha = fade * (m.opacity ?? 1) * (.25 + .75 * edge);
    const spread = m.spread ? edge : 1;
    const mx = m.anchorX + (m.x - m.anchorX) * spread, my = m.anchorY + (m.y - m.anchorY) * spread;
    if (m.type === 'line') {
      const grow = Math.min(1, age / (m.grow || 1));
      const px = m.anchorX + (m.px - m.anchorX) * spread, py = m.anchorY + (m.py - m.anchorY) * spread;
      ctx.strokeStyle = m.neon ? `hsl(${m.hue} 92% 76%)` : m.color; ctx.lineWidth = m.width * (.4 + .6 * edge); ctx.lineCap = m.neon ? 'butt' : 'round'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + (mx - px) * grow, py + (my - py) * grow);
      if (m.electric || m.neon) {
        const alpha = ctx.globalAlpha, width = ctx.lineWidth;
        ctx.globalAlpha = alpha * .09; ctx.lineWidth = width * 5; ctx.stroke();
        if (m.neon) { ctx.globalAlpha = alpha * .17; ctx.lineWidth = width * 2.3; ctx.stroke(); }
        ctx.globalAlpha = alpha; ctx.lineWidth = width;
      }
      ctx.stroke();
    } else if (m.type === 'curl') {
      if (age >= m.grow) {
        if (!m.curlPath) {
          m.curlPath = new Path2D(); m.curlPath.moveTo(0, 0);
          for (const p of m.points.slice(1)) m.curlPath.lineTo(p[0] - m.anchorX, p[1] - m.anchorY);
        }
        ctx.save(); ctx.translate(m.anchorX, m.anchorY); ctx.scale(spread, spread);
        const gradient = ctx.createLinearGradient(0, 0, 50 * m.scale, -35 * m.scale);
        for (let i = 0; i <= 4; i++) gradient.addColorStop(i / 4, `hsl(${m.hue + i * 75} 85% 75%)`);
        ctx.strokeStyle = gradient; ctx.lineCap = 'round';
        const alpha = ctx.globalAlpha;
        ctx.globalAlpha = alpha * .1; ctx.lineWidth = m.width * 4; ctx.stroke(m.curlPath);
        ctx.globalAlpha = alpha; ctx.lineWidth = m.width; ctx.stroke(m.curlPath); ctx.restore();
        return;
      }
      const visible = Math.min(m.points.length - 1, age / m.grow * (m.points.length - 1));
      const alpha = ctx.globalAlpha;
      ctx.lineWidth = m.width; ctx.lineCap = 'round';
      for (let i = 1; i <= Math.ceil(visible); i++) {
        const a = m.points[i - 1], b = m.points[i], f = Math.min(1, visible - i + 1);
        const ax = m.anchorX + (a[0] - m.anchorX) * spread, ay = m.anchorY + (a[1] - m.anchorY) * spread;
        const bx = m.anchorX + (b[0] - m.anchorX) * spread, by = m.anchorY + (b[1] - m.anchorY) * spread;
        ctx.strokeStyle = `hsl(${m.hue + i * 13} 85% 75%)`; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f);
        ctx.globalAlpha = alpha * .1; ctx.lineWidth = m.width * 4; ctx.stroke();
        ctx.globalAlpha = alpha; ctx.lineWidth = m.width; ctx.stroke();
      }
    } else if (m.type === 'star') {
      const x = mx + Math.sin(age / 2400 + m.phase) * Math.min(age / 800, 1) * 3 * edge * (m.scale || 1), y = my + Math.min(age / 2000, 1) * m.drift * edge;
      const r = m.size * (.7 + .3 * Math.sin(now / 900 + m.phase)) * (.35 + .65 * edge);
      ctx.fillStyle = rgba(m.color, .08); ctx.beginPath(); ctx.arc(x, y, r * 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(x, y, Math.max(.45 * (m.scale || 1), r / 2), 0, Math.PI * 2); ctx.fill();
      if (m.size / (m.scale || 1) > 3) { ctx.strokeStyle = rgba(m.color, .7); ctx.lineWidth = .7 * (m.scale || 1); ctx.beginPath(); ctx.moveTo(x - r * 2, y); ctx.lineTo(x + r * 2, y); ctx.moveTo(x, y - r * 2); ctx.lineTo(x, y + r * 2); ctx.stroke(); }
    } else if (m.type === 'prism') {
      const size = m.size * (.2 + .8 * edge) * Math.min(1, age / m.grow);
      ctx.save(); ctx.translate(mx, my); ctx.rotate(m.angle + Math.sin(now / 5000 + m.phase) * .035);
      ctx.drawImage(coloredPrism(m.color), -size * 1.125, -size * .625, size * 2.25, size * 1.25); ctx.restore();
    } else if (['cloud', 'liquid', 'fire', 'lightning', 'neon'].includes(m.type)) {
      const breath = 1 + Math.sin(now / (m.type === 'fire' ? 400 : 2800) + m.phase) * (m.type === 'fire' ? .07 : .025);
      const size = m.size * (.15 + .85 * edge) * Math.min(1, age / m.grow) * breath;
      ctx.save(); ctx.translate(mx, my); ctx.rotate(m.angle);
      ctx.drawImage(auraSprite(m.type, m.color, m.variant), -size * 2, -size * 2, size * 4, size * 4); ctx.restore();
    } else {
      const size = m.size * Math.min(1, age / 1500) * (.2 + .8 * edge);
      ctx.save(); ctx.translate(mx, my); ctx.rotate(m.phase + Math.sin(age / 4000) * .1);
      ctx.drawImage(flowerSprite(m.color), -size * 2, -size * 2, size * 4, size * 4); ctx.restore();
    }
}
function render() {
  if (document.hidden && !recording) { requestAnimationFrame(render); return; }
  const frameStarted = perfEnabled ? performance.now() : 0;
  const now = replayClock ?? Date.now() + timeOffset; clock = now;
  retireOverflow(marks, now);
  if (now < lastPrune || now - lastPrune > 2000) {
    // Completed replay can be restarted from its journal; live history stays on disk.
    let kept = 0;
    for (const m of marks) if (fadeAge(m, now) < INK_LIFETIME && retirementOpacity(m, now) > 0) marks[kept++] = m;
    marks.length = kept; lastPrune = now;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = '#0c0e18'; ctx.fillRect(0, 0, W, W);
  ctx.save(); ctx.setTransform(view.zoom, 0, 0, view.zoom, -view.x * view.zoom, -view.y * view.zoom);
  ctx.fillStyle = mist; ctx.fillRect(0, 0, W, W);
  paintClock(now);
  ctx.globalCompositeOperation = 'lighter';
  const cameraKey = `${view.x}:${view.y}:${view.zoom}`;
  const refreshAging = now < agingAt || now - agingAt >= 50 || cameraKey !== agingView;
  if (refreshAging) {
    agingAt = now; agingView = cameraKey;
    for (const layer of agingLayers) {
      layer.pen.setTransform(1, 0, 0, 1, 0, 0); layer.pen.clearRect(0, 0, W / 2, W / 2);
      layer.pen.setTransform(view.zoom / 2, 0, 0, view.zoom / 2, -view.x * view.zoom / 2, -view.y * view.zoom / 2);
    }
  }
  for (const m of marks) {
    if (m.opacity === 0 || !visibleMark(m) || now < m.born) continue;
    const fade = Math.max(0, 1 - fadeAge(m, now) / INK_LIFETIME) * retirementOpacity(m, now);
    if (fade <= 0) continue;
    const weights = fadingWeights(fade);
    if (weights[0] > 0) { ctx = screenCtx; drawMark(m, now, fade * weights[0]); }
    if (refreshAging) for (let i = 0; i < agingLayers.length; i++) {
      if (weights[i + 1] <= 0) continue;
      ctx = agingLayers[i].pen; drawMark(m, now, fade * weights[i + 1]);
    }
  }

  ctx = screenCtx;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (const layer of agingLayers) {
    if (refreshAging) {
      layer.output.clearRect(0, 0, W / 2, W / 2);
      layer.output.filter = `blur(${layer.blur}px)`; layer.output.drawImage(layer.raw, 0, 0); layer.output.filter = 'none';
    }
    ctx.drawImage(layer.soft, 0, 0, W, W);
  }
  ctx.restore();
  frostOverlay(now);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const p of people.values()) {
    if (!p.tip || (p.until !== null && now > p.until) || now - p.tipAt > 2400) continue;
    const x = (p.tip[0] - view.x) * view.zoom, y = (p.tip[1] - view.y) * view.zoom;
    if (x < -20 || y < -20 || x > W + 20 || y > W + 20) continue;
    ctx.strokeStyle = p.aura.color; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 11 + Math.sin(now / 200) * 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    ctx.font = '14px system-ui'; const width = ctx.measureText(t(p.aura.name)).width + 24;
    const lx = Math.max(8, Math.min(W - width - 8, x + 18)), ly = Math.max(28, y - 16);
    ctx.fillStyle = '#1a1829e8'; ctx.beginPath(); ctx.roundRect(lx, ly - 22, width, 32, 14); ctx.fill(); ctx.strokeStyle = rgba(p.aura.color, .35); ctx.stroke();
    ctx.fillStyle = p.aura.brush === 'prism' ? '#f4efff' : p.aura.color; ctx.textAlign = 'left'; ctx.fillText(t(p.aura.name), lx + 12, ly);
  }
  ctx.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = 'center'; ctx.font = '18px system-ui'; ctx.fillStyle = '#b9a5d2'; ctx.fillText(t(world === 'sandbox' ? 'D R E A M S · П Е С О Ч Н И Ц А' : 'D R E A M S'), W / 2, W - 38);
  if (world === 'sandbox' && wall) { ctx.font = '16px system-ui'; ctx.fillStyle = '#e5c8ff'; ctx.fillText(t('ТЕСТ · НЕ ЗАПИСЬ ИВЕНТА'), W / 2, 36); }
  ctx.restore();
  ctx.restore();
  if (session) {
    if (!hintShown && Date.now() >= hintAt) {
      hintShown = true; hintHideAt = Date.now() + 12000; $('discover').hidden = false;
    }
    if (hintShown && Date.now() >= hintHideAt) $('discover').hidden = true;
  }
  if (perfEnabled) {
    const stamp = performance.now(); perfFrames++; perfDrawMs += stamp - frameStarted;
    if (stamp - perfLast >= 1000) {
      perfReport.textContent = `FPS ${(perfFrames * 1000 / (stamp - perfLast)).toFixed(1)} · draw ${(perfDrawMs / perfFrames).toFixed(1)} ms · marks ${marks.length} · ink ${Math.round((decay.coverage || 0) * 100)}% · fade ${decay.rate}×`;
      perfLast = stamp; perfFrames = 0; perfDrawMs = 0;
    }
  }
  requestAnimationFrame(render);
}
function focusArea(area) {
  if (!area || wall || replay) return;
  setView(view, area.zoom, 0, 0, [area.x * W, area.y * W]); updateZoom();
}
function activate(data, serverTime, keepView = false) {
  data = { ...data, aura: describeAura(data.aura) };
  const wasHand = handMode;
  session = data; deadline = data.until === null ? Infinity : Date.now() + data.until - serverTime; delivery.reset(data.token, data.seq || 0); newStroke = true; closedAttempt = false;
  if (!keepView) hintShown = false;
  savingRetry = false; $('connection').textContent = connectionLabel();
  if (!keepView) { focusArea(data.area); hintAt = Date.now() + 8000; }
  $('timer-hud').hidden = true;
  $('next-aura').hidden = wall || replay; $('next-color').hidden = wall || replay;
  $('rest-panel').hidden = true; $('tool-draw').disabled = false; setHandMode(keepView ? wasHand : false);
  if (!people.has(data.token)) people.set(data.token, { ...data, steps: 0, last: null });
  $('intro').hidden = true; $('discover').hidden = true; $('message').textContent = '';
  $('aura').textContent = data.aura.name; $('aura').style.color = data.aura.brush === 'prism' ? '#f4efff' : data.aura.color;
  $('hint').textContent = 'РИСУЙ СВОЕЙ АУРОЙ · ЭТО ТВОЙ УГОЛОК СНА';
  $('navigation-help').textContent = drawingHelp();
}
function finish() {
  if (!session) return;
  retryAt = 0;
  drawing = false; closedAttempt = true; $('discover').hidden = true; $('timer-hud').hidden = true;
  $('hint').textContent = 'ТВОЙ СЛЕД ОСТАЛСЯ В ОБЩЕМ СНЕ';
  session = null; delivery.reset(null); showRest(); refreshCountdown();
}
function showRest() {
  $('intro').hidden = true; $('rest-panel').hidden = false; $('discover').hidden = true;
  $('tool-draw').disabled = true; setHandMode(true);
  setView(view, 1); updateZoom();
  $('hint').textContent = 'РАССМОТРИ ОБЩИЙ СОН';
  $('navigation-help').textContent = finePointer ? 'Тащи холст для просмотра · колесо — зум' : 'Двигай холст одним пальцем · два пальца — зум';
}
function refreshCountdown() {
  if (!closedAttempt || session) return;
  const wait = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
  $('countdown').hidden = !wait;
  $('countdown').textContent = wait ? `До новой ауры ${String(Math.floor(wait / 60)).padStart(2, '0')}:${String(wait % 60).padStart(2, '0')}` : '';
  $('start').disabled = wait > 0 || startBusy;
  $('rest-countdown').textContent = wait ? `До новой ауры ${String(Math.floor(wait / 60)).padStart(2, '0')}:${String(wait % 60).padStart(2, '0')} · приближай и рассматривай холст` : 'Можешь рассматривать общий сон или узнать новую ауру.';
  $('rest-start').disabled = wait > 0 || startBusy;
  $('rest-start').hidden = wait > 0;
}
setInterval(refreshCountdown, 250);
if (!replay) {
  const stream = new EventSource('/api/events');
  const incoming = []; let draining = false;
  function drain() {
    const began = performance.now();
    while (incoming.length && performance.now() - began < 4) accept(incoming.shift());
    if (incoming.length) setTimeout(drain, 0); else draining = false;
  }
  stream.onmessage = e => {
    const event = JSON.parse(e.data);
    // Small batches keep historical geometry from blocking the entry button.
    if (event.type === 'points') for (let i = 0; i < event.points.length; i += 8) incoming.push({ ...event, points: event.points.slice(i, i + 8) });
    else incoming.push(event);
    if (!draining) { draining = true; setTimeout(drain, 0); }
  };
  stream.addEventListener('ready', async e => {
    applyDecay(JSON.parse(e.data).decay);
    connected = true;
    await configReady; $('connection').textContent = connectionLabel();
  });
  stream.addEventListener('atmosphere', e => applyDecay(JSON.parse(e.data)));
  stream.onerror = () => { connected = false; $('connection').textContent = 'Обновляем связь с общим холстом…'; };
}
async function startAttempt() {
  if (startBusy) return;
  if (world === 'unknown') { $('message').textContent = 'Подожди подключения к общему сну.'; return; }
  if (Date.now() < retryAt) { refreshCountdown(); return; }
  startBusy = true; $('start').disabled = true; $('next-aura').disabled = true; $('next-color').disabled = true;
  try {
    const res = await fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const data = await res.json();
    if (!res.ok) {
      retryAt = data.retryAt ? Date.now() + data.retryAt - (Date.now() + timeOffset) : 0;
      throw new Error(data.error === 'busy' ? 'Сейчас рисуют другие. Попробуй через несколько секунд.' : 'Твоя следующая аура скоро появится.');
    }
    activate(data, data.serverTime);
  } catch (e) { $('message').textContent = e.message; }
  finally { startBusy = false; $('start').disabled = false; $('next-aura').disabled = false; $('next-color').disabled = false; refreshCountdown(); }
}
async function changeTool(kind) {
  if (startBusy || !session) return;
  startBusy = true; drawing = false; newStroke = true;
  $('next-aura').disabled = $('next-color').disabled = true;
  try {
    await delivery.drain();
    const response = await fetch('/api/change', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: session.token, kind }), signal: AbortSignal.timeout(10000) });
    const data = await response.json();
    if (!response.ok) throw new Error('change');
    activate(data, data.serverTime, true);
  } catch { $('hint').textContent = 'Не удалось сменить ауру. Попробуй ещё раз — текущая кисть остаётся с тобой.'; }
  finally { startBusy = false; $('next-aura').disabled = $('next-color').disabled = false; }
}
$('start').onclick = startAttempt;
$('rest-start').onclick = startAttempt;
$('next-aura').onclick = () => changeTool('brush');
$('next-color').onclick = () => changeTool('color');
function sample(e, first = false, force = false) {
  if (!session || startBusy || Date.now() >= deadline) return;
  const stamp = e.timeStamp || performance.now();
  if (!first && !force && stamp - lastSample < 25) return;
  lastSample = stamp;
  const [sx, sy] = screenPoint(e), [wx, wy] = worldPoint(view, sx, sy);
  const p = [Math.max(0, Math.min(1, wx / W)), Math.max(0, Math.min(1, wy / W)), newStroke ? 1 : 0, 1 / view.zoom];
  newStroke = false; lastDrawPoint = p; delivery.enqueue(p); const person = people.get(session.token); if (person) pointsFor(person, [p], Date.now() + timeOffset);
}
function endInputStroke(e) {
  if (!drawing) return;
  if (e?.type === 'pointerup') sample(e, false, true);
  if (lastDrawPoint && session && !startBusy) {
    const point = [...lastDrawPoint]; point[2] = 2; delivery.enqueue(point);
    const person = people.get(session.token); if (person) pointsFor(person, [point], Date.now() + timeOffset);
  }
  drawing = false; newStroke = true; lastDrawPoint = null;
}
function screenPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return [(e.clientX - rect.left) / rect.width * W, (e.clientY - rect.top) / rect.height * W];
}
function updateZoom() {
  endInputStroke();
  if (hintShown) $('discover').hidden = true;
  $('zoom-level').textContent = `${Number(view.zoom.toFixed(1))}×`;
  $('zoom-out').disabled = view.zoom <= 1; $('zoom-in').disabled = view.zoom >= MAX_ZOOM;
  newStroke = true;
}
function changeZoom(factor) { setView(view, view.zoom * factor); updateZoom(); }
function updateCursor() {
  canvas.style.cursor = mousePan || (pinch && touches.size >= 2) ? 'grabbing' : handMode || spaceHeld ? 'grab' : 'crosshair';
}
function setHandMode(value) {
  endInputStroke();
  handMode = value; drawing = false; newStroke = true;
  $('tool-draw').setAttribute('aria-pressed', String(!value)); $('tool-pan').setAttribute('aria-pressed', String(value)); updateCursor();
}
$('tool-draw').onclick = () => setHandMode(false);
$('tool-pan').onclick = () => setHandMode(true);
const finePointer = window.matchMedia('(pointer: fine)').matches;
function drawingHelp() {
  return finePointer
    ? 'Левая кнопка — рисовать.\nПробел + перетаскивание — двигать холст.\nКолёсико — приблизить или отдалить.\n«Сменить кисть» — другая случайная кисть.\n«Сменить цвет» — случайный цвет.'
    : 'Один палец — рисовать.\nДва пальца — масштаб и перемещение.\n«Рука» — двигать одним пальцем.\n«Сменить кисть» и «Сменить цвет» — случайный результат.';
}
$('navigation-help').textContent = drawingHelp();
window.addEventListener('keydown', e => {
  if (e.code !== 'Space' || wall || replay || !$('intro').hidden || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  e.preventDefault(); spaceHeld = true; updateCursor();
});
window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceHeld = false; updateCursor(); } });
window.addEventListener('blur', () => { endInputStroke(); spaceHeld = false; mousePan = null; pinch = null; touches.clear(); drawing = false; newStroke = true; updateCursor(); });
$('zoom-in').onclick = () => changeZoom(1.5);
$('zoom-out').onclick = () => changeZoom(1 / 1.5);
$('zoom-reset').onclick = () => { setView(view, 1); updateZoom(); };
canvas.addEventListener('wheel', e => {
  if (wall || replay) return;
  e.preventDefault();
  const [x, y] = screenPoint(e), units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? W : 1;
  const delta = Math.max(-300, Math.min(300, e.deltaY * units));
  setView(view, view.zoom * Math.exp(-delta * (e.ctrlKey || e.metaKey ? .008 : .002)), x, y); updateZoom();
}, { passive: false });
canvas.addEventListener('auxclick', e => { if (e.button === 1 && !wall && !replay) e.preventDefault(); });
// Browser text selection, link dragging and the click after a stroke are not tools.
let gestureOrigin = null, gestureMoved = false, blockGestureClickUntil = 0;
document.addEventListener('pointerdown', e => {
  if (e.target === canvas && !wall && !replay && (e.pointerType !== 'mouse' || e.button === 0 || e.button === 1)) {
    gestureOrigin = [e.clientX, e.clientY]; gestureMoved = false;
    window.getSelection()?.removeAllRanges();
  } else if (!touches.size && !mousePan) blockGestureClickUntil = 0;
}, true);
document.addEventListener('pointermove', e => {
  if (gestureOrigin && Math.hypot(e.clientX - gestureOrigin[0], e.clientY - gestureOrigin[1]) > 5) gestureMoved = true;
}, true);
const endBrowserGesture = () => {
  if (gestureMoved) blockGestureClickUntil = performance.now() + 500;
  gestureOrigin = null; gestureMoved = false;
};
document.addEventListener('pointerup', endBrowserGesture, true);
document.addEventListener('pointercancel', endBrowserGesture, true);
document.addEventListener('click', e => {
  if (e.detail && performance.now() < blockGestureClickUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
document.addEventListener('dragstart', e => { if (e.target.closest?.('main')) e.preventDefault(); });
canvas.addEventListener('selectstart', e => e.preventDefault());
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.onpointerdown = e => {
  if (wall || replay) return;
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
  e.preventDefault();
  // Touch always participates in the two-finger gesture, including Hand mode.
  if (e.pointerType !== 'mouse') {
    touches.set(e.pointerId, screenPoint(e)); canvas.setPointerCapture(e.pointerId);
    if (touches.size >= 2) {
      endInputStroke();
      mousePan = null; drawing = false; newStroke = true;
      const [a, b] = [...touches.values()], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      pinch = { zoom: view.zoom, distance: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), anchor: worldPoint(view, ...mid) }; updateCursor(); return;
    }
  }
  if ((e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && (handMode || spaceHeld)))) || (e.pointerType !== 'mouse' && handMode)) {
    e.preventDefault(); drawing = false; newStroke = true;
    const [x, y] = screenPoint(e);
    mousePan = { pointerId: e.pointerId, anchor: worldPoint(view, x, y) };
    canvas.setPointerCapture(e.pointerId); updateCursor(); return;
  }
  if (wall || replay || (e.pointerType === 'mouse' && e.button !== 0)) return;
  touches.set(e.pointerId, screenPoint(e)); canvas.setPointerCapture(e.pointerId);
  if (touches.size >= 2) {
    endInputStroke();
    drawing = false; newStroke = true;
    const [a, b] = [...touches.values()], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    pinch = { zoom: view.zoom, distance: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), anchor: worldPoint(view, ...mid) };
  } else if (session && Date.now() < deadline) { drawing = true; newStroke = true; sample(e, true); }
};
canvas.onpointermove = e => {
  if (touches.has(e.pointerId) || mousePan?.pointerId === e.pointerId) e.preventDefault();
  if (touches.has(e.pointerId)) touches.set(e.pointerId, screenPoint(e));
  if (mousePan?.pointerId === e.pointerId) {
    const [x, y] = screenPoint(e); setView(view, view.zoom, x, y, mousePan.anchor); return;
  }
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, screenPoint(e));
  if (pinch && touches.size >= 2) {
    const [a, b] = [...touches.values()], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    setView(view, pinch.zoom * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.distance, ...mid, pinch.anchor); updateZoom();
  } else if (drawing) {
    const samples = e.getCoalescedEvents?.();
    for (const point of samples?.length ? samples : [e]) sample(point);
  }
};
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
  endInputStroke(e);
  if (mousePan?.pointerId === e.pointerId) mousePan = null;
  touches.delete(e.pointerId); drawing = false; newStroke = true;
  if (!touches.size) pinch = null;
  updateCursor();
};
setHandMode(false);
updateZoom();
setInterval(() => { if (session) void delivery.flush(); }, 90);

// Each recording part is a complete playable video, not an arbitrary codec chunk.
let recorder = null, recording = false, directory = null, part = 0, segmentTimer, recordStart = 0;
const activeRecorders = new Set();
const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4'].find(type => window.MediaRecorder?.isTypeSupported(type));
function recordPart(stream) {
  const chunks = [], current = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
  recorder = current; activeRecorders.add(current); const number = ++part;
  current.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  current.onerror = () => { recording = false; clearTimeout(segmentTimer); $('record-status').textContent = 'Ошибка записи. Проверь сохранённые части.'; $('record').textContent = recordLabel(); stream.getTracks().forEach(t => t.stop()); };
  current.onstop = async () => {
    const file = `${world === 'sandbox' ? 'TEST-dreams' : 'EVENT-dreams'}-${new Date(recordStart).toISOString().replaceAll(':', '-')}-${String(number).padStart(3, '0')}.${mime.includes('mp4') ? 'mp4' : 'webm'}`;
    const blob = new Blob(chunks, { type: mime });
    try {
      if (directory) { const handle = await directory.getFileHandle(file, { create: true }), writer = await handle.createWritable(); await writer.write(blob); await writer.close(); }
      else { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = file; link.textContent = `Скачать часть ${number}`; $('downloads').append(link); }
      $('record-status').textContent = `${recording ? 'Идёт запись · ' : ''}сохранена часть ${number}${directory ? ' · в выбранную папку' : ' · скачай по ссылкам ниже'}`;
    } catch { recording = false; $('record-status').textContent = 'Не удалось сохранить видео. Сохрани резервную копию.'; const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = file; link.textContent = 'Скачать резервную копию'; $('downloads').append(link); }
    activeRecorders.delete(current);
    if (!recording && !activeRecorders.size) { stream.getTracks().forEach(t => t.stop()); $('record').textContent = recordLabel(); }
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

let replayRun = 0, replayEvents = [], replayIndex = 0, replayStart = 0, replayEnd = 0;
let replayPaused = false, replaySeeking = false, replayLast = 0, seekTimer;
const eveningTime = time => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(time);
function updateReplay() {
  if (!replayEvents.length) return;
  const time = replayClock ?? replayStart;
  $('replay-time').textContent = eveningTime(time);
  $('replay-seek').value = Math.round((time - replayStart) / Math.max(1, replayEnd - replayStart) * 1000);
  $('replay-seek').setAttribute('aria-valuetext', eveningTime(time));
  $('replay-pause').textContent = replayPaused ? 'Продолжить' : 'Пауза';
  $('replay-status').textContent = replaySeeking ? 'Собираем этот момент…' : time >= replayEnd ? 'Ты посмотрел весь сон к этому моменту. Историю можно обновить.' : 'Выбери момент на шкале — например, когда ты рисовал.';
}
async function seekHistory(time) {
  const run = ++replayRun; replaySeeking = true;
  replayClock = time; updateReplay();
  const state = historyAt(replayEvents, time);
  people.clear(); marks.length = 0; agingAt = -Infinity; agingView = '';
  applyDecay(state.decay, true);
  for (let i = 0; i < state.events.length; i++) {
    if (run !== replayRun) return;
    accept(state.events[i]);
    if (i % 500 === 499) await new Promise(requestAnimationFrame);
  }
  if (run !== replayRun) return;
  replayIndex = state.next; replaySeeking = false; replayLast = performance.now(); updateReplay();
}
let replayRetry;
async function playHistory(refresh = false) {
  clearTimeout(replayRetry);
  clearTimeout(seekTimer);
  $('play').disabled = true; $('replay-refresh').disabled = true;
  try {
    if (refresh || !replayEvents.some(event => event.type === 'points')) {
      $('replay-status').textContent = 'Загружаем память вечера…';
      const res = await fetch('/api/history'); if (!res.ok) throw new Error('history');
      const data = await res.json(); replayEvents = data.events;
      if (!replayEvents.some(event => event.type === 'points')) {
        $('replay-status').textContent = data.serverTime < data.startAt ? 'Начало 27 декабря в 16:00 по Бангкоку.' : 'Сон только начинается — первые рисунки скоро появятся.';
        replayRetry = setTimeout(() => playHistory(true), Math.max(10000, data.startAt - data.serverTime || 0));
        return;
      }
      replayStart = data.startAt || replayEvents[0].time; replayEnd = replayEvents.at(-1).time + 4000;
      $('replay-start').textContent = eveningTime(replayStart); $('replay-end').textContent = eveningTime(replayEnd);
      $('replay-seek').disabled = false; $('replay-pause').disabled = false;
    }
    const firstInk = replayEvents.find(e => e.type === 'points').time;
    replayPaused = false; await seekHistory(Math.max(replayStart, firstInk - 3000));
  } catch { $('replay-status').textContent = 'Не получилось загрузить историю. Нажми «Обновить историю» ещё раз.'; }
  finally { $('play').disabled = false; $('replay-refresh').disabled = false; }
}
function replayTick(stamp) {
  if (replay && replayEvents.length && !replayPaused && !replaySeeking && replayClock !== null) {
    const delta = replayLast ? Math.min(250, stamp - replayLast) : 0;
    replayClock = Math.min(replayEnd, replayClock + delta * Number($('speed').value));
    let count = 0;
    while (replayIndex < replayEvents.length && replayEvents[replayIndex].time <= replayClock && count++ < 500) accept(replayEvents[replayIndex++]);
    // Do not skip geometry during dense bursts: slow playback until it catches up.
    if (replayIndex < replayEvents.length && replayEvents[replayIndex].time <= replayClock) replayClock = replayEvents[replayIndex].time;
    if (replayClock >= replayEnd) replayPaused = true;
    updateReplay();
  }
  replayLast = stamp; requestAnimationFrame(replayTick);
}
$('replay-pause').onclick = () => { replayPaused = !replayPaused; replayLast = performance.now(); updateReplay(); };
$('replay-seek').oninput = () => {
  replayPaused = true; replaySeeking = true; ++replayRun; clearTimeout(seekTimer);
  $('replay-pause').textContent = 'Продолжить';
  const target = replayStart + Number($('replay-seek').value) / 1000 * (replayEnd - replayStart);
  $('replay-time').textContent = eveningTime(target);
  seekTimer = setTimeout(() => seekHistory(target), 100);
};
$('play').onclick = () => playHistory(); $('replay-refresh').onclick = () => playHistory(true);
if (replay) { $('connection').textContent = 'Память вечера'; playHistory(); requestAnimationFrame(replayTick); }
render();
