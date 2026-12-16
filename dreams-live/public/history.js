// Rebuild only ink still visible at the chosen moment; the full journal stays intact.
export function historyAt(events, time, lifetime = 600000) {
  let low = 0, high = events.length;
  while (low < high) { const middle = (low + high) >>> 1; if (events[middle].time <= time) low = middle + 1; else high = middle; }
  const next = low;
  let timed = null;
  for (let i = next - 1; i >= 0; i--) if (Number.isFinite(events[i].decayTime)) { timed = events[i]; break; }
  const rate = timed?.decayRate || 1;
  const clock = timed ? timed.decayTime + Math.max(0, time - timed.time) * rate : time;
  const joins = new Map(), points = [], needed = new Set();
  for (let i = 0; i < next; i++) {
    const event = events[i];
    if (event.type === 'join') joins.set(event.session, event);
    if (event.type === 'points' && clock - (event.decayTime ?? event.time) < lifetime) { points.push(event); needed.add(event.session); }
  }
  return { next, events: [...needed].map(session => joins.get(session)).filter(Boolean).concat(points), decay: { time, clock, rate, coverage: 0 } };
}
