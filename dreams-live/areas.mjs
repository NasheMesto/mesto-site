import { randomInt } from 'node:crypto';
export const AREA_ZOOM = 6;
// Score recent ink and reserve starting views, not permanent private plots.
export function chooseArea(events, reservations = [], now = Date.now(), pick = randomInt) {
  const scores = Array(AREA_ZOOM * AREA_ZOOM).fill(0);
  for (const event of events) {
    if (event.type !== 'points' || event.time < now - 600000) continue;
    let last = null;
    for (const point of event.points) {
      const [x, y, down] = point;
      if (down) last = null;
      const steps = last ? Math.max(1, Math.ceil(Math.hypot(x - last[0], y - last[1]) * AREA_ZOOM * 3)) : 1;
      for (let i = 1; i <= steps; i++) {
        const px = last ? last[0] + (x - last[0]) * i / steps : x, py = last ? last[1] + (y - last[1]) * i / steps : y;
        const col = Math.min(AREA_ZOOM - 1, Math.floor(px * AREA_ZOOM)), row = Math.min(AREA_ZOOM - 1, Math.floor(py * AREA_ZOOM));
        scores[row * AREA_ZOOM + col] += 1;
      }
      last = point;
    }
  }
  for (const area of reservations) if (area) scores[area.row * AREA_ZOOM + area.column] += 1000000;
  const minimum = Math.min(...scores), candidates = scores.flatMap((score, i) => score === minimum ? [i] : []), index = candidates[pick(candidates.length)];
  const column = index % AREA_ZOOM, row = Math.floor(index / AREA_ZOOM);
  return { column, row, x: column / AREA_ZOOM, y: row / AREA_ZOOM, zoom: AREA_ZOOM };
}
