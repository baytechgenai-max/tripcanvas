// Stand-in for backend/src/data.ts inside the Cloudflare Worker, which has no file system.
// build.mjs swaps it in for `./data.js` / `../data.js` and supplies the two virtual modules: the
// dataset (data/destinations/*.json, in file-name order, as data.ts reads it) and the built view.
// Same exports and the same rules as data.ts: first copy of an id wins, list sorted by name.
// @ts-expect-error virtual module from build.mjs
import files from 'virtual:tripcanvas-destinations';
import type { Destination } from '../../backend/src/types.js';

/** Path the fs shim answers with the built view (server.ts reads the view through readFileSync). */
export const VIEW_PATH = '/tripcanvas/view.html';

export function dataDir(): string {
  return '/tripcanvas/data/destinations';
}

export function viewHtmlPath(): string | undefined {
  return VIEW_PATH;
}

let cache: { list: Destination[]; byId: Map<string, Destination> } | undefined;

function load(): { list: Destination[]; byId: Map<string, Destination> } {
  if (cache) return cache;
  const list: Destination[] = [];
  const byId = new Map<string, Destination>();
  for (const [file, parsed] of files as [string, unknown][]) {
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

export function resetDataCache(): void {
  cache = undefined;
}
