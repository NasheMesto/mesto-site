const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
// Adjacent blur layers overlap continuously; weights always add up to one.
export function fadingWeights(fade) {
  const position = smooth((1 - fade - .2) / .65) * 2;
  return [clamp(1 - position), clamp(1 - Math.abs(position - 1)), clamp(position - 1)];
}
export function retirementOpacity(mark, now) {
  return mark.retireAt === undefined ? 1 : 1 - smooth((now - mark.retireAt) / 3000);
}
export function retireOverflow(marks, now, limit = 85000) {
  const excess = Math.max(0, marks.length - limit);
  for (let i = 0; i < excess; i++) if (marks[i].retireAt === undefined) marks[i].retireAt = now;
}
