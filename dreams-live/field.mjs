export const INK_LIFETIME = 600000;
const SIZE = 64, WORLD = 1080, CELL = WORLD / SIZE;
const widths = { dust: 10, frost: 18, bloom: 13, prism: 17, cloud: 25, liquid: 13, fire: 16, lightning: 15, neon: 16 };
// Small world-space grid. No canvas pixels are read; camera zoom has no effect.
export class InkField {
  constructor({ time = Date.now(), clock = time, rate = 1 } = {}) {
    this.time = time; this.clock = clock; this.rate = rate; this.coverage = 0;
    this.cells = new Float64Array(SIZE * SIZE); this.tips = new Map(); this.checked = -Infinity;
  }
  advance(time) {
    if (time > this.time) { this.clock += (time - this.time) * this.rate; this.time = time; }
    if (time - this.checked >= 1000) {
      this.checked = time; let occupied = 0;
      for (const expiry of this.cells) if (expiry > this.clock) occupied++;
      this.coverage = occupied / this.cells.length;
      // Enter above 70% ink; keep clearing until at least 35% is free.
      // Ten minutes of ink age pass in twenty seconds during clearing.
      this.rate = (this.coverage > .7 || (this.rate >= 30 && this.coverage > .65)) ? 30 : 1;
    }
    return this.snapshot();
  }
  snapshot() { return { time: this.time, clock: this.clock, rate: this.rate, coverage: this.coverage }; }
  paint(session, points, brush, stamp = this.clock) {
    let previous = this.tips.get(session);
    const disk = (x, y, radius) => {
      const reach = radius + CELL * .7;
      const left = Math.max(0, Math.floor((x - reach) / CELL)), right = Math.min(SIZE - 1, Math.floor((x + reach) / CELL));
      const top = Math.max(0, Math.floor((y - reach) / CELL)), bottom = Math.min(SIZE - 1, Math.floor((y + reach) / CELL));
      for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
        if (((col + .5) * CELL - x) ** 2 + ((row + .5) * CELL - y) ** 2 > reach * reach) continue;
        const index = row * SIZE + col; this.cells[index] = Math.max(this.cells[index], stamp + INK_LIFETIME);
      }
    };
    for (const [nx, ny, down, scale = 1] of points) {
      const x = nx * WORLD, y = ny * WORLD, radius = (widths[brush] || 12) * scale;
      if (!previous || down === 1 || previous.scale !== scale) previous = { x, y, scale };
      const steps = Math.max(1, Math.ceil(Math.hypot(x - previous.x, y - previous.y) / (CELL / 2)));
      for (let i = 0; i <= steps; i++) disk(previous.x + (x - previous.x) * i / steps, previous.y + (y - previous.y) * i / steps, radius);
      previous = down === 2 ? null : { x, y, scale };
    }
    if (previous) this.tips.set(session, previous); else this.tips.delete(session);
  }
}
