type Point = { x: number; y: number };
export const markerSize = 44;
const radius = markerSize / 2;

// Keep the anchor fixed. Move only the touch target to avoid covering a nearby marker.
export function markerPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  occupied: Point[],
) {
  const marginX = Math.min(radius, width / 2);
  const marginY = Math.min(radius, height / 2);
  let best = { x, y },
    score = Infinity;
  for (let r = 0; r <= 160; r += 8) {
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8,
        X = Math.max(marginX, Math.min(width - marginX, x + r * Math.cos(a))),
        Y = Math.max(marginY, Math.min(height - marginY, y + r * Math.sin(a)));
      const value =
        Math.hypot(X - x, Y - y) +
        occupied.reduce(
          (v, o) =>
            v + 50 * Math.max(0, markerSize - Math.hypot(X - o.x, Y - o.y)),
          0,
        );
      if (value < score) {
        score = value;
        best = { x: X, y: Y };
      }
    }
    if (score <= r + 0.01) break;
  }
  return best;
}
