// Reads the dataset the way scripts/web-demo/pack.mjs wrote it for the static web demo. Lossless:
// the destinations come out equal to the data/destinations/*.json records, key order included
// (the build checks that on every run), so the real server answers exactly as it does from disk.
import type { Destination } from '../../backend/src/types.js';

/** Records of one kind, stored by column: `shapes` are the distinct key orders, `shape` says which one each record has, and each key's values are in one list (only for the records that have the key). */
export interface Columns {
  shapes: string[][];
  shape: number[];
  cols: Record<string, unknown[]>;
}

export interface Packed {
  cities: Columns;
  /** Sights of all cities in order; each city's `pois` field holds how many are its own. */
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

export function unpack(p: Packed): Destination[] {
  const pois = rows(p.pois);
  const out: Destination[] = [];
  let at = 0;
  for (const d of rows(p.cities)) {
    const n = d.pois as number;
    d.pois = pois.slice(at, at + n).map((s) => {
      // 0 stands for the usual id, `<city>-<name as a slug>`; any other id is stored without the city prefix.
      s.id = s.id === 0 ? `${d.id}-${slug(s.name as string)}` : `${d.id}-${s.id}`;
      return s;
    });
    at += n;
    out.push(d as unknown as Destination);
  }
  return out;
}
