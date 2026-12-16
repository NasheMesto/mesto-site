// Seeded geometry shared by live drawing and replay.
export function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const smooth = value => { const x = Math.max(0, Math.min(1, value)); return x * x * (3 - 2 * x); };
export function colorHue(color) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const high = Math.max(r, g, b), delta = high - Math.min(r, g, b);
  return !delta ? 0 : high === r ? ((g - b) / delta + 6) % 6 * 60 : high === g ? ((b - r) / delta + 2) * 60 : ((r - g) / delta + 4) * 60;
}
export function prismHues(color) { const hue = colorHue(color); return [(hue + 60) % 360, (hue + 150) % 360]; }
export function describeAura(aura) {
  if (aura.brush !== 'prism') return aura;
  const name = hue => hue < 15 || hue >= 345 ? 'красный' : hue < 45 ? 'оранжевый' : hue < 65 ? 'жёлтый' : hue < 90 ? 'лаймовый' : hue < 150 ? 'зелёный' : hue < 190 ? 'бирюзовый' : hue < 215 ? 'голубой' : hue < 265 ? 'синий' : hue < 295 ? 'фиолетовый' : 'розовый';
  return { ...aura, name: `Призма · ${prismHues(aura.color).map(name).join(' + ')}` };
}
export function taper(stroke, at) {
  const ramp = Math.min(75 * (stroke.scale || 1), Math.max(12 * (stroke.scale || 1), stroke.length * .38));
  return .06 + .94 * smooth(at / ramp) * smooth((stroke.length - at) / ramp);
}
export function beginStroke(seed, scale = 1) {
  const random = rng(seed);
  return { length: 0, next: 8 * scale, scale, phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2, sideBias: random() < .5 ? -1 : 1, seed, steps: 0 };
}
export function brushStep(stroke, aura, x, y, previous, at, time) {
  const scale = stroke.scale || 1;
  return unscaledStep(stroke, aura, x / scale, y / scale, previous.map(v => v / scale), at / scale, time).map(m => {
    const result = { ...m, at, scale };
    for (const key of ['x', 'y', 'px', 'py', 'anchorX', 'anchorY', 'width', 'size', 'drift', 'rx', 'ry']) if (typeof result[key] === 'number') result[key] *= scale;
    if (m.points) result.points = m.points.map(p => p.map(v => v * scale));
    return result;
  });
}
function unscaledStep(stroke, aura, x, y, previous, at, time) {
  const random = rng(stroke.seed + ++stroke.steps * 7919);
  const angle = Math.atan2(y - previous[1], x - previous[0]);
  const wave = .5 + .5 * Math.sin(at / 63 + stroke.phase) * Math.sin(at / 117 + stroke.phase2);
  const base = { stroke, at, anchorX: x, anchorY: y, color: aura.color, born: time, frost: aura.brush === 'frost' };
  const stem = ['lightning', 'neon'].includes(aura.brush);
  const result = [{ ...base, type: 'line', x, y, px: previous[0], py: previous[1], width: stem ? .9 : .55, opacity: stem ? .27 : aura.brush === 'frost' ? .045 : .018 }];
  if (aura.brush === 'neon') Object.assign(result[0], { neon: true, hue: colorHue(aura.color) + at / 3, width: .65 + wave ** 1.4 * 3.8, opacity: .58 });
  const add = m => result.push({ ...base, spread: true, ...m });
  if (aura.brush === 'lightning' && random() < .27 + wave * .25) {
    const side = random() < .5 ? -1 : 1, heading = angle + side * (.5 + random() * 1.3);
    const length = 17 + random() ** 1.4 * 65, steps = 4 + Math.floor(random() * 5);
    let px = x, py = y;
    for (let i = 1; i <= steps; i++) {
      const along = length * i / steps, jitter = i === steps ? 0 : (random() - .5) * length * .32;
      const ex = x + Math.cos(heading) * along - Math.sin(heading) * jitter, ey = y + Math.sin(heading) * along + Math.cos(heading) * jitter;
      add({ type: 'line', electric: true, px, py, x: ex, y: ey, width: .65 + random() * .45, opacity: .5 + random() * .25, grow: 200, born: time + i * 45 });
      if (i > 1 && i < steps && random() < .35) {
        const a = heading + (random() < .5 ? -1 : 1) * (.6 + random());
        const bx = ex + Math.cos(a) * length * .25, by = ey + Math.sin(a) * length * .25;
        add({ type: 'line', electric: true, px: ex, py: ey, x: bx, y: by, width: .4, opacity: .35, grow: 300, born: time + i * 45 + 80 });
      }
      px = ex; py = ey;
    }
  } else if (aura.brush === 'neon' && random() < .07 + (.5 + .5 * Math.sin(at / 67 + stroke.phase)) ** 3 * .45) {
    const rhythm = (.5 + .5 * Math.sin(at / 67 + stroke.phase)) ** 2;
    const side = random() < .82 ? stroke.sideBias : -stroke.sideBias, heading = angle + side * (.4 + random() * 1.4);
    const length = 9 + random() ** 2 * (24 + rhythm * 80), radius = length * (.17 + random() * .36);
    const points = [[x, y]], stem = length * (.25 + random() * .45);
    for (let i = 1; i <= 5; i++) {
      const t = i / 5;
      const v = side * radius * .3 * Math.sin(t * Math.PI / 2);
      points.push([x + Math.cos(heading) * stem * t - Math.sin(heading) * v, y + Math.sin(heading) * stem * t + Math.cos(heading) * v]);
    }
    const sx = points.at(-1)[0], sy = points.at(-1)[1];
    for (let i = 1; i <= 18; i++) {
      const t = i / 18, a = t * Math.PI * (1.6 + wave * .9), r = radius * (1 - .65 * t);
      const u = r * Math.sin(a), v = side * (radius - r * Math.cos(a));
      points.push([sx + Math.cos(heading) * u - Math.sin(heading) * v, sy + Math.sin(heading) * u + Math.cos(heading) * v]);
    }
    const hue = colorHue(aura.color);
    add({ type: 'curl', x, y, points, hue: hue + (random() - .5) * 70, width: .55 + random() * .8, opacity: .65, grow: 500 + random() * 1200 });
  } else if (['cloud', 'liquid', 'fire'].includes(aura.brush)) {
    // Sparse cached motifs, with deterministic variation for live and replay.
    result[0].opacity = 0;
    const chance = { cloud: .26, liquid: .32, fire: .38 }[aura.brush];
    if (random() < chance) {
      const offset = (random() - .5) * (aura.brush === 'cloud' ? 25 : 12);
      add({ type: aura.brush, x: x - Math.sin(angle) * offset, y: y + Math.cos(angle) * offset,
        size: { cloud: 24, liquid: 10, fire: 23, lightning: 27, neon: 23 }[aura.brush] * (.55 + random() * .9),
        angle: aura.brush === 'fire' ? (random() - .5) * .5 : angle,
        phase: random() * Math.PI * 2, variant: Math.floor(random() * 12), opacity: aura.brush === 'cloud' ? .19 : aura.brush === 'fire' ? .5 : .55,
        grow: 250 + random() * 400 });
    }
  } else if (aura.brush === 'dust') {
    const cluster = (.5 + .5 * Math.sin(at / 38 + stroke.phase2)) ** 8;
    const count = random() < .2 + wave * .55 + cluster * .5 ? (cluster > .45 ? 2 + Math.floor(random() * 4) : 1) : 0;
    for (let i = 0; i < count; i++) {
      const spread = (random() - .5) * (12 + wave * 46 + cluster * 30), along = (random() - .5) * (8 + cluster * 20);
      add({ type: 'star', x: x + Math.cos(angle + Math.PI / 2) * spread + Math.cos(angle) * along, y: y + Math.sin(angle + Math.PI / 2) * spread + Math.sin(angle) * along, size: .6 + random() ** 3 * 3.8, phase: random() * 6, drift: (random() - .5) * 6, opacity: .3 + random() * .6 });
    }
  } else if (aura.brush === 'prism' && random() < .25 + wave * .38) {
    const spread = (random() - .5) * 28;
    add({ type: 'prism', x: x + Math.cos(angle + Math.PI / 2) * spread, y: y + Math.sin(angle + Math.PI / 2) * spread, size: 9 + random() ** 2 * 30, angle: angle + (random() - .5) * 1.5, phase: random() * 6, opacity: .45 + random() * .45, grow: 650 });
  } else if (aura.brush === 'frost' && random() < .55 + wave * .4) {
    const symmetric = random() < .35, firstSide = random() < .5 ? -1 : 1;
    const sharedLength = 10 + random() ** 1.4 * (18 + wave * 34), sharedAngle = .65 + random() * .55;
    for (const side of symmetric ? [-1, 1] : [firstSide]) {
      const length = symmetric ? sharedLength : sharedLength * (.55 + random() * .8);
      const branch = angle + side * (symmetric ? sharedAngle : .55 + random() * .85);
      const ex = x + Math.cos(branch) * length, ey = y + Math.sin(branch) * length, opacity = .4 + random() * .25;
      add({ type: 'line', x: ex, y: ey, px: x, py: y, width: .65 + random() * .3, grow: 700 + random() * 1300, opacity });
      const forks = 3 + Math.floor(random() * 3);
      for (let j = 1; j <= forks; j++) {
        const f = j / (forks + 1), sx = x + (ex - x) * f, sy = y + (ey - y) * f;
        for (const fork of symmetric || random() < .25 ? [-1, 1] : [random() < .5 ? -1 : 1]) {
          const a = branch + fork * .65, l = length * (1 - f) * (.3 + random() * .2);
          add({ type: 'line', px: sx, py: sy, x: sx + Math.cos(a) * l, y: sy + Math.sin(a) * l, born: time + 120 + f * 200, width: .4 + random() * .15, opacity: opacity * .7, grow: 1200 + random() * 900 });
        }
      }
    }
  } else if (aura.brush === 'bloom' && random() < .12 + wave * .13) {
    add({ type: 'flower', x: x + (random() - .5) * 30, y: y + (random() - .5) * 30, size: 7 + random() * 12, phase: random() * 6, opacity: .8 });
  }
  return result;
}
