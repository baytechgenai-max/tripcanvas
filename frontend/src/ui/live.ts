import type { LiveFx, LiveWeather, LiveWeatherCity, Trip } from '../../../backend/src/types';
import { h } from './dom';

// The live card: weather and exchange rates the server fetched with its optional live adapters
// (backend/src/live/, off by default). The view never fetches anything itself; it shows what the
// tool result carries, marked "Live" with its source and time, and nothing at all when the result
// has no `live` block, so with the adapters off every layout renders exactly what it did before.

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const span = (a: number[]): string => {
  const lo = Math.round(Math.min(...a));
  const hi = Math.round(Math.max(...a));
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
};
const amount = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
/** "2026-12-20T12:00:00.000Z" -> "2026-12-20 12:00 UTC"; anything else is dropped. */
const when = (v: unknown): string => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str(v)) ? `${str(v).slice(0, 16).replace('T', ' ')} UTC` : '');

function weatherLine(c: LiveWeatherCity): string | null {
  if (!isObj(c) || !str(c.name)) return null;
  if (c.status !== 'ok' || !Array.isArray(c.days)) return `${c.name}: weather unavailable${str(c.note) ? ` (${c.note})` : ''}`;
  const days = c.days.filter((d) => isObj(d) && fin(d.highC) && fin(d.lowC));
  if (!days.length) return `${c.name}: weather unavailable`;
  const temps = `highs ${span(days.map((d) => d.highC))}°C, lows ${span(days.map((d) => d.lowC))}°C`;
  if (c.kind === 'forecast') {
    const likely = days.filter((d) => fin(d.precipChance) && d.precipChance >= 50).length;
    return `${c.name} · forecast · ${temps}${likely ? ` · rain likely on ${likely} day${likely === 1 ? '' : 's'}` : ''}`;
  }
  const ys = Array.isArray(c.years) ? c.years.filter(fin) : [];
  const years = ys.length ? `${Math.min(...ys)}–${Math.max(...ys)}` : 'recent years';
  return `${c.name} · these dates in ${years} · ${temps}`;
}

function fxLines(f: LiveFx): string[] {
  if (!Array.isArray(f.rates)) return [];
  return f.rates.slice(0, 20).filter(isObj).map((r) =>
    r.status === 'ok' && fin(r.total) && fin(r.rate)
      ? `≈ ${amount(r.total)} ${str(r.currency)} in all · 1 USD = ${r.rate} ${str(r.currency)}`
      : `${str(r.currency)}: rate unavailable${str(r.note) ? ` (${r.note})` : ''}`,
  );
}

/** The card, or null when the trip carries no live values (the default). */
export function liveCard(t: Trip): HTMLElement | null {
  const live = (t as { live?: unknown }).live;
  if (!isObj(live)) return null;
  const w = isObj(live.weather) && live.weather.live === true ? (live.weather as unknown as LiveWeather) : undefined;
  const f = isObj(live.fx) && live.fx.live === true ? (live.fx as unknown as LiveFx) : undefined;
  if (!w && !f) return null;
  const lines: string[] = [];
  if (w) {
    if (str(w.note)) lines.push(w.note!);
    else if (Array.isArray(w.cities)) lines.push(...w.cities.slice(0, 12).map(weatherLine).filter((x): x is string => Boolean(x)));
  }
  if (f) {
    const rates = fxLines(f);
    lines.push(...(rates.length ? rates : str(f.note) ? [f.note!] : []));
  }
  const sources = [
    // A fetch time only for values that were fetched (as in the server's text).
    w ? `${str(w.credit) || str(w.source)} (${str(w.licence)})${w.status !== 'unavailable' && when(w.fetchedAt) ? `, fetched ${when(w.fetchedAt)}` : ''}.` : '',
    f ? `${str(f.credit) || str(f.source)}${str(f.rateDate) ? ` of ${f.rateDate}${when(f.fetchedAt) ? `, fetched ${when(f.fetchedAt)}` : ''}` : ''}.` : '',
  ].filter(Boolean);
  return h(
    'section',
    { class: 'livecard', 'aria-label': 'Live values' },
    h('p', { class: 'livehead' }, h('span', { class: 'livebadge' }, 'Live'), ' Fetched by the server from outside services; they change. The plan itself is offline.'),
    lines.length ? h('ul', { class: 'livelist' }, ...lines.map((x) => h('li', {}, x))) : null,
    h('p', { class: 'livesrc' }, sources.join(' ')),
  );
}

/**
 * The live-only arguments to keep on a re-plan: the extra currency the caller asked for (it is not
 * part of the planner's echoed request). Empty without live values, so re-plans are unchanged.
 */
export function liveArgs(t: Trip): { currency?: string } {
  const fx = (t as { live?: { fx?: { requested?: unknown } } }).live?.fx;
  const c = isObj(fx) ? fx.requested : undefined;
  return typeof c === 'string' && /^[A-Z]{3}$/.test(c) ? { currency: c } : {};
}
