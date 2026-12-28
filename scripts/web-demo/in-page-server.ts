// The static web demo's "server": the real TripCanvas MCP server (backend/src/server.ts, same
// tools, same zod schemas, same engine) running inside the visitor's tab, connected to a real MCP
// client over the SDK's in-memory transport. The demo host (scripts/e2e/host.ts) sends the view's
// tool calls here through window.HOST_CALL instead of fetching /call, so the page needs no backend.
//
// The dataset arrives in pieces (scripts/web-demo/data.ts): the index at start, a country's chunk
// when a request needs one of its cities. A call is answered in three steps:
//   1. a guess from the request: the cities it names (resolved with the engine's own resolver) get
//      their chunks loaded, all in parallel;
//   2. the real server runs the call. If the engine reads a city that is not loaded, data.ts records
//      it and the run is discarded; those cities' chunks are loaded and the call runs again, until a
//      run reads only loaded data. So the guess only saves round trips; it can never change an answer.
//   3. explore_destinations ranks every city from the index and reads sight names only for the cities
//      it shows, so it is run, then the chunks of the cities in its answer are loaded, then it is run again.
//      suggest_trip scores every candidate and reads the top sights of each, so it needs every chunk
//      loaded before it runs.
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { resolveDestination } from '../../backend/src/engine/search.js';
import { createServer } from '../../backend/src/server.js';
import {
  allDestinations,
  chunkNames,
  cityIds,
  isLoaded,
  loadAll,
  loadCities,
  loadedChunks,
  loadIndex,
  NeedData,
  setLenient,
  takeNeeded,
} from './data.js';

type Json = Record<string, unknown>;

// A run that read a city before its chunk was loaded is thrown away; the server logs the error it made
// of it, which is expected and not worth a line in the visitor's console.
const logError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  if (!args.some((a) => a instanceof NeedData)) logError(...args);
};

const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'tripcanvas-web-demo', version: '0.1.0' });
// The index (dataset-index.js) starts loading now, in parallel with the rest of the page, and is needed
// before the server exists: the plan_trip description lists the covered cities.
const connected = loadIndex().then(() => Promise.all([createServer().connect(serverSide), client.connect(clientSide)]));

const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : []);

/** City queries in one plan_trip-shaped request (also one side of compare_trips). */
function planQueries(args: Json): string[] {
  const queries: string[] = [];
  const d = args.destinations;
  if (typeof d === 'string') queries.push(d, ...d.split(/\s*(?:,|;|&|\band\b)\s*/i));
  else if (Array.isArray(d)) for (const x of d.slice(0, 40)) queries.push(...strings(x), ...strings((x as Json | null)?.query));
  if (Array.isArray(args.order)) for (const o of args.order.slice(0, 40)) queries.push(...strings((o as Json | null)?.city));
  return queries;
}

/** The cities a plan_trip / export_trip / compare_trips / get_destination request names, as far as the engine's own resolver can tell from the index. */
function named(name: string, args: Json): string[] {
  const queries: string[] = [];
  const sides: Json[] = name === 'compare_trips' ? [args.a, args.b].filter((x): x is Json => Boolean(x) && typeof x === 'object') : [args];
  if (name === 'get_destination') queries.push(...strings(args.name));
  else if (name === 'plan_trip' || name === 'export_trip' || name === 'compare_trips') {
    for (const side of sides) queries.push(...planQueries(side));
  }
  const dests = allDestinations();
  const ids = new Set<string>();
  for (const q of queries) {
    const r = resolveDestination(q.slice(0, 200), dests);
    if (r.match) ids.add(r.match.id);
    if (r.via === 'country') for (const n of r.suggestions) for (const d of dests) if (d.name === n) ids.add(d.id);
  }
  // A sight id starts with its city's id: the planner checks `excludePois` against every sight of the cities that could own them.
  for (const side of sides) {
    if (!Array.isArray(side.excludePois)) continue;
    for (const s of side.excludePois.slice(0, 500)) for (const id of cityIds()) if (typeof s === 'string' && s.startsWith(`${id}-`)) ids.add(id);
  }
  return [...ids];
}

/** A non-empty list of strings at `key` (mustSee / avoid: sight names or ids). */
function hasList(args: unknown, key: string): boolean {
  if (!args || typeof args !== 'object') return false;
  const v = (args as Json)[key];
  return Array.isArray(v) && v.some((x) => typeof x === 'string' && x.trim());
}

/**
 * True when the request looks sights up by name or id across the dataset (mustSee, avoid): the
 * planner matches them against every city's sights, and a city whose chunk is not loaded yet
 * only carries stand-ins without ids. Load every chunk first (as suggest_trip does).
 */
function looksUpSights(name: string, args: Json): boolean {
  const sides = name === 'compare_trips' ? [args.a, args.b] : [args];
  return sides.some((s) => hasList(s, 'mustSee') || hasList(s, 'avoid'));
}

/** City ids in an explore_destinations answer. */
const shown = (res: Json): string[] => {
  const r = (res.structuredContent as { results?: { id?: string }[] } | undefined)?.results;
  return Array.isArray(r) ? r.flatMap((x) => (typeof x?.id === 'string' ? [x.id] : [])) : [];
};

async function run(params: Json): Promise<Json> {
  await connected;
  const name = String(params.name);
  const args = (params.arguments ?? {}) as Json;
  const explore = name === 'explore_destinations';
  if (!explore) await loadCities(named(name, args));
  // suggest_trip scores every city. import_trip's request is inside the file, so nothing here can
  // be resolved from the arguments: it may name any city and any must-see or avoided sight (the
  // planner reads sights of every city to resolve those), so load every chunk first as well; a
  // stand-in city has no sight ids, and resolving a must-see against one throws instead of raising
  // NeedData, which this loop cannot retry.
  if (name === 'suggest_trip' || name === 'import_trip' || looksUpSights(name, args)) await loadAll();
  for (let round = 0; round < 12; round++) {
    takeNeeded();
    setLenient(explore);
    let res: Json;
    try {
      res = (await client.callTool(params as { name: string; arguments?: Json })) as Json;
    } finally {
      setLenient(false);
    }
    const missing = (explore ? shown(res) : takeNeeded()).filter((id) => !isLoaded(id));
    if (!missing.length) return res;
    await loadCities(missing);
  }
  // Not reached today (a trip has at most a few dozen cities); the whole dataset always gives the right answer.
  await loadAll();
  return (await client.callTool(params as { name: string; arguments?: Json })) as Json;
}

// One call at a time: a run records what it read in one place, and chunks are put in place between runs.
let queue: Promise<unknown> = Promise.resolve();
(window as any).HOST_CALL = (params: Json): Promise<Json> => {
  const result = queue.then(() => run(params));
  queue = result.catch(() => undefined);
  return result;
};
(window as any).HOST_SERVER = {
  connected,
  listTools: async () => (await connected, client.listTools()),
  /** Which data chunks are loaded now, and which exist (for the page's checks). */
  chunks: () => ({ loaded: loadedChunks(), all: chunkNames() }),
};
