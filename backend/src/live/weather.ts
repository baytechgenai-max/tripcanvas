// Live weather from Open-Meteo (open-meteo.com): no key, no sign-up; data under CC BY 4.0, free for
// non-commercial use (see the README's "Live adapters" section). Within the forecast horizon it is
// the forecast for each day in each city; beyond it (or in the past) it is what the same calendar
// dates were like in the last three full years of observations (ERA5 reanalysis, the archive API).
import type { LiveTripInput, LiveWeather, LiveWeatherCity, LiveWeatherDay } from '../types.js';
import { LiveError, type LiveHttp } from './http.js';

export const OPEN_METEO = {
  source: 'Open-Meteo',
  sourceUrl: 'https://open-meteo.com/',
  licence: 'CC BY 4.0 (free for non-commercial use)',
  forecast: 'https://api.open-meteo.com/v1/forecast',
  archive: 'https://archive-api.open-meteo.com/v1/archive',
};

/** Days ahead the forecast covers, counting today (Open-Meteo serves 16). */
export const FORECAST_DAYS = 16;
/** The archive trails today by about five days; stay clear of the gap. */
const ARCHIVE_LAG_DAYS = 7;
const YEARS = 3;
const FORECAST_TTL = 60 * 60 * 1000;
const ARCHIVE_TTL = 24 * 60 * 60 * 1000;

const DAY_MS = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const parse = (d: string): number => Date.parse(`${d}T00:00:00Z`);
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** The same month and day `years` earlier; 29 February becomes the 28th in a common year. */
export function shiftYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const ny = y - years;
  const leap = (ny % 4 === 0 && ny % 100 !== 0) || ny % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(ny).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

interface Daily {
  time: string[];
  temperature_2m_max: Array<number | null>;
  temperature_2m_min: Array<number | null>;
  precipitation_sum: Array<number | null>;
  precipitation_probability_max?: Array<number | null>;
}

/** Check the shape before using a number of it: a service can change or send nonsense. */
function daily(body: unknown): Daily {
  const d = (body as { daily?: Partial<Daily> } | null)?.daily;
  const cols = ['time', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum'] as const;
  if (!d || cols.some((c) => !Array.isArray(d[c]) || d[c]!.length !== d.time?.length)) {
    throw new LiveError('the weather service sent an answer in an unexpected shape');
  }
  return d as Daily;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e4;

function query(base: string, lat: number, lon: number, start: string, end: string, extra: string[]): string {
  const vars = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', ...extra].join(',');
  return `${base}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&daily=${vars}&timezone=auto&start_date=${start}&end_date=${end}`;
}

async function forecastCity(http: LiveHttp, base: string, c: LiveTripInput['cities'][number]): Promise<LiveWeatherCity> {
  const dates = [...c.dates].sort();
  const { value, fetchedAt } = await http.getJson(query(base, c.lat, c.lon, dates[0]!, dates[dates.length - 1]!, ['precipitation_probability_max']), FORECAST_TTL);
  const d = daily(value);
  const at = new Map(d.time.map((t, i) => [t, i]));
  const days: LiveWeatherDay[] = [];
  for (const date of c.dates) {
    const i = at.get(date);
    if (i === undefined) continue;
    const [hi, lo, mm, p] = [d.temperature_2m_max[i], d.temperature_2m_min[i], d.precipitation_sum[i], d.precipitation_probability_max?.[i]];
    if (!num(hi) || !num(lo) || !num(mm)) continue;
    days.push({ date, highC: round1(hi), lowC: round1(lo), precipMm: round1(Math.max(0, mm)), ...(num(p) ? { precipChance: Math.round(p) } : {}) });
  }
  if (!days.length) throw new LiveError('the weather service had no forecast for these dates');
  return { id: c.id, name: c.name, status: 'ok', kind: 'forecast', days, fetchedAt: new Date(fetchedAt).toISOString() };
}

async function recentYearsCity(http: LiveHttp, base: string, c: LiveTripInput['cities'][number], today: number): Promise<LiveWeatherCity> {
  const dates = [...c.dates].sort();
  const last = dates[dates.length - 1]!;
  // The most recent year whose copy of the last date is safely in the archive.
  let k = 1;
  while (parse(shiftYears(last, k)) > today - ARCHIVE_LAG_DAYS * DAY_MS) k++;
  const years = Array.from({ length: YEARS }, (_, i) => k + i);
  const start = shiftYears(dates[0]!, years[YEARS - 1]!);
  const end = shiftYears(last, k);
  const { value, fetchedAt } = await http.getJson(query(base, c.lat, c.lon, start, end, []), ARCHIVE_TTL);
  const d = daily(value);
  const at = new Map(d.time.map((t, i) => [t, i]));
  const days: LiveWeatherDay[] = [];
  for (const date of c.dates) {
    const rows = years.map((y) => at.get(shiftYears(date, y))).filter((i): i is number => i !== undefined);
    const ok = rows.filter((i) => num(d.temperature_2m_max[i]) && num(d.temperature_2m_min[i]) && num(d.precipitation_sum[i]));
    if (!ok.length) continue;
    const avg = (col: Array<number | null>) => ok.reduce((s, i) => s + (col[i] as number), 0) / ok.length;
    days.push({
      date,
      highC: round1(avg(d.temperature_2m_max)),
      lowC: round1(avg(d.temperature_2m_min)),
      precipMm: round1(Math.max(0, avg(d.precipitation_sum))),
      wetYears: ok.filter((i) => (d.precipitation_sum[i] as number) >= 1).length,
    });
  }
  if (!days.length) throw new LiveError('the weather service had no records for these dates');
  return {
    id: c.id,
    name: c.name,
    status: 'ok',
    kind: 'recent-years',
    // Named by the year of the trip's last date in each copy.
    years: years.map((y) => Number(shiftYears(last, y).slice(0, 4))).sort((a, b) => a - b),
    days,
    fetchedAt: new Date(fetchedAt).toISOString(),
  };
}

/** Run `fn` over `items`, at most `limit` at a time, keeping the order. */
async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function liveWeather(
  http: LiveHttp,
  input: LiveTripInput,
  o: { now: number; forecastUrl?: string; archiveUrl?: string },
): Promise<LiveWeather> {
  const today = parse(iso(o.now));
  const horizon = today + (FORECAST_DAYS - 1) * DAY_MS;
  const cities = await pool(input.cities, 4, async (c): Promise<LiveWeatherCity> => {
    if (!c.dates.length) return { id: c.id, name: c.name, status: 'unavailable', note: 'needs a start date' };
    const inHorizon = c.dates.every((d) => parse(d) >= today && parse(d) <= horizon);
    try {
      return inHorizon
        ? await forecastCity(http, o.forecastUrl ?? OPEN_METEO.forecast, c)
        : await recentYearsCity(http, o.archiveUrl ?? OPEN_METEO.archive, c, today);
    } catch (e) {
      return { id: c.id, name: c.name, status: 'unavailable', note: e instanceof LiveError ? e.message : 'the weather could not be read' };
    }
  });
  const ok = cities.filter((c) => c.status === 'ok');
  const times = ok.map((c) => c.fetchedAt!).sort();
  return {
    live: true,
    status: ok.length === cities.length ? 'ok' : ok.length ? 'partial' : 'unavailable',
    source: OPEN_METEO.source,
    sourceUrl: OPEN_METEO.sourceUrl,
    licence: OPEN_METEO.licence,
    // Open-Meteo asks for its name; past observations are ERA5, which asks for Copernicus's.
    credit: ok.some((c) => c.kind === 'recent-years')
      ? 'Weather data by Open-Meteo.com; contains modified Copernicus Climate Change Service information'
      : 'Weather data by Open-Meteo.com',
    fetchedAt: times[0] ?? new Date(o.now).toISOString(),
    ...(input.cities.every((c) => !c.dates.length)
      ? { note: 'Live weather needs a start date (startDate); the monthly averages in the plan come from the offline dataset.' }
      : {}),
    cities,
  };
}
