// Seeded geometry shared by live drawing and replay.
export function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const smooth = value => { const x = Math.max(0, Math.min(1, value)); return x * x * (3 - 2 * x); };
export function taper(stroke, at) {
  const ramp = Math.min(75 * (stroke.scale || 1), Math.max(12 * (stroke.scale || 1), stroke.length * .38));
  return .06 + .94 * smooth(at / ramp) * smooth((stroke.length - at) / ramp);
}
export function beginStroke(seed, scale = 1) {
  const random = rng(seed);
  return { length: 0, next: 8 * scale, scale, phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2, seed, steps: 0 };
}
export function brushStep(stroke, aura, x, y, previous, at, time) {
  const scale = stroke.scale || 1;
  return unscaledStep(stroke, aura, x / scale, y / scale, previous.map(v => v / scale), at / scale, time).map(m => {
    const result = { ...m, at, scale };
    for (const key of ['x', 'y', 'px', 'py', 'anchorX', 'anchorY', 'width', 'size', 'drift', 'rx', 'ry']) if (typeof result[key] === 'number') result[key] *= scale;
    return result;
  });
}
function unscaledStep(stroke, aura, x, y, previous, at, time) {
  const random = rng(stroke.seed + ++stroke.steps * 7919);
  const angle = Math.atan2(y - previous[1], x - previous[0]);
  const wave = .5 + .5 * Math.sin(at / 63 + stroke.phase) * Math.sin(at / 117 + stroke.phase2);
  const base = { stroke, at, anchorX: x, anchorY: y, color: aura.color, born: time, frost: aura.brush === 'frost' };
  const result = [{ ...base, type: 'line', x, y, px: previous[0], py: previous[1], width: .65 + wave * .4, opacity: .22 + wave * .18 }];
  const add = m => result.push({ ...base, spread: true, ...m });
  if (['cloud', 'liquid', 'fire', 'lightning', 'neon'].includes(aura.brush)) {
    // Sparse cached motifs, with deterministic variation for live and replay.
    result[0].opacity = aura.brush === 'cloud' ? .07 : .25;
    if (aura.brush === 'liquid') result[0].width = 4 + wave * 4;
    const chance = { cloud: .48, liquid: .38, fire: .55, lightning: .5, neon: .3 }[aura.brush];
    if (random() < chance) {
      const offset = (random() - .5) * (aura.brush === 'cloud' ? 25 : 12);
      add({ type: aura.brush, x: x - Math.sin(angle) * offset, y: y + Math.cos(angle) * offset,
        size: { cloud: 24, liquid: 10, fire: 23, lightning: 27, neon: 23 }[aura.brush] * (.55 + random() * .9),
        angle: aura.brush === 'fire' ? (random() - .5) * .5 : angle,
        phase: random() * Math.PI * 2, variant: Math.floor(random() * 6), opacity: aura.brush === 'cloud' ? .34 : .65,
        grow: 250 + random() * 400 });
    }
  } else if (aura.brush === 'dust') {
    const count = random() < .22 + wave * .9 ? (random() < .16 ? 2 : 1) : 0;
    for (let i = 0; i < count; i++) {
      const spread = (random() - .5) * (12 + wave * 46), along = (random() - .5) * 8;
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
