// Packs the dataset for the static web demo (build time only; scripts/web-demo/unpack.ts reads it
// back). Same facts, fewer bytes over the wire: the records are stored by column (all names
// together, all blurbs together, ...) so gzip finds more to share, and a sight's id is stored only
// when it is not `<city>-<name as a slug>`. Nothing is dropped and nothing is rounded: the build
// unpacks the result and fails unless it equals the source, key order included.
import { slug } from './unpack.ts';

function toColumns(records) {
  const shapes = [];
  const index = new Map();
  const shape = [];
  const cols = {};
  for (const r of records) {
    const keys = Object.keys(r);
    const sig = keys.join('\u0000');
    if (!index.has(sig)) {
      index.set(sig, shapes.length);
      shapes.push(keys);
    }
    shape.push(index.get(sig));
    for (const k of keys) (cols[k] ??= []).push(r[k]);
  }
  return { shapes, shape, cols };
}

/** destinations: the records of data/destinations/*.json, in the order the server reads them. */
export function pack(destinations) {
  const pois = [];
  const cities = destinations.map((d) => {
    for (const p of d.pois) {
      if (!p.id.startsWith(`${d.id}-`)) throw new Error(`pack: sight id ${p.id} does not start with its city id ${d.id}`);
      const rest = p.id.slice(d.id.length + 1);
      pois.push({ ...p, id: rest === slug(p.name) ? 0 : rest });
    }
    return { ...d, pois: d.pois.length };
  });
  return { cities: toColumns(cities), pois: toColumns(pois) };
}
