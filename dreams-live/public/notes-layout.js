const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const fraction = value => value - Math.floor(value);
const papers = ['#efd36b', '#e99dae', '#89c5d6', '#b6cd82', '#edb086', '#b8abcf', '#e9dfb8'];
function sequence(index, base) {
  let value = 0, step = 1 / base;
  while (index > 0) { value += (index % base) * step; index = Math.floor(index / base); step /= base; }
  return value;
}
// Placement depends only on this note and the board, never on its neighbours.
// Appending a note therefore covers earlier sheets without moving them.
export function notePlacement(note, width, height) {
  const seed = Number(note.style) >>> 0;
  const size = Math.round(clamp(width * .17, 115, 195) * (.88 + (seed % 101) / 100 * .24));
  const margin = 9;
  const u = fraction(sequence(note.id + 7, 2) + ((seed >>> 8) % 1000) / 1000 * .09);
  const v = fraction(sequence(note.id + 7, 3) + ((seed >>> 16) % 1000) / 1000 * .09);
  return { x: margin + u * Math.max(0, width - size - margin * 2), y: margin + v * Math.max(0, height - size - margin * 2),
    size, angle: (seed % 310 - 155) / 10, tapeAngle: (seed % 170 - 85) / 10, paper: papers[seed % papers.length], z: note.id };
}
