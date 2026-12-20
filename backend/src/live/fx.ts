// Live exchange rates from Frankfurter (frankfurter.dev): no key, no sign-up, open source (MIT),
// serving the euro foreign exchange reference rates the European Central Bank publishes each
// working day around 16:00 CET. The ECB covers about 30 currencies; any other is reported as
// unavailable rather than guessed.
import type { LiveFx, LiveFxRate, LiveTripInput } from '../types.js';
import { LiveError, type LiveHttp } from './http.js';

export const FRANKFURTER = {
  source: 'Frankfurter (European Central Bank reference rates)',
  sourceUrl: 'https://frankfurter.dev/',
  licence: 'ECB reference rates, free to reuse with the source named; Frankfurter is MIT-licensed',
  latest: 'https://api.frankfurter.dev/v1/latest',
};

/** The rates are published once a working day; six hours keeps a long session close to the latest. */
const FX_TTL = 6 * 60 * 60 * 1000;

const round = (n: number, places: number): number => Number(n.toFixed(places));
/** Four significant figures: 0.9312, 150.0, 1489. */
const sig4 = (n: number): number => Number(n.toPrecision(4));

export async function liveFx(http: LiveHttp, input: LiveTripInput, o: { now: number; url?: string }): Promise<LiveFx> {
  const wanted = [...new Set([...(input.currency ? [input.currency.toUpperCase()] : []), ...input.cities.map((c) => c.currency.toUpperCase())])].filter(
    (c) => c !== 'USD',
  );
  const head = {
    live: true as const,
    source: FRANKFURTER.source,
    sourceUrl: FRANKFURTER.sourceUrl,
    licence: FRANKFURTER.licence,
    credit: 'European Central Bank reference rates, via Frankfurter',
    base: 'USD' as const,
    ...(input.currency ? { requested: input.currency.toUpperCase() } : {}),
  };
  if (!wanted.length) {
    return { ...head, status: 'ok', fetchedAt: new Date(o.now).toISOString(), note: 'Every city in this trip uses US dollars.', rates: [] };
  }
  let rates: Record<string, unknown>;
  let rateDate: string | undefined;
  let fetchedAt: number;
  try {
    const got = await http.getJson<{ base?: unknown; date?: unknown; rates?: unknown }>(`${o.url ?? FRANKFURTER.latest}?base=USD`, FX_TTL);
    const v = got.value;
    if (!v || v.base !== 'USD' || typeof v.rates !== 'object' || v.rates === null) {
      throw new LiveError('the exchange-rate service sent an answer in an unexpected shape');
    }
    rates = v.rates as Record<string, unknown>;
    rateDate = typeof v.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : undefined;
    fetchedAt = got.fetchedAt;
  } catch (e) {
    const note = e instanceof LiveError ? e.message : 'the exchange rates could not be read';
    return {
      ...head,
      status: 'unavailable',
      fetchedAt: new Date(o.now).toISOString(),
      note,
      rates: wanted.map((currency) => ({ currency, status: 'unavailable', note })),
    };
  }
  const out: LiveFxRate[] = wanted.map((currency) => {
    const r = rates[currency];
    if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0) {
      return { currency, status: 'unavailable', note: 'not among the ECB reference rates' };
    }
    const places = r >= 10 ? 0 : 2;
    return {
      currency,
      status: 'ok',
      rate: sig4(r),
      total: round(input.budget.total * r, places),
      perPerson: round(input.budget.perPerson * r, places),
      perPersonPerDay: round(input.budget.perPersonPerDay * r, places),
    };
  });
  const ok = out.filter((r) => r.status === 'ok').length;
  return {
    ...head,
    status: ok === out.length ? 'ok' : ok ? 'partial' : 'unavailable',
    fetchedAt: new Date(fetchedAt).toISOString(),
    ...(rateDate ? { rateDate } : {}),
    rates: out,
  };
}
