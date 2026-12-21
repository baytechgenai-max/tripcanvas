// The browser stand-in for backend/src/data.ts, used only by the static web demo
// (scripts/build-web-demo.mjs swaps it in at bundle time). Same exports, same rules (first record
// of an id wins, sorted by name), but the dataset is bundled into the page instead of read from
// disk, so the real MCP server can run in the visitor's tab with no backend at all.
import packed from 'tripcanvas:destinations';
import type { Destination } from '../../backend/src/types.js';
import { unpack, type Packed } from './unpack.js';

let cache: { list: Destination[]; byId: Map<string, Destination> } | undefined;

function load(): { list: Destination[]; byId: Map<string, Destination> } {
  if (cache) return cache;
  const list: Destination[] = [];
  const byId = new Map<string, Destination>();
  for (const d of unpack(packed as Packed)) {
    if (byId.has(d.id)) continue;
    byId.set(d.id, d);
    list.push(d);
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  cache = { list, byId };
  return cache;
}

export function dataDir(): string {
  return 'bundled';
}

/** No file to read: the server falls back to its placeholder for resources/read, which the demo never asks for. */
export function viewHtmlPath(): string | undefined {
  return undefined;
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
