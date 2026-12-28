// `tripcanvas-mcp plan ...` (index.ts hands over before the server starts): plan a trip from the
// terminal with the same engine and dataset as the MCP tools, print the Markdown itinerary,
// optionally write the iCalendar file (`--ics <file>`) to import into any calendar app, the CSV
// spreadsheet (`--csv <file>`, one row per stop) or the printable HTML page (`--html <file>`), and
// print a share link (`--share`) that reopens the same trip in the view; `--from-share <token>`
// plans from such a link instead of flags. The terminal is wired in index.ts; tests pass their own io.
import { closeSync, constants, lstatSync, openSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportTrip, tripToHtml, tripToMarkdown } from './engine/export.js';
import { MAX_DAYS, PlanError, planTrip, type PlanInput } from './engine/planner.js';
import { decodeShare, encodeShare, normalizeShareBase, planInputFromShare, shareRequestFromTrip, shareTokenFromText, shareUrl } from './share.js';
import type { BudgetTier, Pace } from './types.js';

export const PLAN_USAGE = `Usage: tripcanvas-mcp plan [options] [cities...]

Plan a trip from the command line and print the itinerary as Markdown.

Options:
  --destinations <list>  Cities to visit, such as "Kyoto, Osaka" or "Tokyo and Kyoto" (also -d; cities may also be arguments)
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
  --csv <file>           Also write the trip as a CSV spreadsheet (one row per stop); "-" prints the CSV instead of Markdown
  --html <file>          Also write the trip as a self-contained printable HTML page; "-" prints the page instead of Markdown
  --share                Print a share link (view.html#t=...) for this trip instead of the itinerary
  --base <url>           Base for the share link (default: https://tripcanvas-30u.pages.dev/)
  --from-share <token>   Plan the trip a share link carries (the token, the #t= part or the whole link), instead of flags
  --json                 Print the full trip as JSON instead of Markdown
  -h, --help             Show this help

Examples:
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --ics kyoto.ics
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --csv kyoto.csv
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --html kyoto.html
  tripcanvas-mcp plan "Kyoto, Osaka" --days 5 --start-date 2027-04-12 --share
  tripcanvas-mcp plan --from-share <token>
  tripcanvas-mcp plan Lisbon --days 4 --start-date 2027-05-10 --interests food --budget 2000
  tripcanvas-mcp plan Tokyo --days 3 --json > trip.json

Exit status: 0 when the plan was printed (or the link made), 1 when a file could not be written,
2 for a bad option or a trip that cannot be planned (the message says why, then this help).`;

export interface PlanCliOptions {
  input: PlanInput;
  /** Where to write the calendar: a file path, or '-' for stdout. */
  ics?: string;
  /** Where to write the CSV spreadsheet: a file path, or '-' for stdout. */
  csv?: string;
  /** Where to write the printable HTML page: a file path, or '-' for stdout. */
  html?: string;
  /** Print the share link instead of the itinerary. */
  share?: boolean;
  /** Normalised base for the share link (trailing slash); undefined uses the demo. */
  base?: string;
  /** A share link, its #t= fragment or its token: the trip to plan instead of the flags. */
  fromShare?: string;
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
  '--csv',
  '--html',
  '--base',
  '--from-share',
]);

class UsageError extends Error {}

/**
 * Writes a file at the path the user gave, without following symbolic links and without writing
 * to anything that is not a regular file. `writeFileSync` follows a link, so in a shared or
 * downloaded folder a planted `out.ics -> ~/.zshrc` redirected the write to its target; here the
 * link is refused instead. The open also passes O_NOFOLLOW where the platform has it, so a link
 * swapped in after the check fails too. An existing regular file is still overwritten in place.
 */
function writeFileSafely(path: string, text: string): void {
  let stat: ReturnType<typeof lstatSync> | undefined;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // lstat sees a dangling link too (the link itself), so a missing path is really missing.
  if (stat) {
    if (stat.isSymbolicLink()) throw new Error('ELOOP: refusing to write through a symbolic link');
    if (stat.isDirectory()) throw new Error('EISDIR: it is a directory');
    if (!stat.isFile()) throw new Error('EINVAL: refusing to write to something that is not a regular file');
  }
  const nofollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | nofollow, 0o666);
  try {
    const buf = Buffer.from(text, 'utf8');
    let off = 0;
    while (off < buf.length) off += writeSync(fd, buf, off, buf.length - off);
  } finally {
    closeSync(fd);
  }
}

/**
 * Why a write failed, in plain words: Node's own message ends with the absolute path it tried
 * (`ENOENT: no such file or directory, open '/some/abs/path/trip.ics'`), which the CLI printed. The
 * caller already names the file the user typed; this adds the reason and no local path.
 */
function writeErrorReason(error: unknown): string {
  const code = error && typeof (error as NodeJS.ErrnoException).code === 'string' ? (error as NodeJS.ErrnoException).code! : '';
  const words: Record<string, string> = {
    ENOENT: 'no such file or directory',
    EACCES: 'permission denied',
    EPERM: 'operation not permitted',
    EISDIR: 'it is a directory',
    ENOTDIR: 'a parent is not a directory',
    ENOSPC: 'no space left on device',
    EROFS: 'read-only file system',
    ELOOP: 'refusing to write through a symbolic link',
    ENAMETOOLONG: 'the path is too long',
    EINVAL: 'refusing to write to something that is not a regular file',
    EEXIST: 'file exists',
  };
  if (code && Object.hasOwn(words, code)) return `${code}: ${words[code]}`;
  if (error instanceof Error) return error.message.split('\n')[0]!;
  return String(error);
}

/**
 * True when a word given where a value belongs is really another option (`--ics --share`, `--days
 * --json`): the value is missing, not that flag. A bare `-` (stdout) and a negative number still
 * reach the flag's own check, which gives the better message (`--budget -5`).
 */
function optionLike(value: string): boolean {
  return value !== '-' && value.startsWith('-') && !/^-\d/.test(value);
}

function intFlag(name: string, raw: string, min: number, max: number): number {
  if (!/^-?\d+$/.test(raw)) throw new UsageError(`${name} needs a whole number, not "${raw}"`);
  const n = Number(raw);
  if (n < min || n > max) throw new UsageError(`${name} must be from ${min} to ${max}`);
  return n;
}

/** Reads the plan flags. Throws UsageError with a plain message; help comes back as `help`. */
export function parsePlanArgs(args: string[]): PlanCliOptions | { help: true } {
  const cities: string[] = [];
  /** Plan-input flags that --from-share cannot be combined with (the token already carries them). */
  const given: string[] = [];
  const opts: PlanCliOptions = { input: { destinations: '' }, json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '-h' || arg === '--help') return { help: true };
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (arg === '--share') {
      opts.share = true;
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
      // `--ics --share` is a missing value, not a file named "--share" (nor a silent --share).
      if (optionLike(value)) throw new UsageError(`${name} needs a value (got the option "${value}" instead)`);
    }
    if (value === '') throw new UsageError(`${name} needs a value`);
    switch (name) {
      case '--destinations':
      case '-d':
        cities.push(value);
        break;
      case '--days':
        given.push(name);
        opts.input.days = intFlag(name, value, 1, MAX_DAYS);
        break;
      case '--start-date':
      case '--startDate': {
        given.push(name);
        if (!DATE_RE.test(value)) throw new UsageError(`${name} must be a date as YYYY-MM-DD, not "${value}"`);
        const d = new Date(`${value}T00:00:00Z`);
        if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new UsageError(`${name}: ${value} is not a real date`);
        opts.input.startDate = value;
        break;
      }
      case '--travelers':
        given.push(name);
        opts.input.travelers = intFlag(name, value, 1, 12);
        break;
      case '--style':
        given.push(name);
        if (!TIERS.includes(value as BudgetTier)) throw new UsageError(`${name} must be budget, mid or luxury, not "${value}"`);
        opts.input.style = value as BudgetTier;
        break;
      case '--budget':
      case '--budget-usd': {
        given.push(name);
        // Plain dollars only: Number("0x10") is 16 and Number("1e3") is 1000, which nobody typed as a price.
        const n = /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
        if (!Number.isFinite(n) || n <= 0) throw new UsageError(`${name} needs a positive number of US dollars, not "${value}"`);
        opts.input.budgetUSD = n;
        break;
      }
      case '--pace':
        given.push(name);
        if (!PACES.includes(value as Pace)) throw new UsageError(`${name} must be relaxed, balanced or packed, not "${value}"`);
        opts.input.pace = value as Pace;
        break;
      case '--interests':
        given.push(name);
        opts.input.interests = value;
        break;
      case '--travel-mode':
        given.push(name);
        if (value !== 'auto' && value !== 'train') throw new UsageError(`${name} must be auto or train, not "${value}"`);
        opts.input.travelMode = value;
        break;
      case '--month':
        given.push(name);
        opts.input.month = intFlag(name, value, 1, 12);
        break;
      case '--ics':
        opts.ics = value;
        break;
      case '--csv':
        opts.csv = value;
        break;
      case '--html':
        opts.html = value;
        break;
      case '--base':
        try {
          opts.base = normalizeShareBase(value);
        } catch (error) {
          throw new UsageError((error as Error).message);
        }
        break;
      case '--from-share':
        opts.fromShare = value;
        break;
    }
  }
  const toStdout = [
    opts.ics === '-' ? '--ics' : null,
    opts.html === '-' ? '--html' : null,
    opts.csv === '-' ? '--csv' : null,
  ].filter((f): f is string => f !== null);
  if (toStdout.length > 1) {
    const names = toStdout.map((f) => `${f} -`);
    throw new UsageError(`${names.slice(0, -1).join(' and ')} and ${names[names.length - 1]} cannot both print to stdout; send one to a file`);
  }
  if (opts.json && toStdout.length) {
    throw new UsageError(`${toStdout[0]} - and --json cannot both print to stdout; leave out --json`);
  }
  if (opts.fromShare !== undefined) {
    // The token is the whole request: cities or planning flags beside it could only be ignored,
    // so they are refused rather than silently overridden.
    if (cities.length) throw new UsageError(`--from-share carries the cities already; leave out "${cities[0]}"`);
    if (given.length) throw new UsageError(`--from-share carries the trip already; leave out ${given[0]}`);
  } else {
    const destinations = cities.join(', ');
    if (!destinations) throw new UsageError('give at least one city: tripcanvas-mcp plan "Kyoto, Osaka" --days 5');
    opts.input.destinations = destinations;
  }
  if (opts.base !== undefined && !opts.share) throw new UsageError('--base only applies to a share link; add --share');
  if (opts.share && (opts.json || opts.ics === '-' || opts.html === '-' || opts.csv === '-')) {
    throw new UsageError('--share prints the link to stdout; leave out --json, --ics - and --html -');
  }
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
  // `--from-share` is the request: the token is read before planning, and a bad one stops here
  // rather than turning into a half-plan.
  let input = parsed.input;
  if (parsed.fromShare !== undefined) {
    const token = shareTokenFromText(parsed.fromShare);
    if (token === undefined) {
      io.err('tripcanvas plan: --from-share needs a share link with a #t= part, or the token itself.\n');
      return 2;
    }
    const decoded = decodeShare(token);
    if (!decoded.ok) {
      io.err(`tripcanvas plan: ${decoded.error}\n`);
      return 2;
    }
    input = planInputFromShare(decoded.request);
  }
  let trip;
  let ics: string | undefined;
  let csv: string | undefined;
  let html: string | undefined;
  let link: string | undefined;
  try {
    trip = planTrip(input);
    // exportTrip checks the start date the same way the export_trip tool does, for `--ics -` too
    // (an undated calendar would be an empty VCALENDAR with no events).
    if (parsed.ics) ics = exportTrip(trip, 'ics').text;
    // CSV needs no start date; exportTrip also refuses a trip with no stops (the tool's message).
    if (parsed.csv) csv = exportTrip(trip, 'csv').text;
    if (parsed.html) html = tripToHtml(trip);
    if (parsed.share) {
      try {
        link = shareUrl(encodeShare(shareRequestFromTrip(trip)), parsed.base);
      } catch (error) {
        io.err(`tripcanvas plan: cannot make a share link: ${(error as Error).message}\n`);
        return 2;
      }
    }
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    io.err(`tripcanvas plan: ${error.message}${error.suggestions.length ? ` Did you mean: ${error.suggestions.join(', ')}?` : ''}\n`);
    return 2;
  }
  // Files first, so `--ics trip.ics --html -` writes the calendar and prints the page.
  const write = io.writeFile ?? writeFileSafely;
  if (parsed.ics && parsed.ics !== '-') {
    try {
      write(resolve(io.cwd, parsed.ics), ics!);
    } catch (error) {
      io.err(`tripcanvas plan: cannot write ${parsed.ics}: ${writeErrorReason(error)}\n`);
      return 1;
    }
    io.err(`Wrote ${parsed.ics}: ${trip.days.length} all-day event${trip.days.length === 1 ? '' : 's'}, ${Buffer.byteLength(ics!)} bytes.\n`);
  }
  if (parsed.csv && parsed.csv !== '-') {
    try {
      write(resolve(io.cwd, parsed.csv), csv!);
    } catch (error) {
      io.err(`tripcanvas plan: cannot write ${parsed.csv}: ${writeErrorReason(error)}\n`);
      return 1;
    }
    io.err(`Wrote ${parsed.csv}: CSV, ${trip.totals.stops} stop${trip.totals.stops === 1 ? '' : 's'}, ${Buffer.byteLength(csv!)} bytes.\n`);
  }
  if (parsed.html && parsed.html !== '-') {
    try {
      write(resolve(io.cwd, parsed.html), html!);
    } catch (error) {
      io.err(`tripcanvas plan: cannot write ${parsed.html}: ${writeErrorReason(error)}\n`);
      return 1;
    }
    io.err(`Wrote ${parsed.html}: printable HTML, ${trip.days.length} day${trip.days.length === 1 ? '' : 's'}, ${Buffer.byteLength(html!)} bytes.\n`);
  }
  // parsePlanArgs refuses two of `--ics -`, `--html -` and `--csv -` (and `--share` beside any of
  // them), so at most one goes to stdout.
  if (parsed.share) {
    io.out(`${link}\n`);
    return 0;
  }
  if (parsed.ics === '-') {
    io.out(ics!);
    return 0;
  }
  if (parsed.csv === '-') {
    io.out(csv!);
    return 0;
  }
  if (parsed.html === '-') {
    io.out(html!);
    return 0;
  }
  io.out(parsed.json ? `${JSON.stringify(trip, null, 2)}\n` : `${tripToMarkdown(trip)}\n`);
  return 0;
}
