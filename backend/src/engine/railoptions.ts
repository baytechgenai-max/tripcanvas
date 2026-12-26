// Rail route options (round 39): "how do I get from city A to city B by rail?" Reads the shipped
// rail graph (RAIL_LINKS: 145 sourced direct services over 69 station nodes, 58 of them
// destinations plus 11 hubs). Every route is built only from that graph: direct links first, then
// every one-change route via a hub that has a direct link to both cities, fastest first. When the
// graph's fastest route needs two or more changes it is returned as `fastest` too (it is never
// listed in `options`). A same city is a plain answer, not an error; an unknown city is a PlanError
// with close matches; no route (different networks, or a city off the rail network) says what the
// dataset does and does not carry and which cities the graph reaches from there. Nothing is
// invented: every leg is a link in RAIL_LINKS, with its sourced duration. Pure data and logic, no I/O.
import { allDestinations } from '../data.js';
import type { Destination, RailOption, RailOptionLeg, RailOptionsResult, RailPlace } from '../types.js';
import { clip } from './echo.js';
import { haversineKm, round } from './geo.js';
import { PlanError } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import {
  CHANGE_HOURS,
  RAIL_NETWORK,
  RAIL_NODES,
  railLinkHours,
  railNeighbours,
  railNodeName,
  railPath,
  railReach,
  railRoute,
} from './rail.js';
import { norm, resolveDestination, typoDistance } from './search.js';

/** One-change routes listed when the caller gives no limit. */
export const RAIL_OPTIONS_DEFAULT_LIMIT = 5;
/** Most one-change routes a caller can ask for (the shipped graph has at most 9 between two cities). */
export const RAIL_OPTIONS_MAX_LIMIT = 10;
/** Minutes allowed for each change of train, from rail.ts's CHANGE_HOURS (45). */
export const RAIL_CHANGE_MINUTES = Math.round(CHANGE_HOURS * 60);

/** The caveat closing every text answer that quotes rail hours, said once. */
export const RAIL_OPTIONS_NOTE =
  `Hours are typical durations for the fastest regular direct services on the rail graph plus ${RAIL_CHANGE_MINUTES} min for each change of train, not a live timetable; distances are straight-line city-centre distances along the route, not track length. Check the timetable before booking.`;

/** Where a two-city rail query starts and ends. */
export interface RailOptionsParams {
  /** Start city: a destination name, id or alias, or a rail-graph hub (Frankfurt, Verona, Delhi ...). */
  from: string;
  /** Destination city, same forms as `from`. */
  to: string;
  /** Most one-change routes to list, 1 to RAIL_OPTIONS_MAX_LIMIT; default 5. Direct links are always listed. */
  limit?: number;
}

/** Names of the rail networks in RAIL_NETWORK, for the "no route" explanation. A test keeps it complete. */
const NETWORK_LABEL: Readonly<Record<string, string>> = {
  japan: 'Japan',
  korea: 'Korea',
  china: 'China',
  taiwan: 'Taiwan',
  india: 'India',
  morocco: 'Morocco',
  vietnam: 'Vietnam',
  europe: 'Europe',
};

/** Other ways people name a hub that is not a destination (the hubs' own names come from their ids). */
const HUB_ALIASES: Readonly<Record<string, readonly string[]>> = {
  delhi: ['new delhi'],
  frankfurt: ['frankfurt am main'],
};

const netLabel = (network: string | undefined): string =>
  network === undefined ? 'rail' : (NETWORK_LABEL[network] ?? `${network[0].toUpperCase()}${network.slice(1)}`);

/** 45 -> "45", 90 -> "1.5": whole hours without a trailing .0, otherwise one decimal. */
const tenthsText = (tenths: number): string => (tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1));
const hoursText = (hours: number): string => tenthsText(Math.round(hours * 10));

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countWord = (n: number): string => WORDS[n] ?? String(n);
const cap = (s: string): string => `${s[0].toUpperCase()}${s.slice(1)}`;

/** "Brussels"; "Paris, Milan and Rome". */
function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Node ids that are rail hubs only (in RAIL_NODES but not a destination in `dests`), by display name. */
function hubNodes(dests: Destination[]): string[] {
  return catalogOf(dests).hubs;
}

/** What a hub can be called: its display name, its id with spaces, and any alias. */
function hubKeys(id: string): string[] {
  return [...new Set([railNodeName(id), id.replace(/-/g, ' '), ...(HUB_ALIASES[id] ?? [])].map(norm).filter(Boolean))];
}

/** The network a node sits on: from its country when it is a destination, else from its neighbours. */
function networkOf(id: string, byId: Map<string, Destination>): string | undefined {
  const d = byId.get(id);
  if (d) return RAIL_NETWORK[d.countryCode];
  for (const n of railNeighbours(id)) {
    const nd = byId.get(n);
    const net = nd && RAIL_NETWORK[nd.countryCode];
    if (net) return net;
  }
  return undefined;
}

interface ResolvedPlace {
  place: RailPlace;
  notes: string[];
}

/** Destination names first (resolveDestination), then rail hubs; anything else is a PlanError. */
function resolvePlace(raw: string, dests: Destination[]): ResolvedPlace {
  const r = resolveDestination(raw, dests);
  if (r.match) {
    const d = r.match;
    const notes: string[] = [];
    if (r.via === 'fuzzy' || r.via === 'prefix' || r.via === 'contains') notes.push(`Read "${clip(raw)}" as ${d.name}.`);
    if (r.via === 'country') notes.push(`${clip(raw, 40)} is a country, so ${d.name} (its best-covered city) was used.`);
    return { place: { id: d.id, name: d.name, country: d.country }, notes };
  }
  const hubs = hubNodes(dests);
  const q = norm(raw);
  for (const h of hubs) {
    if (hubKeys(h).includes(q)) {
      const name = railNodeName(h);
      const canonical = q === norm(name) || q === norm(h.replace(/-/g, ' '));
      const note = canonical
        ? `${name} is a rail hub in the dataset, not a destination city.`
        : `Read "${clip(raw)}" as ${name}, a rail hub in the dataset (not a destination city).`;
      return { place: { id: h, name, hub: true }, notes: [note] };
    }
  }
  // A unique prefix covering at least half a hub's name, the rule resolveDestination uses for cities.
  if (q.length >= 3) {
    const prefix = hubs.filter((h) => hubKeys(h).some((k) => k.startsWith(q)));
    if (prefix.length === 1 && hubKeys(prefix[0]).some((k) => k.startsWith(q) && q.length * 2 >= k.length)) {
      const h = prefix[0];
      return {
        place: { id: h, name: railNodeName(h), hub: true },
        notes: [`Read "${clip(raw)}" as ${railNodeName(h)}, a rail hub in the dataset (not a destination city).`],
      };
    }
  }
  // Unknown: close destination names come first, then hubs with a close spelling.
  const allowed = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
  const nearHubs = hubs
    .map((h) => ({ h, dist: Math.min(...hubKeys(h).map((k) => (k.startsWith(q) && q.length >= 3 ? 0 : typoDistance(q, k, allowed + 1)))) }))
    .filter((x) => x.dist <= allowed)
    .sort((a, b) => a.dist - b.dist || railNodeName(a.h).localeCompare(railNodeName(b.h)))
    .map((x) => railNodeName(x.h));
  const suggestions = [...new Set([...r.suggestions, ...nearHubs])].slice(0, 4);
  const hint = suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : '';
  throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(raw)}.${hint}`);
}

/** How many destination cities the dataset carries rail for, and on which networks. */
function railCoverage(dests: Destination[]): { cities: number; networks: string[] } {
  return catalogOf(dests).coverage;
}

interface Catalog {
  hubs: string[];
  coverage: { cities: number; networks: string[] };
}

// Hub names and rail coverage depend only on the destination list, so they are read once per list.
const catalogs = new WeakMap<Destination[], Catalog>();

function catalogOf(dests: Destination[]): Catalog {
  let c = catalogs.get(dests);
  if (c) return c;
  const destinationIds = new Set(dests.map((d) => d.id));
  const hubs = Object.keys(RAIL_NODES)
    .filter((id) => !destinationIds.has(id))
    .sort((a, b) => railNodeName(a).localeCompare(railNodeName(b)) || a.localeCompare(b));
  const order = [...new Set(Object.values(RAIL_NETWORK))];
  const present = new Set<string>();
  let cities = 0;
  for (const d of dests) {
    const net = RAIL_NETWORK[d.countryCode];
    if (net && RAIL_NODES[d.id]) {
      cities++;
      present.add(net);
    }
  }
  c = { hubs, coverage: { cities, networks: order.filter((n) => present.has(n)).map((n) => netLabel(n)) } };
  catalogs.set(dests, c);
  return c;
}

/** "From Tokyo the rail graph reaches 7 places, fastest Hakone (1.4 h), Kyoto (2.2 h), Osaka (2.5 h) and 4 more." */
function reachNote(place: RailPlace, dests: Destination[], byId: Map<string, Destination>): string {
  const reach = railReach(place.id);
  if (!reach.length) return `${place.name} has no rail links in the dataset.`;
  const nameOf = (id: string): string => byId.get(id)?.name ?? railNodeName(id);
  const top = reach
    .slice(0, 3)
    .map((x) => `${nameOf(x.id)} (${hoursText(x.hours)} h)`)
    .join(', ');
  const more = reach.length > 3 ? ` and ${reach.length - 3} more` : '';
  return `From ${place.name} the rail graph reaches ${reach.length} places, fastest ${top}${more}.`;
}

/** A whole-km leg between two nodes; the graph holds the centre coordinates. */
function leg(fromName: string, toName: string, fromId: string, toId: string, hours: number): RailOptionLeg {
  return { from: fromName, to: toName, hours, km: round(haversineKm(RAIL_NODES[fromId], RAIL_NODES[toId])) };
}

/** Straight-line km between two nodes, whole km. */
const straightKm = (a: string, b: string): number => round(haversineKm(RAIL_NODES[a], RAIL_NODES[b]));

/** A direct service: one link of the graph. */
function directOption(from: RailPlace, to: RailPlace, hours: number): RailOption {
  return {
    changes: 0,
    via: [],
    legs: [leg(from.name, to.name, from.id, to.id, hours)],
    hours,
    km: straightKm(from.id, to.id),
    notes: ['No change of train.'],
  };
}

/**
 * A one-change route via `hub`: the two direct links plus RAIL_CHANGE_MINUTES. `null` when either
 * link is missing, so an option can never be built from anything but the shipped links.
 */
function oneChangeOption(
  from: RailPlace,
  to: RailPlace,
  hub: string,
  hubName: string,
  directHours: number | undefined,
  byId: Map<string, Destination>,
): { option: RailOption; minutes: number } | null {
  const h1 = railLinkHours(from.id, hub);
  const h2 = railLinkHours(hub, to.id);
  if (h1 === undefined || h2 === undefined) return null;
  const minutes = Math.round(h1 * 60) + RAIL_CHANGE_MINUTES + Math.round(h2 * 60);
  const tenths = Math.round(minutes / 6);
  const legs = [leg(from.name, hubName, from.id, hub, h1), leg(hubName, to.name, hub, to.id, h2)];
  const km = Math.max(
    legs[0].km + legs[1].km,
    straightKm(from.id, to.id),
  );
  const notes = [`Allow about ${RAIL_CHANGE_MINUTES} min for the change at ${hubName}.`];
  if (directHours !== undefined) {
    const diff = Math.round(directHours * 10) - tenths;
    if (diff > 0) notes.push(`${tenthsText(diff)} h faster than the direct service.`);
    else if (diff < 0) notes.push(`${tenthsText(-diff)} h slower than the direct service.`);
    else notes.push('The same time as the direct service.');
  }
  if (!byId.has(hub)) notes.push(`${hubName} is a rail hub in the dataset, not a destination city.`);
  return { option: { changes: 1, via: [hubName], legs, hours: tenths / 10, km, notes }, minutes };
}

/** The graph's fastest route when it changes trains two or more times, rebuilt from its node path. */
function multiChangeOption(from: RailPlace, to: RailPlace, path: string[], byId: Map<string, Destination>): RailOption | null {
  const nameOf = (id: string): string => byId.get(id)?.name ?? railNodeName(id);
  const legs: RailOptionLeg[] = [];
  let minutes = 0;
  for (let i = 1; i < path.length; i++) {
    const h = railLinkHours(path[i - 1], path[i]);
    if (h === undefined) return null;
    minutes += Math.round(h * 60) + (i > 1 ? RAIL_CHANGE_MINUTES : 0);
    legs.push(leg(nameOf(path[i - 1]), nameOf(path[i]), path[i - 1], path[i], h));
  }
  const viaIds = path.slice(1, -1);
  const via = viaIds.map(nameOf);
  const km = Math.max(
    legs.reduce((sum, l) => sum + l.km, 0),
    straightKm(from.id, to.id),
  );
  const notes = [`Allow about ${RAIL_CHANGE_MINUTES} min for each change at ${nameList(via)}.`];
  for (const id of viaIds) {
    if (!byId.has(id)) notes.push(`${railNodeName(id)} is a rail hub in the dataset, not a destination city.`);
  }
  return { changes: via.length, via, legs, hours: Math.round(minutes / 6) / 10, km, notes };
}

/**
 * Rail options between two cities: direct links first, then every one-change route via a hub with a
 * direct link to both, fastest first (ties by hub name), cut to `limit`. Nothing is invented: each
 * leg is a shipped direct link and its hours come straight from RAIL_LINKS.
 */
export function railOptions(params: RailOptionsParams, dests: Destination[] = allDestinations()): RailOptionsResult {
  const fromText = typeof params.from === 'string' ? params.from.trim() : '';
  if (!fromText) throw new PlanError('Give a city to start from, for example London.');
  const toText = typeof params.to === 'string' ? params.to.trim() : '';
  if (!toText) throw new PlanError('Give a destination city, for example Paris.');

  const limit = params.limit === undefined ? RAIL_OPTIONS_DEFAULT_LIMIT : params.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > RAIL_OPTIONS_MAX_LIMIT) {
    throw new PlanError(`limit must be a whole number from 1 to ${RAIL_OPTIONS_MAX_LIMIT}.`);
  }

  const byId = new Map(dests.map((d) => [d.id, d]));
  const a = resolvePlace(fromText, dests);
  const b = resolvePlace(toText, dests);
  const from = a.place;
  const to = b.place;
  const notes = [...new Set([...a.notes, ...b.notes])];

  if (from.id === to.id) {
    return { kind: 'rail-options', status: 'same-city', from, to, limit, options: [], totalOneChange: 0, ...(notes.length ? { notes } : {}) };
  }

  const onFrom = railNeighbours(from.id).length > 0;
  const onTo = railNeighbours(to.id).length > 0;
  const netFrom = networkOf(from.id, byId);
  const netTo = networkOf(to.id, byId);
  const cov = railCoverage(dests);
  const coverageText = `the dataset carries rail for ${cov.cities} destination cities in ${nameList(cov.networks)}`;

  if (!onFrom || !onTo || netFrom !== netTo) {
    if (!onFrom && !onTo) {
      notes.push(`No rail route is carried between ${from.name} and ${to.name}: neither is on a rail network in the dataset (${coverageText}).`);
    } else if (!onFrom || !onTo) {
      const off = onFrom ? to : from;
      const on = onFrom ? from : to;
      const offNet = onFrom ? netTo : netFrom;
      notes.push(
        offNet
          ? `No rail route is carried between ${from.name} and ${to.name}: ${off.name} is on the ${netLabel(offNet)} network but the dataset carries no rail links for it yet.`
          : `No rail route is carried between ${from.name} and ${to.name}: ${off.name} is not on a rail network in the dataset (${coverageText}).`,
      );
      notes.push(reachNote(on, dests, byId));
    } else {
      notes.push(
        `No rail route is carried between ${from.name} and ${to.name}: ${from.name} is on the ${netLabel(netFrom)} network and ${to.name} is on the ${netLabel(netTo)} network, and the dataset has no rail link between the two networks.`,
      );
      notes.push(reachNote(from, dests, byId), reachNote(to, dests, byId));
    }
    return { kind: 'rail-options', status: 'no-route', from, to, limit, options: [], totalOneChange: 0, notes };
  }

  const path = railPath(from.id, to.id);
  if (!path) {
    notes.push(
      `No rail route is carried between ${from.name} and ${to.name}: both are on the ${netLabel(netFrom)} network, but the rail graph has no route between them.`,
      reachNote(from, dests, byId),
    );
    return { kind: 'rail-options', status: 'no-route', from, to, limit, options: [], totalOneChange: 0, notes };
  }

  const directHours = railLinkHours(from.id, to.id);
  const options: RailOption[] = [];
  if (directHours !== undefined) options.push(directOption(from, to, directHours));

  // One change: every common neighbour with a direct link to both ends (the graph only has such links).
  const toNeighbours = new Set(railNeighbours(to.id));
  const hubs = railNeighbours(from.id).filter((h) => h !== from.id && h !== to.id && toNeighbours.has(h));
  const nameOf = (id: string): string => byId.get(id)?.name ?? railNodeName(id);
  const oneChange = hubs
    .map((h) => ({ hub: h, hubName: nameOf(h), built: oneChangeOption(from, to, h, nameOf(h), directHours, byId) }))
    .filter((x): x is { hub: string; hubName: string; built: { option: RailOption; minutes: number } } => x.built !== null)
    .sort((x, y) => x.built.minutes - y.built.minutes || x.hubName.localeCompare(y.hubName) || x.hub.localeCompare(y.hub));
  const totalOneChange = oneChange.length;
  for (const x of oneChange.slice(0, limit)) options.push(x.built.option);

  const route = railRoute(from.id, to.id);
  const fastest =
    route && route.via.length >= 2 ? (multiChangeOption(from, to, path, byId) ?? undefined) : undefined;

  if (totalOneChange > options.filter((o) => o.changes === 1).length) {
    const shown = options.filter((o) => o.changes === 1).length;
    notes.push(
      `Showing the ${shown} fastest of ${totalOneChange} one-change routes in the dataset (limit ${limit}, up to ${RAIL_OPTIONS_MAX_LIMIT})${limit < RAIL_OPTIONS_MAX_LIMIT ? '; raise limit to see more' : ''}.`,
    );
  }
  if (fastest && options.length) {
    notes.push(
      `The fastest route on the rail graph needs ${countWord(fastest.changes)} changes (via ${nameList(fastest.via)}) and takes ${hoursText(fastest.hours)} h (${fastest.km} km); it is not a direct or one-change route.`,
    );
  }

  if (!options.length) {
    // No direct link and no one-change route; a route exists (the path was found), so it has 2+ changes.
    return {
      kind: 'rail-options',
      status: 'changes-only',
      from,
      to,
      limit,
      options: [],
      totalOneChange: 0,
      ...(fastest ? { fastest } : {}),
      ...(notes.length ? { notes } : {}),
    };
  }
  return {
    kind: 'rail-options',
    status: 'ok',
    from,
    to,
    limit,
    options,
    totalOneChange,
    ...(fastest ? { fastest } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

/** One numbered route line, from its fields alone. */
function routeLine(o: RailOption, i: number): string {
  const n = i + 1;
  const tail = o.notes.length ? ` ${o.notes.join(' ')}` : '';
  if (o.changes === 0) {
    const l = o.legs[0];
    return `${n}. Direct: ${l.from} to ${l.to}, ${hoursText(o.hours)} h, ${o.km} km.${tail}`;
  }
  if (o.changes === 1) {
    const [a, b] = o.legs;
    return `${n}. One change at ${o.via[0]}: ${a.from} to ${a.to} (${hoursText(a.hours)} h), then ${b.from} to ${b.to} (${hoursText(b.hours)} h); ${hoursText(o.hours)} h on the rails including ${RAIL_CHANGE_MINUTES} min for the change, ${o.km} km.${tail}`;
  }
  const legs = o.legs.map((l) => `${l.from} to ${l.to} (${hoursText(l.hours)} h)`).join(', ');
  return `${n}. ${cap(countWord(o.changes))} changes at ${nameList(o.via)}: ${legs}; ${hoursText(o.hours)} h on the rails including ${RAIL_CHANGE_MINUTES} min per change, ${o.km} km.${tail}`;
}

/** Plain-text answer for hosts without MCP Apps; the same figures are in structuredContent. */
export function railOptionsSummary(r: RailOptionsResult): string {
  const from = r.from.name;
  const to = r.to.name;
  const notes = r.notes ?? [];
  if (r.status === 'same-city') {
    return [`Same city: both names are ${from}, so there is no rail journey to plan. Pick two different cities.`, ...notes, DISCLAIMER].join('\n');
  }
  if (r.status === 'no-route') {
    const times = notes.some((n) => /rail graph reaches/.test(n));
    return [`No rail route from ${from} to ${to} in the dataset.`, ...notes, ...(times ? [RAIL_OPTIONS_NOTE] : []), DISCLAIMER].join('\n');
  }
  if (r.status === 'changes-only') {
    const head = `No direct service or one-change rail route from ${from} to ${to} in the dataset.`;
    if (!r.fastest) return [head, ...notes, RAIL_OPTIONS_NOTE, DISCLAIMER].join('\n');
    return [
      `${head} The fastest route on the rail graph needs ${countWord(r.fastest.changes)} changes:`,
      routeLine(r.fastest, 0),
      ...notes,
      RAIL_OPTIONS_NOTE,
      DISCLAIMER,
    ].join('\n');
  }
  const lines = [`Rail options from ${from} to ${to}, direct links first, then one-change routes, fastest first:`];
  r.options.forEach((o, i) => lines.push(routeLine(o, i)));
  lines.push(...notes, RAIL_OPTIONS_NOTE, DISCLAIMER);
  return lines.join('\n');
}
