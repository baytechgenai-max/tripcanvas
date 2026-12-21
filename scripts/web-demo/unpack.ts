// Reads the dataset the way scripts/web-demo/pack.mjs wrote it for the static web demo: an index of
// every city (without its sights) and one chunk per country with the rest. Lossless: put together,
// the cities come out equal to the data/destinations/*.json records, key order included (the build
// checks that on every run), so the real server answers exactly as it does from disk.
import type { Destination } from '../../backend/src/types.js';

/** Records of one kind, stored by column: `shapes` are the distinct key orders, `shape` says which one each record has, and each key's values are in one list (only for the records that have the key). */
export interface Columns {
  shapes: string[][];
  shape: number[];
  cols: Record<string, unknown[]>;
}

/** The content of dataset-index.js. All lists run in the same city order. */
export interface PackedIndex {
  /** Chunk name -> its version (the chunk file carries the same one; a mismatch means a stale cache). */
  chunks: Record<string, string>;
  /** The distinct key orders of the full records. */
  orders: string[][];
  /** The index fields of each city (see INDEX_KEYS in pack.mjs). */
  cities: Columns;
  /** Which chunk each city is in. */
  chunk: string[];
  /** How many sights each city has. */
  n: number[];
  /** Per city: every category and tag its sights carry. */
  vocab: string[][];
  /** Which of `orders` each city's record has. */
  order: number[];
}

/** The content of chunks/<name>.js: the cities of that chunk in index order, without their index fields. */
export interface PackedChunk {
  h: string;
  cities: Columns;
  /** Sights of all the chunk's cities in order; the index says how many are each city's own. */
  pois: Columns;
}

/** The URL part of a sight's name: the same text the sight ids are built from. */
export function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function rows(c: Columns): Record<string, unknown>[] {
  const next: Record<string, number> = {};
  return c.shape.map((s) => {
    const r: Record<string, unknown> = {};
    for (const k of c.shapes[s]) {
      const i = next[k] ?? 0;
      next[k] = i + 1;
      r[k] = c.cols[k][i];
    }
    return r;
  });
}

/** The index fields of every city, in index order. */
export function indexRows(p: PackedIndex): Record<string, unknown>[] {
  return rows(p.cities);
}

/** The full records of one chunk, given the index rows of its cities (in index order) and the positions of those cities in the index. */
export function unpackChunk(p: PackedIndex, owned: Record<string, unknown>[], at: number[], c: PackedChunk): Destination[] {
  const rest = rows(c.cities);
  const sights = rows(c.pois);
  const out: Destination[] = [];
  let from = 0;
  rest.forEach((r, i) => {
    const row = owned[at[i]];
    const n = p.n[at[i]];
    const pois = sights.slice(from, from + n).map((s) => {
      // 0 stands for the usual id, `<city>-<name as a slug>`; any other id is stored without the city prefix.
      s.id = s.id === 0 ? `${row.id}-${slug(s.name as string)}` : `${row.id}-${s.id}`;
      return s;
    });
    from += n;
    const d: Record<string, unknown> = {};
    for (const k of p.orders[p.order[at[i]]]) d[k] = k === 'pois' ? pois : k in row ? row[k] : r[k];
    out.push(d as unknown as Destination);
  });
  return out;
}

/** Everything at once (the build's proof, and tests): the full records, in index order. */
export function unpackAll(p: PackedIndex, chunks: Record<string, PackedChunk>): Destination[] {
  const owned = indexRows(p);
  const byChunk: Record<string, number[]> = {};
  p.chunk.forEach((k, i) => (byChunk[k] ??= []).push(i));
  const out: Destination[] = new Array(p.chunk.length);
  for (const [k, at] of Object.entries(byChunk)) unpackChunk(p, owned, at, chunks[k]).forEach((d, i) => (out[at[i]] = d));
  return out;
}
