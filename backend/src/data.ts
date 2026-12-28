import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Destination, PhrasebookData, StarterItinerariesData } from './types.js';

// Works from source (backend/src), from the bundle (backend/dist) and from the published
// npm package (dist + assets), so the repo's live data always wins when it is present.
const here = dirname(fileURLToPath(import.meta.url));

function firstExisting(paths: string[]): string | undefined {
  return paths.find((p) => existsSync(p));
}

export function dataDir(): string {
  const env = process.env.TRIPCANVAS_DATA_DIR;
  const found = firstExisting([
    ...(env ? [resolve(env)] : []),
    resolve(here, '../../data/destinations'),
    resolve(here, '../assets/data/destinations'),
  ]);
  if (!found) throw new Error('TripCanvas data directory not found. Set TRIPCANVAS_DATA_DIR.');
  return found;
}

export function viewHtmlPath(): string | undefined {
  const env = process.env.TRIPCANVAS_VIEW_HTML;
  return firstExisting([
    ...(env ? [resolve(env)] : []),
    resolve(here, '../../frontend/dist/index.html'),
    resolve(here, '../assets/view.html'),
  ]);
}

let cache: { list: Destination[]; byId: Map<string, Destination> } | undefined;

function load(): { list: Destination[]; byId: Map<string, Destination> } {
  if (cache) return cache;
  const dir = dataDir();
  const list: Destination[] = [];
  const byId = new Map<string, Destination>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`${file}: expected an array of destinations`);
    for (const d of parsed as Destination[]) {
      if (byId.has(d.id)) continue;
      byId.set(d.id, d);
      list.push(d);
    }
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  cache = { list, byId };
  return cache;
}

export function allDestinations(): Destination[] {
  return load().list;
}

export function getDestinationById(id: string): Destination | undefined {
  return load().byId.get(id);
}

/** For tests. */
export function resetDataCache(): void {
  cache = undefined;
}

/**
 * The shipped phrase table, data/phrases.json (next to the destinations directory in the repo and
 * in the packaged assets). `TRIPCANVAS_PHRASES_FILE` points at another copy, and
 * `TRIPCANVAS_DATA_DIR` also looks beside the destinations directory it names.
 */
export function phrasebookPath(): string {
  const env = process.env.TRIPCANVAS_PHRASES_FILE;
  const dataEnv = process.env.TRIPCANVAS_DATA_DIR;
  const found = firstExisting([
    ...(env ? [resolve(env)] : []),
    ...(dataEnv ? [resolve(dirname(resolve(dataEnv)), 'phrases.json')] : []),
    resolve(here, '../../data/phrases.json'),
    resolve(here, '../assets/data/phrases.json'),
  ]);
  if (!found) throw new Error('TripCanvas phrasebook data/phrases.json not found. Set TRIPCANVAS_PHRASES_FILE.');
  return found;
}

let bookCache: PhrasebookData | undefined;

export function phrasebookData(): PhrasebookData {
  if (bookCache) return bookCache;
  const parsed: unknown = JSON.parse(readFileSync(phrasebookPath(), 'utf8'));
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as PhrasebookData).phrases)) {
    throw new Error('data/phrases.json: expected an object with a phrases list');
  }
  bookCache = parsed as PhrasebookData;
  return bookCache;
}

/** For tests. */
export function resetPhrasebookCache(): void {
  bookCache = undefined;
}

/**
 * The shipped starter itineraries table, data/starter-itineraries.json (next to the destinations
 * directory in the repo and in the packaged assets). `TRIPCANVAS_STARTERS_FILE` points at another
 * copy, and `TRIPCANVAS_DATA_DIR` also looks beside the destinations directory it names.
 */
export function starterItinerariesPath(): string {
  const env = process.env.TRIPCANVAS_STARTERS_FILE;
  const dataEnv = process.env.TRIPCANVAS_DATA_DIR;
  const found = firstExisting([
    ...(env ? [resolve(env)] : []),
    ...(dataEnv ? [resolve(dirname(resolve(dataEnv)), 'starter-itineraries.json')] : []),
    resolve(here, '../../data/starter-itineraries.json'),
    resolve(here, '../assets/data/starter-itineraries.json'),
  ]);
  if (!found) throw new Error('TripCanvas starter itineraries data/starter-itineraries.json not found. Set TRIPCANVAS_STARTERS_FILE.');
  return found;
}

let startersCache: StarterItinerariesData | undefined;

export function starterItinerariesData(): StarterItinerariesData {
  if (startersCache) return startersCache;
  const parsed: unknown = JSON.parse(readFileSync(starterItinerariesPath(), 'utf8'));
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as StarterItinerariesData).itineraries)) {
    throw new Error('data/starter-itineraries.json: expected an object with an itineraries list');
  }
  startersCache = parsed as StarterItinerariesData;
  return startersCache;
}

/** For tests. */
export function resetStarterItinerariesCache(): void {
  startersCache = undefined;
}
