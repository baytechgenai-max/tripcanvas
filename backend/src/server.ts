import { readFileSync } from 'node:fs';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { allDestinations, viewHtmlPath } from './data.js';
import {
  BEST_MONTHS_DEFAULT_DAYS,
  BEST_MONTHS_MAX_CITIES,
  bestMonths,
  bestMonthsSummary,
} from './engine/bestmonths.js';
import { budgetBreakdown, budgetSummary } from './engine/budget.js';
import { EARLY_START, LATE_END, TRAVEL_DAY_MAX_HOURS, checkTrip, checkTripSummary } from './engine/checks.js';
import {
  COLLECTION_CATEGORIES,
  COLLECTION_DEFAULT_LIMIT,
  COLLECTION_INTERESTS,
  COLLECTION_MAX_CITIES,
  COLLECTION_MAX_LIMIT,
  collection,
  collectionSummary,
} from './engine/collection.js';
import { compareSummary, compareTrips } from './engine/compare.js';
import {
  COMPARE_DEST_MAX,
  COMPARE_DEST_MIN,
  COMPARE_DEST_TOP_SIGHTS,
  compareDestinations,
  compareDestinationsSummary,
} from './engine/comparedestinations.js';
import { DAY_TRIP_DEFAULT_HOURS, DAY_TRIP_MAX_HOURS, dayTrips, dayTripsSummary } from './engine/daytrips.js';
import {
  DAY_EVENING_FROM,
  DAY_NIGHTLIFE_FROM,
  DAY_WALK_MAX_KM,
  DAY_WALK_SPEED_KMH,
  dayPlan,
  dayPlanSummary,
  type DayPlanParams,
} from './engine/dayplan.js';
import { EXPORT_FORMATS, type ExportFormat, exportTrip } from './engine/export.js';
import { TRIP_FILE_MAX_BYTES, TRIP_FILE_MAX_DEPTH, TRIP_FILE_VERSION, importTripFile, importedTripLine } from './engine/tripfile.js';
import { FIT_MAX_OPTIONS, fitBudget, fitBudgetSummary } from './engine/fit.js';
import { FIND_SIGHT_QUERY_MAX, findSight, findSightSummary } from './engine/findsight.js';
import { EARLY_END_MARGIN_MINUTES, GAP_MIN_MINUTES, planGaps, planGapsSummary } from './engine/gaps.js';
import {
  ORDER_DEFAULT_DAYS,
  ORDER_DEFAULT_TRAVELLERS,
  ORDER_MAX_CITIES,
  ORDER_MIN_CITIES,
  optimizeOrder,
  optimizeOrderSummary,
} from './engine/order.js';
import { MAX_AVOID, MAX_CITIES, MAX_DAYS, MAX_MUST_SEE, MAX_ORDER_DAY_STOPS, MAX_ORDER_STOPS, MAX_TRAVELERS, MAX_TRAVELLERS, PlanError, planTrip } from './engine/planner.js';
import { clip } from './engine/echo.js';
import {
  NEARBY_DEFAULT_LIMIT,
  NEARBY_DEFAULT_RADIUS_KM,
  NEARBY_MAX_LIMIT,
  NEARBY_MAX_RADIUS_KM,
  NEARBY_MIN_RADIUS_KM,
  nearbySights,
  nearbySightsSummary,
} from './engine/nearby.js';
import { packingList, packingSummary } from './engine/packing.js';
import { PHRASEBOOK_NOTE, phrasebook, phrasebookSummary } from './engine/phrasebook.js';
import { DATA_QUALITY, DISCLAIMER, trainTimesNote, tripDataQuality } from './engine/provenance.js';
import { RAIL_LINKS_TOTAL } from './engine/rail.js';
import {
  RAIL_CHANGE_MINUTES,
  RAIL_OPTIONS_DEFAULT_LIMIT,
  RAIL_OPTIONS_MAX_LIMIT,
  railOptions,
  railOptionsSummary,
} from './engine/railoptions.js';
import { dailyPerPerson, exploreDestinations, monthName, resolveDestination } from './engine/search.js';
import {
  SPLIT_MAX_CATEGORIES,
  SPLIT_MAX_TRAVELLERS,
  SPLIT_NAME_MAX,
  splitCosts,
  splitCostsSummary,
} from './engine/split.js';
import { SUGGEST_DEFAULT_DAYS, SUGGEST_DEFAULT_TRAVELLERS, SUGGEST_MAX_DAYS, SUGGEST_MAX_RESULTS, SUGGEST_MAX_TRAVELLERS, SUGGEST_MIN_DAYS, suggestTrip, suggestTripSummary } from './engine/suggest.js';
import { starterItineraries, starterItinerariesSummary } from './engine/starters.js';
import {
  WALK_DEFAULT_HOURS,
  WALK_MAX_HOURS,
  WALK_MAX_SIGHTS,
  WALK_MIN_HOURS,
  WALK_SPEED_KMH,
  walkingTour,
  walkingTourSummary,
} from './engine/walk.js';
import type { Destination, ExploreResult, LiveAdapters, LiveTripInput, Trip } from './types.js';

export const VERSION = '0.1.0';
export const VIEW_URI = 'ui://tripcanvas/view.html';

const FALLBACK_HTML =
  '<!doctype html><meta charset=utf-8><body><p>The TripCanvas view is not built yet. Run npm run build.</p></body>';

let viewHtml: string | undefined;

/** Read the built view once: the HTTP transport creates a server per request. */
function loadViewHtml(): string {
  if (viewHtml) return viewHtml;
  const p = viewHtmlPath();
  viewHtml = p ? readFileSync(p, 'utf8') : FALLBACK_HTML;
  return viewHtml;
}

const Tier = z.enum(['budget', 'mid', 'luxury']);

/**
 * Input size limits (round 4; decided for the owner, see key_decisions/2026-12-12-optimize-calls.md).
 * Without them a multi-megabyte stdio message cost about a second of SDK parsing and validation.
 * Each is far above any real request: the longest city name is 16 characters, the longest sight id
 * 44, a trip has at most 12 cities of at most 14 sights, and the engine reads 24 interests.
 */
export const INPUT_LIMITS = {
  /** One city name, interest, sight id, date or `get_destination` name. */
  name: 200,
  /** `destinations` or `interests` written as one piece of text. */
  text: 2000,
  /** Cities in a `destinations` list: the engine's own limit. */
  cities: MAX_CITIES,
  /** Items in an `interests` list (the engine reads the first 24 and says how many it left out). */
  interests: 40,
  /** Items in `excludePois` (12 cities × 14 sights = 168 at most). */
  excludePois: 200,
  /** Sight ids in one day of `order`, and in the whole `order` (12 cities × 14 sights = 168 at most). */
  orderDay: MAX_ORDER_DAY_STOPS,
  order: MAX_ORDER_STOPS,
} as const;

const L = INPUT_LIMITS;
const short = () => z.string().max(L.name, { error: `at most ${L.name} characters` });
const text = (min = 0) => z.string().min(min).max(L.text, { error: `at most ${L.text} characters` });
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max, { error: `at most ${max} items` });

/**
 * A union reports "Invalid input" when every branch fails, which hides the limit that was hit; pass
 * on the size issue instead, prefixed with its path inside the field (`2.query: at most 200 ...`).
 */
const sized = <A extends z.ZodType, B extends z.ZodType>(a: A, b: B) =>
  z.union([a, b], {
    error: (iss) => {
      const all = ((iss as { errors?: { code: string; message: string; path?: PropertyKey[] }[][] }).errors ?? []).flat();
      // Our limit messages all read "at most N ..."; a nested union passes its own on the same way.
      const big = all.find((e) => /^(?:.*: )?at most \d+ /.test(e.message));
      if (!big) return undefined;
      return big.path?.length ? `${big.path.map(String).join('.')}: ${big.message}` : big.message;
    },
  });

const planInput = z.object({
  destinations: sized(
    list(
      sized(short(), z.object({ query: short(), days: z.number().int().min(1).max(MAX_DAYS).optional() })),
      L.cities,
    ).min(1),
    text(1),
  )
    .describe(
      'Cities to visit: names such as Tokyo, objects with a fixed number of days, or text like "Tokyo, Kyoto and Osaka". A country ("Italy", "USA") also works: alone with enough days it becomes a tour of its covered cities, otherwise its best-covered city is used and the result says which.',
    ),
  days: z.number().int().min(1).max(MAX_DAYS).optional().describe('Total trip length. Omit to use the ideal stay per city.'),
  travellers: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRAVELLERS)
    .optional()
    .describe(
      `Party size the budget is priced for, a whole number from 1 to ${MAX_TRAVELLERS}: a room is shared by two, food, local transport, activities and the journeys between cities are per person, and the three tiers are totals for the group. Same party as travelers; when both are given this one wins. Default 2.`,
    ),
  travelers: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRAVELERS)
    .optional()
    .describe(
      `Number of people, a whole number from 1 to ${MAX_TRAVELERS}. Default 2. travellers is the same party size (1-${MAX_TRAVELLERS}) spelled the way the budget docs use; it wins when both are given.`,
    ),
  style: Tier.optional().describe('Budget tier. Omit to let budgetUSD pick it, or default to mid.'),
  budgetUSD: z.number().positive().optional().describe('Total budget for the whole group in US dollars.'),
  pace: z.enum(['relaxed', 'balanced', 'packed']).optional(),
  interests: sized(list(short(), L.interests), text())
    .optional()
    .describe('For example food, history, nature, art, nightlife, as a list or as text. Everyday words such as temples, museums, beaches or kids are understood; anything that matches no sight is reported in the warnings.'),
  startDate: short().optional().describe('First day as YYYY-MM-DD.'),
  month: z.number().int().min(1).max(12).optional().describe('Travel month 1-12 when no start date is known.'),
  optimizeRoute: z.boolean().optional().describe('Reorder stops to cut backtracking. Default true; the first stop stays first.'),
  returnToStart: z
    .boolean()
    .optional()
    .describe(
      'Return to where you started: after the last city, travel back to the first city. The return leg joins the inter-city travel (legs, the between-cities budget, CO2 and distance) and the last day as returnTravel, and shows in the text summary and the Markdown, HTML and calendar exports. A single-city trip has nothing to return from and says so. Default false.',
    ),
  travelMode: z
    .enum(['auto', 'train'])
    .optional()
    .describe(
      'How to travel between cities. "train" takes the train wherever one exists (most of Europe, Japan, Korea, China), even when a flight or, on a short hop, the drive would be quicker; the other stays on each leg as the alternative. Default auto.',
    ),
  excludePois: list(short(), L.excludePois).optional().describe('Point-of-interest ids to leave out.'),
  mustSee: list(short(), MAX_MUST_SEE)
    .optional()
    .describe(
      `Sights you must see, up to ${MAX_MUST_SEE} names or ids such as "Colosseum" or "rome-colosseum". Accents and small typos are tolerated. Each one is scheduled in its city and flagged mustSee on its stop; a sight in a city the request did not name adds that city at the end of the trip and says so. A sight not in the dataset is an error naming it.`,
    ),
  avoid: list(short(), MAX_AVOID)
    .optional()
    .describe(
      `Things to leave out, up to ${MAX_AVOID} sight names or ids and/or city names such as "Colosseum", "rome-colosseum" or "Porto". Accents and small typos are tolerated. Avoided sights never appear in any day; an avoided city is left out of the trip and the plan says so; a city with every sight avoided is dropped too. Unknown text, or a sight that is both mustSee and avoid, is an error naming it.`,
    ),
  order: list(
    z.object({
      city: short().describe('Destination id, as in the trip\'s cities.'),
      days: list(list(short(), L.orderDay), MAX_DAYS).describe('The city\'s days in order; each lists sight ids in visiting order.'),
    }),
    L.cities,
  )
    .refine((o) => o.reduce((n, c) => n + c.days.reduce((m, d) => m + d.length, 0), 0) <= L.order, {
      error: `at most ${L.order} sight ids in all`,
    })
    .optional()
    .describe(
      "Your own order of days and stops per city, as the TripCanvas view sends it when the user moves a day or a stop. Leave it out to let the planner order them; keep it from the trip's echoed request to keep the user's order. Times, travel and the budget are re-planned for the new order.",
    ),
});

const fitBudgetInput = planInput
  .omit({ style: true, budgetUSD: true, optimizeRoute: true, travelMode: true, excludePois: true, order: true })
  .extend({
    budgetUSD: z
      .union([z.number(), short()])
      .describe(
        'Target total for the whole group in US dollars, required: a positive number such as 2500 (a string like "$2,500" also works). The balanced (mid) plan total is compared with it.',
      ),
  });

const optimizeOrderInput = z.object({
  cities: sized(list(short(), ORDER_MAX_CITIES).min(1), text(1)).describe(
    `${ORDER_MIN_CITIES} to ${ORDER_MAX_CITIES} cities to put in the best order, as names or ids: a list such as ["Lisbon", "Porto", "Madrid"] or text like "Lisbon, Porto and Madrid". Resolved the same way as plan_trip's destinations; an unknown city is an error with close matches.`,
  ),
  days: z
    .number()
    .int()
    .min(1)
    .max(MAX_DAYS)
    .optional()
    .describe(`Total trip length in days (default ${ORDER_DEFAULT_DAYS}). Framing only: it does not change travel hours or the best order.`),
  travellers: z
    .number()
    .int()
    .min(1)
    .max(MAX_TRAVELLERS)
    .optional()
    .describe(`Party size the travel cost saving is priced for, a whole number from 1 to ${MAX_TRAVELLERS} (default ${ORDER_DEFAULT_TRAVELLERS}).`),
  start: short()
    .optional()
    .describe('A city from the list the best order must start at, as a name or id. Omit to let any city start the trip.'),
  roundTrip: z.boolean().optional().describe('Return to the first city after the last: the last leg travels back to the start. Default false.'),
  pace: z.enum(['relaxed', 'balanced', 'packed']).optional().describe('Trip pace, framing only (default balanced).'),
});

const exploreInput = z.object({
  month: z.number().int().min(1).max(12).optional(),
  interests: sized(list(short(), L.interests), text()).optional(),
  maxDailyUSD: z.number().positive().optional().describe('Cap on cost per person per day.'),
  region: z.enum(['asia', 'europe', 'americas', 'africa', 'middle-east', 'oceania']).optional(),
  style: Tier.optional(),
  limit: z.number().int().min(1).max(24).optional(),
  fromCity: short()
    .optional()
    .describe(
      'Start city, as a name, id or alias. With it the results are the cities reachable by train, fastest first, each with railHours (time on the rails) and railVia (where it changes trains).',
    ),
  maxHours: z
    .number()
    .min(0.5)
    .max(48)
    .optional()
    .describe(
      'With fromCity: list only cities reachable within this many hours door to door (the rail time plus the 30-minute station allowance). Omit to list every city reachable by rail.',
    ),
});


const dayTripsInput = z.object({
  city: short().describe('City to start from, as a name, id or alias, for example Florence.'),
  maxHours: z
    .number()
    .min(0.5)
    .max(DAY_TRIP_MAX_HOURS)
    .optional()
    .describe(
      `Longest one-way train time in hours, 0.5 to ${DAY_TRIP_MAX_HOURS} (default ${DAY_TRIP_DEFAULT_HOURS}). Round-trip hours in the answer are twice the one-way time.`,
    ),
});

const bestMonthsInput = z.object({
  cities: sized(list(short(), BEST_MONTHS_MAX_CITIES).min(1), text(1)).describe(
    `1 to ${BEST_MONTHS_MAX_CITIES} cities to rank the months for, as names or ids: a list such as ["Tokyo", "Kyoto"] or text like "Tokyo and Kyoto". A name not in the dataset is an error with close matches.`,
  ),
  months: list(z.number().int().min(1).max(12), 12)
    .min(1)
    .optional()
    .describe('Restrict the ranking to these months, 1 (January) to 12 (December). Omit to rank all twelve.'),
  days: z
    .number()
    .int()
    .min(1)
    .max(MAX_DAYS)
    .optional()
    .describe(`Trip length in days the answer is framed for (default ${BEST_MONTHS_DEFAULT_DAYS}). It does not change the monthly climate figures or the score.`),
});

const nearbySightsInput = z.object({
  city: short().describe('City to look around, as a name, id or alias, for example Florence.'),
  radiusKm: z
    .number()
    .min(NEARBY_MIN_RADIUS_KM)
    .max(NEARBY_MAX_RADIUS_KM)
    .optional()
    .describe(
      `Search radius in straight-line kilometres from the city centre, ${NEARBY_MIN_RADIUS_KM} to ${NEARBY_MAX_RADIUS_KM} (default ${NEARBY_DEFAULT_RADIUS_KM}).`,
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(NEARBY_MAX_LIMIT)
    .optional()
    .describe(`Most sights to list, 1 to ${NEARBY_MAX_LIMIT} (default ${NEARBY_DEFAULT_LIMIT}), nearest first.`),
});

const collectionInput = z.object({
  cities: sized(list(short(), COLLECTION_MAX_CITIES).min(1), text(1))
    .optional()
    .describe(
      `1 to ${COLLECTION_MAX_CITIES} cities to search, as names or ids: a list such as ["Tokyo", "Kyoto"] or text like "Tokyo and Kyoto". Omit to search all cities. A name not in the dataset is an error with close matches.`,
    ),
  category: short()
    .optional()
    .describe(`Only sights in this category: ${COLLECTION_CATEGORIES.join(', ')}. Anything else is an error listing the accepted categories.`),
  interest: short()
    .optional()
    .describe(`Only sights with this interest tag: ${COLLECTION_INTERESTS.join(', ')}. Anything else is an error listing the accepted interests.`),
  free: z.boolean().optional().describe('Only free sights: true keeps sights whose entry cost is $0 where the data has a price. Omit or false for all sights.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(COLLECTION_MAX_LIMIT)
    .optional()
    .describe(`Most sights to list, 1 to ${COLLECTION_MAX_LIMIT} (default ${COLLECTION_DEFAULT_LIMIT}), must-see first, then by city name and sight name.`),
});

const railOptionsInput = z.object({
  from: short().describe('City to start from: a destination name, id or alias (London, paris, NYC) or a rail hub on the graph (Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga, Delhi, Taichung, Tainan, Kaohsiung, Hualien).'),
  to: short().describe('City to travel to, in the same forms as from.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(RAIL_OPTIONS_MAX_LIMIT)
    .optional()
    .describe(`Most one-change routes to list, 1 to ${RAIL_OPTIONS_MAX_LIMIT} (default ${RAIL_OPTIONS_DEFAULT_LIMIT}), fastest first. Direct links are always listed.`),
});

const compareDestinationsInput = z.object({
  destinations: sized(list(short(), COMPARE_DEST_MAX).min(1), text(1)).describe(
    `${COMPARE_DEST_MIN} to ${COMPARE_DEST_MAX} destinations to compare side by side, as names or ids: a list such as ["Tokyo", "Kyoto", "Lisbon"] or text like "Tokyo, Kyoto and Lisbon". Resolved like plan_trip's destinations; an unknown destination is an error with close matches, a repeated one is kept once, and fewer than ${COMPARE_DEST_MIN} or more than ${COMPARE_DEST_MAX} are refused.`,
  ),
});

const walkingTourInput = z.object({
  city: short().describe('City to walk around, as a name, id or alias, for example Rome.'),
  hours: z
    .number()
    .min(WALK_MIN_HOURS)
    .max(WALK_MAX_HOURS)
    .optional()
    .describe(
      `Hours budget for the whole loop, ${WALK_MIN_HOURS} to ${WALK_MAX_HOURS} (default ${WALK_DEFAULT_HOURS}): walking at ${WALK_SPEED_KMH} km/h plus each sight's typical visit time from the dataset, including the walk back to the start.`,
    ),
});

const dayPlanInput = planInput.extend({
  destinations: planInput.shape.destinations
    .optional()
    .describe(
      'The trip to take the day from (same as plan_trip): names such as Rome, objects with a fixed number of days, or text like "Rome, Florence and Venice". Give with day. For one day in a single city, give city instead.',
    ),
  day: z
    .number()
    .int()
    .min(1)
    .max(MAX_DAYS)
    .optional()
    .describe('Which day of the planned trip to lay out hour by hour, 1 to N (default 1). With city, only 1 is allowed.'),
  city: short()
    .optional()
    .describe('Plan one day in this city instead of a day of a trip: a name, id or alias such as Rome or florence. Give city or destinations, not both.'),
  date: short()
    .optional()
    .describe('With city: the date of the day as YYYY-MM-DD, for example 2027-05-03. Its weekday decides which sights are closed. Omit to leave closing days unchecked.'),
});

const splitMoney = z
  .union([z.number(), z.string().max(40, { error: 'at most 40 characters' })])
  .describe('An amount in US dollars, such as 1200.50 (a string like "$1,200.50" also works); at most two decimal places.');

const splitName = z.string().max(SPLIT_NAME_MAX, { error: `at most ${SPLIT_NAME_MAX} characters` });

const splitTravellers = z
  .union([
    z.number().int().min(1).max(SPLIT_MAX_TRAVELLERS),
    sized(list(splitName, SPLIT_MAX_TRAVELLERS).min(1), text(1)),
  ])
  .describe(
    `The travellers, ${SPLIT_MAX_TRAVELLERS} at most: names as a list such as ["Ana", "Ben", "Cy"] or as text like "Ana, Ben and Cy", or a count such as 4 (numbered Traveller 1, Traveller 2, ...). Names must be different; case and spacing are ignored when matching shares and paidBy.`,
  );

const splitNameMap = z
  .record(splitName, z.union([z.number(), z.string().max(40, { error: 'at most 40 characters' })]));

const splitCostsInput = z.object({
  total: splitMoney
    .optional()
    .describe('The cost to split, in US dollars, such as 1200 or "$1,200.50". Give total or categories, not both.'),
  categories: list(
    z.object({
      name: splitName.optional().describe('What the money was for, such as Stay or Food; omitted means "Category 1", "Category 2", ...'),
      amount: splitMoney,
    }),
    SPLIT_MAX_CATEGORIES,
  )
    .min(1)
    .optional()
    .describe(
      `The cost broken into 1 to ${SPLIT_MAX_CATEGORIES} named parts, such as [{"name": "Stay", "amount": 600}, {"name": "Food", "amount": 300}]; their amounts are added up and split. Give categories or total, not both.`,
    ),
  travellers: splitTravellers,
  shares: splitNameMap
    .optional()
    .describe(
      'Custom shares (weights) by traveller name, such as {"Ana": 2, "Ben": 1} or {"Ana": 50, "Ben": 30, "Cy": 20}. Weights are 0 to 1000000 with at most six decimal places; a traveller not listed counts as 1 and weight 0 pays nothing.',
    ),
  paidBy: splitNameMap
    .optional()
    .describe(
      "Who has already paid how much, by traveller name, in US dollars, such as {\"Ana\": 600, \"Ben\": 400}. Unlisted travellers paid 0. The amounts must add up to the total; omit paidBy to see only each traveller's share.",
    ),
});

const starterItinerariesInput = z.object({
  id: short()
    .optional()
    .describe('One starter itinerary by id or name, for example japan-first-trip or "Classic Japan"; a small typo is read when one is clearly closest. Omit to list them all.'),
  region: short()
    .optional()
    .describe('Only starters in this region: asia, europe, americas, africa, middle-east or oceania (case, hyphens and a leading "the" are ignored).'),
  maxDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_DAYS)
    .optional()
    .describe(`Only starters of at most this many days (1 to ${MAX_DAYS}).`),
});

const suggestTripInput = z.object({
  month: z
    .union([z.number(), short()])
    .describe('Travel month, required: a whole number from 1 (January) to 12 (December), or a name such as October or Oct.'),
  days: z
    .number()
    .optional()
    .describe(`Trip length in days, ${SUGGEST_MIN_DAYS} to ${SUGGEST_MAX_DAYS} (default ${SUGGEST_DEFAULT_DAYS}). It sets the estimated cost.`),
  budget: z
    .number()
    .optional()
    .describe(
      'Total budget for the whole trip in US dollars, for the party. Destinations whose mid-tier estimate fits are kept and scored a little higher; if none fit, the cheapest come back marked over budget.',
    ),
  travellers: z
    .number()
    .optional()
    .describe(`Party size the estimate is priced for, 1 to ${SUGGEST_MAX_TRAVELLERS} (default ${SUGGEST_DEFAULT_TRAVELLERS}).`),
  region: short()
    .optional()
    .describe(
      'Narrow to a continent or area (Europe, Asia, Americas, Africa, Middle East, Oceania) or a country (Japan, Italy, ...). An interest word such as beach or food is read as an interest.',
    ),
  interests: sized(list(short(), L.interests), text())
    .optional()
    .describe('Interests such as beach, food, history or nature, as a list or as text. Only destinations matching at least one are kept.'),
});

const findSightInput = z.object({
  query: z
    .string()
    .min(1, { error: 'give a sight name or id to search for, for example Louvre' })
    .max(FIND_SIGHT_QUERY_MAX, { error: `at most ${FIND_SIGHT_QUERY_MAX} characters` })
    .describe('A sight name or id, or part of one, 1 to 60 characters, for example Louvre, Sacre Coeur or Colosseum.'),
  city: short()
    .optional()
    .describe('Narrow the search to one city, as a name, id or alias, for example Paris. Omit to search every city.'),
});


function tripSummary(t: Trip): string {
  const lines = [
    `${t.title} for ${t.travelers} (${t.pace} pace, ${t.budget.tier} budget).`,
    `Estimated total: $${t.budget.total.toLocaleString('en-US')}, about $${t.budget.perPersonPerDay.toLocaleString('en-US')} per person per day.`,
  ];
  for (const d of t.days) {
    const via = d.travel?.via?.length ? ` via ${d.travel.via.join(', ')}` : '';
    const travel = d.travel ? ` [${d.travel.mode} from ${d.travel.from}${via}, about ${d.travel.hours} h]` : '';
    const backVia = d.returnTravel?.via?.length ? ` via ${d.returnTravel.via.join(', ')}` : '';
    const back = d.returnTravel ? ` [return ${d.returnTravel.mode} to ${d.returnTravel.to} from ${d.returnTravel.from}${backVia}, about ${d.returnTravel.hours} h]` : '';
    const stops = d.stops.map((s) => `${s.start} ${s.name}`).join('; ');
    // A day with stops can still carry a note (when to leave for a day trip), so keep both.
    const detail = [stops, d.note].filter(Boolean).join('. ');
    lines.push(`Day ${d.day} - ${d.city}: ${d.title}${travel}${back}. ${detail}`);
  }
  const must = t.days.flatMap((d) => d.stops.filter((s) => s.mustSee).map((s) => `${s.name} (Day ${d.day}, ${d.city})`));
  if (must.length) lines.push(`Must-see: ${must.join('; ')}.`);
  if (t.leftOut) {
    const parts = [
      ...t.leftOut.cities.map((c) => `${c.name} (${c.reason === 'no-sights' ? 'no sights left' : 'city'})`),
      ...t.leftOut.sights.map((s) => `${s.name} (${s.city})`),
    ];
    lines.push(parts.length ? `Left out: ${parts.join('; ')}.` : 'Left out: none of the avoided items were in this trip.');
  }
  if (t.warnings.length) lines.push(`Notes: ${t.warnings.join(' ')}`);
  const trains = trainTimesNote(t.legs);
  if (trains) lines.push(trains);
  lines.push(DISCLAIMER);
  return lines.join('\n');
}

function exploreSummary(r: ExploreResult): string {
  const from = r.query.fromCity;
  if (from) {
    // Reach mode: the text names the route and both times, since those are the point of the query.
    if (!r.results.length) return r.notes?.length ? r.notes.join('\n') : `Nothing is reachable by train from ${from}.`;
    const hours = r.query.maxHours !== undefined ? ` within ${r.query.maxHours} h door to door` : '';
    const head = `Reachable from ${from} by train${hours}: ${r.results.length} of ${r.total} cities, fastest first.`;
    const rows = r.results.map((x, i) => {
      const via = x.railVia?.length ? `changing at ${x.railVia.join(', ')}` : 'direct';
      const rail = `${x.railHours!} h by train, ${x.doorToDoorHours!} h door to door, ${via}`;
      return `${i + 1}. ${x.name}, ${x.country}. ${rail}. ${x.reasons.join('. ')}. Highlights: ${x.highlights.join(', ')}.`;
    });
    return [head, ...rows, ...(r.notes ?? []), DISCLAIMER].join('\n');
  }
  if (!r.results.length) return 'No destinations match those filters. Try a higher daily cap or a different region.';
  const head = `Top ${r.results.length} of ${r.total} matches${r.query.month ? ` for ${monthName(r.query.month)}` : ''}:`;
  const rows = r.results.map(
    // The reasons already carry the daily cost, so the line does not repeat it.
    (x, i) => `${i + 1}. ${x.name}, ${x.country}. ${x.reasons.join('. ')}. Highlights: ${x.highlights.join(', ')}.`,
  );
  return [head, ...rows, ...(r.notes ?? []), DISCLAIMER].join('\n');
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A readable city brief for hosts that only show text; the full record is in structuredContent. */
function destinationSummary(d: Destination, perDay: Record<'budget' | 'mid' | 'luxury', number>): string {
  const lines = [
    `${d.name}, ${d.country}: ${d.tagline}`,
    `Best months: ${d.bestMonths.map((m) => monthName(m)).join(', ')}. Recommended stay: ${d.minDays} to ${d.idealDays} days.`,
    `Per person per day (room shared by two${d.nightlyFeeUSD ? `, with the $${d.nightlyFeeUSD} fee each visitor pays per night` : ''}): budget $${Math.round(perDay.budget)}, mid $${Math.round(perDay.mid)}, luxury $${Math.round(perDay.luxury)}.`,
    `Average highs by month (C): ${d.climate.avgHighC.join(', ')}. Rainy days: ${d.climate.rainyDays.join(', ')}.`,
    `Currency ${d.currency}; languages: ${d.languages.join(', ')}; time zone ${d.timezone}${d.airport ? `; airport ${d.airport}` : ''}.`,
    '',
    'Sights:',
  ];
  for (const p of d.pois) {
    const cost = p.costUSD > 0 ? `$${Number.isInteger(p.costUSD) ? p.costUSD : p.costUSD.toFixed(2)}` : 'free';
    const closed = p.closedDays?.length ? `, closed ${p.closedDays.map((x) => DAY_NAMES[x]).join('/')}` : '';
    lines.push(`- ${p.name} (${p.category}, ${p.durationHours} h, ${cost}, best in the ${p.bestTime === 'any' ? 'day' : p.bestTime}${closed}): ${p.blurb}`);
  }
  lines.push('', 'Tips:', ...d.tips.map((t) => `- ${t}`), DISCLAIMER);
  return lines.join('\n');
}

/** Every result says how far its figures are verified (`dataQuality`), next to the same note in the text. */
const asStructured = (v: object): Record<string, unknown> => ({ ...v, dataQuality: DATA_QUALITY });
/** The same for a result carrying a trip, whose `dataQuality` also says whether its own train times are sourced. */
const tripStructured = (v: object, trip: Trip): Record<string, unknown> => ({ ...v, dataQuality: tripDataQuality(trip.legs) });
const errorResult = (text: string) => ({ isError: true as const, content: [{ type: 'text' as const, text }] });

/**
 * A PlanError is the caller's to fix and is returned as is. Anything else is our bug: it is logged
 * to stderr and the caller gets a fixed message, not the exception's text (round 3 found
 * "alias.split is not a function" returned for the destination "constructor").
 */
function guarded<A, R>(handler: (args: A) => R | Promise<R>) {
  return async (args: A) => {
    try {
      return await handler(args);
    } catch (e) {
      if (e instanceof PlanError) return errorResult(e.message);
      console.error('TripCanvas tool error:', e);
      return errorResult('TripCanvas hit an internal error on this request. Try rephrasing it; the error was logged on the server.');
    }
  };
}

/** The live adapters' view of a planned trip: each city with its currency and its dated days. */
function liveInput(t: Trip, currency: string | undefined): LiveTripInput {
  const byId = new Map(allDestinations().map((d) => [d.id, d]));
  return {
    cities: t.cities.map((c) => ({
      id: c.id,
      name: c.name,
      lat: c.lat,
      lon: c.lon,
      currency: byId.get(c.id)?.currency ?? 'USD',
      dates: t.days.filter((d) => d.destinationId === c.id && d.date).map((d) => d.date!),
    })),
    budget: { total: t.budget.total, perPerson: t.budget.perPerson, perPersonPerDay: t.budget.perPersonPerDay },
    ...(currency ? { currency: currency.toUpperCase() } : {}),
  };
}

export interface ServerOptions {
  /**
   * Live weather and exchange-rate adapters (backend/src/live/), off unless the entry point is
   * started with `--live` or TRIPCANVAS_LIVE. Without them the server makes no network call and
   * answers exactly as it always has.
   */
  live?: LiveAdapters;
}

export function createServer(options: ServerOptions = {}): McpServer {
  const server = new McpServer({ name: 'tripcanvas', version: VERSION });
  const live = options.live;
  // The `currency` argument exists only while live exchange rates are on, so the schema a client
  // sees with the adapters off is unchanged.
  const planSchema = live?.fx
    ? planInput.extend({
        currency: z
          .string()
          .regex(/^[A-Za-z]{3}$/, { error: 'a three-letter ISO 4217 code such as EUR' })
          .optional()
          .describe(
            'Also show the budget in this currency (ISO 4217, for example EUR or JPY) at the latest European Central Bank reference rate. The local currency of every city is shown anyway.',
          ),
      })
    : planInput;
  const liveNames = [live?.weather ? 'the weather forecast (Open-Meteo)' : null, live?.fx ? 'exchange rates (ECB, via Frankfurter)' : null].filter(Boolean);

  registerAppTool(
    server,
    'plan_trip',
    {
      title: 'Plan a trip',
      description:
        `Build a day-by-day itinerary with route, timings and a budget for one or more cities, shown on an interactive globe. Works offline from a curated dataset. Pass mustSee with sight names or ids to guarantee them, avoid to leave sights or cities out, and returnToStart to travel back to the first city at the end. Covered cities: ${allDestinations().map((d) => d.name).join(', ')}.` +
        (live ? ` This server also adds live values, marked as live with their source and time: ${liveNames.join(' and ')}.` : ''),
      inputSchema: planSchema,
      // Live adapters reach outside services, so the tool is no longer closed-world.
      annotations: { readOnlyHint: true, openWorldHint: Boolean(live) },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    guarded(async (args: z.infer<typeof planInput> & { currency?: string }) => {
      const { currency, ...planArgs } = args;
      const trip = planTrip(planArgs);
      if (!live) return { content: [{ type: 'text' as const, text: tripSummary(trip) }], structuredContent: tripStructured(trip, trip) };
      const values = await live.forTrip(liveInput(trip, currency));
      const extra = live.describe(values, trip.budget.total);
      return {
        content: [{ type: 'text' as const, text: extra ? `${tripSummary(trip)}\n${extra}` : tripSummary(trip) }],
        structuredContent: tripStructured({ ...trip, live: values }, trip),
      };
    }),
  );

  registerAppTool(
    server,
    'explore_destinations',
    {
      title: 'Explore destinations',
      description:
        'Suggest where to go, ranked by travel month, interests and daily budget, shown as pins on an interactive globe. With fromCity, lists the cities a train can reach from there within maxHours, fastest first, with the route and hours.',
      inputSchema: exploreInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    guarded((args) => {
      const result = exploreDestinations(args, allDestinations());
      return { content: [{ type: 'text' as const, text: exploreSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'get_destination',
    {
      title: 'Destination details',
      description: 'Full details for one city: climate by month, daily costs, points of interest and tips.',
      inputSchema: z.object({ name: short().describe('City name or id, for example Lisbon.') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ name }: { name: string }) => {
      const r = resolveDestination(name, allDestinations());
      if (!r.match) {
        const hint = r.suggestions.length ? ` Did you mean: ${r.suggestions.join(', ')}?` : '';
        return errorResult(`Not in the TripCanvas dataset yet: ${clip(name)}.${hint}`);
      }
      const d = r.match;
      const perDay = { budget: dailyPerPerson(d, 'budget'), mid: dailyPerPerson(d, 'mid'), luxury: dailyPerPerson(d, 'luxury') };
      return {
        content: [{ type: 'text' as const, text: destinationSummary(d, perDay) }],
        structuredContent: asStructured({ kind: 'destination', destination: d, perPersonPerDayUSD: perDay }),
      };
    }),
  );

  server.registerTool(
    'export_trip',
    {
      title: 'Export a trip',
      description:
        'Export an itinerary as Markdown, a CSV spreadsheet (a header row and one row per stop: day, date, city, country, start time, end time, sight id, sight name, category, mustSee; RFC 4180 quoting, CRLF), a self-contained printable HTML page (one file with inline CSS, no scripts or external resources, every string escaped: title, dates, totals and travel hours, the cost breakdown, the day-by-day plan with times, sights, categories and notes, tips and the data-quality footer), an iCalendar (.ics) file (one all-day event per day), a map file: KML (Google My Maps, Google Earth), GPX (Organic Maps, Maps.me, OsmAnd) or GeoJSON (GIS tools), or a portable JSON trip file (format "tripcanvas-trip", version 1: the plan_trip arguments that produced the trip, the resolved plan summary of days, cities and dates, and a sha256 checksum over the normalized payload, deterministic so the same trip and request always give the same bytes; import_trip reads it back and re-plans the same trip exactly). Takes the same arguments as plan_trip plus a format. The calendar needs a startDate; the maps, CSV, HTML and JSON do not (the CSV date column is blank without one, the page shows no dates, and the JSON summary has no dates). A trip with no stops cannot be exported as CSV and says so. A map file has a numbered pin for every stop, a route line per day in visit order, and the city centres, with coordinates from the offline dataset.',
      inputSchema: planSchema.extend({
        format: z
          .enum(EXPORT_FORMATS)
          .describe('markdown for a readable document, ics for a calendar file, kml for Google My Maps or Google Earth, gpx for Organic Maps, Maps.me or OsmAnd, geojson for GIS tools, csv for a spreadsheet with one row per stop, html for a self-contained printable page, json for a portable trip file that import_trip reopens exactly (the request, the resolved summary and a sha256 checksum).'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ format, currency, ...args }: z.infer<typeof planInput> & { format: ExportFormat; currency?: string }) => {
      const trip = planTrip(args);
      const file = exportTrip(trip, format, format === 'json' ? { ...args, ...(currency ? { currency } : {}) } : undefined);
      return {
        content: [{ type: 'text' as const, text: file.text }],
        structuredContent: tripStructured(
          { kind: 'export', format, ...file, ...(trip.avoid ? { avoid: trip.avoid, leftOut: trip.leftOut } : {}) },
          trip,
        ),
      };
    }),
  );

  server.registerTool(
    'import_trip',
    {
      title: 'Import a saved trip',
      description:
        `Reopen a trip saved as a TripCanvas trip file: takes the JSON that export_trip with format "json" writes (format "tripcanvas-trip", version ${TRIP_FILE_VERSION}) and plans it again through the same engine as plan_trip, so a saved trip comes back exactly as it was planned: the same days, cities, stops, dates, budget and warnings. The file is checked strictly before anything is planned: at most ${TRIP_FILE_MAX_BYTES} UTF-8 bytes and at most ${TRIP_FILE_MAX_DEPTH} levels of nested lists and objects, only the known fields (no unknown keys at any level), every value of the right type and in range for the plan_trip arguments, the resolved summary consistent, the sha256 checksum verified, and then the planner's own rules (an unknown city or sight is an error naming it). Read-only and offline. Returns the same trip text and structuredContent as plan_trip, plus imported: the format, version, checksum, byte size, request and summary read from the file. A malformed file is a plain error result, never a crash.`,
      inputSchema: z.object({
        file: z
          .string()
          .max(TRIP_FILE_MAX_BYTES * 2, { error: `at most ${TRIP_FILE_MAX_BYTES * 2} characters; a trip file is at most ${TRIP_FILE_MAX_BYTES} bytes` })
          .describe('The complete trip file as text, exactly as export_trip wrote it with format "json": a JSON object with format "tripcanvas-trip", version 1, the request, the summary and the checksum.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ file }: { file: string }) => {
      const { trip, imported } = importTripFile(file);
      return {
        content: [{ type: 'text' as const, text: `${importedTripLine(imported)}\n${tripSummary(trip)}` }],
        structuredContent: tripStructured({ ...trip, imported }, trip),
      };
    }),
  );

  registerAppTool(
    server,
    'compare_trips',
    {
      title: 'Compare two trips',
      description:
        'Compare two trip options side by side, without choosing for the user, shown as a comparison table in the interactive view. Takes two plan_trip requests as a and b and plans both with the same engine. For each: cities in order, days, all three budget tiers (total and per person), inter-city travel by mode and hours, the number of sights, the must-see sights the request listed and a short best-month/climate note for the first city. Returns a compact text table with the differences (A minus B) and which is cheaper per day, cheaper in total, has more travel time and more sights. If one request cannot be planned the error names that side (Trip A or Trip B).',
      inputSchema: z.object({
        a: planInput.describe('Trip A: the same arguments as plan_trip.'),
        b: planInput.describe('Trip B: the same arguments as plan_trip.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    guarded(({ a, b }: { a: z.infer<typeof planInput>; b: z.infer<typeof planInput> }) => {
      const comparison = compareTrips(a, b);
      return { content: [{ type: 'text' as const, text: compareSummary(comparison) }], structuredContent: asStructured(comparison) };
    }),
  );

  server.registerTool(
    'day_trips',
    {
      title: 'Day trips by train',
      description:
        'Day trips by train from one city: every covered city reachable within maxHours one way (default 2, at most 6), fastest first, each with the hours on the rails, the round-trip hours (2 x one-way, assuming a same-day return), the route (change cities, empty for direct) and the top 5 sights of that city with their ids. Times are typical durations from the rail graph, not a timetable: check the timetable for departures and the last train back.',
      inputSchema: dayTripsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ city, maxHours }: { city: string; maxHours?: number }) => {
      const result = dayTrips({ city, maxHours });
      return { content: [{ type: 'text' as const, text: dayTripsSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'find_sight',
    {
      title: 'Find a sight',
      description:
        'Find a sight anywhere in the dataset by name or id, across all 202 cities. Case, accents and punctuation are ignored and small typos are tolerated; exact names and ids come first, then prefix and substring hits, then by city name. Returns up to 20 matches, each with the sight id (for mustSee or avoid), name, city and country; an optional city narrows the search to one city. With no match the text names up to 3 close suggestions. A query with no letters or digits (only punctuation, symbols or spaces) is an error asking for a sight name.',
      inputSchema: findSightInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ query, city }: { query: string; city?: string }) => {
      const result = findSight({ query, city });
      return {
        content: [{ type: 'text' as const, text: findSightSummary(result) }],
        structuredContent: asStructured({ query: result.query, city: result.city, matches: result.matches }),
      };
    }),
  );

  server.registerTool(
    'budget_breakdown',
    {
      title: 'Budget breakdown',
      description:
        'Where the money goes for a trip: takes the same arguments as plan_trip and plans the trip with the same engine, then reads its budget. Returns the total, the cost per person and per person per day, the five categories (stay, food, local transport, activities and between-cities travel) with their amount and share of the total, largest first, the total for each city, and what the same trip costs in every tier. An optional tier (budget, mid or luxury) overrides the tier plan_trip would pick from style, budgetUSD or its mid default. The text is a compact table (category, amount, % of total), the per-city lines and the other two tiers.',
      inputSchema: planInput.extend({
        tier: Tier.optional().describe('Budget tier to break down: budget, mid or luxury. Omit to use the tier plan_trip would pick (style, budgetUSD, or mid).'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ tier, ...args }: z.infer<typeof planInput> & { tier?: 'budget' | 'mid' | 'luxury' }) => {
      const result = budgetBreakdown(args, tier);
      return { content: [{ type: 'text' as const, text: budgetSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'packing_list',
    {
      title: 'Packing list',
      description:
        'Build a packing list from the climate of the months a trip covers, using the same arguments as plan_trip (cities, startDate or month, days, travellers, pace). Each city is read for the months its days fall in: clothing layers for the average highs (warm above 24°C, mild 14 to 24°C, cool 5 to 14°C, cold below 5°C), rain gear when a month has many rainy days (10 or more, with waterproof shoes from 15), sun protection when a month is hot (28°C or more) or sunny, and trip basics from the plan (days, cities, pace, travellers). Every item says which temperatures and rainy days it comes from. Needs a startDate or month; a month with no climate data is an error.',
      inputSchema: planInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof planInput>) => {
      const result = packingList(args);
      return { content: [{ type: 'text' as const, text: packingSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'best_months',
    {
      title: 'Best months to go',
      description:
        `Rank the months for a city or a trip, best first, from the dataset's monthly climate. Takes 1 to ${BEST_MONTHS_MAX_CITIES} cities (names or ids, resolved like destinations), optional months (1-12) to restrict the ranking and days (default ${BEST_MONTHS_DEFAULT_DAYS}, the trip length the answer is framed for). Each month is scored from 0 to 10: start at 10, minus 0.5 per °C the average high is outside 18-26°C and 0.25 per rainy day; for several cities the per-city scores are averaged. Returns the ranked months with the per-city average high and rainy days behind each score. An unknown city is an error with close matches.`,
      inputSchema: bestMonthsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ cities, months, days }: { cities: string | string[]; months?: number[]; days?: number }) => {
      const result = bestMonths({ cities, months, days });
      return {
        content: [{ type: 'text' as const, text: bestMonthsSummary(result, days ?? BEST_MONTHS_DEFAULT_DAYS) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  server.registerTool(
    'nearby_sights',
    {
      title: 'Sights near a city',
      description:
        `What else is near this city: the sights of other covered cities within radiusKm straight-line (haversine) kilometres of this city's centre, nearest first, up to limit sights (default ${NEARBY_DEFAULT_LIMIT}, at most ${NEARBY_MAX_LIMIT}; radius default ${NEARBY_DEFAULT_RADIUS_KM} km, ${NEARBY_MIN_RADIUS_KM} to ${NEARBY_MAX_RADIUS_KM}). Each sight has its id, name, city and country, the distance in km from the centre and the train hours from this city when the rail graph links the two cities (omitted when there is no rail link). The city's own sights are left out. An unknown city is an error with close matches.`,
      inputSchema: nearbySightsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ city, radiusKm, limit }: { city: string; radiusKm?: number; limit?: number }) => {
      const result = nearbySights({ city, radiusKm, limit });
      return {
        content: [{ type: 'text' as const, text: nearbySightsSummary(result) }],
        structuredContent: asStructured({ city: result.city, radiusKm: result.radiusKm, sights: result.sights }),
      };
    }),
  );


  registerAppTool(
    server,
    'suggest_trip',
    {
      title: 'Suggest a trip',
      description:
        `Where should I go? Ranks up to ${SUGGEST_MAX_RESULTS} destinations for a month (1-12 or a month name, required) and optional days (1 to ${SUGGEST_MAX_DAYS}, default ${SUGGEST_DEFAULT_DAYS}), total budget in USD, party size (1 to ${SUGGEST_MAX_TRAVELLERS}, default ${SUGGEST_DEFAULT_TRAVELLERS}), region or country text and interests. Destinations are scored from the month's climate (0-10, the best_months rule) with bonuses when the month is among the city's best months, for matched interests and for budget headroom; a budget filters out destinations that do not fit. Each suggestion has its score, whether the month is among its best months, the estimated mid-tier cost for the whole party for those days, whether it fits the budget, up to three top sights, one or two suggested cities and a short reason. Ordered by score, then name. An unknown month, bad input or an unknown region is an error with a clear message.`,
      inputSchema: suggestTripInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    guarded((args: z.infer<typeof suggestTripInput>) => {
      const result = suggestTrip(args);
      return {
        content: [{ type: 'text' as const, text: suggestTripSummary(result) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  server.registerTool(
    'fit_budget',
    {
      title: 'Fit a trip to a budget',
      description:
        `Can I do this trip for $X, and what would it take? Takes the trip arguments of plan_trip (destinations, days, travellers, pace, interests, mustSee, avoid, returnToStart, startDate, month) plus a required budgetUSD, the target total for the whole group. Plans the trip at the balanced (mid) tier with the same engine: at or under the target it says so with the headroom (per person when there is more than one traveller). Over budget, it returns the gap and up to ${FIT_MAX_OPTIONS} concrete options that close it, each with the new total from plan_trip, whether it now fits and the saving: the budget tier for the same trip; the budget tier one day shorter (never below the cities' minimum days); the balanced tier with days dropped from the longest city one at a time; and the balanced tier with the most expensive optional paid sights left out through avoid until it fits or none are left. A cheaper month is not offered because the dataset has no month-by-month prices. Invalid budgets (zero, negative or not a number) and unknown cities are clear errors.`,
      inputSchema: fitBudgetInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof fitBudgetInput>) => {
      const result = fitBudget(args);
      return { content: [{ type: 'text' as const, text: fitBudgetSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'check_trip',
    {
      title: 'Check a trip',
      description:
        `Does this plan actually work? Takes the same arguments as plan_trip (destinations, days, startDate, month, pace, travellers, interests, mustSee, avoid, and the rest, including budgetUSD) and plans the trip with the same engine, then checks the plan for the problems a traveller should know before booking. Each issue has a severity (warning or info), a code and a short message naming the day or sight: too-packed (more than 10 h of sightseeing, or more than 8 h at a relaxed pace), early-start (first stop before ${EARLY_START}) and late-end (last stop after ${LATE_END}), closed-sight (a sight usually closed on its scheduled weekday, when a startDate is given), empty-day (a day with no sights), travel-heavy (more than ${TRAVEL_DAY_MAX_HOURS} h of inter-city travel on one day), duplicate-sight, must-see-unplaced (a mustSee the planner could not place), and over-budget (the total over budgetUSD when given). Only what the dataset supports is checked: there are no opening hours beyond the closed weekdays, no ticket availability and no seasonal closures. Returns ok (true when there are no warnings), counts and the issues grouped by day: an empty list and ok true mean the plan works. Bad input and unknown cities are errors as for plan_trip.`,
      inputSchema: planInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof planInput>) => {
      const result = checkTrip(args);
      return { content: [{ type: 'text' as const, text: checkTripSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'plan_gaps',
    {
      title: 'Find gaps in a plan',
      description:
        `Where is this plan thin? Takes the same arguments as plan_trip (destinations, days, startDate, month, pace, travellers, interests, mustSee, avoid, and the rest, including budgetUSD) and plans the trip with the same engine. Each day is laid out with the same clock day_plan uses (09:00 start or when free after the arrival journey, the planner's noon lunch hour, evening sights held to ${DAY_EVENING_FROM}:00 and nightlife to ${DAY_NIGHTLIFE_FROM}:00, dinner before an evening sight or from ${DAY_EVENING_FROM}:00 after the last, legs by the planner's walk or transit rule), on the plan's own stops. Then it reports the holes a traveller would notice, each with a code, a message naming the day and city (or the sight), and where they apply day, start, end, minutes and sight: unplanned-time (a free stretch of at least ${GAP_MIN_MINUTES} minutes inside a day taken by no sight, leg or meal slot, between the day's start and the end of its last stop or meal slot, with start, end and minutes), no-sights (a day with no sights: a travel day or an open day), no-meals (a day with no meal slots at all), no-lunch (a day with sights that starts before lunchtime and has no lunch slot, the meal gap: the last sight ends before noon, every sight is reached before noon, or the noon stop is held to the evening), no-dinner (a day with sights and no dinner slot: the last sight ends too late for a dinner hour before midnight), ends-early (the last sight ends at least ${EARLY_END_MARGIN_MINUTES} minutes before the ${DAY_EVENING_FROM}:00 evening hold, with end and minutes), closed-sight (a sight usually closed on its scheduled weekday, when a startDate is given), sight-unplaced (a sight the planner dropped from a day because it would run past midnight) and must-see-unplaced (a mustSee the planner could not place on any day). Also returns days, daysWithGaps, unplannedMinutes (the sum of the unplanned-time gaps) and counts (total and by code). Every time and minute is read from the plan_trip plan and the same day clock day_plan gives: no new estimates. Bad input and unknown cities are errors as for plan_trip.`,
      inputSchema: planInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof planInput>) => {
      const result = planGaps(args);
      return { content: [{ type: 'text' as const, text: planGapsSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'optimize_order',
    {
      title: 'Best order to visit cities',
      description:
        `What is the best order to visit a list of cities? Takes ${ORDER_MIN_CITIES} to ${ORDER_MAX_CITIES} cities (names or ids, resolved like plan_trip's destinations) and optional days (default ${ORDER_DEFAULT_DAYS}), travellers (1 to ${MAX_TRAVELLERS}, default ${ORDER_DEFAULT_TRAVELLERS}), start (a city from the list to start at), roundTrip (default false) and pace. Costs every pair of cities with the planner's own leg builder (train, flight or drive; balanced mid-tier cost), checks every permutation (${ORDER_MAX_CITIES}! = 40,320 at most, fewer with a start city) and returns the order with the least total travel time, ties broken alphabetically, against the order given: both orders' travel hours and cost, the saving in hours and for the party in US dollars, and each leg of the best order with its mode and hours. When the given order is already the best the text says so. An unknown city, fewer than ${ORDER_MIN_CITIES} or more than ${ORDER_MAX_CITIES} cities, or a start city not in the list is a clear error.`,
      inputSchema: optimizeOrderInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof optimizeOrderInput>) => {
      const result = optimizeOrder(args);
      return { content: [{ type: 'text' as const, text: optimizeOrderSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'collection',
    {
      title: 'Sight collection',
      description:
        `A themed shortlist of sights across cities from the offline dataset. Choose 1 to ${COLLECTION_MAX_CITIES} cities (names or ids as a list or text; omit for all cities), an optional category (${COLLECTION_CATEGORIES.join(', ')}), an optional interest tag (${COLLECTION_INTERESTS.join(', ')}), free (only sights with an entry cost of $0 where the data has a price) and limit (1 to ${COLLECTION_MAX_LIMIT}, default ${COLLECTION_DEFAULT_LIMIT}). Matching sights are ranked must-see first (one of the first three sights listed for its city in the dataset, the most iconic), then by city name and sight name. Each sight has its id, name, city, country, category, a one-line description, its entry price when the data has one and whether it is must-see; the text is grouped by city. An unknown city, category or interest is a clear error; no matches is a plain "No sights match" message, not an error.`,
      inputSchema: collectionInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ cities, category, interest, free, limit }: { cities?: string | string[]; category?: string; interest?: string; free?: boolean; limit?: number }) => {
      const result = collection({ cities, category, interest, free, limit });
      return {
        content: [{ type: 'text' as const, text: collectionSummary(result) }],
        structuredContent: asStructured({ query: result.query, total: result.total, count: result.count, sights: result.sights }),
      };
    }),
  );

  server.registerTool(
    'rail_options',
    {
      title: 'Rail routes between two cities',
      description:
        `How do I get from city A to city B by rail? Lists the direct train links in the dataset first, then every one-change route via a hub with a direct link to both cities, fastest first. Each option has hours on the rails (the direct services plus ${RAIL_CHANGE_MINUTES} min per change), distance in km (straight-line city-centre distances along the route), its legs and notes (where to change, and how much faster or slower it is than the direct service). Routes are built only from the ${RAIL_LINKS_TOTAL} sourced links of the rail graph; nothing is invented. A city is a destination name, id or alias, or a rail hub on the graph (Frankfurt, Verona, Hamburg, Vigo, Visp, Tsuruga, Delhi, Taichung, Tainan, Kaohsiung, Hualien); an unknown one is an error with close matches. limit (1 to ${RAIL_OPTIONS_MAX_LIMIT}, default ${RAIL_OPTIONS_DEFAULT_LIMIT}) caps the one-change routes; direct links are always listed. Same city is a plain message, not an error. When the graph's fastest route needs two or more changes it is returned as fastest; when there is no route (different rail networks, or a city not on the rail network) the text says what the dataset carries and which cities are reachable by rail from each end.`,
      inputSchema: railOptionsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ from, to, limit }: { from: string; to: string; limit?: number }) => {
      const result = railOptions({ from, to, limit });
      return { content: [{ type: 'text' as const, text: railOptionsSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'compare_destinations',
    {
      title: 'Compare destinations',
      description:
        `Compare ${COMPARE_DEST_MIN} to ${COMPARE_DEST_MAX} destinations side by side from the offline dataset. Takes 2 to 4 names or ids (a list or text like "Tokyo, Kyoto and Lisbon"), resolved like plan_trip's destinations. For each: country, per-person-per-day cost in USD at the budget, mid and luxury tiers (a room shared by two), best months, sight count, the first ${COMPARE_DEST_TOP_SIGHTS} sights the dataset lists for it (its most iconic, the top-three rule suggest_trip uses) with category and entry price, and tags. The text is a Markdown table plus a short "Which fits what" summary: the cheapest per person per day (mid tier), the most sights, the most best months, the best months shared by all, shared tags and tags only one destination carries. A destination listed twice is kept once with a note; an unknown one is an error with close matches; fewer than ${COMPARE_DEST_MIN} or more than ${COMPARE_DEST_MAX} destinations are clear errors.`,
      inputSchema: compareDestinationsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof compareDestinationsInput>) => {
      const result = compareDestinations(args);
      return {
        content: [{ type: 'text' as const, text: compareDestinationsSummary(result) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  server.registerTool(
    'phrasebook',
    {
      title: 'Traveller phrasebook',
      description:
        `Essential phrases for a destination's main local language(s), from a small offline table: 13 phrases (hello, please, thank you, yes, no, excuse me, sorry, goodbye, how much, where is the toilet, help, water, food), each with the local script, a simplified romanised reading guide and the English meaning. Takes a destination (a city name or id, resolved like plan_trip; a country name picks its best-covered city and says so). Multi-language countries list every language the table has for them (for example German, French and Italian for Switzerland) with a note on the ones it lacks; a country the table has no entry for returns "No phrasebook entry" with the languages it lacks, not a guess. ${PHRASEBOOK_NOTE} An unknown destination is an error with close matches.`,
      inputSchema: z.object({
        destination: short()
          .min(1)
          .describe('City name or id to get phrases for, for example Kyoto or kyoto. A country name ("Japan") picks its best-covered city.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ destination }: { destination: string }) => {
      const result = phrasebook({ destination });
      return {
        content: [{ type: 'text' as const, text: phrasebookSummary(result) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  server.registerTool(
    'walking_tour',
    {
      title: 'Walking tour',
      description:
        `Build a walking loop over one city's sights from the dataset's shipped coordinates. Takes a city (name, id or alias) and an optional hours budget (${WALK_MIN_HOURS} to ${WALK_MAX_HOURS}, default ${WALK_DEFAULT_HOURS}). Starting and ending at the city centre, it repeats: from the current point, go to the nearest unvisited sight whose leg out, typical visit time (the sight's durationHours) and walk back still fit the budget. At most ${WALK_MAX_SIGHTS} sights; the rest are listed as left out (not enough time, or over the cap). Each stop gives the sight id, name, category, visit hours, and the straight-line kilometres and walking minutes (at ${WALK_SPEED_KMH} km/h) from the previous point; the return leg and totals (distance, walking hours, visit hours, total hours) are included. An unknown city is an error with close matches; a city with no sights or a budget too small for any sight is an empty tour with a note.`,
      inputSchema: walkingTourInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded(({ city, hours }: { city: string; hours?: number }) => {
      const result = walkingTour({ city, hours });
      return {
        content: [{ type: 'text' as const, text: walkingTourSummary(result) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  server.registerTool(
    'split_costs',
    {
      title: 'Split costs among travellers',
      description:
        `Split a trip cost among travellers and work out who owes whom, down to the cent. Give the cost as total (one amount in US dollars) or as categories (1 to ${SPLIT_MAX_CATEGORIES} named amounts that are added up), and travellers as names (a list or text like "Ana, Ben and Cy") or a count (numbered Traveller 1, Traveller 2, ...; ${SPLIT_MAX_TRAVELLERS} at most). Optional shares sets custom weights by name: a traveller not listed counts as 1 and weight 0 pays nothing, so {"Ana": 2, "Ben": 1} is a 2:1 split. Optional paidBy says what each traveller has already paid (unlisted pay 0) and must add up to the total. Each traveller gets their share, what they paid and their balance (owes, is owed or settled); with paidBy the answer adds the settle-up transfers, largest debtor to largest creditor first (at most one transfer fewer than the travellers with a balance). All arithmetic is in integer cents, so the shares always add up to the total: leftover cents go to the largest fractional remainders, ties to the earlier traveller in the list. Equal amounts among 3 come out first traveller +1 cent. Amounts are given and shown in US dollars; structuredContent carries every figure in integer cents (shareCents, paidCents, balanceCents, transfers[].cents). Negative or sub-cent amounts, duplicate traveller names, weights all zero, and paidBy that does not add up to the total are clear errors.`,
      inputSchema: splitCostsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof splitCostsInput>) => {
      const result = splitCosts(args);
      return { content: [{ type: 'text' as const, text: splitCostsSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'day_plan',
    {
      title: 'Day plan',
      description:
        `An hour-by-hour plan for ONE day: day N of a trip (give destinations and day, with any plan_trip arguments such as days, startDate, month, pace, interests, mustSee, avoid, travelMode, excludePois or order) or a single day in a city (give city, with optional date). The trip is planned with the planner's own engine and that day is laid out with the planner's timing rules: it starts at 09:00 (or when you are free after the arrival journey; a day trip starts when you get there and carries its leave-by time), morning sights first, an hour left around noon for lunch, and evening sights from ${DAY_EVENING_FROM}:00 (nightlife from ${DAY_NIGHTLIFE_FROM}:00). Each stop has arrive and depart times, category, entry price, the leg from the previous stop (straight-line km; under ${DAY_WALK_MAX_KM} km on foot at ${DAY_WALK_SPEED_KMH} km/h, otherwise transit at 10 min + 22 km/h; whole minutes) and an opening-hours note from the dataset (closed weekdays, fixed start time, best time of day). Lunch and dinner slots are taken from the planner's rules: the one-hour lunch gap before a noon sight, or a food or market stop at noon; a dinner hour just before the evening stop (the evening hold), or after the last stop. When the day is dated, sights usually closed on that weekday are dropped from the day and named under dropped with the weekday (a must-see closed on its only day included), and the next open sights from the same city fill the gaps; sights that would run past midnight are dropped too. Also carries the arrival leg, the day trip's leave-by note, walking km, sightseeing hours and entry fees. An unknown city, a city that names two or more places, both or neither of city and destinations, a day outside the trip, or a day and days with city are clear errors. Only what the dataset supports: no opening hours beyond closed weekdays and fixed start times, no ticket availability, no seasonal closures.`,
      inputSchema: dayPlanInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof dayPlanInput>) => {
      const result = dayPlan(args as DayPlanParams);
      return { content: [{ type: 'text' as const, text: dayPlanSummary(result) }], structuredContent: asStructured(result) };
    }),
  );

  server.registerTool(
    'starter_itineraries',
    {
      title: 'Starter itineraries',
      description:
        "Ready-made example trips a new user can start from: a small set of named itineraries across regions (for example Classic Japan, 8 days: Tokyo → Kyoto → Osaka), each with its cities in visit order, its length in days, a one-line pitch, the months that are best for every city (from the dataset's climate) and the exact plan_trip arguments to plan it. Every city is resolved from the shipped dataset; nothing is invented. Optional id picks one starter by id or name (a small typo is read when one is clearly closest), region narrows to asia, europe, americas, africa, middle-east or oceania, and maxDays keeps starters of at most that many days (1 to 60). Pass a starter's destinations and days to plan_trip to get its day-by-day itinerary and change them there. An unknown id or region is a clear error; no starter matching the filters is an empty list with a message, not an error.",
      inputSchema: starterItinerariesInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guarded((args: z.infer<typeof starterItinerariesInput>) => {
      const result = starterItineraries(args);
      return {
        content: [{ type: 'text' as const, text: starterItinerariesSummary(result) }],
        structuredContent: asStructured(result),
      };
    }),
  );

  // Prompts give hosts a one-tap way to start; they only tell the model which tool to call.
  server.registerPrompt(
    'plan-a-trip',
    {
      title: 'Plan a trip',
      description: 'A day-by-day itinerary with route and budget, planned from the offline dataset.',
      argsSchema: z.object({
        destinations: z.string().describe('Cities, for example Tokyo, Kyoto and Osaka'),
        days: z.string().optional().describe('Trip length in days'),
        details: z.string().optional().describe('Travelers, budget, dates and interests'),
      }),
    },
    ({ destinations, days, details }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Plan a trip with TripCanvas. Call plan_trip with destinations "${destinations}"${days ? `, ${days} days` : ''}${details ? `, and these details: ${details}` : ''}. Then summarise the itinerary and point out anything worth changing.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'where-to-go',
    {
      title: 'Where should I go?',
      description: 'Rank destinations by travel month, interests and daily budget.',
      argsSchema: z.object({
        month: z.string().optional().describe('Travel month, for example October'),
        interests: z.string().optional().describe('For example food, history, nature'),
        budget: z.string().optional().describe('Daily budget per person in US dollars'),
      }),
    },
    ({ month, interests, budget }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Where should I go${month ? ` in ${month}` : ''}${interests ? ` for ${interests}` : ''}${budget ? `, under ${budget} US dollars per person per day` : ''}? Use explore_destinations, then explain the top few and offer to plan one.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'starter-trip',
    {
      title: 'Start from a ready-made trip',
      description: 'Pick a ready-made starter itinerary (cities, days and a one-line pitch) and plan it.',
      argsSchema: z.object({
        itinerary: z.string().optional().describe('A starter itinerary id or name, for example japan-first-trip; omit to pick one'),
        details: z.string().optional().describe('Travelers, budget, dates and interests'),
      }),
    },
    ({ itinerary, details }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Plan a trip with TripCanvas from a ready-made starter itinerary. Call starter_itineraries${itinerary ? ` and use the itinerary "${itinerary}"` : ', then pick the starter that best fits (or the first one)'}; pass its destinations and days to plan_trip${details ? ` with these details: ${details}` : ''}. Then summarise the itinerary and point out anything worth changing.`,
          },
        },
      ],
    }),
  );

  registerAppResource(
    server,
    'TripCanvas View',
    VIEW_URI,
    { description: 'Interactive globe, itinerary and budget view for TripCanvas.' },
    async () => ({
      contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: loadViewHtml() }],
    }),
  );

  return server;
}
