import { DISCLAIMER, exportButtons, fmtDate, h, MAX_DAYS, money, monthName, partyNote, price, segmented, showOnGlobe, themePicker } from '../ui/dom';
import type { Child } from '../ui/dom';
import { exploreSubtitle, reachLine } from '../ui/legs';
import { liveCard } from '../ui/live';
import { dayDrag, dayMover, stopDrag, stopMover } from '../ui/reorder';
import { COMPARE_SUBTITLE, compareClimates, compareHeadline, compareRows, compareTable, compareVerdicts } from '../ui/compare';
import { budgetFitText, sightsLine, suggestPlanArgs, suggestSubtitle } from '../ui/suggest';
import type { Theme, ThemeActions, ViewModel } from '../ui/types';
import './timeline.css';

// The trip, explore, suggest and comparison shapes come from the view model itself, so this theme
// depends on no module beyond ../ui/dom, ../ui/legs, ../ui/live, ../ui/types, ../ui/reorder,
// ../ui/compare, ../ui/suggest and its own stylesheet.
type Trip = Extract<ViewModel, { kind: 'trip' }>['trip'];
type ExploreResult = Extract<ViewModel, { kind: 'explore' }>['explore'];
type ExploreItem = ExploreResult['results'][number];
type SuggestResult = Extract<ViewModel, { kind: 'suggest' }>['suggest'];
type SuggestItem = SuggestResult['destinations'][number];
type CompareResult = Extract<ViewModel, { kind: 'comparison' }>['comparison'];
type DayPlan = Trip['days'][number];
type BudgetTier = Trip['budget']['tier'];
type Pace = Trip['pace'];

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

/**
 * The host may re-render while the view is in full screen; main.ts marks that on the panel
 * (`data-fs`) and the app root (`.fs`). Reading it lets the action bar say "Exit full screen"
 * without the theme owning any state.
 */
function isFullscreen(container: HTMLElement): boolean {
  return container.dataset.fs === 'true' || Boolean(container.closest('#app.fs, [data-fullscreen="true"]'));
}

// ---------- trip ----------

/** One big number on the rail per day. Decorative: the h2 already reads "Day N · City · Title". */
function dayMarker(d: DayPlan, firstOfCity: boolean): HTMLElement {
  return h(
    'div',
    { class: 'tl-marker', 'aria-hidden': 'true' },
    h('span', { class: firstOfCity ? 'n start' : 'n' }, String(d.day)),
  );
}

/** Length of stay, expected weather and the +day / −day stepper for the first day in a city. */
function cityLine(t: Trip, id: string, actions: ThemeActions): HTMLElement | null {
  const c = t.cities.find((x) => x.id === id);
  if (!c) return null;
  const parts: string[] = [];
  if (t.cities.length === 1) parts.push(`${c.days} day${c.days === 1 ? '' : 's'} in ${c.name}, ${c.country}`);
  if (c.weather) {
    parts.push(`${monthName(c.weather.month)}: about ${c.weather.avgHighC}°C, ${c.weather.rainyDays} rainy day${c.weather.rainyDays === 1 ? '' : 's'}`);
  }
  const season =
    c.inSeason === undefined ? null : h('span', { class: c.inSeason ? 'chip good' : 'chip' }, c.inSeason ? 'Best season' : 'Off season');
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

/** The journey into a city, with the runner-up mode when the dataset knows one. */
/** The journey into this day. Its wording, train changes included, comes from the app. */
function travelLine(d: DayPlan, actions: ThemeActions): HTMLElement | null {
  if (!d.travel) return null;
  const leg = actions.describeLeg(d.travel);
  return h('div', { class: 'travel' }, h('span', { class: 'chip' }, leg.chip), leg.alt ? h('span', { class: 'chip alt' }, leg.alt) : null);
}

function stopList(t: Trip, d: DayPlan, actions: ThemeActions): HTMLElement {
  return h(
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
}

function daySection(t: Trip, d: DayPlan, first: boolean, actions: ThemeActions): HTMLElement {
  const footParts = [
    d.stops.length ? (d.costUSD > 0 ? `${money(d.costUSD)} per person in tickets and tastings` : 'Nothing to pay for today') : null,
    d.walkKm > 0 ? `${d.walkKm} km on foot` : null,
  ].filter(Boolean);
  return h(
    'section',
    { class: first ? 'day tl-day start' : 'day tl-day', id: first ? `city-${d.destinationId}` : undefined, ...dayDrag(actions, d) },
    dayMarker(d, first),
    h(
      'div',
      { class: 'tl-body' },
      // children: "Day N" is one span so the number can be set large; the h2's text stays
      // exactly "Day N · City · Title".
      h('h2', { class: 'cardtitle' }, h('span', { class: 'tl-daynum' }, `Day ${d.day}`), ` · ${d.city} · ${d.title}`),
      d.date ? h('small', { class: 'tl-date' }, fmtDate(d.date)) : null,
      dayMover(actions, t, d),
      first ? cityLine(t, d.destinationId, actions) : null,
      travelLine(d, actions),
      d.note ? h('p', { class: 'blurb' }, d.note) : null,
      d.stops.length ? stopList(t, d, actions) : null,
      footParts.length ? h('p', { class: 'blurb dayfoot' }, footParts.join(' · ')) : null,
    ),
  );
}

/** One horizontal jump-chip per city, jumping to the city's first day. */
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

/** The one-line budget: total, per-person facts, fit badge and the cost bar. */
function budgetLine(t: Trip): HTMLElement {
  const b = t.budget;
  const parts: Array<[string, number]> = [
    ['Stay', b.breakdown.stay],
    ['Food', b.breakdown.food],
    ['Local transport', b.breakdown.localTransport],
    ['Activities', b.breakdown.activities],
    ['Between cities', b.breakdown.intercity],
  ];
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' });
  const legend = h('div', { class: 'legend' });
  parts.forEach(([name, value], i) => {
    if (value <= 0) return;
    const seg = h('span', { class: `c${i}` });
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
    h(
      'div',
      { class: 'tl-budgetline' },
      h('span', { class: 'total' }, money(b.total)),
      h('span', { class: 'tl-budgetsub' }, `${money(b.perPerson)} per person${partyNote(b.travelers)} · ${money(b.perPersonPerDay)} per person per day`),
      badge,
    ),
    bar,
    legend,
    b.byCity.length > 1
      ? h('div', { class: 'legend bycity' }, 'By city: ', ...b.byCity.map((c) => h('span', {}, `${c.name} ${money(c.total)}`)))
      : null,
  );
}

function actionsBar(t: Trip, actions: ThemeActions, container: HTMLElement): HTMLElement {
  const last = t.cities[t.cities.length - 1];
  // Every city already has an explicit day count, so a total would be ignored: add to the last city.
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
      ? h('button', { type: 'button', class: 'ghost', onclick: () => actions.requestFullscreen() }, isFullscreen(container) ? 'Exit full screen' : 'Full screen')
      : null,
  );
}

function buildTrip(t: Trip, actions: ThemeActions, container: HTMLElement): Child[] {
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
  );

  const nodes: Child[] = [
    h('h1', {}, t.title),
    h('p', { class: 'sub' }, sub),
    h(
      'div',
      { class: 'tl-head' },
      h('div', { class: 'tl-pickrow' }, h('span', { class: 'tl-kicker' }, 'Itinerary'), themePicker(actions)),
      controls,
    ),
    budgetLine(t),
    liveCard(t),
    actionsBar(t, actions, container),
    t.cities.length > 1 ? cityStrip(t, actions) : null,
  ];
  if (t.warnings.length) nodes.push(h('ul', { class: 'warn' }, ...t.warnings.map((w) => h('li', {}, w))));

  let lastCity = '';
  const days = t.days.map((d) => {
    const first = d.destinationId !== lastCity;
    lastCity = d.destinationId;
    return daySection(t, d, first, actions);
  });
  nodes.push(h('div', { class: 'tl' }, ...days));

  if (t.tips.length) {
    nodes.push(h('section', { class: 'day tl-tips' }, h('strong', {}, 'Good to know'), h('ul', {}, ...t.tips.map((tip) => h('li', {}, tip)))));
  }
  nodes.push(h('p', { class: 'foot' }, DISCLAIMER));
  return nodes;
}

// ---------- explore ----------

/** Month, region, style and interest filters: every change asks the server for a fresh ranking. */
function exploreControls(r: ExploreResult, actions: ThemeActions): HTMLElement {
  const q = r.query;
  const again = (patch: Record<string, unknown>): void => actions.explore({ ...q, ...patch });
  const pick = (e: Event): string => (e.target as HTMLSelectElement).value;
  const months = Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: q.month === i + 1 }, monthName(i + 1)));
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
    segmented<ExploreResult['query']['style']>(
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
  );
}

function exploreCard(x: ExploreItem, index: number, r: ExploreResult, actions: ThemeActions): HTMLElement {
  const rail = reachLine(x, r.query.fromCity);
  return h(
    'section',
    { class: 'day tl-day tl-x', id: `x-${x.id}`, ...showOnGlobe(actions, x.lat, x.lon) },
    h('div', { class: 'tl-marker', 'aria-hidden': 'true' }, h('span', { class: 'n' }, String(index + 1))),
    h(
      'div',
      { class: 'tl-body' },
      h('div', { class: 'dayhead' }, h('h2', { class: 'cardtitle' }, `${x.name}, ${x.country}`), h('span', { class: 'chip' }, `${money(x.dailyUSD)}/day`)),
      h('p', { class: 'blurb' }, x.tagline),
      rail ? h('p', { class: 'blurb' }, rail) : null,
      h('p', { class: 'blurb' }, x.reasons.join(' · ')),
      x.weather
        ? h('p', { class: 'blurb' }, `Around ${x.weather.avgHighC}°C with ${x.weather.rainyDays} rainy day${x.weather.rainyDays === 1 ? '' : 's'} that month`)
        : null,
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
    ),
  );
}

function buildExplore(r: ExploreResult, actions: ThemeActions): Child[] {
  const nodes: Child[] = [
    h('h1', {}, 'Where to go'),
    h('p', { class: 'sub' }, exploreSubtitle(r)),
    h(
      'div',
      { class: 'tl-head tl-head-static' },
      h('div', { class: 'tl-pickrow' }, h('span', { class: 'tl-kicker' }, 'Destinations'), themePicker(actions)),
      exploreControls(r, actions),
    ),
  ];
  if (r.notes?.length) nodes.push(h('ul', { class: 'warn' }, ...r.notes.map((n) => h('li', {}, n))));
  if (r.results.length) nodes.push(h('div', { class: 'tl' }, ...r.results.map((x, i) => exploreCard(x, i, r, actions))));
  nodes.push(h('p', { class: 'foot' }, DISCLAIMER));
  return nodes;
}

// ---------- suggest ----------

function suggestCard(d: SuggestItem, index: number, s: SuggestResult, actions: ThemeActions): HTMLElement {
  const fit = budgetFitText(d);
  const sights = sightsLine(d);
  return h(
    'section',
    { class: 'day tl-day tl-x', id: `s-${d.id}`, ...showOnGlobe(actions, d.lat, d.lon) },
    h('div', { class: 'tl-marker', 'aria-hidden': 'true' }, h('span', { class: 'n' }, String(index + 1))),
    h(
      'div',
      { class: 'tl-body' },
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
    ),
  );
}

function buildSuggest(s: SuggestResult, actions: ThemeActions): Child[] {
  const nodes: Child[] = [
    h('h1', {}, `Where to go in ${s.query.monthName}`),
    h('p', { class: 'sub' }, suggestSubtitle(s)),
    h(
      'div',
      { class: 'tl-head tl-head-static' },
      h('div', { class: 'tl-pickrow' }, h('span', { class: 'tl-kicker' }, 'Suggestions'), themePicker(actions)),
    ),
  ];
  if (s.notes?.length) nodes.push(h('ul', { class: 'warn' }, ...s.notes.map((n) => h('li', {}, n))));
  if (s.destinations.length) nodes.push(h('div', { class: 'tl' }, ...s.destinations.map((d, i) => suggestCard(d, i, s, actions))));
  nodes.push(h('p', { class: 'foot' }, DISCLAIMER));
  return nodes;
}

// ---------- compare ----------

/** A compare_trips result as one timeline card: the side-by-side table, the headline differences, the climate notes. */
function buildCompare(r: CompareResult, actions: ThemeActions): Child[] {
  return [
    h('h1', {}, 'Trip comparison'),
    h('p', { class: 'sub' }, COMPARE_SUBTITLE),
    h(
      'div',
      { class: 'tl-head tl-head-static' },
      h('div', { class: 'tl-pickrow' }, h('span', { class: 'tl-kicker' }, 'Side by side'), themePicker(actions)),
    ),
    h(
      'div',
      { class: 'tl' },
      h(
        'section',
        { class: 'day tl-day tl-x cmp', id: 'compare' },
        h('div', { class: 'tl-marker', 'aria-hidden': 'true' }, h('span', { class: 'n' }, 'vs')),
        h('div', { class: 'tl-body' }, compareTable(compareRows(r)), compareVerdicts(compareHeadline(r)), compareClimates(r)),
      ),
    ),
    h('p', { class: 'foot' }, DISCLAIMER),
  ];
}

export const timelineTheme: Theme = {
  id: 'timeline',
  name: 'Timeline',
  description: 'A reading-first vertical timeline: one column, day markers on a left rail, and calm, large type.',
  render(container, model, actions) {
    const nodes =
      model.kind === 'trip'
        ? buildTrip(model.trip, actions, container)
        : model.kind === 'explore'
          ? buildExplore(model.explore, actions)
          : model.kind === 'suggest'
            ? buildSuggest(model.suggest, actions)
            : buildCompare(model.comparison, actions);
    container.replaceChildren(...nodes.filter((n): n is Node => n instanceof Node));
  },
};
