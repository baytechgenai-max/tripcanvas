// Splits and packs the dataset for the static web demo (build time only; scripts/web-demo/unpack.ts
// reads it back in the page). Two kinds of file:
//   dataset-index.js   what name resolution, the country rules and `explore_destinations` read for
//                      every city (names, aliases, country, place, tags, best months, climate, costs,
//                      ideal days) plus a summary of each city's sights (how many, which tags and
//                      categories they carry), but no sight itself. The page loads it at start.
//   chunks/<cc>.js    everything else about the cities of one country (sights, tips, timezone ...),
//                      loaded only when a request needs those cities.
// Same facts, fewer bytes: records are stored by column so gzip finds more to share, and a sight's id
// is stored only when it is not `<city>-<name as a slug>`. Nothing is dropped or rounded: the build
// puts the pieces back together and fails unless they equal the source, key order included.
import { createHash } from 'node:crypto';
import { slug } from './unpack.ts';

/** The fields that live in the index. Everything else of a record goes into its chunk. */
export const INDEX_KEYS = [
  'id', 'name', 'aliases', 'country', 'countryCode', 'region', 'lat', 'lon', 'tagline', 'tags',
  'bestMonths', 'climate', 'dailyCostUSD', 'nightlyFeeUSD', 'idealDays',
];

/** Which chunk a city is in: its country (a trip rarely leaves one or two countries, so a chunk is a few cities). */
export const chunkKey = (d) => String(d.countryCode).toLowerCase();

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

const pick = (r, keys) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]]));
const omit = (r, keys) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 12);

/**
 * destinations: the records the server loads (first record of an id wins), in the order it loads them.
 * Returns { index, chunks }: `index` is the content of dataset-index.js, `chunks` maps a chunk name to its content.
 */
export function split(destinations) {
  const orders = [];
  const orderAt = new Map();
  const owned = [];
  const meta = { chunk: [], n: [], vocab: [], order: [] };
  const rest = {};
  for (const d of destinations) {
    const sig = Object.keys(d).join('\u0000');
    if (!orderAt.has(sig)) {
      orderAt.set(sig, orders.length);
      orders.push(Object.keys(d));
    }
    const key = chunkKey(d);
    owned.push(pick(d, INDEX_KEYS));
    meta.chunk.push(key);
    meta.n.push(d.pois.length);
    meta.vocab.push([...new Set([...d.pois.map((p) => p.category), ...d.pois.flatMap((p) => p.tags)])].sort());
    meta.order.push(orderAt.get(sig));
    const c = (rest[key] ??= { cities: [], pois: [] });
    c.cities.push(omit(d, [...INDEX_KEYS, 'pois']));
    for (const p of d.pois) {
      if (!p.id.startsWith(`${d.id}-`)) throw new Error(`pack: sight id ${p.id} does not start with its city id ${d.id}`);
      const tail = p.id.slice(d.id.length + 1);
      c.pois.push({ ...p, id: tail === slug(p.name) ? 0 : tail });
    }
  }
  const chunks = {};
  const versions = {};
  for (const [key, c] of Object.entries(rest)) {
    const body = { cities: toColumns(c.cities), pois: toColumns(c.pois) };
    versions[key] = hash(body);
    chunks[key] = { h: versions[key], ...body };
  }
  const index = { chunks: versions, orders, cities: toColumns(owned), ...meta };
  return { index, chunks };
}
