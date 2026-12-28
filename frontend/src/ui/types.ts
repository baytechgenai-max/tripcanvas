import type { CompareResult } from '../../../backend/src/types';
import type { ExploreResult, Leg, SuggestTripResult, Trip } from '../../../backend/src/types';
import type { PlannedPin } from './mustsee';

/** What a theme renders. The globe and the MCP wiring stay outside every theme. */
export type ViewModel =
  | { kind: 'trip'; trip: Trip }
  | { kind: 'explore'; explore: ExploreResult }
  | { kind: 'suggest'; suggest: SuggestTripResult }
  | { kind: 'comparison'; comparison: CompareResult };

/**
 * The text for one journey between cities, the same in every layout. A layout shows `chip` on the
 * arrival day and `alt` (when present) beside it; a one-line digest may use `short`.
 */
export interface LegText {
  /** "Train from Edinburgh via London · 9.7 h · $210 per person" (no "via" for a direct leg). */
  chip: string;
  /** The first alternative: "or Flight 3.3 h · $180", "or Train via London · 9.7 h · $210". */
  alt?: string;
  /** "Train from Edinburgh via London", for a layout's one-line day digest. */
  short: string;
  /** "via London" when the train changes, so a layout can also show the changes on their own. */
  via?: string;
}

/**
 * Move a stop within its day (`from` and `to` are indexes in `day.stops`), or a day among its
 * city's days (`to` is the day number it should become). Only offered while `can('reorder')`.
 */
export type MoveRequest =
  | { kind: 'stop'; day: number; from: number; to: number }
  | { kind: 'day'; day: number; to: number };

export interface ThemeInfo {
  id: string;
  name: string;
  description: string;
}

/**
 * Everything a theme may ask the app to do. Themes never call the server or touch the globe
 * directly; they go through these actions, which keeps every layout a pure view.
 */
/** What `export_trip` writes: Markdown, a calendar, a CSV spreadsheet, a printable HTML page, and the map files for Google My Maps / Earth (kml), Organic Maps / OsmAnd (gpx) and GIS tools (geojson). */
export type ExportFormat = 'markdown' | 'ics' | 'csv' | 'html' | 'kml' | 'gpx' | 'geojson';

export interface ThemeActions {
  /** Ask the server to plan a trip (used by explore and suggest cards). */
  plan(args: Record<string, unknown>): void;
  /** Ask the server to rank destinations (used by explore filters). */
  explore(args: Record<string, unknown>): void;
  /**
   * Re-plan the current trip with a patch to its echoed request. `done` describes the change in
   * words when the new plan lands (the must-see toggle: `PlannedPin` in ui/mustsee.ts).
   */
  replan(patch: Record<string, unknown>, done?: PlannedPin): void;
  exportTrip(format: ExportFormat): void;
  requestFullscreen(): void;
  setTheme(id: string): void;
  /** Move the globe to a city (an explore or suggest card on hover or keyboard focus: `showOnGlobe()` in ui/dom.ts). */
  focusCity(lat: number, lon: number): void;
  /**
   * Jump to a card by id (the city strip): scrolls to it, opens it if the layout folds it (a
   * `<details>` that is a direct child of the card), and moves keyboard focus to its heading.
   */
  scrollTo(id: string): void;
  /**
   * The text for a journey between cities, including where a train changes. Layouts show this
   * rather than building their own from the leg's fields.
   */
  describeLeg(leg: Leg): LegText;
  /**
   * Re-plan with a stop or a day in a new place (the reorder controls in ui/reorder.ts). The
   * server re-times the trip; the app announces the move and tells the model.
   */
  move(m: MoveRequest): void;
  /**
   * What the host allows, so a theme can hide controls that would only toast. `reorder` is the
   * reorder switch (`reorderEnabled()` in ui/config.ts), off by default: with it off a theme
   * renders exactly what it did before the feature existed.
   */
  can(feature: 'fullscreen' | 'download' | 'reorder'): boolean;
  themes: ThemeInfo[];
  currentTheme: string;
}

/**
 * A UI theme: a full replacement for the contents of the panel next to the globe.
 *
 * Contract, so the app, the tests and the host stay independent of any one layout:
 * - `render` replaces the container's children; it owns no other DOM.
 * - A trip's day cards are `section.day` with `h2.cardtitle`; the first day in each city has
 *   `id="city-<destinationId>"`, and explore cards have `id="x-<cityId>"` (the globe scrolls to them).
 * - Controls keep these accessible names: "Budget tier", "Pace", "Between cities", "UI theme";
 *   explore filters keep "Month", "Region" and "Travel style". Actions are `button.ghost`.
 * - Every stop ends with `stopButtons()` (ui/mustsee.ts): the must-see toggle `button.pin`
 *   (`aria-label="Must-see: <sight>"`, `aria-pressed`) and the remove button `button.x` with an
 *   aria-label starting "Remove ".
 * - With `can('reorder')`, each stop's `li` carries `stopDrag()` and `stopMover()`, and each day's
 *   `section.day` carries `dayDrag()` and `dayMover()` (ui/reorder.ts); with it off, nothing.
 * - An arrival day shows `div.travel` with `span.chip` = `describeLeg(leg).chip` and, when there
 *   is one, `span.chip.alt` = `.alt`, so train changes ("via London") read the same everywhere.
 */
export interface Theme extends ThemeInfo {
  render(container: HTMLElement, model: ViewModel, actions: ThemeActions): void;
}
