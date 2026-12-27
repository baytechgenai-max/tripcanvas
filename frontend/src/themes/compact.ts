import { COMPARE_SUBTITLE, compareClimates, compareHeadline, compareRows, compareTable, compareVerdicts } from '../ui/compare';
import { DISCLAIMER, exportButtons, fmtDate, h, MAX_DAYS, money, monthName, partyNote, price, segmented, showOnGlobe, themePicker } from '../ui/dom';
import type { Child } from '../ui/dom';
import { exploreSubtitle, reachLine } from '../ui/legs';
import { liveCard } from '../ui/live';
import { dayDrag, dayMover, stopDrag, stopMover } from '../ui/reorder';
import { budgetFitText, sightsLine, suggestPlanArgs, suggestSubtitle } from '../ui/suggest';
import type { Theme, ThemeActions, ViewModel } from '../ui/types';
import './compact.css';

// Compact: a one-screen summary for small inline frames. The trip reads as a list of one-line
// days whose details open on demand, the controls sit on one scrolling row, and explore and
// suggest cards are short enough to show several at once. Like Timeline, it depends only on
// ../ui/dom, ../ui/legs, ../ui/live, ../ui/types, ../ui/reorder, ../ui/compare, ../ui/suggest and
// its own stylesheet, which carries the whole look (nothing is inherited).
type Trip = Extract<ViewModel, { kind: 'trip' }>['trip'];
type ExploreResult = Extract<ViewModel, { kind: 'explore' }>['explore'];
type SuggestResult = Extract<ViewModel, { kind: 'suggest' }>['suggest'];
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

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Which days were open before this render. Themes keep no state, but the panel's current DOM is
 * fair to read: if it is this theme's day list, a re-plan (say, removing a stop on day 4) keeps
 * day 4 open instead of folding everything again. Anything else starts with the first day open.
 */
function openDays(container: HTMLElement): Set<number> | null {
  if (!container.querySelector(':scope > .cp-days')) return null;
  return new Set([...container.querySelectorAll<HTMLDetailsElement>('details[data-day][open]')].map((d) => Number(d.dataset.day)));
}

// ---------- trip ----------

function cityLine(t: Trip, id: string, actions: ThemeActions): HTMLElement | null {
  const c = t.cities.find((x) => x.id === id);
  if (!c) return null;
  const parts: string[] = [];
  if (t.cities.length === 1) parts.push(`${plural(c.days, 'day')} in ${c.name}, ${c.country}`);
  if (c.weather) parts.push(`${monthName(c.weather.month)}: about ${c.weather.avgHighC}°C, ${plural(c.weather.rainyDays, 'rainy day')}`);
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

/**
 * One day: the heading and a one-line digest are always visible; everything else sits in a
 * disclosure. The heading stays outside <summary> so it keeps its heading role for screen readers.
 */
function daySection(t: Trip, d: DayPlan, first: boolean, open: boolean, actions: ThemeActions): HTMLElement {
  const digest = [
    d.date ? fmtDate(d.date) : null,
    d.travel ? actions.describeLeg(d.travel).short : null,
    d.stops.length ? plural(d.stops.length, 'stop') : 'Free day',
    d.costUSD > 0 ? money(d.costUSD) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const foot = [
    d.stops.length ? (d.costUSD > 0 ? `${money(d.costUSD)} per person in tickets and tastings` : 'Nothing to pay for today') : null,
    d.walkKm > 0 ? `${d.walkKm} km on foot` : null,
  ].filter(Boolean);
  return h(
    'section',
    { class: first ? 'day start' : 'day', id: first ? `city-${d.destinationId}` : undefined, ...dayDrag(actions, d) },
    h('h2', { class: 'cardtitle' }, `Day ${d.day} · ${d.city} · ${d.title}`),
    h(
      'details',
      { 'data-day': d.day, open },
      h('summary', {}, digest),
      // Folded with the rest of the day, so the one-line days stay one line.
      dayMover(actions, t, d),
      first ? cityLine(t, d.destinationId, actions) : null,
      travelLine(d, actions),
      d.note ? h('p', { class: 'blurb' }, d.note) : null,
      d.stops.length ? stopList(t, d, actions) : null,
      foot.length ? h('p', { class: 'blurb dayfoot' }, foot.join(' · ')) : null,
    ),
  );
}

function budgetCard(t: Trip): HTMLElement {
  const b = t.budget;
  const parts: Array<[string, number]> = [
    ['Stay', b.breakdown.stay],
    ['Food', b.breakdown.food],
    ['Local transport', b.breakdown.localTransport],
    ['Activities', b.breakdown.activities],
    ['Between cities', b.breakdown.intercity],
  ];
  const bar = h('div', { class: 'bar', 'aria-hidden': 'true' });
  const breakdown: string[] = [];
  parts.forEach(([name, value], i) => {
    if (value <= 0) return;
    const seg = h('span', { class: `c${i}`, title: `${name}: ${money(value)}` });
    seg.style.flex = String(value);
    bar.append(seg);
    breakdown.push(`${name} ${money(value)}`);
  });
  const badge =
    b.limit === undefined
      ? null
      : h('span', { class: b.fits ? 'badge' : 'badge over' }, b.fits ? `${money(b.delta ?? 0)} under budget` : `${money(-(b.delta ?? 0))} over budget`);
  return h(
    'div',
    { class: 'budget' },
    h('div', { class: 'cp-budgetline' }, h('span', { class: 'total' }, money(b.total)), h('span', { class: 'cp-pp' }, `${money(b.perPerson)} per person${partyNote(b.travelers)}`), badge),
    bar,
    h('p', { class: 'cp-breakdown' }, breakdown.join(' · ')),
  );
}

function actionsBar(t: Trip, actions: ThemeActions, container: HTMLElement): HTMLElement {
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
      ? h('button', { type: 'button', class: 'ghost', onclick: () => actions.requestFullscreen() }, container.dataset.fs === 'true' ? 'Exit full screen' : 'Full screen')
      : null,
  );
}

function renderTrip(container: HTMLElement, t: Trip, actions: ThemeActions): void {
  const wasOpen = openDays(container);
  const sub = [
    t.startDate && t.endDate ? `${fmtDate(t.startDate)} to ${fmtDate(t.endDate)}` : null,
    plural(t.travelers, 'traveler'),
    `${t.totals.stops} stops`,
    t.legs.length ? `${t.totals.distanceKm.toLocaleString('en-US')} km between cities` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const alt = t.budget.alternatives;
  // One row that scrolls sideways rather than three rows of pills above the trip.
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
  let lastCity = '';
  const days = t.days.map((d) => {
    const first = d.destinationId !== lastCity;
    lastCity = d.destinationId;
    return daySection(t, d, first, wasOpen ? wasOpen.has(d.day) : d.day === 1, actions);
  });
  const nodes: Child[] = [
    h('div', { class: 'cp-top' }, h('h1', {}, t.title), themePicker(actions)),
    h('p', { class: 'sub' }, sub),
    budgetCard(t),
    liveCard(t),
    controls,
    t.cities.length > 1
      ? h(
          'nav',
          { class: 'citystrip', 'aria-label': 'Cities in this trip' },
          ...t.cities.map((c, i) =>
            h('button', { type: 'button', class: 'ghost mini nav', onclick: () => actions.scrollTo(`city-${c.id}`) }, `${i + 1}. ${c.name} · ${c.days}d`),
          ),
        )
      : null,
    t.warnings.length ? h('ul', { class: 'warn' }, ...t.warnings.map((w) => h('li', {}, w))) : null,
    h('div', { class: 'cp-days' }, ...days),
    t.tips.length ? h('section', { class: 'day cp-tips' }, h('strong', {}, 'Good to know'), h('ul', {}, ...t.tips.map((tip) => h('li', {}, tip)))) : null,
    actionsBar(t, actions, container),
    h('p', { class: 'foot' }, DISCLAIMER),
  ];
  container.replaceChildren(...nodes.filter((n): n is Node => n instanceof Node));
}

// ---------- explore ----------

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
    // Twelve interest chips would push the cards off a small frame: fold them, and say how many
    // are on so a folded filter is never a hidden one.
    h(
      'details',
      { class: 'cp-interests' },
      h('summary', {}, q.interests.length ? `Interests: ${q.interests.join(', ')}` : 'Interests'),
      h(
        'div',
        { class: 'cp-chips' },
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
      ),
    ),
  );
}

function renderExplore(container: HTMLElement, r: ExploreResult, actions: ThemeActions): void {
  // Keep the interest drawer open across the re-query its own chips trigger.
  const interestsOpen = Boolean(container.querySelector('details.cp-interests[open]'));
  const cards = r.results.map((x) => {
    const rail = reachLine(x, r.query.fromCity);
    return h(
      'section',
      { class: 'day cp-card', id: `x-${x.id}`, ...showOnGlobe(actions, x.lat, x.lon) },
      h('div', { class: 'dayhead' }, h('h2', { class: 'cardtitle' }, `${x.name}, ${x.country}`), h('span', { class: 'chip' }, `${money(x.dailyUSD)}/day`)),
      h('p', { class: 'blurb' }, x.tagline),
      rail ? h('p', { class: 'blurb cp-why' }, rail) : null,
      h('p', { class: 'blurb cp-why' }, x.reasons.join(' · ')),
      x.weather ? h('p', { class: 'blurb cp-why' }, `Around ${x.weather.avgHighC}°C with ${plural(x.weather.rainyDays, 'rainy day')} that month`) : null,
      h('p', { class: 'blurb cp-why' }, `Highlights: ${x.highlights.join(', ')}`),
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
  const controls = exploreControls(r, actions);
  if (interestsOpen) controls.querySelector('details.cp-interests')?.setAttribute('open', '');
  container.replaceChildren(
    h('div', { class: 'cp-top' }, h('h1', {}, 'Where to go'), themePicker(actions)),
    h('p', { class: 'sub' }, exploreSubtitle(r)),
    controls,
    ...(r.notes?.length ? [h('ul', { class: 'warn' }, ...r.notes.map((n) => h('li', {}, n)))] : []),
    h('div', { class: 'cp-grid' }, ...cards),
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}

// ---------- suggest ----------

function renderSuggest(container: HTMLElement, s: SuggestResult, actions: ThemeActions): void {
  const cards = s.destinations.map((d) => {
    const fit = budgetFitText(d);
    const sights = sightsLine(d);
    return h(
      'section',
      { class: 'day cp-card', id: `s-${d.id}`, ...showOnGlobe(actions, d.lat, d.lon) },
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
      sights ? h('p', { class: 'blurb cp-why' }, sights) : null,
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
    h('div', { class: 'cp-top' }, h('h1', {}, `Where to go in ${s.query.monthName}`), themePicker(actions)),
    h('p', { class: 'sub' }, suggestSubtitle(s)),
    ...(s.notes?.length ? [h('ul', { class: 'warn' }, ...s.notes.map((n) => h('li', {}, n)))] : []),
    h('div', { class: 'cp-grid' }, ...cards),
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}

// ---------- compare ----------

/** A compare_trips result: a compact card holding the side-by-side table, the differences and the climate notes. */
function renderCompare(container: HTMLElement, r: CompareResult, actions: ThemeActions): void {
  container.replaceChildren(
    h('div', { class: 'cp-top' }, h('h1', {}, 'Trip comparison'), themePicker(actions)),
    h('p', { class: 'sub' }, COMPARE_SUBTITLE),
    h(
      'div',
      { class: 'cp-grid' },
      h('section', { class: 'day cp-card cmp' }, compareTable(compareRows(r)), compareVerdicts(compareHeadline(r)), compareClimates(r)),
    ),
    h('p', { class: 'foot' }, DISCLAIMER),
  );
}

/** A one-screen summary for small inline frames: one-line days that open on demand. */
export const compactTheme: Theme = {
  id: 'compact',
  name: 'Compact',
  description: 'One-screen summary for small frames; days open on demand',
  render(container, model, actions) {
    if (model.kind === 'trip') renderTrip(container, model.trip, actions);
    else if (model.kind === 'explore') renderExplore(container, model.explore, actions);
    else if (model.kind === 'suggest') renderSuggest(container, model.suggest, actions);
    else renderCompare(container, model.comparison, actions);
  },
};
