import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Destination } from './types.js';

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
