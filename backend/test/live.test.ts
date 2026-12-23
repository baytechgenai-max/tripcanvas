// The optional live adapters (round 10): weather from Open-Meteo, exchange rates from Frankfurter
// (ECB reference rates). Every test here runs against a fake `fetch`; the real one is replaced with
// a function that fails the test, so nothing in this file can reach the internet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/server.js';
import { createLive, LiveConfigError, liveFromEnv, parseLive, type LiveName } from '../src/live/index.js';
import { shiftYears } from '../src/live/weather.js';
import type { FetchLike } from '../src/live/http.js';
import type { Trip } from '../src/types.js';

globalThis.fetch = (() => {
  throw new Error('a test tried to reach the network');
}) as typeof fetch;

/** 2026-12-20 12:00 UTC: the forecast covers 2026-12-20 to 2027-01-04. */
const NOW = Date.parse('2026-12-20T12:00:00Z');

const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  text: async () => JSON.stringify(body),
});

function days(start: string, end: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** A fake Open-Meteo and Frankfurter, with a log of every URL asked for. */
function fakeNet(over: Partial<Record<'forecast' | 'archive' | 'fx', (u: URL) => unknown>> = {}) {
  const log: string[] = [];
  const fetch: FetchLike = async (url) => {
    log.push(url);
    const u = new URL(url);
    const q = (k: string) => u.searchParams.get(k)!;
    if (u.host === 'api.open-meteo.com') {
      if (over.forecast) return over.forecast(u) as Awaited<ReturnType<FetchLike>>;
      const time = days(q('start_date'), q('end_date'));
      return json({
        daily: {
          time,
          temperature_2m_max: time.map((_, i) => 12 + i),
          temperature_2m_min: time.map((_, i) => 3 + i),
          precipitation_sum: time.map((_, i) => (i === 1 ? 6.4 : 0)),
          precipitation_probability_max: time.map((_, i) => (i === 1 ? 80 : 10)),
        },
      });
    }
    if (u.host === 'archive-api.open-meteo.com') {
      if (over.archive) return over.archive(u) as Awaited<ReturnType<FetchLike>>;
      const time = days(q('start_date'), q('end_date'));
      // Each year a degree warmer than the last; rain in odd years only.
      const year = (d: string) => Number(d.slice(0, 4));
      return json({
        daily: {
          time,
          temperature_2m_max: time.map((d) => 20 + (year(d) - 2024)),
          temperature_2m_min: time.map((d) => 10 + (year(d) - 2024)),
          precipitation_sum: time.map((d) => (year(d) % 2 ? 4 : 0)),
        },
      });
    }
    if (u.host === 'api.frankfurter.dev') {
      if (over.fx) return over.fx(u) as Awaited<ReturnType<FetchLike>>;
      return json({ amount: 1, base: 'USD', date: '2026-12-18', rates: { EUR: 0.9312, JPY: 150.04, GBP: 0.7891 } });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  return { fetch, log };
}

async function connect(names: LiveName[], net = fakeNet(), timeoutMs = 4000, now = () => NOW) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer({ live: createLive(names, { fetch: net.fetch, now, timeoutMs }) });
  const client = new Client({ name: 'live-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const plan = async (args: Record<string, unknown>) => {
    const r = (await client.callTool({ name: 'plan_trip', arguments: args })) as { isError?: boolean; content: { text: string }[]; structuredContent: Trip };
    assert.ok(!r.isError, r.content[0]?.text);
    return { text: r.content[0]!.text, trip: r.structuredContent };
  };
  return { client, plan, net, close: () => client.close() };
}

test('the switch: off unless named, typos refused, "all" turns on both', () => {
  for (const off of [undefined, '', ' ', 'off', '0', 'none', 'false']) assert.deepEqual(parseLive(off), [], String(off));
  assert.deepEqual(parseLive('weather'), ['weather']);
  assert.deepEqual(parseLive('FX, weather'), ['weather', 'fx']);
  assert.deepEqual(parseLive('all'), ['weather', 'fx']);
  assert.throws(() => parseLive('wether'), LiveConfigError);
  assert.equal(createLive([]), undefined);
  assert.equal(liveFromEnv(undefined, {}), undefined, 'no flag and no TRIPCANVAS_LIVE: no adapters');
  assert.equal(liveFromEnv(undefined, { TRIPCANVAS_LIVE_TIMEOUT_MS: '9000' }), undefined, 'a timeout alone turns nothing on');
  assert.equal(liveFromEnv('', { TRIPCANVAS_LIVE: 'weather' }), undefined, 'an explicit empty --live wins over the environment');
  assert.deepEqual(liveFromEnv(undefined, { TRIPCANVAS_LIVE: 'weather,fx' }) && 'on', 'on');
  assert.throws(() => liveFromEnv('fx', { TRIPCANVAS_LIVE_TIMEOUT_MS: '50' }), /500 to 20000/);
  assert.throws(() => liveFromEnv('fx', { TRIPCANVAS_FRANKFURTER_URL: 'http://rates.example.com/latest' }), /https/);
  assert.ok(liveFromEnv('fx', { TRIPCANVAS_FRANKFURTER_URL: 'http://localhost:8080/v1/latest' }));
});

test('schemas: currency exists only with live exchange rates on, and live tools are open-world', async () => {
  for (const [names, currency] of [[['weather'], false], [['fx'], true], [['weather', 'fx'], true]] as const) {
    const { client, close } = await connect([...names]);
    const tools = (await client.listTools()).tools;
    const plan = tools.find((t) => t.name === 'plan_trip')!;
    assert.equal('currency' in (plan.inputSchema.properties ?? {}), currency, names.join(','));
    assert.equal(plan.annotations?.openWorldHint, true);
    assert.match(plan.description ?? '', /live values, marked as live/);
    await close();
  }
});

test('weather within the horizon is the forecast, per city and day, marked live with source and time', async () => {
  const { plan, net, close } = await connect(['weather']);
  const { text, trip } = await plan({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2026-12-22' });
  const w = trip.live!.weather!;
  assert.equal(w.live, true);
  assert.equal(w.status, 'ok');
  assert.equal(w.source, 'Open-Meteo');
  assert.match(w.licence, /CC BY 4\.0/);
  assert.equal(w.fetchedAt, '2026-12-20T12:00:00.000Z');
  assert.equal(trip.live!.fx, undefined, 'fx was not switched on');
  assert.deepEqual(w.cities.map((c) => [c.id, c.kind, c.days!.length]), trip.cities.map((c) => [c.id, 'forecast', c.days]));
  const first = w.cities[0]!.days!;
  assert.deepEqual(first[0], { date: '2026-12-22', highC: 12, lowC: 3, precipMm: 0, precipChance: 10 });
  assert.equal(first[1]!.precipChance, 80);
  assert.equal(net.log.length, 2, 'one request per city');
  assert.ok(net.log.every((u) => u.startsWith('https://api.open-meteo.com/v1/forecast?')));
  assert.match(text, /\nLive weather \(forecast; Weather data by Open-Meteo\.com, CC BY 4\.0 .*https:\/\/open-meteo\.com\/; fetched 2026-12-20 12:00 UTC\):\n- Tokyo, 2026-12-22 to /);
  assert.match(text, /rain likely on 1 day/);
  assert.match(text, /Live values come from outside services and change; the plan itself is offline\.$/);
  // The offline summary is untouched and comes first.
  assert.ok(text.startsWith(`${trip.title} for ${trip.travelers}`));
  await close();
});

test('weather beyond the horizon averages the same dates over the last three years of records', async () => {
  const { plan, net, close } = await connect(['weather']);
  const { text, trip } = await plan({ destinations: ['Rome'], days: 3, startDate: '2027-05-03' });
  const c = trip.live!.weather!.cities[0]!;
  assert.equal(c.kind, 'recent-years');
  assert.deepEqual(c.years, [2024, 2025, 2026]);
  // 2024: 20/10 dry, 2025: 21/11 wet, 2026: 22/12 dry -> averages 21/11, 1.3 mm, wet in 1 year.
  assert.deepEqual(c.days![0], { date: '2027-05-03', highC: 21, lowC: 11, precipMm: 1.3, wetYears: 1 });
  assert.equal(net.log.length, 1, 'one archive request covers the three years');
  const u = new URL(net.log[0]!);
  assert.equal(u.host, 'archive-api.open-meteo.com');
  assert.deepEqual([u.searchParams.get('start_date'), u.searchParams.get('end_date')], ['2024-05-03', '2026-05-05']);
  assert.match(text, /contains modified Copernicus Climate Change Service information/);
  assert.match(text, /- Rome, 2027-05-03 to 2027-05-05: on these dates in 2024-2026 \(average\) highs 21°C, lows 11°C; mostly dry in those years\./);
  await close();
});

test('the archive request stays clear of the days the records do not cover yet', async () => {
  // A trip next week but longer than the forecast: last year's copy is the latest complete one.
  const { plan, net, close } = await connect(['weather']);
  await plan({ destinations: ['Lisbon'], days: 20, startDate: '2026-12-25' });
  const u = new URL(net.log[0]!);
  assert.equal(u.searchParams.get('end_date'), '2026-01-13');
  assert.equal(u.searchParams.get('start_date'), '2023-12-25');
  assert.equal(shiftYears('2028-02-29', 1), '2027-02-28');
  assert.equal(shiftYears('2028-02-29', 4), '2024-02-29');
  await close();
});

test('exchange rates: every city\'s currency and the one asked for, ECB gaps said plainly', async () => {
  const { plan, net, close } = await connect(['fx']);
  const { text, trip } = await plan({ destinations: ['Tokyo', 'Paris', 'Hanoi'], days: 9, currency: 'gbp' });
  const f = trip.live!.fx!;
  assert.equal(f.live, true);
  assert.equal(f.base, 'USD');
  assert.equal(f.rateDate, '2026-12-18');
  assert.equal(f.requested, 'GBP');
  assert.equal(f.status, 'partial');
  // The one asked for first, then each city's in the trip's order.
  const local = { tokyo: 'JPY', paris: 'EUR', hanoi: 'VND' } as Record<string, string>;
  assert.deepEqual(f.rates.map((r) => r.currency), ['GBP', ...trip.cities.map((c) => local[c.id])]);
  assert.deepEqual(f.rates.map((r) => r.status), f.rates.map((r) => (r.currency === 'VND' ? 'unavailable' : 'ok')));
  const jpy = f.rates.find((r) => r.currency === 'JPY')!;
  assert.equal(jpy.rate, 150);
  assert.equal(jpy.total, Math.round(trip.budget.total * 150.04));
  const eur = f.rates.find((r) => r.currency === 'EUR')!;
  assert.equal(eur.total, Number((trip.budget.total * 0.9312).toFixed(2)));
  assert.equal(f.rates.find((r) => r.currency === 'VND')!.note, 'not among the ECB reference rates');
  assert.equal(trip.live!.weather, undefined);
  assert.equal(net.log.length, 1);
  assert.equal(net.log[0], 'https://api.frankfurter.dev/v1/latest?base=USD');
  assert.match(text, /\nLive exchange rates \(European Central Bank reference rates, via Frankfurter, https:\/\/frankfurter\.dev\/; rates of 2026-12-18; fetched 2026-12-20 12:00 UTC\):/);
  assert.match(text, /- Total \$[\d,]+ is about [\d,.]+ JPY \(1 USD = 150 JPY\)/);
  assert.match(text, /- VND: unavailable \(not among the ECB reference rates\)\./);
  // `currency` is the live adapter's, not the planner's: the echoed request does not carry it.
  assert.equal('currency' in trip.request, false);
  await close();
});

test('a trip only in US dollars needs no rate and makes no request', async () => {
  const { plan, net, close } = await connect(['fx']);
  const { trip } = await plan({ destinations: ['New York'], days: 3 });
  assert.equal(trip.live!.fx!.rates.length, 0);
  assert.equal(net.log.length, 0);
  await close();
});

test('answers are cached in the process: the same trip twice asks each service once', async () => {
  const { plan, net, close } = await connect(['weather', 'fx']);
  const args = { destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2026-12-22' };
  const a = await plan(args);
  const b = await plan({ ...args, pace: 'packed' });
  assert.equal(net.log.length, 3, `two cities and one rate table, got ${net.log.join(' ')}`);
  assert.equal(b.trip.live!.weather!.fetchedAt, a.trip.live!.weather!.fetchedAt, 'a cached value keeps the time it was fetched');
  await close();
});

test('a cached forecast expires after an hour', async () => {
  let now = NOW;
  const { plan, net, close } = await connect(['weather'], fakeNet(), 4000, () => now);
  const args = { destinations: ['Tokyo'], days: 2, startDate: '2026-12-22' };
  await plan(args);
  now += 61 * 60 * 1000;
  const { trip } = await plan(args);
  assert.equal(net.log.length, 2);
  assert.equal(trip.live!.weather!.fetchedAt, new Date(now).toISOString());
  await close();
});

test('offline or slow services: the plan still comes back and says what is unavailable', async () => {
  // Never answers: only the timeout ends the request.
  const hang: FetchLike = (_url, init) =>
    new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  const started = Date.now();
  // Dates relative to the real clock (the adapter is given Date.now here), so the trips stay inside
  // the 16-day forecast horizon on any day the suite runs: a fixed 2026-12-22 fell into the past
  // and the adapter rightly asked the archive host instead of the forecast host.
  const dayFromNow = (n: number) => new Date(started + n * 86_400_000).toISOString().slice(0, 10);
  const { plan, close } = await connect(['weather', 'fx'], { fetch: hang, log: [] }, 60, Date.now);
  const { text, trip } = await plan({ destinations: ['Tokyo', 'Kyoto', 'Osaka'], days: 7, startDate: dayFromNow(2) });
  assert.ok(Date.now() - started < 3000, 'the timeout bounds the wait');
  assert.equal(trip.totalDays, 7, 'the offline plan is whole');
  assert.equal(trip.live!.weather!.status, 'unavailable');
  assert.ok(trip.live!.weather!.cities.every((c) => c.status === 'unavailable' && /did not answer/.test(c.note!)));
  assert.equal(trip.live!.fx!.status, 'unavailable');
  assert.match(text, /Live weather \(unavailable; Weather data by Open-Meteo\.com, CC BY 4\.0 \(free for non-commercial use\), https:\/\/open-meteo\.com\/\):/);
  assert.match(text, /- Tokyo: unavailable \((?:archive-)?api\.open-meteo\.com did not answer/);
  assert.match(text, /Live exchange rates \(unavailable; European Central Bank reference rates, via Frankfurter, https:\/\/frankfurter\.dev\/\):\n- api\.frankfurter\.dev did not answer/);
  // Within the minute after a failure the service is not asked again: the answer is immediate.
  const again = Date.now();
  const second = await plan({ destinations: ['Kyoto'], days: 2, startDate: dayFromNow(10) });
  assert.ok(Date.now() - again < 1000);
  assert.match(second.trip.live!.weather!.cities[0]!.note!, /did not answer a moment ago/);
  await close();
});

test('unreachable, failing or nonsense answers degrade to "unavailable", never to an error', async () => {
  const cases: Array<[string, Parameters<typeof fakeNet>[0], RegExp]> = [
    ['no network', { forecast: () => Promise.reject(new TypeError('fetch failed')) }, /could not be reached/],
    ['server error', { forecast: () => json({ error: true }, 502) }, /answered HTTP 502/],
    ['wrong shape', { forecast: () => json({ daily: { time: ['2026-12-22'] } }) }, /unexpected shape/],
    ['not JSON', { forecast: () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => '<html>' }) }, /not JSON/],
    ['nonsense numbers', { forecast: (u: URL) => json({ daily: { time: [u.searchParams.get('start_date')], temperature_2m_max: ['hot'], temperature_2m_min: [null], precipitation_sum: [1e9] } }) }, /no forecast/],
  ];
  for (const [name, over, note] of cases) {
    const { plan, close } = await connect(['weather', 'fx'], fakeNet(over));
    const { trip } = await plan({ destinations: ['Tokyo'], days: 2, startDate: '2026-12-22' });
    assert.equal(trip.live!.weather!.cities[0]!.status, 'unavailable', name);
    assert.match(trip.live!.weather!.cities[0]!.note!, note, name);
    assert.equal(trip.live!.fx!.status, 'ok', `${name}: the other adapter is unaffected`);
    await close();
  }
  const { plan, close } = await connect(['fx'], fakeNet({ fx: () => json({ base: 'EUR', rates: {} }) }));
  const { trip } = await plan({ destinations: ['Paris'], days: 2 });
  assert.equal(trip.live!.fx!.status, 'unavailable');
  assert.match(trip.live!.fx!.note!, /unexpected shape/);
  await close();
});

test('no dates, no weather request: the plan says live weather needs a start date', async () => {
  const { plan, net, close } = await connect(['weather']);
  const { text, trip } = await plan({ destinations: ['Lisbon', 'Porto'], month: 5 });
  assert.equal(net.log.length, 0);
  assert.equal(trip.live!.weather!.status, 'unavailable');
  assert.match(trip.live!.weather!.note!, /needs a start date/);
  assert.match(text, /- Live weather needs a start date/);
  await close();
});

test('export and the other tools are unchanged with live on', async () => {
  const { client, net, close } = await connect(['weather', 'fx']);
  const r = (await client.callTool({ name: 'export_trip', arguments: { destinations: ['Rome'], days: 2, startDate: '2027-05-03', format: 'markdown', currency: 'EUR' } })) as { isError?: boolean; content: { text: string }[] };
  assert.ok(!r.isError, r.content[0]?.text);
  assert.doesNotMatch(r.content[0]!.text, /Live/);
  await client.callTool({ name: 'explore_destinations', arguments: { month: 5 } });
  await client.callTool({ name: 'get_destination', arguments: { name: 'Rome' } });
  assert.equal(net.log.length, 0, 'only plan_trip asks the live services');
  await close();
});
