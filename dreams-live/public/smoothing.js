// Midpoint quadratic interpolation: a few arithmetic operations, no image filters.
export function createStrokeSmoother() {
  let raw = null, end = null;
  function curve(control, target, scale) {
    const from = end, length = Math.hypot(control[0] - from[0], control[1] - from[1]) + Math.hypot(target[0] - control[0], target[1] - control[1]);
    const count = Math.max(2, Math.min(12, Math.ceil(length / (12 * scale))));
    const points = [];
    for (let i = 1; i <= count; i++) {
      const t = i / count, u = 1 - t;
      points.push([u * u * from[0] + 2 * u * t * control[0] + t * t * target[0], u * u * from[1] + 2 * u * t * control[1] + t * t * target[1]]);
    }
    end = target; return points;
  }
  return {
    start(x, y) { raw = end = [x, y]; },
    push(x, y, scale = 1) {
      if (!raw) { this.start(x, y); return []; }
      const target = [(raw[0] + x) / 2, (raw[1] + y) / 2];
      const points = curve(raw, target, scale); raw = [x, y]; return points;
    },
    finish(scale = 1) {
      if (!raw) return [];
      const points = curve(raw, raw, scale); raw = end = null; return points;
    },
  };
}
