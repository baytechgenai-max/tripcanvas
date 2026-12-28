// Shared types for the TripCanvas backend. The view (frontend/) mirrors the output types.

export type BudgetTier = 'budget' | 'mid' | 'luxury';
export type Pace = 'relaxed' | 'balanced' | 'packed';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';
export type LegMode = 'flight' | 'train' | 'drive';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface TierCost {
  stay: number;
  food: number;
  transport: number;
  activities: number;
}

export interface Poi extends LatLon {
  id: string;
  name: string;
  category: string;
  durationHours: number;
  costUSD: number;
  bestTime: TimeOfDay;
  /** Fixed start as HH:MM, for sights that only work at one hour (sunrise treks, shows). */
  startTime?: string;
  /** Weekdays the sight is closed: 0 = Sunday ... 6 = Saturday. */
  closedDays?: number[];
  tags: string[];
  neighborhood?: string;
  blurb: string;
}

export interface Destination extends LatLon {
  id: string;
  name: string;
  aliases?: string[];
  country: string;
  countryCode: string;
  region: string;
  timezone: string;
  currency: string;
  languages: string[];
  airport?: string;
  tagline: string;
  tags: string[];
  bestMonths: number[];
  climate: { avgHighC: number[]; rainyDays: number[] };
  dailyCostUSD: Record<BudgetTier, TierCost>;
  /**
   * A fee every visitor must pay per person per night, in USD, beside the room (Bhutan's Sustainable
   * Development Fee). It is the same in every tier, counts in the per-day cost and in the trip's stay.
   */
  nightlyFeeUSD?: number;
  minDays: number;
  idealDays: number;
  pois: Poi[];
  tips: string[];
}

// ---------- plan_trip ----------

/** Normalised request. Echoed back on the trip so the view can tweak it and re-plan. */
export interface PlanRequest {
  destinations: Array<{ query: string; days?: number }>;
  days?: number;
  travelers: number;
  style?: BudgetTier;
  budgetUSD?: number;
  pace: Pace;
  interests: string[];
  startDate?: string;
  month?: number;
  optimizeRoute: boolean;
  excludePois: string[];
  /** 'auto' picks the usual mode; 'train' takes the train wherever the dataset finds both a train and a flight. */
  travelMode?: 'auto' | 'train';
  /** Must-see sights, resolved to sight ids; each is scheduled and flagged on its stop. */
  mustSee?: string[];
  /** Avoided sights and cities, resolved to sight and destination ids. */
  avoid?: string[];
  /** True when the trip travels back to the first city after the last one. Absent when off. */
  returnToStart?: boolean;
  /**
   * The traveller's own order of days and stops, per city (the view's reorder controls). Echoed
   * only for the cities it was applied to, with every planned sight id, so a re-plan keeps it.
   */
  order?: DayOrder[];
}

/** One city's days in the traveller's order: each day lists its sight ids in visiting order. */
export interface DayOrder {
  /** The destination id, as in `TripCity.id`. */
  city: string;
  days: string[][];
}

export interface PlannedStop extends LatLon {
  poiId: string;
  name: string;
  category: string;
  slot: 'morning' | 'afternoon' | 'evening';
  start: string;
  end: string;
  durationHours: number;
  costUSD: number;
  neighborhood?: string;
  blurb: string;
  /** Set on the stops the request listed in mustSee. */
  mustSee?: boolean;
}

export interface Leg {
  fromId: string;
  toId: string;
  from: string;
  to: string;
  distanceKm: number;
  mode: LegMode;
  hours: number;
  /** Per person, for the trip's budget tier. */
  costUSD: number;
  /** Per person. */
  co2Kg: number;
  /** Train legs only: where the route changes trains, e.g. ["London"] for Edinburgh to Amsterdam. */
  via?: string[];
  /** Modes that would also serve this leg, with their figures. */
  alternatives?: Array<Pick<Leg, 'mode' | 'hours' | 'costUSD' | 'co2Kg' | 'via'>>;
  /** Set on the leg back to the first city when the request asked for `returnToStart`. */
  return?: boolean;
}

export interface DayPlan {
  day: number;
  date?: string;
  destinationId: string;
  city: string;
  title: string;
  stops: PlannedStop[];
  walkKm: number;
  /** Paid activities this day, per person. */
  costUSD: number;
  note?: string;
  /** Set on the day you arrive in a new city. */
  travel?: Leg;
  /**
   * Set on the last day of a trip planned with `returnToStart`: the journey from the last city
   * back to the first. Kept beside `travel` so a one-day last city can still show its arrival.
   */
  returnTravel?: Leg;
}

export interface TripCity extends LatLon {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  days: number;
  tagline: string;
  bestMonths: number[];
  inSeason?: boolean;
  weather?: { month: number; avgHighC: number; rainyDays: number };
}

export interface TripBudget {
  tier: BudgetTier;
  currency: 'USD';
  travelers: number;
  total: number;
  perPerson: number;
  perPersonPerDay: number;
  breakdown: { stay: number; food: number; localTransport: number; activities: number; intercity: number };
  byCity: Array<{ id: string; name: string; total: number }>;
  /** What the same trip costs in every tier, so the UI can offer a one-tap switch. */
  alternatives: Record<BudgetTier, number>;
  limit?: number;
  fits?: boolean;
  delta?: number;
}

/** A city left out of the trip by `avoid`: named in it, or emptied because every sight was avoided. */
export interface LeftOutCity {
  id: string;
  name: string;
  reason: 'avoided' | 'no-sights';
}

/** A sight left out of the plan by `avoid`, in a city that is still part of the trip. */
export interface LeftOutSight {
  id: string;
  name: string;
  city: string;
  cityId: string;
}

/** What `avoid` actually left out of the trip. Present only when `avoid` was given. */
export interface LeftOut {
  cities: LeftOutCity[];
  sights: LeftOutSight[];
}

export interface Trip {
  kind: 'trip';
  id: string;
  title: string;
  totalDays: number;
  travelers: number;
  pace: Pace;
  startDate?: string;
  endDate?: string;
  cities: TripCity[];
  legs: Leg[];
  days: DayPlan[];
  budget: TripBudget;
  totals: { distanceKm: number; co2Kg: number; stops: number; walkKm: number };
  tips: string[];
  warnings: string[];
  /** Avoided sights and cities, resolved to sight ids and destination ids (same order as asked). */
  avoid?: string[];
  /** What `avoid` left out of this trip; present only when `avoid` was given. */
  leftOut?: LeftOut;
  request: PlanRequest;
  /**
   * Values fetched from outside services, present only when the server runs with live adapters on
   * (`TRIPCANVAS_LIVE`, backend/src/live/). Absent by default: the offline plan never has it.
   */
  live?: TripLive;
}

// ---------- live adapters (off by default) ----------

/** One day of live weather for a city, in the city's local date. */
export interface LiveWeatherDay {
  date: string;
  highC: number;
  lowC: number;
  /** Rain (and melted snow) in mm: forecast for the day, or the day's average over the years. */
  precipMm: number;
  /** Forecast only: highest chance of rain in the day, in per cent. */
  precipChance?: number;
  /** Recent years only: in how many of the years this date had 1 mm or more. */
  wetYears?: number;
}

export interface LiveWeatherCity {
  id: string;
  name: string;
  status: 'ok' | 'unavailable';
  /** `forecast` within the forecast horizon; otherwise `recent-years`, the same dates in past years. */
  kind?: 'forecast' | 'recent-years';
  /** For `recent-years`: the years averaged. */
  years?: number[];
  days?: LiveWeatherDay[];
  /** When the value was fetched (ISO time); a cached value keeps the time it was fetched. */
  fetchedAt?: string;
  /** Why the value is missing, when it is. */
  note?: string;
}

export interface LiveSource {
  /** Marks every value in the block as fetched live rather than taken from the offline dataset. */
  live: true;
  status: 'ok' | 'partial' | 'unavailable';
  source: string;
  sourceUrl: string;
  licence: string;
  /** The attribution the source asks for, as shown with the values. */
  credit: string;
  /** The oldest fetch time behind the values shown (ISO time); when nothing could be fetched, the time it was tried. */
  fetchedAt: string;
  note?: string;
}

export interface LiveWeather extends LiveSource {
  cities: LiveWeatherCity[];
}

export interface LiveFxRate {
  currency: string;
  status: 'ok' | 'unavailable';
  /** Units of `currency` for 1 US dollar. */
  rate?: number;
  total?: number;
  perPerson?: number;
  perPersonPerDay?: number;
  note?: string;
}

export interface LiveFx extends LiveSource {
  base: 'USD';
  /** The publication date of the reference rates. */
  rateDate?: string;
  /** The currency the caller asked for with `currency`, when it did. */
  requested?: string;
  rates: LiveFxRate[];
}

export interface TripLive {
  weather?: LiveWeather;
  fx?: LiveFx;
}

/** What the server hands the live adapters for one trip (built in server.ts from the plan). */
export interface LiveTripInput {
  cities: Array<LatLon & { id: string; name: string; currency: string; dates: string[] }>;
  budget: Pick<TripBudget, 'total' | 'perPerson' | 'perPersonPerDay'>;
  /** An extra currency the caller asked for (ISO 4217). */
  currency?: string;
}

/** The live adapters a server was started with (backend/src/live/index.ts makes them). */
export interface LiveAdapters {
  weather: boolean;
  fx: boolean;
  forTrip(input: LiveTripInput): Promise<TripLive>;
  /** The text lines for `live`, appended after the offline summary. */
  describe(live: TripLive, totalUSD: number): string;
}

// ---------- explore_destinations ----------

export interface ExploreItem extends LatLon {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  region: string;
  tagline: string;
  tags: string[];
  bestMonths: number[];
  inSeason?: boolean;
  weather?: { month: number; avgHighC: number; rainyDays: number };
  /** Per person per day for the requested style (room cost split between two). */
  dailyUSD: number;
  idealDays: number;
  score: number;
  reasons: string[];
  highlights: string[];
  /** Reach mode (`fromCity`): time on the rails from it, services plus a change allowance. */
  railHours?: number;
  /** Reach mode: where those trains change, as city names (empty or absent for a direct train). */
  railVia?: string[];
  /** Reach mode: railHours plus the station allowance, the figure compared with `maxHours`. */
  doorToDoorHours?: number;
}

export interface ExploreResult {
  kind: 'explore';
  query: {
    month?: number;
    interests: string[];
    maxDailyUSD?: number;
    region?: string;
    style: BudgetTier;
    limit: number;
    /** Reach mode: the start city as resolved (or the caller's text when it resolved to nothing). */
    fromCity?: string;
    /** Reach mode: the door-to-door limit that was applied; absent means every reachable city. */
    maxHours?: number;
  };
  total: number;
  results: ExploreItem[];
  /** Things the caller should know, such as an interest that matched nothing. */
  notes?: string[];
}

// ---------- suggest_trip ----------

export interface SuggestDestination {
  id: string;
  name: string;
  country: string;
  region: string;
  /** Fit score: monthly climate (0-10) plus bonuses for a best month, matched interests and budget headroom. */
  score: number;
  /** Whether the requested month is among this city's best months. */
  bestMonth: boolean;
  bestMonths: number[];
  /** Estimated mid-tier cost for the whole party, the requested days and the suggested cities, in USD. */
  estimatedCost: number;
  /** Whether `estimatedCost` fits `budget`; null when no budget was given. */
  budgetFit: boolean | null;
  /** Top sight names, interest matches first. */
  sights: string[];
  /** One city, or two when the trip is at least 4 days and a train links a partner city. */
  cities: string[];
  /** Short human-readable reason, the same text the summary prints. */
  reason: string;
  /** The destination's coordinates, so the view can pin the suggestion on the globe. */
  lat: number;
  lon: number;
}

export interface SuggestTripResult {
  kind: 'suggest';
  query: {
    month: number;
    monthName: string;
    days: number;
    travellers: number;
    budget?: number;
    /** The region text the caller gave, cleaned and capped. */
    region?: string;
    interests: string[];
  };
  /** Up to 5 destinations, higher score first, ties by name. */
  destinations: SuggestDestination[];
  notes?: string[];
}

// ---------- fit_budget ----------

export interface FitBudgetOption {
  /** Which change this is: budget-style, budget-shorter, mid-shorter or mid-drop-sights. */
  kind: 'budget-style' | 'budget-shorter' | 'mid-shorter' | 'mid-drop-sights';
  /** Short name, e.g. "Switch to budget style". */
  label: string;
  /** What changes, in one sentence. */
  changes: string;
  /** Whole-party total for this option, from plan_trip. */
  total: number;
  /** Whole-party total divided by travellers, rounded. */
  perPerson: number;
  /** Base balanced total minus this option's total (positive when cheaper). */
  saving: number;
  /** Saving divided by travellers, rounded. */
  perPersonSaving: number;
  /** Whether this option's total is at or under the target. */
  fits: boolean;
}

export interface FitBudgetResult {
  kind: 'fit';
  /** The target total for the whole group, in USD. */
  target: number;
  /** The balanced (mid) plan's total for the whole group, in USD. */
  total: number;
  perPerson: number;
  /** 0 when the balanced plan fits, else how far over the target it is. */
  gap: number;
  perPersonGap: number;
  /** 0 when the balanced plan is over, else how far under the target it is. */
  headroom: number;
  perPersonHeadroom: number;
  fits: boolean;
  travellers: number;
  days: number;
  cities: Array<{ id: string; name: string; days: number }>;
  /** Up to 5 options that close the gap, in the order: budget style, budget style one day shorter, balanced style one day shorter at a time, balanced style without the priciest optional sights. */
  options: FitBudgetOption[];
  notes?: string[];
}

// ---------- check_trip ----------

export type CheckSeverity = 'warning' | 'info';
/** What a check found: too-packed, early-start, late-end, closed-sight, empty-day, travel-heavy, duplicate-sight, must-see-unplaced or over-budget. */
export type CheckCode =
  | 'too-packed'
  | 'early-start'
  | 'late-end'
  | 'closed-sight'
  | 'empty-day'
  | 'travel-heavy'
  | 'duplicate-sight'
  | 'must-see-unplaced'
  | 'over-budget';

export interface CheckIssue {
  severity: CheckSeverity;
  code: CheckCode;
  /** Short sentence naming the day or sight (or the budget). */
  message: string;
  /** The day number the issue is about; absent for an issue about the whole trip (budget, an unplaced must-see). */
  day?: number;
  /** The sight the issue is about, when it is about one. */
  sight?: string;
}

export interface CheckCounts {
  warnings: number;
  info: number;
  total: number;
}

export interface CheckTripResult {
  kind: 'check';
  /** True when there are no warnings (info issues do not fail the plan). */
  ok: boolean;
  counts: CheckCounts;
  /** In the order the text prints them: by day, then the whole-trip issues. */
  issues: CheckIssue[];
}

// ---------- plan_gaps ----------

/** What a gap is: unplanned time in a day, a missing sight or meal slot, an early end, or a sight the plan could not place. */
export type GapCode =
  | 'unplanned-time'
  | 'no-sights'
  | 'no-meals'
  | 'no-lunch'
  | 'no-dinner'
  | 'ends-early'
  | 'closed-sight'
  | 'sight-unplaced'
  | 'must-see-unplaced';

export interface PlanGap {
  code: GapCode;
  /** Short sentence naming the day and city (or the sight). */
  message: string;
  /** The day the gap is on; absent for a whole-trip gap (a must-see that could not be placed). */
  day?: number;
  /** HH:MM: start of an unplanned stretch (unplanned-time only). */
  start?: string;
  /** HH:MM: end of an unplanned stretch, or when the last sight ends (unplanned-time, ends-early). */
  end?: string;
  /**
   * Whole minutes: the length of the unplanned stretch (unplanned-time), or how long before the
   * planner's 18:00 evening hold the last sight ends (ends-early).
   */
  minutes?: number;
  /** The sight the gap is about, when it is about one. */
  sight?: string;
}

export interface GapCounts {
  /** All gaps found. */
  total: number;
  /** Gaps of each code (every code is present; 0 when none). */
  byCode: Record<GapCode, number>;
}

export interface PlanGapsResult {
  kind: 'plan-gaps';
  /** Days in the plan that were laid out. */
  days: number;
  /** Days with at least one gap. */
  daysWithGaps: number;
  /** Whole minutes left unplanned across the trip: the sum of the unplanned-time gaps. */
  unplannedMinutes: number;
  counts: GapCounts;
  /** In the order the text prints them: by day, then the whole-trip gaps. */
  gaps: PlanGap[];
}

// ---------- compare_trips ----------

export type CompareSideKey = 'a' | 'b';
/** Which side wins a headline comparison; 'tie' when the two figures are equal. */
export type CompareWinner = CompareSideKey | 'tie';
/** One budget tier for the trip's party: the group total and the split per person. */
export interface CompareTierFigures {
  total: number;
  perPerson: number;
  perPersonPerDay: number;
}

export interface CompareLeg {
  from: string;
  to: string;
  mode: LegMode;
  hours: number;
}

export interface CompareTravelMonth {
  month: number;
  name: string;
  avgHighC: number;
  rainyDays: number;
}

export interface CompareFirstCity {
  id: string;
  name: string;
  country: string;
  bestMonths: number[];
  bestMonthsText: string;
  avgHighC: number[];
  rainyDays: number[];
  travelMonth?: CompareTravelMonth;
  /** Short best-month/climate sentence, the same one the text table shows. */
  note: string;
}

export interface CompareSide {
  title: string;
  cities: string[];
  days: number;
  budget: {
    /** The tier the plan chose (style, budgetUSD, or mid). */
    tier: BudgetTier;
    /** Party size the figures are priced for. */
    travelers: number;
    tiers: Record<BudgetTier, CompareTierFigures>;
    /** The chosen tier's figures, the same as plan_trip's budget.total/perPerson/perPersonPerDay. */
    chosen: CompareTierFigures;
  };
  travel: {
    legs: CompareLeg[];
    /** Sum of the legs' hours, one decimal. */
    totalHours: number;
    /** Hours by mode, in the order the modes first appear. */
    modes: Array<{ mode: LegMode; hours: number }>;
    summary: string;
  };
  sights: number;
  /** Names of the must-see sights the request listed (round 38), in the order they are planned. */
  mustSee: string[];
  firstCity: CompareFirstCity;
}

export interface CompareResult {
  kind: 'comparison';
  a: CompareSide;
  b: CompareSide;
  /** Every figure is A minus B. */
  differences: {
    days: number;
    sights: number;
    travelHours: number;
    budget: Record<BudgetTier, CompareTierFigures>;
    /** Same named tier on both sides (mid): lower is cheaper. */
    cheaperPerDay: CompareWinner;
    cheaperTotal: CompareWinner;
    /** More inter-city hours. */
    moreTravel: CompareWinner;
    moreSights: CompareWinner;
    longer: CompareWinner;
  };
}

// ---------- optimize_order ----------

export interface OptimizeOrderResult {
  kind: 'order';
  /** The order the caller gave, as resolved city names; rotated to begin at `start` when one was given. */
  inputOrder: string[];
  /** The order with the least total travel time; ties broken alphabetically. Begins at `start` when one was given. */
  bestOrder: string[];
  /** Total travel hours of the caller's order (one decimal). */
  inputTravelHours: number;
  /** Total travel hours of the best order (one decimal). */
  bestTravelHours: number;
  /** inputTravelHours minus bestTravelHours, never below 0. */
  savingHours: number;
  /** Whole-party travel cost saving at the balanced (mid) tier for the given travellers (negative when the same-time alphabetical pick costs more). */
  savingCostUSD: number;
  /** Per-person travel cost saving at the balanced (mid) tier (the leg costs minus each other). */
  savingCostPerPersonUSD: number;
  /** Whole-party travel cost of the caller's order at the balanced (mid) tier. */
  inputCostUSD: number;
  /** Whole-party travel cost of the best order at the balanced (mid) tier. */
  bestCostUSD: number;
  /** Legs of the best order, per person at the balanced (mid) tier; the return leg of a round trip is last and flagged return. */
  legs: Leg[];
  roundTrip: boolean;
  travellers: number;
  days: number;
  pace: Pace;
  /** The city the best order starts at, when the caller named one. */
  start?: string;
  notes?: string[];
}

// ---------- collection ----------

export interface CollectionSight {
  id: string;
  name: string;
  city: string;
  country: string;
  category: string;
  /** One line on why it is worth a look: its blurb, or its tags when the data has no blurb. */
  description?: string;
  /** Per-person entry price in USD when the data has one; 0 means free. */
  price?: number;
  /** One of the first three sights listed for its city in the dataset (the most iconic). */
  mustSee: boolean;
}

export interface CollectionQuery {
  /** Resolved city names in the order given; absent when every city was searched. */
  cities?: string[];
  category?: string;
  interest?: string;
  /** Whether only free sights were kept. */
  free: boolean;
  limit: number;
}

export interface CollectionResult {
  query: CollectionQuery;
  /** How many sights matched before `limit` cut the list. */
  total: number;
  /** How many sights are in `sights`. */
  count: number;
  /** Up to `limit` sights, must-see first, then by city name, sight name and id. */
  sights: CollectionSight[];
  notes?: string[];
}

// ---------- rail_options ----------

/** One end of a rail query: a destination city, or a rail-graph hub that is not a destination. */
export interface RailPlace {
  /** Rail node id: the destination's id, or the hub's slug (delhi, frankfurt, verona ...). */
  id: string;
  name: string;
  /** Country of the destination; absent for a hub that is not a destination in the dataset. */
  country?: string;
  /** True when the place is only a rail-graph hub (not a destination in the dataset). */
  hub?: boolean;
}

export interface RailOptionLeg {
  from: string;
  to: string;
  /** Hours of the direct link, one decimal (straight from the rail graph). */
  hours: number;
  /** Straight-line (haversine) km between the two city centres, whole km. */
  km: number;
}

export interface RailOption {
  /** Changes of train: 0 for a direct link, 1 for a one-change route; `fastest` can have 2 or more. */
  changes: number;
  /** Where the trip changes trains, in order (empty for a direct link). */
  via: string[];
  /** The direct services in order: one for a direct link, two for one change, more in `fastest`. */
  legs: RailOptionLeg[];
  /** Hours on the rails: services plus CHANGE_HOURS per change; no station access. */
  hours: number;
  /** Route length in km: the sum of the legs' straight-line distances (never less than the direct line). */
  km: number;
  notes: string[];
}

export type RailOptionsStatus = 'ok' | 'same-city' | 'changes-only' | 'no-route';

export interface RailOptionsResult {
  kind: 'rail-options';
  status: RailOptionsStatus;
  from: RailPlace;
  to: RailPlace;
  /** The one-change limit that was applied. */
  limit: number;
  /** Direct links first, then up to `limit` one-change routes via a hub, fastest first. */
  options: RailOption[];
  /** How many one-change routes the rail graph has between the two cities, before `limit`. */
  totalOneChange: number;
  /** The rail graph's fastest route when it needs two or more changes (never listed in `options`). */
  fastest?: RailOption;
  notes?: string[];
}

// ---------- compare_destinations ----------

export interface CompareDestinationSight {
  id: string;
  name: string;
  category: string;
  /** Per-person entry price in USD when the data has one; 0 means free. */
  price?: number;
}

export interface CompareDestination {
  id: string;
  name: string;
  country: string;
  region: string;
  /** Per person per day in USD by tier: a room shared by two, plus any nightly visitor fee. */
  perPersonPerDayUSD: Record<BudgetTier, number>;
  bestMonths: number[];
  /** Month names joined with commas, for example "Mar, Apr, May, Oct, Nov". */
  bestMonthsText: string;
  /** How many sights the dataset lists for this destination. */
  sightCount: number;
  /** The first three sights the dataset lists for it (its most iconic), with category and price. */
  topSights: CompareDestinationSight[];
  /** Destination tags (the dataset's vocabulary). */
  tags: string[];
}

export interface CompareDestinationsFits {
  /** Destinations tied for the lowest mid-tier cost per person per day. */
  cheapestPerDay: { names: string[]; perPersonPerDayUSD: number; tier: BudgetTier };
  /** Destinations tied for the most sights listed. */
  mostSights: { names: string[]; count: number };
  /** Destinations tied for the most best months. */
  mostBestMonths: { names: string[]; count: number };
  /** Months that are among the best months of every destination compared, in calendar order. */
  sharedBestMonths: number[];
  /** Tags every destination carries, in the first destination's tag order. */
  sharedTags: string[];
  /** Tags only one compared destination carries, in the order compared; destinations with none are left out. */
  uniqueTags: Array<{ name: string; tags: string[] }>;
}

export interface CompareDestinationsResult {
  kind: 'compare-destinations';
  /** The destinations compared, in the order given (duplicates kept once). */
  destinations: CompareDestination[];
  fits: CompareDestinationsFits;
  notes?: string[];
}

// ---------- walking_tour ----------

export interface WalkingTourStop {
  id: string;
  name: string;
  category: string;
  /** Typical time spent at this sight from the dataset, in hours. */
  visitHours: number;
  /** Straight-line kilometres from the previous point (the city centre for the first stop), to 0.01 km. */
  walkKm: number;
  /** Whole minutes for that leg at the walking speed (5 km/h). */
  walkMinutes: number;
}

export interface WalkingTourLeg {
  /** Straight-line kilometres of the leg, to 0.01 km. */
  walkKm: number;
  /** Whole minutes for the leg at the walking speed. */
  walkMinutes: number;
}

export interface WalkingTourPoint {
  name: string;
  lat: number;
  lon: number;
}

export interface WalkingTourLeftOut {
  id: string;
  name: string;
  /** Why the sight is not on the tour. */
  reason: 'time' | 'limit' | 'no-coordinates';
}

export interface WalkingTourResult {
  city: { id: string; name: string; country: string };
  /** The hours budget that was applied. */
  hours: number;
  /** Walking speed the times use, in km/h. */
  speedKmh: number;
  /** Where the loop starts (the city centre from the dataset). */
  start: WalkingTourPoint;
  /** Where the loop ends: the same point as `start`. */
  end: WalkingTourPoint;
  /** Sights in visiting order, nearest fitting sight from the current point first. */
  stops: WalkingTourStop[];
  /** The walk from the last stop back to the start; absent when there are no stops. */
  returnLeg?: WalkingTourLeg;
  totals: {
    sights: number;
    /** Walking distance of the whole loop, including the return leg, to 0.01 km. */
    distanceKm: number;
    /** Hours on foot for `distanceKm` at `speedKmh`, to 0.01 h. */
    walkHours: number;
    /** Hours at the sights (the sum of their visitHours), to 0.01 h. */
    visitHours: number;
    /** walkHours plus visitHours, to 0.01 h. */
    totalHours: number;
  };
  /** Sights not on the tour, with the reason: `time` (did not fit the budget), `limit` (the sight cap) or `no-coordinates`. */
  leftOut: WalkingTourLeftOut[];
  notes?: string[];
}

// ---------- split_costs ----------

export interface SplitPerson {
  name: string;
  /** The traveller's weight against the others: 1 unless `shares` gave another. */
  weight: number;
  /** Their share of the total, in integer cents. */
  shareCents: number;
  /** What they have paid so far, in integer cents (0 without `paidBy`). */
  paidCents: number;
  /** paidCents minus shareCents: negative means owes, positive means is owed, 0 is settled. */
  balanceCents: number;
  status: 'owes' | 'owed' | 'settled';
}

export interface SplitCategory {
  name: string;
  cents: number;
}

export interface SplitTransfer {
  /** Who pays. */
  from: string;
  /** Who receives. */
  to: string;
  cents: number;
}

export interface SplitCostsResult {
  /** The total split, in integer cents (the sum of `categories` when given). */
  totalCents: number;
  totalUSD: number;
  /** The per-category amounts in the order given; absent when a single total was split. */
  categories?: SplitCategory[];
  /** One entry per traveller, in the order given. */
  travellers: SplitPerson[];
  /** Whether `paidBy` was given: without it nobody has paid and there is nothing to settle. */
  paymentsRecorded: boolean;
  /** Settle-up transfers, largest debtor to largest creditor first; empty without `paidBy`. */
  transfers: SplitTransfer[];
  notes?: string[];
}

// ---------- phrasebook ----------

/** One phrase in the shipped table (data/phrases.json): local script, reading guide and an optional note. */
export interface PhrasebookPhraseData {
  local: string;
  romanization: string;
  note?: string;
}

/** One language in data/phrases.json. */
export interface PhrasebookLanguageData {
  name: string;
  nativeName: string;
  script: string;
  phrases: Record<string, PhrasebookPhraseData>;
}

/** One country in data/phrases.json: the table's languages for it, primary first, and the local languages it lacks. */
export interface PhrasebookCountryData {
  /** Language codes in data/phrases.json's `languages`, primary first; empty when the table has no entry. */
  languages: string[];
  /** Main local languages the table has no phrases for, when the listed languages are not the main everyday ones. */
  notCovered?: string[];
  note?: string;
}

/** data/phrases.json: a small closed-world phrase table. */
export interface PhrasebookData {
  version: number;
  note?: string;
  /** The phrases every language has, in the order they are shown. */
  phrases: Array<{ id: string; english: string }>;
  languages: Record<string, PhrasebookLanguageData>;
  countries: Record<string, PhrasebookCountryData>;
}

export interface PhrasebookPhrase {
  id: string;
  /** English meaning, e.g. "Where is the toilet?". */
  english: string;
  /** The phrase in the local script. */
  local: string;
  /** A simplified reading guide; repeats `local` for Latin-script languages. */
  romanization: string;
  /** Usage note when the phrase has one (register, polite particle, dialect). */
  note?: string;
}

export interface PhrasebookLanguage {
  code: string;
  name: string;
  nativeName: string;
  script: string;
  phrases: PhrasebookPhrase[];
}

export interface PhrasebookResult {
  destination: { id: string; name: string; country: string };
  country: string;
  /** True when the table has at least one language for this country; false is a plain "no entry" answer, not an error. */
  covered: boolean;
  languages: PhrasebookLanguage[];
  /** Main local languages the table has no entry for (always set when covered is false). */
  notCovered?: string[];
  /** The country's note on its languages, when the data has one. */
  countryNote?: string;
  /** Resolution notes: a country name read as its best-covered city, a language missing from the table. */
  notes?: string[];
}

// ---------- day_plan ----------

/** One leg between two consecutive stops of a day: on foot under 1.2 km, otherwise transit. */
export interface DayLeg {
  /** Name of the stop the leg leaves. */
  from: string;
  /** Name of the stop the leg arrives at. */
  to: string;
  fromId: string;
  toId: string;
  /** Straight-line kilometres (haversine), to 0.01 km. */
  km: number;
  mode: 'walk' | 'transit';
  /** Whole minutes the planner's travel rule allows for this leg (at least 1). */
  minutes: number;
}

/** One sight on a day plan, timed with the planner's own clock rules. */
export interface DayPlanStop {
  poiId: string;
  name: string;
  category: string;
  /** Arrival time at the sight, HH:MM (the planner's stop start). */
  arrive: string;
  /** Departure time from the sight, HH:MM (the planner's stop end). */
  depart: string;
  durationHours: number;
  costUSD: number;
  slot: 'morning' | 'afternoon' | 'evening';
  neighborhood?: string;
  blurb: string;
  mustSee?: boolean;
  /** The leg from the previous stop, absent on the first stop. */
  leg?: DayLeg;
  /** Opening-hours note from the dataset: closed weekdays, fixed start time, best time of day. */
  hoursNote?: string;
  /** Set when a food or market stop at noon is the planner's lunch. */
  meal?: 'lunch';
}

/** A lunch or dinner slot in a day plan. */
export interface DayMealSlot {
  meal: 'lunch' | 'dinner';
  start: string;
  end: string;
  /** 'break': the planner leaves this hour free; 'stop': a food or market stop is the meal. */
  kind: 'break' | 'stop';
  stopId?: string;
  minutes: number;
  note: string;
}

/** A sight that was on the day but left out: closed that weekday, or running past midnight. */
export interface DayDroppedSight {
  poiId: string;
  name: string;
  reason: 'closed' | 'time';
  message: string;
  mustSee?: boolean;
}

/** A day trip's leave-by note, as plan_trip writes it. */
export interface DayPlanExcursion {
  /** Leave the city by this HH:MM time. */
  leaveBy: string;
  /** Hours each way at 50 km/h, to 0.1. */
  hoursEachWay: number;
  note: string;
}

export interface DayPlanResult {
  kind: 'day-plan';
  /** 'trip-day': day N of a planned trip; 'city-day': one day in a city. */
  mode: 'trip-day' | 'city-day';
  city: { id: string; name: string; country: string };
  /** The day's number in the trip (1 for a city day). */
  day: number;
  /** Days in the whole trip (1 for a city day with no must-see elsewhere). */
  totalDays: number;
  date?: string;
  /** Weekday name when the day is dated, e.g. Monday. */
  weekday?: string;
  pace: Pace;
  title: string;
  /** When the day's clock starts: 09:00, or when you are free after the arrival journey. */
  startsAt: string;
  /** When the last stop or meal slot ends; absent when nothing is planned. */
  endsAt?: string;
  stops: DayPlanStop[];
  /** Lunch and dinner slots, in time order. */
  meals: DayMealSlot[];
  /**
   * Kilometres walked between stops, by the planner's rule: every leg under 2.5 km counts here,
   * including the legs from 1.2 km to 2.5 km that the day plan shows as transit.
   */
  walkKm: number;
  /** Sum of the stops' visit hours, to 2 decimals. */
  sightseeingHours: number;
  /** Paid entry fees for the day, per person. */
  costUSD: number;
  travel?: Leg;
  returnTravel?: Leg;
  dayTrip?: DayPlanExcursion;
  /** Sights left out of the day: usually closed on the day's weekday, or past midnight. */
  dropped: DayDroppedSight[];
  notes: string[];
}

// ---------- starter_itineraries ----------

/** One starter itinerary in the shipped table (data/starter-itineraries.json). */
export interface StarterItineraryData {
  id: string;
  name: string;
  pitch: string;
  region: string;
  /** City ids from data/destinations, in visit order. */
  destinations: string[];
  days: number;
}

export interface StarterItinerariesData {
  version: number;
  note: string;
  itineraries: StarterItineraryData[];
}

/** One city of a starter itinerary, resolved from the dataset. */
export interface StarterItineraryPlace {
  id: string;
  name: string;
  country: string;
}

export interface StarterItinerary {
  id: string;
  name: string;
  pitch: string;
  region: string;
  days: number;
  destinations: StarterItineraryPlace[];
  /** The arguments to give plan_trip to plan this starter: city names in visit order and the days. */
  plan: { destinations: string[]; days: number };
  /** Months that are among the dataset's best months for every city on the trip (may be empty). */
  bestMonths: number[];
}

export interface StarterItinerariesResult {
  kind: 'starter-itineraries';
  query: { id?: string; region?: string; maxDays?: number };
  /** How many starter itineraries the table holds. */
  total: number;
  /** How many matched the query and are listed in `itineraries`. */
  count: number;
  itineraries: StarterItinerary[];
  notes?: string[];
}
