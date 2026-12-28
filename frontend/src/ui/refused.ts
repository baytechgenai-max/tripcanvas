// When the chat app refuses the view's own call. A host can refuse a call by policy rather than
// fail to reach the server: DeepSeek Harness with dsh-mcp-apps refuses by default
// (`Tool "plan_trip" is not permitted for this session`) and, under `approve`, once the chat turn
// is over (`Cannot request approval while agent "…" is idle`); a host that does not pass the view's
// calls on at all answers JSON-RPC -32601 "Method not found". Showing that raw text left the
// traveller guessing; the view says what happened and what to do instead. The same wording and
// the same dsh pattern as FounderKit and Baton (2026-12-21).
import type { Trip } from '../../../backend/src/types';
import type { MoveRequest } from './types';
import { monthName } from './dom';

/** dsh-mcp-apps 0.3.1's refusals (read and seen 2026-12-21), shared with FounderKit and Baton. */
const DSH = /not permitted for this session|cannot request approval|rejected by approval policy|approval request .* was cancelled|approval service is unavailable/i;
/** Wordings other hosts use for a call they do not allow or do not route (case-insensitive). */
const GENERIC =
  /permission denied|\bnot permitted\b|\b(denied|declined|rejected|refused) by (the )?user\b|\buser (denied|declined|rejected|refused)\b|\btool calls? (are|is) (disabled|blocked|not allowed)\b|\bmethod not found\b|no oncalltool handler|host does not support/i;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err ?? '')).trim();

/**
 * True when a thrown call failure is the chat app refusing (or not routing) the view's call.
 * The server's own failures do not match: they arrive as `isError` results (never thrown), or as
 * JSON-RPC errors such as -32602 (invalid arguments), -32603 (internal error) or -32001 (timeout).
 */
export function isRefusedCall(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null && 'code' in err ? Number((err as { code: unknown }).code) : undefined;
  // tools/call is a method every MCP server has: "not found" means the host does not pass it on.
  if (code === -32601) return true;
  // The server read the call and rejected its arguments, or it timed out: not the host's doing.
  if (code === -32602 || code === -32001) return false;
  const message = messageOf(err);
  return DSH.test(message) || GENERIC.test(message);
}

/**
 * What the view says for a refused call. `ask` is what to type in the chat instead, in the
 * traveller's words ("re-plan with the Budget tier"). The host's own words follow in brackets,
 * cut to 160 characters.
 */
export function refusedText(err: unknown, ask: string): string {
  const raw = messageOf(err);
  const said = raw ? ` (${raw.length > 160 ? `${raw.slice(0, 159)}…` : raw})` : '';
  return `The chat app did not let this view call TripCanvas, so nothing changed${said}. Ask in the chat instead, for example "${ask}", or allow this app's tool calls in the chat app's settings (DeepSeek Harness: allowAppToolCalls: allow).`;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What to ask the assistant for instead of a re-plan with `patch` (a switch, a stepper, a removal). */
export function replanAsk(patch: Record<string, unknown>, t: Trip): string {
  if (typeof patch.style === 'string') return `re-plan with the ${cap(patch.style)} tier`;
  if (typeof patch.pace === 'string') return `re-plan at a ${cap(patch.pace)} pace`;
  if (patch.travelMode === 'train') return 're-plan by train between cities';
  if (typeof patch.travelMode === 'string') return 're-plan with the quickest way between cities';
  if (Array.isArray(patch.excludePois)) {
    const id = patch.excludePois.find((x) => !t.request.excludePois.includes(x as string));
    const stop = t.days.flatMap((d) => d.stops).find((s) => s.poiId === id);
    return stop ? `re-plan without ${stop.name}` : 'put back the stops I removed';
  }
  if (Array.isArray(patch.mustSee)) {
    const next = (patch.mustSee as unknown[]).filter((x): x is string => typeof x === 'string');
    const was = Array.isArray(t.request.mustSee) ? t.request.mustSee : [];
    const named = (key: string): string =>
      t.days.flatMap((d) => d.stops).find((s) => s.poiId === key || s.name.toLowerCase() === key.toLowerCase())?.name ?? key;
    const added = next.find((x) => !was.includes(x));
    if (added) return `pin ${named(added)} as a must-see`;
    const removed = was.find((x) => !next.includes(x));
    if (removed) return `unpin ${named(removed)} as a must-see`;
  }
  if (Array.isArray(patch.destinations)) {
    const next = patch.destinations as Trip['request']['destinations'];
    for (const [i, x] of next.entries()) {
      const city = t.cities.find((c) => c.id === x.query) ?? t.cities.find((c) => c.name === x.query);
      const was = t.request.destinations[i]?.days ?? city?.days;
      if (x.days === undefined || was === undefined || x.days === was) continue;
      const name = city?.name ?? x.query;
      return x.days > was ? `add a day in ${name}` : `make the stay in ${name} one day shorter`;
    }
  }
  return 're-plan the trip';
}

/** What to ask for instead of moving a stop or a day (the reorder switch). */
export function moveAsk(m: MoveRequest, t: Trip): string {
  if (m.kind === 'day') return `move day ${m.day} to day ${m.to}`;
  const stop = t.days.find((d) => d.day === m.day)?.stops[m.from];
  return stop ? `move ${stop.name} to stop ${m.to + 1} on day ${m.day}` : `change the order of day ${m.day}`;
}

/** What to ask for instead of a call from the Explore view: a card's plan button, or a filter. */
export function exploreAsk(name: string, args: Record<string, unknown>, cityName?: string): string {
  if (name === 'plan_trip') {
    const days = typeof args.days === 'number' ? `${args.days} days` : 'a trip';
    return `plan ${days} in ${cityName ?? 'that city'}`;
  }
  const month = typeof args.month === 'number' && args.month >= 1 && args.month <= 12 ? ` in ${monthName(args.month)}` : '';
  const region = typeof args.region === 'string' && args.region ? ` in ${cap(args.region)}` : '';
  return `show where to go${region}${month}`;
}
