// `tripcanvas-mcp plan ...` (index.ts hands over before the server starts): plan a trip from the
// terminal with the same engine and dataset as the MCP tools, print the Markdown itinerary, and
// optionally write the iCalendar file (`--ics <file>`) to import into any calendar app or the
// printable HTML page (`--html <file>`). The terminal is wired in index.ts; tests pass their own io.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportTrip, tripToHtml, tripToIcs, tripToMarkdown } from './engine/export.js';
import { MAX_DAYS, PlanError, planTrip, type PlanInput } from './engine/planner.js';
import type { BudgetTier, Pace } from './types.js';

export const PLAN_USAGE = `Usage: tripcanvas-mcp plan [options] [cities...]

Plan a trip from the command line and print the itinerary as Markdown.

Options:
  --destinations <list>  Cities to visit, such as "Kyoto, Osaka" or "Tokyo and Kyoto" (cities may also be arguments)
  --days <n>             Trip length (default: the ideal stay per city)
  --start-date <date>    First day, YYYY-MM-DD (needed for --ics)
  --travelers <n>        Number of people (default 2)
  --style <tier>         budget, mid or luxury
  --budget <usd>         Total budget for the whole group, in US dollars
  --pace <pace>          relaxed, balanced or packed
  --interests <list>     Such as "food, history"
  --travel-mode <mode>   auto or train
  --month <1-12>         Travel month when no start date is known
  --ics <file>           Also write the trip as an iCalendar (.ics) file; "-" prints the calendar instead of Markdown
  --html <file>          Also write the trip as a self-contained printable HTML page; "-" prints the page instead of Markdown
  --json                 Print the full trip as JSON instead of Markdown
  -h, --help             Show this help

Examples:
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --ics kyoto.ics
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --html kyoto.html
  tripcanvas-mcp plan Lisbon --days 4 --start-date 2027-05-10 --interests food --budget 2000
  tripcanvas-mcp plan Tokyo --days 3 --json > trip.json`;

export interface PlanCliOptions {
  input: PlanInput;
  /** Where to write the calendar: a file path, or '-' for stdout. */
  ics?: string;
  /** Where to write the printable HTML page: a file path, or '-' for stdout. */
  html?: string;
  json: boolean;
}

export interface PlanCliIo {
  cwd: string;
  out: (text: string) => void;
  err: (text: string) => void;
  writeFile?: (path: string, text: string) => void;
}

export function realPlanIo(): PlanCliIo {
  return { cwd: process.cwd(), out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIERS: readonly BudgetTier[] = ['budget', 'mid', 'luxury'];
const PACES: readonly Pace[] = ['relaxed', 'balanced', 'packed'];
const VALUE_FLAGS = new Set([
  '--destinations',
  '-d',
  '--days',
  '--start-date',
  '--startDate',
  '--travelers',
  '--style',
  '--budget',
  '--budget-usd',
  '--pace',
  '--interests',
  '--travel-mode',
  '--month',
  '--ics',
  '--html',
]);

class UsageError extends Error {}

function intFlag(name: string, raw: string, min: number, max: number): number {
  if (!/^-?\d+$/.test(raw)) throw new UsageError(`${name} needs a whole number, not "${raw}"`);
  const n = Number(raw);
  if (n < min || n > max) throw new UsageError(`${name} must be from ${min} to ${max}`);
  return n;
}

/** Reads the plan flags. Throws UsageError with a plain message; help comes back as `help`. */
export function parsePlanArgs(args: string[]): PlanCliOptions | { help: true } {
  const cities: string[] = [];
  const opts: PlanCliOptions = { input: { destinations: '' }, json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '-h' || arg === '--help') return { help: true };
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (!arg.startsWith('-') || arg === '-') {
      cities.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    if (!VALUE_FLAGS.has(name)) throw new UsageError(`unknown option "${name}"`);
    let value: string | undefined;
    if (eq > 0) value = arg.slice(eq + 1);
    else {
      value = args[++i];
      if (value === undefined) throw new UsageError(`${name} needs a value`);
    }
    if (value === '') throw new UsageError(`${name} needs a value`);
    switch (name) {
      case '--destinations':
      case '-d':
        cities.push(value);
        break;
      case '--days':
        opts.input.days = intFlag(name, value, 1, MAX_DAYS);
        break;
      case '--start-date':
      case '--startDate': {
        if (!DATE_RE.test(value)) throw new UsageError(`${name} must be a date as YYYY-MM-DD, not "${value}"`);
        const d = new Date(`${value}T00:00:00Z`);
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new UsageError(`${name}: ${value} is not a real date`);
        opts.input.startDate = value;
        break;
      }
      case '--travelers':
        opts.input.travelers = intFlag(name, value, 1, 12);
        break;
      case '--style':
        if (!TIERS.includes(value as BudgetTier)) throw new UsageError(`${name} must be budget, mid or luxury, not "${value}"`);
        opts.input.style = value as BudgetTier;
        break;
      case '--budget':
      case '--budget-usd': {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) throw new UsageError(`${name} needs a positive number of US dollars, not "${value}"`);
        opts.input.budgetUSD = n;
        break;
      }
      case '--pace':
        if (!PACES.includes(value as Pace)) throw new UsageError(`${name} must be relaxed, balanced or packed, not "${value}"`);
        opts.input.pace = value as Pace;
        break;
      case '--interests':
        opts.input.interests = value;
        break;
      case '--travel-mode':
        if (value !== 'auto' && value !== 'train') throw new UsageError(`${name} must be auto or train, not "${value}"`);
        opts.input.travelMode = value;
        break;
      case '--month':
        opts.input.month = intFlag(name, value, 1, 12);
        break;
      case '--ics':
        opts.ics = value;
        break;
      case '--html':
        opts.html = value;
        break;
    }
  }
  if (opts.ics === '-' && opts.html === '-') throw new UsageError('--ics - and --html - cannot both print to stdout; send one to a file');
  const destinations = cities.join(', ');
  if (!destinations) throw new UsageError('give at least one city: tripcanvas-mcp plan "Kyoto, Osaka" --days 5');
  opts.input.destinations = destinations;
  return opts;
}

/** Runs `plan <args>`. Returns the process exit code: 0 ok, 1 write failed, 2 bad usage or no plan. */
export function planMain(args: string[], io: PlanCliIo = realPlanIo()): number {
  let parsed: PlanCliOptions | { help: true };
  try {
    parsed = parsePlanArgs(args);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.err(`tripcanvas plan: ${error.message}\n\n${PLAN_USAGE}\n`);
    return 2;
  }
  if ('help' in parsed) {
    io.out(`${PLAN_USAGE}\n`);
    return 0;
  }
  let trip;
  let ics: string | undefined;
  let html: string | undefined;
  try {
    trip = planTrip(parsed.input);
    // exportTrip checks the start date the same way the export_trip tool does.
    if (parsed.ics && parsed.ics !== '-') ics = exportTrip(trip, 'ics').text;
    if (parsed.ics === '-') ics = tripToIcs(trip);
    if (parsed.html) html = tripToHtml(trip);
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    io.err(`tripcanvas plan: ${error.message}${error.suggestions.length ? ` Did you mean: ${error.suggestions.join(', ')}?` : ''}\n`);
    return 2;
  }
  // Files first, so `--ics trip.ics --html -` writes the calendar and prints the page.
  const write = io.writeFile ?? ((p: string, t: string) => writeFileSync(p, t, 'utf8'));
  if (parsed.ics && parsed.ics !== '-') {
    try {
      write(resolve(io.cwd, parsed.ics), ics!);
    } catch (error) {
      io.err(`tripcanvas plan: cannot write ${parsed.ics}: ${(error as Error).message}\n`);
      return 1;
    }
    io.err(`Wrote ${parsed.ics}: ${trip.days.length} all-day event${trip.days.length === 1 ? '' : 's'}, ${Buffer.byteLength(ics!)} bytes.\n`);
  }
  if (parsed.html && parsed.html !== '-') {
    try {
      write(resolve(io.cwd, parsed.html), html!);
    } catch (error) {
      io.err(`tripcanvas plan: cannot write ${parsed.html}: ${(error as Error).message}\n`);
      return 1;
    }
    io.err(`Wrote ${parsed.html}: printable HTML, ${trip.days.length} day${trip.days.length === 1 ? '' : 's'}, ${Buffer.byteLength(html!)} bytes.\n`);
  }
  // parsePlanArgs refuses `--ics - --html -`, so at most one of them goes to stdout.
  if (parsed.ics === '-') {
    io.out(ics!);
    return 0;
  }
  if (parsed.html === '-') {
    io.out(html!);
    return 0;
  }
  io.out(parsed.json ? `${JSON.stringify(trip, null, 2)}\n` : `${tripToMarkdown(trip)}\n`);
  return 0;
}
