/**
 * A compact, lossless text form for TopoJSON arcs (quantized, delta-encoded integers), so the
 * bundled land outline costs about 21 kB of the view instead of 54 kB of JSON. The build packs
 * `world-atlas/land-110m.json` with `packArcs` (frontend/vite.config.ts) and the view unpacks it
 * once at start-up; the arcs come back exactly as they were, so the globe draws the same pixels.
 *
 * Format: for each arc, its point count and then every coordinate, each as a zigzag varint written
 * in 6-bit characters (5 data bits, plus 32 when more follow) from a 64-character alphabet that
 * needs no escaping inside a JS string literal.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function put(out: string[], n: number): void {
  // Zigzag: 0, -1, 1, -2, 2 ... -> 0, 1, 2, 3, 4 ... (no bit tricks: values may pass 2^31).
  let u = n >= 0 ? n * 2 : -n * 2 - 1;
  do {
    const bits = u % 32;
    u = Math.floor(u / 32);
    out.push(ALPHABET[u ? bits + 32 : bits]);
  } while (u);
}

export function packArcs(arcs: number[][][]): string {
  const out: string[] = [];
  for (const arc of arcs) {
    put(out, arc.length);
    for (const point of arc) {
      if (point.length !== 2 || !point.every(Number.isInteger)) throw new Error('packArcs: expected quantized [x, y] integer points');
      put(out, point[0]);
      put(out, point[1]);
    }
  }
  return out.join('');
}

export function unpackArcs(text: string): number[][][] {
  const value = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) value[ALPHABET.charCodeAt(i)] = i;
  let at = 0;
  const next = (): number => {
    let u = 0;
    let scale = 1;
    for (;;) {
      const c = text.charCodeAt(at++);
      const v = c < 128 ? value[c] : -1;
      if (v < 0) throw new Error(`unpackArcs: bad character at ${at - 1}`);
      u += (v & 31) * scale;
      if (v < 32) break;
      scale *= 32;
    }
    return u % 2 ? -(u + 1) / 2 : u / 2;
  };
  const arcs: number[][][] = [];
  while (at < text.length) {
    const n = next();
    const arc: number[][] = new Array(n);
    for (let i = 0; i < n; i++) arc[i] = [next(), next()];
    arcs.push(arc);
  }
  return arcs;
}
