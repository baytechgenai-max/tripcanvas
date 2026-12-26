// Split costs (round 39): divide a trip cost among travellers in integer cents. The cost is one
// total or a list of named categories whose amounts add up to it; travellers are names or a count
// (numbered Traveller 1, Traveller 2, ...); optional custom weights (`shares`) and optional who
// paid how much (`paidBy`). Every person gets their share, what they paid and their balance (owes
// or is owed), and when payments are recorded the answer adds the settle-up transfers (greedy:
// largest debtor pays largest creditor first, so at most one transfer fewer than people with a
// balance). All arithmetic is in integer cents: leftover cents go to the largest fractional
// remainders, ties to the earlier traveller in the list, so the shares always add up to the total.
// Pure logic, no I/O, no dataset.
import type { SplitCategory, SplitCostsResult, SplitPerson, SplitTransfer } from '../types.js';
import { clip, echoList, plain } from './echo.js';
import { PlanError } from './planner.js';

/** Most travellers in one split. */
export const SPLIT_MAX_TRAVELLERS = 20;
/** Most categories in one split. */
export const SPLIT_MAX_CATEGORIES = 20;
/** Longest traveller or category name. */
export const SPLIT_NAME_MAX = 60;
/** Most a single amount (total, category, payment) may be, in cents: $10,000,000. */
export const SPLIT_MAX_CENTS = 1_000_000_000;
export const SPLIT_MAX_USD = SPLIT_MAX_CENTS / 100;
/** Weights are read to six decimal places and kept as whole millionths. */
export const SPLIT_WEIGHT_SCALE = 1_000_000;
export const SPLIT_MAX_WEIGHT = 1_000_000;

/** How cents are shared, said once in every text answer. */
export const SPLIT_NOTE =
  'Amounts are in US dollars. All arithmetic is in whole cents: leftover cents go to the largest fractional remainders, ties to the earlier traveller in the list, so the shares always add up to the total.';

export interface SplitCategoryParam {
  name?: string;
  amount: number | string;
}

export interface SplitCostsParams {
  /** The cost to split in US dollars, as a number or text such as "$1,200.50". Give total or categories, not both. */
  total?: number | string;
  /** The cost broken into named parts; their amounts are added up and split. */
  categories?: SplitCategoryParam[];
  /** Traveller names as a list or as text ("Ana, Ben and Cy"), or a count (Traveller 1, Traveller 2, ...). */
  travellers: string | string[] | number;
  /** Custom weights by traveller name; a traveller not listed counts as 1, and weight 0 pays nothing. */
  shares?: Record<string, number | string>;
  /** How much each traveller has already paid, by name; unlisted travellers paid 0, and the amounts must add up to the total. */
  paidBy?: Record<string, number | string>;
}

/** Split free text on commas, semicolons, ampersands, plus signs and the word "and". */
const splitList = (s: string): string[] =>
  s
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((x) => plain(x))
    .filter(Boolean);

/** `$1,234.50`, `$33.34`, `$0`, `-$12` — whole dollars lose the `.00`; fractions always show two digits. */
export function formatSplitCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  const frac = abs % 100;
  return frac === 0 ? `${sign}$${whole}` : `${sign}$${whole}.${String(frac).padStart(2, '0')}`;
}

const money = formatSplitCents;

const shown = (input: unknown): string => {
  if (typeof input === 'string') return `"${clip(input, 30)}"`;
  if (typeof input === 'number') return String(input);
  return typeof input;
};

/**
 * A dollar amount as integer cents. Accepts a number or text such as "$1,200.50" (plain digits,
 * or proper thousands groups of three after the first group, with optional leading $ and up to two
 * decimal places). Zero is allowed; negative, fractional cents, misplaced commas or spaces inside
 * the digits, and anything over $10,000,000 are refused.
 */
export function parseSplitCents(input: unknown, label: string): number {
  let n: number | undefined;
  if (typeof input === 'number') n = input;
  else if (typeof input === 'string') {
    const digits = plain(input).replace(/^\$\s*/, '');
    if (/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(digits)) n = Number(digits.replace(/,/g, ''));
  }
  const bad =
    `${label} must be an amount in US dollars from 0 to ${SPLIT_MAX_USD} with at most two decimal places, such as 1200.50` +
    `${input === undefined || input === null ? '' : ` (got ${shown(input)})`}.`;
  if (n === undefined || !Number.isFinite(n) || n < 0 || n > SPLIT_MAX_USD) throw new PlanError(bad);
  const scaled = n * 100;
  const rounded = Math.round(scaled);
  // A float such as 19.99 * 100 is 1998.9999999999998: allow float noise, refuse real sub-cent values.
  if (Math.abs(scaled - rounded) > 1e-5) throw new PlanError(bad);
  return rounded === 0 ? 0 : rounded;
}

/** A share weight as a number and as whole millionths (so allocation is exact integer arithmetic). */
export function parseSplitWeight(input: unknown, label: string): { weight: number; micro: bigint } {
  let n: number | undefined;
  if (typeof input === 'number') n = input;
  else if (typeof input === 'string') {
    const cleaned = plain(input);
    if (/^\d+(?:\.\d+)?$/.test(cleaned)) n = Number(cleaned);
  }
  const bad =
    `${label} must be a weight from 0 to ${SPLIT_MAX_WEIGHT} with at most six decimal places, such as 2` +
    `${input === undefined || input === null ? '' : ` (got ${shown(input)})`}.`;
  if (n === undefined || !Number.isFinite(n) || n < 0 || n > SPLIT_MAX_WEIGHT) throw new PlanError(bad);
  const scaled = n * SPLIT_WEIGHT_SCALE;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-3) throw new PlanError(bad);
  return { weight: rounded / SPLIT_WEIGHT_SCALE, micro: BigInt(rounded) };
}

/** Travellers as names in order: a count becomes Traveller 1, Traveller 2, ...; names must be distinct. */
function readTravellers(raw: unknown): string[] {
  let names: string[];
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 1 || raw > SPLIT_MAX_TRAVELLERS) {
      throw new PlanError(`travellers as a count must be a whole number from 1 to ${SPLIT_MAX_TRAVELLERS} (got ${shown(raw)}).`);
    }
    names = Array.from({ length: raw }, (_, i) => `Traveller ${i + 1}`);
  } else if (typeof raw === 'string') {
    names = splitList(plain(raw));
  } else if (Array.isArray(raw)) {
    names = [];
    for (const item of raw) {
      if (typeof item !== 'string') throw new PlanError(`travellers names must be text, such as "Ana" (got ${shown(item)}).`);
      const s = plain(item);
      if (!s) throw new PlanError('Traveller names cannot be blank.');
      names.push(s);
    }
  } else {
    throw new PlanError(`Give travellers: names such as ["Ana", "Ben"], text like "Ana and Ben", or a count such as 4 (1 to ${SPLIT_MAX_TRAVELLERS}).`);
  }
  if (!names.length) {
    throw new PlanError(`Give at least one traveller (1 to ${SPLIT_MAX_TRAVELLERS}), as names or a count.`);
  }
  if (names.length > SPLIT_MAX_TRAVELLERS) {
    throw new PlanError(`Too many travellers: at most ${SPLIT_MAX_TRAVELLERS}, got ${names.length}.`);
  }
  const seen = new Map<string, string>();
  for (const name of names) {
    if (name.length > SPLIT_NAME_MAX) {
      throw new PlanError(`Traveller names can be at most ${SPLIT_NAME_MAX} characters: "${clip(name)}" is too long.`);
    }
    const key = name.toLowerCase();
    const prev = seen.get(key);
    if (prev !== undefined) {
      throw new PlanError(`Travellers must have different names: "${clip(prev)}" was listed twice.`);
    }
    seen.set(key, name);
  }
  return names;
}

/**
 * A { name: value } map (shares or paidBy) as traveller index -> value. Names match the travellers
 * ignoring case and surrounding spaces; an unknown name, a blank name or the same traveller listed
 * twice is a PlanError naming the travellers.
 */
function readNameMap(raw: unknown, field: 'shares' | 'paidBy', names: string[]): Map<number, unknown> {
  if (raw === undefined || raw === null) return new Map();
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PlanError(`${field} must map traveller names to numbers, such as {"${clip(names[0], 20)}": 2}.`);
  }
  const index = new Map(names.map((n, i) => [n.toLowerCase(), i] as const));
  const out = new Map<number, unknown>();
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const name = plain(key);
    if (!name) throw new PlanError(`${field} has a blank traveller name.`);
    const i = index.get(name.toLowerCase());
    if (i === undefined) {
      throw new PlanError(`${field} names a traveller who is not in travellers: "${clip(key)}". Travellers: ${echoList(names, { quote: false })}.`);
    }
    if (out.has(i)) throw new PlanError(`${field} lists ${names[i]} more than once.`);
    out.set(i, value);
  }
  return out;
}

/**
 * Split totalCents by integer weights (whole millionths, all zero would be refused): every share is
 * floor(total * weight / sum of weights), and the leftover cents go one each to the largest
 * fractional remainders, ties to the earlier traveller. The shares always add up to totalCents.
 */
export function allocateCents(totalCents: number, weights: bigint[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) throw new PlanError('At least one traveller must have a share above zero.');
  const total = BigInt(totalCents);
  const base: bigint[] = [];
  const remainder: bigint[] = [];
  for (const w of weights) {
    base.push((total * w) / sum);
    remainder.push((total * w) % sum);
  }
  let left = total - base.reduce((a, b) => a + b, 0n);
  const order = weights.map((_, i) => i).sort((a, b) => (remainder[a] > remainder[b] ? -1 : remainder[a] < remainder[b] ? 1 : a - b));
  for (let k = 0; left > 0n && k < order.length; k++, left -= 1n) base[order[k]] += 1n;
  return base.map(Number);
}

/**
 * Settle-up transfers for a list of balances that add up to zero: while anyone owes, the largest
 * debtor pays the largest creditor (ties to the earlier traveller) as much as clears one of them.
 * Deterministic, and needs at most one transfer fewer than the people with a non-zero balance.
 */
export function settleUp(persons: ReadonlyArray<Pick<SplitPerson, 'name' | 'balanceCents'>>): SplitTransfer[] {
  const debtors = persons.map((p, i) => ({ name: p.name, cents: -p.balanceCents, i })).filter((d) => d.cents > 0);
  const creditors = persons.map((p, i) => ({ name: p.name, cents: p.balanceCents, i })).filter((c) => c.cents > 0);
  const transfers: SplitTransfer[] = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.cents - a.cents || a.i - b.i);
    creditors.sort((a, b) => b.cents - a.cents || a.i - b.i);
    const d = debtors[0];
    const c = creditors[0];
    const cents = Math.min(d.cents, c.cents);
    transfers.push({ from: d.name, to: c.name, cents });
    d.cents -= cents;
    c.cents -= cents;
    if (d.cents === 0) debtors.shift();
    if (c.cents === 0) creditors.shift();
  }
  return transfers;
}

/** Split a cost among travellers in integer cents; see the module comment for the rules. */
export function splitCosts(params: SplitCostsParams): SplitCostsResult {
  if (!params || typeof params !== 'object') {
    throw new PlanError('Give total (or categories) and travellers to split the cost.');
  }
  const names = readTravellers(params.travellers);

  // The total: one amount, or a list of named category amounts that add up to it.
  const hasTotal = params.total !== undefined && params.total !== null;
  const hasCategories = params.categories !== undefined && params.categories !== null;
  if (hasTotal && hasCategories) {
    throw new PlanError('Give either total or categories, not both: total for one amount, categories for a cost broken into parts.');
  }
  let totalCents: number;
  let categories: SplitCategory[] | undefined;
  if (hasCategories) {
    if (!Array.isArray(params.categories) || params.categories.length === 0) {
      throw new PlanError(`categories must be a list of 1 to ${SPLIT_MAX_CATEGORIES} { name, amount } items.`);
    }
    if (params.categories.length > SPLIT_MAX_CATEGORIES) {
      throw new PlanError(`Too many categories: at most ${SPLIT_MAX_CATEGORIES}, got ${params.categories.length}.`);
    }
    const cats: SplitCategory[] = [];
    let sum = 0;
    params.categories.forEach((c, i) => {
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        throw new PlanError(`categories[${i}] must be { name, amount }, such as { "name": "Stay", "amount": 600 }.`);
      }
      let name = `Category ${i + 1}`;
      if (c.name !== undefined && c.name !== null) {
        if (typeof c.name !== 'string') throw new PlanError(`categories[${i}].name must be text, such as "Stay".`);
        name = plain(c.name);
        if (!name) throw new PlanError(`categories[${i}].name cannot be blank.`);
        if (name.length > SPLIT_NAME_MAX) throw new PlanError(`categories[${i}].name can be at most ${SPLIT_NAME_MAX} characters.`);
      }
      const cents = parseSplitCents(c.amount, `categories[${i}].amount`);
      sum += cents;
      cats.push({ name, cents });
    });
    categories = cats;
    if (sum > SPLIT_MAX_CENTS) {
      throw new PlanError(`categories add up to more than the ${money(SPLIT_MAX_CENTS)} maximum.`);
    }
    totalCents = sum;
  } else if (hasTotal) {
    totalCents = parseSplitCents(params.total, 'total');
  } else {
    throw new PlanError('Give total: the cost to split in US dollars, such as 1200 (or categories, a list of named amounts such as Stay 600 and Food 360).');
  }

  // Custom weights: a traveller not listed counts as 1.
  const shareMap = readNameMap(params.shares, 'shares', names);
  const weights: number[] = names.map(() => 1);
  const micro: bigint[] = names.map(() => BigInt(SPLIT_WEIGHT_SCALE));
  for (const [i, value] of shareMap) {
    const w = parseSplitWeight(value, `shares["${clip(names[i], 20)}"]`);
    weights[i] = w.weight;
    micro[i] = w.micro;
  }
  const shareCents = allocateCents(totalCents, micro);

  // Payments: when paidBy is given it must add up to the total, so the balances sum to zero.
  const paymentsRecorded = params.paidBy !== undefined && params.paidBy !== null;
  const paidCents: number[] = names.map(() => 0);
  if (paymentsRecorded) {
    const paidMap = readNameMap(params.paidBy, 'paidBy', names);
    for (const [i, value] of paidMap) paidCents[i] = parseSplitCents(value, `paidBy["${clip(names[i], 20)}"]`);
    const paidSum = paidCents.reduce((a, b) => a + b, 0);
    if (paidSum !== totalCents) {
      const diff = Math.abs(totalCents - paidSum);
      throw new PlanError(
        `paidBy adds up to ${money(paidSum)} but the total is ${money(totalCents)} (${money(diff)} ${paidSum < totalCents ? 'more is still unpaid' : 'more was paid'}). paidBy must add up to the total: list what each traveller paid.`,
      );
    }
  }

  const travellers: SplitPerson[] = names.map((name, i) => {
    const balanceCents = paidCents[i] - shareCents[i];
    return {
      name,
      weight: weights[i],
      shareCents: shareCents[i],
      paidCents: paidCents[i],
      balanceCents,
      status: balanceCents < 0 ? 'owes' : balanceCents > 0 ? 'owed' : 'settled',
    };
  });
  const transfers = paymentsRecorded ? settleUp(travellers) : [];

  return {
    totalCents,
    totalUSD: totalCents / 100,
    ...(categories ? { categories } : {}),
    travellers,
    paymentsRecorded,
    transfers,
  };
}

/** Plain-text answer: the shares, who owes or is owed, and the settle-up transfers. */
export function splitCostsSummary(r: SplitCostsResult): string {
  const n = r.travellers.length;
  const custom = r.travellers.some((p) => p.weight !== 1);
  const how = custom ? `weights ${r.travellers.map((p) => `${p.name} ${p.weight}`).join(', ')}` : 'equal shares';
  const lines: string[] = [`Split of ${money(r.totalCents)} among ${n} ${n === 1 ? 'traveller' : 'travellers'}, ${how}:`];
  if (r.categories?.length) {
    lines.push(`Categories: ${r.categories.map((c) => `${c.name} ${money(c.cents)}`).join(', ')}.`);
  }
  lines.push('');
  for (const p of r.travellers) {
    let state: string;
    if (r.paymentsRecorded) {
      if (p.balanceCents < 0) state = `owes ${money(-p.balanceCents)}`;
      else if (p.balanceCents > 0) state = `is owed ${money(p.balanceCents)}`;
      else state = 'settled up';
    } else {
      state = p.shareCents > 0 ? `owes ${money(p.shareCents)}, not paid yet` : 'nothing to pay';
    }
    lines.push(`- ${p.name}: share ${money(p.shareCents)}, paid ${money(p.paidCents)} — ${state}`);
  }
  lines.push('');
  if (r.paymentsRecorded) {
    if (r.transfers.length) {
      lines.push(`Settle up in ${r.transfers.length} ${r.transfers.length === 1 ? 'transfer' : 'transfers'}:`);
      for (const t of r.transfers) lines.push(`- ${t.from} pays ${t.to} ${money(t.cents)}`);
    } else {
      lines.push('Nothing to settle: everyone has paid their share.');
    }
  } else {
    lines.push('No payments recorded: each traveller owes their share. Add paidBy (who paid how much) to get the settle-up transfers.');
  }
  lines.push('', SPLIT_NOTE);
  return lines.join('\n');
}
