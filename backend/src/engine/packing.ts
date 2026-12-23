// Packing list from the trip's climate (round 33): plans the trip with the same engine as
// `plan_trip`, reads the months each city's days fall in, and turns the dataset's monthly
// average highs and rainy-day counts into a packing list: clothing layers for the temperature
// band, rain gear for wet months, sun protection for hot or sunny months, and trip basics from
// the plan (days, cities, pace, party). Every item carries the figures it comes from. Pure data
// and logic, no I/O; no medical claims.
import { allDestinations } from '../data.js';
import type { DayPlan, Destination, Trip } from '../types.js';
import { round } from './geo.js';
import { PlanError, planTrip, type PlanInput } from './planner.js';
import { DISCLAIMER } from './provenance.js';
import { monthName } from './search.js';

/** A month with at least this many rainy days calls for rain gear. */
export const RAIN_DAYS = 10;
/** A month with at least this many rainy days also calls for waterproof footwear. */
export const HEAVY_RAIN_DAYS = 15;
/** Average high at or above this is hot enough for sun protection whatever the rain. */
export const SUN_HOT_C = 28;
/** A warm month (above 24°C) with at most this many rainy days is sunny enough for sun protection. */
export const SUNNY_MAX_RAIN_DAYS = 6;
/** The temperature bands for clothing layers, in degrees Celsius of average high. */
export const TEMP_BANDS = { warm: 24, mild: 14, cool: 5 } as const;

export type TempBand = 'warm' | 'mild' | 'cool' | 'cold';

/** warm > 24°C; mild 14 to 24°C; cool 5 to 14°C (14 is mild); cold < 5°C. */
export function tempBand(avgHighC: number): TempBand {
  if (avgHighC > TEMP_BANDS.warm) return 'warm';
  if (avgHighC >= TEMP_BANDS.mild) return 'mild';
  if (avgHighC >= TEMP_BANDS.cool) return 'cool';
  return 'cold';
}

/** One city in one month the trip covers, with the climate figures the list is built from. */
export interface PackingCity {
  city: string;
  /** 1-12. A stay that crosses into a new month lists the city again for that month. */
  month: number;
  avgHighC: number;
  rainyDays: number;
}

export interface PackingItem {
  item: string;
  why: string;
}

export interface PackingCategory {
  name: string;
  items: PackingItem[];
}

export interface PackingResult {
  days: number;
  cities: PackingCity[];
  categories: PackingCategory[];
}

/** A non-leap reference year for turning a month and a day number into a calendar month. */
const REF_YEAR = 2027;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "Tokyo", "Tokyo and Kyoto", "Tokyo, Kyoto and Osaka". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Up to three city-month examples for a "why", then "and N more". */
function cite(entries: PackingCity[], one: (e: PackingCity) => string): string {
  const parts = entries.slice(0, 3).map(one);
  if (entries.length > 3) parts.push(`and ${entries.length - 3} more`);
  return `${parts.join('; ')}.`;
}

const high = (e: PackingCity): string => `${e.city} in ${monthName(e.month)} has an average high of ${e.avgHighC}°C`;
const wet = (e: PackingCity): string => `${e.city} in ${monthName(e.month)} has ${plural(e.rainyDays, 'rainy day')}`;
const hotAndWet = (e: PackingCity): string =>
  `${e.city} in ${monthName(e.month)} averages ${e.avgHighC}°C with ${plural(e.rainyDays, 'rainy day')}`;

/** The month a planned day falls in: its date when the trip has one, otherwise the start month plus the day offset. */
function monthOfDay(day: DayPlan, startMonth: number): number {
  if (day.date) {
    const m = Number(day.date.slice(5, 7));
    if (Number.isInteger(m) && m >= 1 && m <= 12) return m;
  }
  return new Date(Date.UTC(REF_YEAR, startMonth - 1, day.day)).getUTCMonth() + 1;
}

/** The months each city's days fall in, in trip order, each with its climate figures. */
function cityMonths(trip: Trip, startMonth: number, dests: readonly Destination[]): PackingCity[] {
  const byId = new Map(dests.map((d) => [d.id, d]));
  const out: PackingCity[] = [];
  const seen = new Set<string>();
  for (const day of trip.days) {
    const month = monthOfDay(day, startMonth);
    const key = `${day.destinationId}:${month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const dest = byId.get(day.destinationId);
    const avgHighC = dest?.climate?.avgHighC?.[month - 1];
    const rainyDays = dest?.climate?.rainyDays?.[month - 1];
    if (
      typeof avgHighC !== 'number' ||
      !Number.isFinite(avgHighC) ||
      typeof rainyDays !== 'number' ||
      !Number.isFinite(rainyDays)
    ) {
      throw new PlanError(
        `No climate data for ${day.city} in ${monthName(month) || `month ${month}`}; the packing list cannot be built for that month.`,
      );
    }
    out.push({ city: day.city, month, avgHighC, rainyDays });
  }
  return out;
}

function clothingLayers(entries: PackingCity[]): PackingItem[] {
  const bands: Record<TempBand, PackingCity[]> = { cold: [], cool: [], mild: [], warm: [] };
  for (const e of entries) bands[tempBand(e.avgHighC)].push(e);
  const items: PackingItem[] = [];
  const add = (band: TempBand, names: string[]) => {
    if (!bands[band].length) return;
    const why = cite(bands[band], high);
    for (const item of names) items.push({ item, why });
  };
  add('cold', ['Thermal base layers', 'Insulated coat', 'Hat, gloves and warm socks']);
  add('cool', ['Warm mid-layers (sweater or fleece)', 'A jacket for cool mornings and evenings']);
  add('mild', ['Light layers (t-shirt, long-sleeve top and a light jacket)']);
  add('warm', ['Light, breathable clothes (t-shirts, shorts or light trousers)', 'A light layer for cool evenings']);
  return items;
}

function rainGear(entries: PackingCity[]): PackingItem[] {
  const wetEnough = entries.filter((e) => e.rainyDays >= RAIN_DAYS);
  if (!wetEnough.length) return [];
  const items: PackingItem[] = [{ item: 'Umbrella or packable rain jacket', why: cite(wetEnough, wet) }];
  const heavy = entries.filter((e) => e.rainyDays >= HEAVY_RAIN_DAYS);
  if (heavy.length) items.push({ item: 'Waterproof shoes or quick-dry sandals', why: cite(heavy, wet) });
  return items;
}

function sunProtection(entries: PackingCity[]): PackingItem[] {
  const sunny = entries.filter((e) => e.avgHighC >= SUN_HOT_C || (e.avgHighC > TEMP_BANDS.warm && e.rainyDays <= SUNNY_MAX_RAIN_DAYS));
  if (!sunny.length) return [];
  const why = cite(sunny, hotAndWet);
  const items: PackingItem[] = [
    { item: 'Sunscreen (SPF 30 or higher)', why },
    { item: 'Sunglasses and a sun hat', why },
  ];
  const hot = entries.filter((e) => e.avgHighC >= SUN_HOT_C);
  if (hot.length) items.push({ item: 'Reusable water bottle', why: cite(hot, high) });
  return items;
}

function tripBasics(trip: Trip): PackingItem[] {
  const cities = [...new Set(trip.cities.map((c) => c.name))];
  const days = trip.totalDays;
  const walk = round(trip.totals.walkKm / days, 1);
  const items: PackingItem[] = [
    {
      item: 'Passport, ID and booking confirmations',
      why: `Trip of ${plural(days, 'day')} in ${joinNames(cities)} for ${plural(trip.travelers, 'traveller')}.`,
    },
    {
      item: 'Day bag and comfortable walking shoes',
      why: walk > 0 ? `${cap(trip.pace)} pace, about ${walk} km of walking a day.` : `${cap(trip.pace)} pace over ${plural(days, 'day')}.`,
    },
  ];
  if (days > 1) {
    items.push({ item: 'Sleepwear and toiletries', why: `${plural(days - 1, 'night')} away over ${plural(days, 'day')}.` });
  }
  return items;
}

/**
 * Build a packing list for a `plan_trip` request from the climate of the months its cities cover.
 * The request follows the same rules as `plan_trip`; a request without `startDate` or `month`, or a
 * city-month the dataset has no climate figures for, is a PlanError.
 */
export function packingList(input: PlanInput, dests: Destination[] = allDestinations()): PackingResult {
  const trip = planTrip(input, dests);
  const startMonth = trip.request.month;
  if (!startMonth) {
    throw new PlanError(
      'Packing list needs the travel month: give startDate (YYYY-MM-DD) or month (1-12) so the climate data can be read.',
    );
  }
  const entries = cityMonths(trip, startMonth, dests);
  const categories: PackingCategory[] = [];
  const layers = clothingLayers(entries);
  if (layers.length) categories.push({ name: 'Clothing layers', items: layers });
  const rain = rainGear(entries);
  if (rain.length) categories.push({ name: 'Rain gear', items: rain });
  const sun = sunProtection(entries);
  if (sun.length) categories.push({ name: 'Sun protection', items: sun });
  categories.push({ name: 'Trip basics', items: tripBasics(trip) });
  return { days: trip.totalDays, cities: entries, categories };
}

/** Plain-text packing list: the climate read, then one bullet per item with its "why". */
export function packingSummary(r: PackingResult): string {
  const cityNames = [...new Set(r.cities.map((c) => c.city))];
  const months = [...new Set(r.cities.map((c) => c.month))].map(monthName);
  const head = `Packing list for ${plural(r.days, 'day')} in ${joinNames(cityNames)}, ${joinNames(months)}.`;
  const climate = `Climate used: ${r.cities
    .map((c) => `${c.city} in ${monthName(c.month)}: average high ${c.avgHighC}°C, ${plural(c.rainyDays, 'rainy day')}`)
    .join('; ')}.`;
  const bullets = r.categories.flatMap((cat) => cat.items.map((i) => `- ${cat.name}: ${i.item} — ${i.why}`));
  return [
    head,
    climate,
    '',
    ...bullets,
    '',
    'Climate figures are monthly averages from the offline dataset, not a forecast.',
    DISCLAIMER,
  ].join('\n');
}
