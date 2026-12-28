// The browser stand-in for backend/src/data.ts, used only by the static web demo (scripts/build-web-demo.mjs
// swaps it in at bundle time). Same exports, same rules (first record of an id wins, sorted by name), but
// the dataset comes from files served with the page instead of the disk, so the real MCP server can run
// in the visitor's tab with no backend at all.
//
// The dataset is split (scripts/web-demo/pack.mjs): dataset-index.js has what name resolution and
// explore read for every city, and chunks/<country>.js has the rest of a country's cities (sights, tips ...).
// The page loads the index at start (loadIndex) and a chunk only when a request needs those cities.
// The engine is synchronous and reads `allDestinations()`, so a city whose chunk is not loaded yet is a
// stand-in: its index fields are real; its sights are placeholders that carry only what the engine reads
// about every city (how many, and the tags and categories they have); any other read of it is recorded
// (needed()) and throws NeedData. in-page-server.ts loads what was recorded and runs the request again,
// so an answer is only ever returned from a run that read real data for everything it needed.
import phrasebook from '../../data/phrases.json';
import starters from '../../data/starter-itineraries.json';
import type { Destination, PhrasebookData, StarterItinerariesData } from '../../backend/src/types.js';
import { indexRows, unpackChunk, type PackedChunk, type PackedIndex } from './unpack.js';

/** Thrown when the engine reads something of a city whose chunk is not loaded. */
export class NeedData extends Error {
  constructor(readonly city: string) {
    super(`The data of ${city} is not loaded yet.`);
  }
}

const INDEX_KEYS = new Set([
  'id', 'name', 'aliases', 'country', 'countryCode', 'region', 'lat', 'lon', 'tagline', 'tags',
  'bestMonths', 'climate', 'dailyCostUSD', 'nightlyFeeUSD', 'idealDays',
]);

let index: PackedIndex | undefined;
let rowsOf: Record<string, unknown>[] = [];
let list: Destination[] = [];
let byId = new Map<string, Destination>();
let slotOf = new Map<string, number>();
/** Position in the index of each city, by id; and the cities of each chunk. */
let atIndex = new Map<string, number>();
const chunkCities = new Map<string, number[]>();
const loaded = new Set<string>();
const inFlight = new Map<string, Promise<void>>();
const recorded = new Set<string>();
let lenient = false;

/** Loads dataset-index.js once, from the folder host.js was served from. Must finish before the server is created. */
export async function loadIndex(): Promise<void> {
  if (index) return;
  const file = './dataset-index.js'; // a variable, so the bundler leaves it alone: it is a file of its own
  const p = ((await import(file)) as { default: PackedIndex }).default;
  rowsOf = indexRows(p);
  p.chunk.forEach((k, i) => {
    (chunkCities.get(k) ?? chunkCities.set(k, []).get(k)!).push(i);
    atIndex.set(rowsOf[i].id as string, i);
  });
  index = p;
  const all: Destination[] = [];
  const seen = new Set<string>();
  rowsOf.forEach((row, i) => {
    // The build keeps the first record of an id only, so this never skips; it is the same rule as backend/src/data.ts.
    if (seen.has(row.id as string)) return;
    seen.add(row.id as string);
    all.push(stub(row, p, i));
  });
  all.sort((a, b) => a.name.localeCompare(b.name));
  list = all;
  byId = new Map(all.map((d) => [d.id, d]));
  slotOf = new Map(all.map((d, i) => [d.id, i]));
}

function need(city: string): never {
  recorded.add(city);
  throw new NeedData(city);
}

/** A city without its chunk: the index fields, placeholders for its sights, and a recorded NeedData for anything else. */
function stub(row: Record<string, unknown>, p: PackedIndex, i: number): Destination {
  const id = row.id as string;
  const vocab = p.vocab[i];
  const base = vocab[0] ?? '';
  // Every sight carries the whole city's tags and categories on the first one: `pois.some(tag or category = t)`
  // and the dataset-wide tag list give the same answers as with the real sights. The id is left out on purpose:
  // the ids the engine checks `excludePois` against belong to cities whose chunk in-page-server.ts loads first.
  const pois = Array.from({ length: p.n[i] }, (_, k) => {
    const lite: Record<string, unknown> = { id: undefined, category: base, tags: k === 0 ? vocab : [] };
    return new Proxy(lite, {
      get(t, key) {
        if (typeof key === 'symbol' || key === 'toJSON' || key === 'then') return undefined;
        if (key in t) return t[key];
        if (lenient && key === 'name') return ''; // explore reads every city's first sights' names but shows only the top few
        return need(id);
      },
    });
  });
  const target: Record<string, unknown> = { ...row, pois };
  return new Proxy(target, {
    get(t, key) {
      if (typeof key === 'symbol' || key === 'toJSON' || key === 'then') return undefined;
      if (key === 'pois' || INDEX_KEYS.has(key)) return t[key];
      return need(id);
    },
  }) as unknown as Destination;
}

function chunkVersionError(key: string): Error {
  return new Error(`The demo's data files changed while this page was open (chunk ${key}). Reload the page.`);
}

/** Loads the chunk files with these names (once each) and puts their cities in place of the stand-ins. */
export async function loadChunks(keys: Iterable<string>): Promise<void> {
  const p = index;
  if (!p) throw new Error('The dataset is not loaded yet (loadIndex() first).');
  await Promise.all(
    [...new Set(keys)]
      .filter((k) => !loaded.has(k))
      .map((k) => {
        let run = inFlight.get(k);
        if (!run) {
          const version = p.chunks[k];
          if (!version) throw new Error(`No data chunk named ${k}.`);
          // Same folder as host.js; the version in the address keeps a browser from serving an old copy after a deploy.
          const file = `./chunks/${k}.js?v=${version}`;
          run = import(file).then((m: { default: PackedChunk }) => {
            if (m.default.h !== version) throw chunkVersionError(k);
            const at = chunkCities.get(k)!;
            unpackChunk(p, rowsOf, at, m.default).forEach((d) => {
              // Duplicate ids never reach here (the build drops them), so every city has its slot.
              const slot = slotOf.get(d.id);
              if (slot === undefined) return;
              list[slot] = d;
              byId.set(d.id, d);
            });
            loaded.add(k);
          });
          inFlight.set(k, run);
          run.catch(() => inFlight.delete(k));
        }
        return run;
      }),
  );
}

/** Loads the chunks of these cities (ids). */
export function loadCities(ids: Iterable<string>): Promise<void> {
  const keys: string[] = [];
  for (const id of ids) {
    const i = atIndex.get(id);
    if (i !== undefined) keys.push(index!.chunk[i]);
  }
  return loadChunks(keys);
}

export const loadAll = (): Promise<void> => loadChunks(chunkCities.keys());

/** The chunk a city is in, and whether it is loaded. */
export const chunkOf = (id: string): string | undefined => (atIndex.has(id) ? index!.chunk[atIndex.get(id)!] : undefined);
export const isLoaded = (id: string): boolean => {
  const k = chunkOf(id);
  return k === undefined || loaded.has(k);
};
export const loadedChunks = (): string[] => [...loaded].sort();
export const chunkNames = (): string[] => [...chunkCities.keys()].sort();
/** Cities whose id (and so whose sights' ids) starts with `<id>-`: candidates for a sight id. */
export const cityIds = (): string[] => [...atIndex.keys()];

/** City ids the engine read beyond the index since the last call; clears the list. */
export function takeNeeded(): string[] {
  const out = [...recorded];
  recorded.clear();
  return out;
}

/** While true, a stand-in's sight names read as '' instead of throwing (explore). */
export function setLenient(on: boolean): void {
  lenient = on;
}

export function dataDir(): string {
  return 'bundled';
}

/** The phrasebook table (data/phrases.json) is small enough to ship inside host.js. */
export function phrasebookData(): PhrasebookData {
  return phrasebook as unknown as PhrasebookData;
}

export function phrasebookPath(): string {
  return 'bundled';
}

export function resetPhrasebookCache(): void {}

/** The starter itineraries table (data/starter-itineraries.json) is tiny: it ships inside host.js too. */
export function starterItinerariesData(): StarterItinerariesData {
  return starters as unknown as StarterItinerariesData;
}

export function starterItinerariesPath(): string {
  return 'bundled';
}

export function resetStarterItinerariesCache(): void {}

/** No file to read: the server falls back to its placeholder for resources/read, which the demo never asks for. */
export function viewHtmlPath(): string | undefined {
  return undefined;
}

export function allDestinations(): Destination[] {
  if (!index) throw new Error('The dataset is not loaded yet (loadIndex() first).');
  return list;
}

export function getDestinationById(id: string): Destination | undefined {
  return byId.get(id);
}

export function resetDataCache(): void {}
