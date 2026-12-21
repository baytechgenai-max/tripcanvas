// The browser stand-in for backend/src/data.ts, used only by the static web demo
// (scripts/build-web-demo.mjs swaps it in at bundle time). Same exports, same rules (first record
// of an id wins, sorted by name), but the dataset comes from a file served with the page instead of
// the disk, so the real MCP server can run in the visitor's tab with no backend at all. The dataset is
// its own file next to host.js (dataset.js, written by scripts/build-web-demo.mjs): loadDataset()
// fetches it as a module before the server is created.
import type { Destination } from '../../backend/src/types.js';
import { unpack, type Packed } from './unpack.js';

let packed: Packed | undefined;

/** Loads dataset.js once, from the folder host.js was served from. Must finish before the server is created. */
export async function loadDataset(): Promise<void> {
  if (packed) return;
  const file = './dataset.js'; // a variable, so the bundler leaves it alone: it is a file of its own
  packed = ((await import(file)) as { default: Packed }).default;
}

let cache: { list: Destination[]; byId: Map<string, Destination> } | undefined;

function load(): { list: Destination[]; byId: Map<string, Destination> } {
  if (cache) return cache;
  if (!packed) throw new Error('The dataset is not loaded yet (loadDataset() first).');
  const list: Destination[] = [];
  const byId = new Map<string, Destination>();
  for (const d of unpack(packed)) {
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
