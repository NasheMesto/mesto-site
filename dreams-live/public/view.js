export const SIZE = 1080;
export const MAX_ZOOM = 24;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export function createView() { return { zoom: 1, x: 0, y: 0 }; }
export function worldPoint(view, x, y) { return [view.x + x / view.zoom, view.y + y / view.zoom]; }
export function setView(view, zoom, screenX = SIZE / 2, screenY = SIZE / 2, anchor = worldPoint(view, screenX, screenY)) {
  view.zoom = clamp(zoom, 1, MAX_ZOOM);
  const max = SIZE - SIZE / view.zoom;
  view.x = clamp(anchor[0] - screenX / view.zoom, 0, max);
  view.y = clamp(anchor[1] - screenY / view.zoom, 0, max);
}
