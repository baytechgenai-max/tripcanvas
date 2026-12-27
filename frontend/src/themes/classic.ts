import type { CompareResult } from '../../../backend/src/types';
import type { BudgetTier, ExploreResult, Pace, SuggestTripResult, Trip } from '../../../backend/src/types';
import { COMPARE_SUBTITLE, compareClimates, compareHeadline, compareRows, compareTable, compareVerdicts } from '../ui/compare';
import { DISCLAIMER, exportButtons, fmtDate, h, MAX_DAYS, money, monthName, partyNote, price, segmented, showOnGlobe, themePicker } from '../ui/dom';
import type { Child } from '../ui/dom';
import { exploreSubtitle, reachLine } from '../ui/legs';
import { liveCard } from '../ui/live';
import { dayDrag, dayMover, stopDrag, stopMover } from '../ui/reorder';
import { budgetFitText, sightsLine, suggestPlanArgs, suggestSubtitle } from '../ui/suggest';
import type { Theme, ThemeActions } from '../ui/types';
import './classic.css';

// ---------- trip: helpers ----------

function budgetCard(t: Trip): HTMLElement {
  const b = t.budget;
  const parts: Array<[string, number]> = [
    ['Stay', b.breakdown.stay],
    ['Food', b.breakdown.food],
    ['Local transport', b.breakdown.localTransport],
    ['Activities', b.breakdown.activities],
    ['Between cities', b.breakdown.intercity],
  ];
  // Decorative: the legend under it repeats every figure as text (as in Timeline and Compact).
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' });
  const legend = h('div', { class: 'legend' });
  parts.forEach(([name, value], i) => {
    if (value <= 0) return;
    const seg = h('span', { class: `c${i}`, title: `${name}: ${money(value)}` });
    seg.style.flex = String(value);
    bar.append(seg);
    legend.append(h('span', {}, h('i', { class: `c${i}` }), `${name} ${money(value)}`));
  });
  const badge =
    b.limit === undefined
      ? null
      : h('span', { class: b.fits ? 'badge' : 'badge over' }, b.fits ? `${money(b.delta ?? 0)} under budget` : `${money(-(b.delta ?? 0))} over budget`);
  return h(
    'div',
    { class: 'budget' },
    h('div', {}, h('span', { class: 'total' }, money(b.total)), badge),
    h('div', { class: 'sub' }, `${money(b.perPerson)} per person${partyNote(b.travelers)} · ${money(b.perPersonPerDay)} per person per day`),
    bar,
    legend,
    // Where the money goes by city, including the journey into each one.
    b.byCity.length > 1
      ? h('div', { class: 'legend bycity' }, 'By city: ', ...b.byCity.map((c) => h('span', {}, `${c.name} ${money(c.total)}`)))
      : null,
  );
}

/** Shown on the first day in each city: length of stay, expected weather and season. */
function cityLine(t: Trip, id: string, actions: ThemeActions): HTMLElement | null {
  const c = t.cities.find((x) => x.id === id);
  if (!c) return null;
  // The day header already names the city; only a single-city trip needs it repeated here.
  const parts: string[] = [];
  if (t.cities.length === 1) parts.push(`${c.days} day${c.days === 1 ? '' : 's'} in ${c.name}, ${c.country}`);
  if (c.weather) {
    const month = monthName(c.weather.month);
    parts.push(`${month}: about ${c.weather.avgHighC}°C, ${c.weather.rainyDays} rainy day${c.weather.rainyDays === 1 ? '' : 's'}`);
  }
  const season =
    c.inSeason === undefined ? null : h('span', { class: c.inSeason ? 'chip good' : 'chip' }, c.inSeason ? 'Best season' : 'Off season');
  // Add or drop a day in this city: the server re-plans with the new split.
  const step = (delta: number): void =>
    actions.replan({
      destinations: t.request.destinations.map((x) =>
        x.query === id ? { ...x, days: Math.max(1, Math.min(MAX_DAYS, (x.days ?? c.days) + delta)) } : x,
      ),
    });
  // The trip cap is 60 days, so a city at 60 or a trip already at 60 cannot take another day
  // (the same rule as the "+1 day in <city>" button in the actions row).
  const full = c.days >= MAX_DAYS || t.totalDays >= MAX_DAYS;
  const stepper = h(
    'span',
    { class: 'stepper' },
    h('button', { type: 'button', class: 'ghost mini', 'aria-label': `One day fewer in ${c.name}`, disabled: c.days <= 1, onclick: () => step(-1) }, '− day'),
    h('button', { type: 'button', class: 'ghost mini', 'aria-label': `One more day in ${c.name}`, disabled: full, onclick: () => step(1) }, '+ day'),
  );
  return h('p', { class: 'blurb cityline' }, parts.length ? `${parts.join(' · ')} ` : null, season, season ? ' ' : null, stepper);
}

/** Quick navigation for long trips: one chip per city that jumps to its first day. */
function cityStrip(t: Trip, actions: ThemeActions): HTMLElement {
  return h(
    'nav',
    { class: 'citystrip', 'aria-label': 'Cities in this trip' },
    ...t.cities.map((c, i) =>
      h(
        'button',
        { type: 'button', class: 'ghost mini nav', onclick: () => actions.scrollTo(`city-${c.id}`) },
        `${i + 1}. ${c.name} · ${c.days}d`,
      ),
    ),
  );
}

function actionsBar(t: Trip, actions: ThemeActions, isFullscreen: boolean): HTMLElement {
  // Every city already has an explicit day count, so a total would be ignored: add to the last city.
  const last = t.cities[t.cities.length - 1];
  const addDay = (): void => {
    if (!last) return;
    actions.replan({
      destinations: t.request.destinations.map((x, i) =>
        i === t.request.destinations.length - 1 ? { ...x, days: Math.min(MAX_DAYS, (x.days ?? last.days) + 1) } : x,
      ),
    });
  };
  const removed = t.request.excludePois.length;
  return h(
    'div',
    { class: 'actions' },
    removed ? h('button', { type: 'button', class: 'ghost', onclick: () => actions.replan({ excludePois: [] }) }, `Undo ${removed} removal${removed === 1 ? '' : 's'}`) : null,
    t.totalDays < 60 && last
      ? h('button', { type: 'button', class: 'ghost', onclick: addDay }, `+1 day in ${last.name}`)
      : null,
    ...exportButtons(actions),
    actions.can('fullscreen')
      ? h('button', { type: 'button', class: 'ghost', onclick: () => actions.requestFullscreen() }, isFullscreen ? 'Exit full screen' : 'Full screen')
      : null,
  );
}

// ---------- trip ----------

function renderTrip(container: HTMLElement, t: Trip, actions: ThemeActions): void {
  const sub = [
    t.startDate && t.endDate ? `${fmtDate(t.startDate)} to ${fmtDate(t.endDate)}` : null,
    `${t.travelers} traveler${t.travelers === 1 ? '' : 's'}`,
    `${t.totals.stops} stops`,
    t.legs.length ? `${t.totals.distanceKm.toLocaleString('en-US')} km between cities` : null,
    t.legs.length ? `${Math.round(t.totals.co2Kg).toLocaleString('en-US')} kg CO₂e between cities` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const alt = t.budget.alternatives;
  const controls = h(
    'div',
    { class: 'controls' },
    segmented<BudgetTier>(
      'Budget tier',
      [
        { value: 'budget', text: `Budget ${money(alt.budget)}` },
        { value: 'mid', text: `Mid ${money(alt.mid)}` },
        { value: 'luxury', text: `Luxury ${money(alt.luxury)}` },
      ],
      t.budget.tier,
      (style) => actions.replan({ style }),
    ),
    segmented<Pace>(
      'Pace',
      [
        { value: 'relaxed', text: 'Relaxed' },
        { value: 'balanced', text: 'Balanced' },
        { value: 'packed', text: 'Packed' },
      ],
      t.pace,
      (pace) => actions.replan({ pace }),
    ),
    segmented<'auto' | 'train'>(
      'Between cities',
      [
        { value: 'auto', text: 'Quickest way' },
        { value: 'train', text: 'By train' },
      ],
      t.request.travelMode === 'train' ? 'train' : 'auto',
      (travelMode) => actions.replan({ travelMode }),
    ),
    themePicker(actions),
  );

  const nodes: Child[] = [
    h('h1', {}, t.title),
    h('p', { class: 'sub' }, sub),
    controls,
    budgetCard(t),
    liveCard(t),
    actionsBar(t, actions, container.dataset.fs === 'true'),
    t.cities.length > 1 ? cityStrip(t, actions) : null,
  ];
  if (t.warnings.length) nodes.push(h('ul', { class: 'warn' }, ...t.warnings.map((w) => h('li', {}, w))));

  let lastCity = '';
  for (const d of t.days) {
    const first = d.destinationId !== lastCity;
    lastCity = d.destinationId;
    // The journey's wording (including train changes) comes from the app, the same in every layout.
    const leg = d.travel ? actions.describeLeg(d.travel) : null;
    const travel = leg
      ? h('div', { class: 'travel' }, h('span', { class: 'chip' }, leg.chip), leg.alt ? h('span', { class: 'chip alt' }, leg.alt) : null)
      : null;
    const cityInfo = first ? cityLine(t, d.destinationId, actions) : null;
    const footParts = [
      d.stops.length ? (d.costUSD > 0 ? `${money(d.costUSD)} per person in tickets and tastings` : 'Nothing to pay for today') : null,
      d.walkKm > 0 ? `${d.walkKm} km on foot` : null,
    ].filter(Boolean);
    const dayFoot = footParts.length ? h('p', { class: 'blurb dayfoot' }, footParts.join(' · ')) : null;
    const stops = h(
      'ul',
      { class: 'stops' },
      ...d.stops.map((s, i) =>
        h(
          'li',
          { class: 'stop', ...stopDrag(actions, d.day) },
          h('span', { class: 'time' }, s.start),
          h(
            'div',
            { class: 'body' },
            h('div', { class: 'name' }, s.name, h('span', { class: 'chip' }, s.costUSD > 0 ? price(s.costUSD) : 'Free'), s.mustSee ? h('span', { class: 'chip must' }, 'Must-see') : null),
            h('div', { class: 'blurb' }, s.blurb),
            stopMover(actions, d, i),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'x',
              title: 'Remove from plan',
              'aria-label': `Remove ${s.name}`,
              onclick: () => actions.replan({ excludePois: [...t.request.excludePois, s.poiId] }),
            },
            '×',
          ),
        ),
      ),
    );
    nodes.push(
      h(
        'section',
        { class: 'day', id: first ? `city-${d.destinationId}` : undefined, ...dayDrag(actions, d) },
        h(
          'div',
          { class: 'dayhead' },
          h('h2', { class: 'cardtitle' }, `Day ${d.day} · ${d.city} · ${d.title}`),
          h('small', {}, d.date ? fmtDate(d.date) : ''),
        ),
        dayMover(actions, t, d),
        cityInfo,
        travel,
        d.note ? h('p', { class: 'blurb' }, d.note) : null,
        d.stops.length ? stops : null,
        dayFoot,
      ),
    );
  }

  if (t.tips.length) {
    nodes.push(h('section', { class: 'day' }, h('strong', {}, 'Good to know'), h('ul', {}, ...t.tips.map((tip) => h('li', {}, tip)))));
  }
  nodes.push(h('p', { class: 'foot' }, DISCLAIMER));
  container.replaceChildren(...nodes.filter((n): n is Node => n instanceof Node));
}

// ---------- explore ----------

const REGIONS: Array<[string, string]> = [
  ['', 'Anywhere'],
  ['asia', 'Asia'],
  ['europe', 'Europe'],
  ['americas', 'Americas'],
  ['africa', 'Africa'],
  ['middle-east', 'Middle East'],
  ['oceania', 'Oceania'],
];
const INTERESTS = ['food', 'history', 'culture', 'nature', 'art', 'beach', 'hiking', 'nightlife', 'family', 'romance', 'wellness', 'wildlife'];

/** Month, region and interest filters: each change asks the server for a fresh ranking. */
function exploreControls(r: ExploreResult, actions: ThemeActions): HTMLElement {
  const q = r.query;
  const again = (patch: Record<string, unknown>): void => actions.explore({ ...q, ...patch });
  const pick = (e: Event): string => (e.target as HTMLSelectElement).value;
  const months = Array.from({ length: 12 }, (_, i) =>
    h(
      'option',
      { value: i + 1, selected: q.month === i + 1 },
      monthName(i + 1),
    ),
  );
  return h(
    'div',
    { class: 'controls filters' },
    h(
      'select',
      { 'aria-label': 'Month', onchange: (e: Event) => again({ month: Number(pick(e)) || undefined }) },
      h('option', { value: '' }, 'Any month'),
      ...months,
    ),
    h(
      'select',
      { 'aria-label': 'Region', onchange: (e: Event) => again({ region: pick(e) || undefined }) },
      ...REGIONS.map(([value, text]) => h('option', { value, selected: (q.region ?? '') === value }, text)),
    ),
    // Daily costs are quoted for one travel style; switching re-prices and re-ranks.
    segmented<BudgetTier>(
      'Travel style',
      [
        { value: 'budget', text: 'Budget' },
        { value: 'mid', text: 'Mid' },
        { value: 'luxury', text: 'Luxury' },
      ],
      q.style,
      (style) => again({ style }),
    ),
    ...INTERESTS.map((tag) => {
      const on = q.interests.includes(tag);
      return h(
        'button',
        {
          type: 'button',
          class: on ? 'ghost mini on' : 'ghost mini',
          'aria-pressed': String(on),
          onclick: () => again({ interests: on ? q.interests.filter((t) => t !== tag) : [...q.interests, tag] }),
        },
        tag,
      );
    }),
    themePicker(actions),
  );
}

function renderExplore(container: HTMLElement, r: ExploreResult, actions: ThemeActions): void {
  const cards = r.results.map((x) => {
    const rail = reachLine(x, r.query.fromCity);
    return h(
      'section',
      { class: 'day', id: `x-${x.id}`, ...showOnGlobe(actions, x.lat, x.lon) },
      h('div', { class: 'dayhead' }, h('h2', { class: 'cardtitle' }, `${x.name}, ${x.country}`), h('span', { class: 'chip' }, `${money(x.dailyUSD)}/day`)),
      h('p', { class: 'blurb' }, x.tagline),
      rail ? h('p', { class: 'blurb' }, rail) : null,
      h('p', { class: 'blurb' }, x.reasons.join(' · ')),
      x.weather ? h('p', { class: 'blurb' }, `Around ${x.weather.avgHighC}°C with ${x.weather.rainyDays} rainy day${x.weather.rainyDays === 1 ? '' : 's'} that month`) : null,
      h('p', { class: 'blurb' }, `Highlights: ${x.highlights.join(', ')}`),
      h(
        'button',
        {
          type: 'button',
          class: 'cta',
          'aria-label': `Plan ${x.idealDays} days in ${x.name}`,
          onclick: () =>
            actions.plan({ destinations: [x.id], days: x.idealDays, month: r.query.month, interests: r.query.interests, style: r.query.style }),
        },
        `Plan ${x.idealDays} days`,
      ),
    );
  });

  container.replaceChildren(
    h('h1', {}, 'Where to go'),
    h('p', { class: 'sub' }, exploreSubtitle(r)),
    exploreControls(r, actions),
    // Same list the trip view uses for warnings, e.g. an interest that matched nothing.
    ...(r.notes?.length ? [h('ul', { class: 'warn' }, ...r.notes.map((n) => h('li', {}, n)))] : []),
    ...cards,
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}

// ---------- suggest ----------

/** A suggestion card: name and country, the cost and budget fit, the reason, top sights, and a button to plan it. */
function renderSuggest(container: HTMLElement, s: SuggestTripResult, actions: ThemeActions): void {
  const cards = s.destinations.map((d) => {
    const fit = budgetFitText(d);
    const sights = sightsLine(d);
    return h(
      'section',
      { class: 'day', id: `s-${d.id}`, ...showOnGlobe(actions, d.lat, d.lon) },
      h(
        'div',
        { class: 'dayhead' },
        h('h2', { class: 'cardtitle' }, `${d.name}, ${d.country}`),
        h(
          'span',
          { class: 'chips' },
          h('span', { class: 'chip', title: `Estimated mid-tier cost for ${s.query.days} days for ${s.query.travellers} travellers` }, money(d.estimatedCost)),
          fit ? h('span', { class: fit === 'Within budget' ? 'chip good' : 'chip bad' }, fit) : null,
        ),
      ),
      h('p', { class: 'blurb' }, d.reason),
      sights ? h('p', { class: 'blurb' }, sights) : null,
      h(
        'button',
        {
          type: 'button',
          class: 'cta',
          'aria-label': `Plan this trip: ${s.query.days} days in ${d.name}`,
          onclick: () => actions.plan(suggestPlanArgs(s, d)),
        },
        'Plan this trip',
      ),
    );
  });
  container.replaceChildren(
    h('h1', {}, `Where to go in ${s.query.monthName}`),
    h('p', { class: 'sub' }, suggestSubtitle(s)),
    h('div', { class: 'controls' }, themePicker(actions)),
    ...(s.notes?.length ? [h('ul', { class: 'warn' }, ...s.notes.map((n) => h('li', {}, n)))] : []),
    ...cards,
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}

/**
 * The original layout: a sidebar-style itinerary beside the globe, with the budget card,
 * the actions bar and the city strip exactly where they have always been.
 */
export const classicTheme: Theme = {
  id: 'classic',
  name: 'Classic',
  description: 'Sidebar itinerary beside the globe',
  render(container, model, actions) {
    if (model.kind === 'trip') renderTrip(container, model.trip, actions);
    else if (model.kind === 'explore') renderExplore(container, model.explore, actions);
    else if (model.kind === 'suggest') renderSuggest(container, model.suggest, actions);
    else renderCompare(container, model.comparison, actions);
  },
};

// ---------- compare ----------

/** A compare_trips result: the side-by-side table, the headline differences and the first-city notes. */
function renderCompare(container: HTMLElement, r: CompareResult, actions: ThemeActions): void {
  container.replaceChildren(
    h('h1', {}, 'Trip comparison'),
    h('p', { class: 'sub' }, COMPARE_SUBTITLE),
    h('div', { class: 'controls' }, themePicker(actions)),
    h('section', { class: 'day cmp' }, compareTable(compareRows(r)), compareVerdicts(compareHeadline(r)), compareClimates(r)),
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}
