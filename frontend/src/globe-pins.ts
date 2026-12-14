// Pure pin geometry for the globe (no DOM), so it can be unit-tested in Node.

/** A pin as drawn on screen, in CSS pixels relative to the canvas. */
export interface DrawnPin {
  /** Index of the point in the list handed to `Globe.set`. */
  index: number;
  x: number;
  y: number;
  r: number;
  label: string;
}

/** Move a pin just clear of the pins already drawn, so close cities do not hide each other. */
export function nudge(xy: [number, number], pins: ReadonlyArray<{ x: number; y: number; r: number }>, r: number): [number, number] {
  let [x, y] = xy;
  for (let pass = 0; pass < 3; pass++) {
    for (const q of pins) {
      const dx = x - q.x;
      const dy = y - q.y;
      const d = Math.hypot(dx, dy);
      const min = r + q.r + 1;
      if (d >= min) continue;
      const ux = d > 0.01 ? dx / d : 1;
      const uy = d > 0.01 ? dy / d : 0;
      x = q.x + ux * min;
      y = q.y + uy * min;
    }
  }
  return [x, y];
}

/** How far from a drawn pin's centre a click still picks it, in CSS pixels (a fingertip's slack). */
export const PICK_RADIUS = 16;

/**
 * The pin under a click: the nearest drawn pin within `PICK_RADIUS` of where it is drawn (after
 * `nudge`), not of the city's true position, which may sit under a neighbour's pin. -1 for none.
 */
export function pickPin(pins: readonly DrawnPin[], x: number, y: number): number {
  let best = -1;
  let bestD = PICK_RADIUS;
  for (const p of pins) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p.index;
    }
  }
  return best;
}

/** The next (`dir` 1) or previous (-1) city for the keyboard, wrapping; from nothing, the first or last. */
export function stepPin(current: number | undefined, count: number, dir: 1 | -1): number {
  if (count < 1) return -1;
  if (current === undefined || current < 0 || current >= count) return dir === 1 ? 0 : count - 1;
  return (current + dir + count) % count;
}
