// The plain-text lines for live values, for hosts (and models) that read only the text. Every line
// starts with "Live" and names its source and when the value was fetched.
import type { LiveFx, LiveWeather, LiveWeatherCity, TripLive } from '../types.js';

const fmtTime = (isoTime: string): string => `${isoTime.slice(0, 16).replace('T', ' ')} UTC`;
const range = (a: number[]): string => {
  const lo = Math.round(Math.min(...a));
  const hi = Math.round(Math.max(...a));
  return lo === hi ? `${lo}` : `${lo} to ${hi}`;
};
const amount = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

function cityWeather(c: LiveWeatherCity): string {
  if (c.status !== 'ok' || !c.days?.length) return `- ${c.name}: unavailable (${c.note ?? 'no value'}).`;
  const d = c.days;
  const span = d.length === 1 ? d[0]!.date : `${d[0]!.date} to ${d[d.length - 1]!.date}`;
  const temps = `highs ${range(d.map((x) => x.highC))}°C, lows ${range(d.map((x) => x.lowC))}°C`;
  if (c.kind === 'forecast') {
    const likely = d.filter((x) => (x.precipChance ?? 0) >= 50).length;
    const mm = d.reduce((s, x) => s + x.precipMm, 0);
    return `- ${c.name}, ${span}: forecast ${temps}; ${Math.round(mm)} mm of rain in all${likely ? `, rain likely on ${likely} day${likely === 1 ? '' : 's'}` : ''}.`;
  }
  const years = c.years?.length ? `${c.years[0]}-${c.years[c.years.length - 1]}` : 'recent years';
  const wet = d.filter((x) => (x.wetYears ?? 0) * 2 > (c.years?.length ?? 3)).length;
  const rain = wet ? `rain (1 mm or more) in most of those years on ${wet} of ${d.length} day${d.length === 1 ? '' : 's'}` : 'mostly dry in those years';
  return `- ${c.name}, ${span}: on these dates in ${years} (average) ${temps}; ${rain}.`;
}

function weatherText(w: LiveWeather): string[] {
  const kinds = new Set(w.cities.map((c) => c.kind).filter(Boolean));
  const what = kinds.size === 1 && kinds.has('forecast') ? 'forecast' : kinds.has('forecast') ? 'forecast and recent years' : 'recent years';
  // Nothing fetched, nothing to date: an unavailable block names the source but no fetch time.
  const at = w.status === 'unavailable' ? '' : `; fetched ${fmtTime(w.fetchedAt)}`;
  const head = `Live weather (${w.status === 'unavailable' ? 'unavailable' : what}; ${w.credit}, ${w.licence}, ${w.sourceUrl}${at}):`;
  if (w.note) return [head, `- ${w.note}`];
  return [head, ...w.cities.map(cityWeather)];
}

function fxText(f: LiveFx, total: number): string[] {
  // A rate date means the rate table was fetched; without one there is no fetch time to give.
  const when = f.rateDate ? `; rates of ${f.rateDate}; fetched ${fmtTime(f.fetchedAt)}` : '';
  const head = `Live exchange rates (${f.status === 'unavailable' ? 'unavailable; ' : ''}${f.credit}, ${f.sourceUrl}${when}):`;
  if (f.note && !f.rates.some((r) => r.status === 'ok')) return [head, `- ${f.note}`];
  const lines = f.rates.map((r) =>
    r.status === 'ok'
      ? `- Total $${total.toLocaleString('en-US')} is about ${amount(r.total!)} ${r.currency} (1 USD = ${r.rate} ${r.currency}); ${amount(r.perPersonPerDay!)} ${r.currency} per person per day.`
      : `- ${r.currency}: unavailable (${r.note ?? 'no rate'}).`,
  );
  return [head, ...(f.note ? [`- ${f.note}`] : []), ...lines];
}

/** Text to append after the offline summary; empty when there is nothing live. */
export function describeLive(live: TripLive, total: number): string {
  const lines = [...(live.weather ? weatherText(live.weather) : []), ...(live.fx ? fxText(live.fx, total) : [])];
  return lines.length ? `${lines.join('\n')}\nLive values come from outside services and change; the plan itself is offline.` : '';
}
