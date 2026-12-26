// Traveller phrasebook (round 39): a read-only, closed-world, text-only tool. Given a destination
// (a city name or id, resolved like the other lookup tools), it returns the table's essential
// phrases for that country's main local language(s): local script, a simplified romanised reading
// guide and the English meaning. The table is data/phrases.json, keyed by language and by country;
// it is small and hand-checked, and honest about its gaps: multi-language countries list every
// language the table has for them (with a note on the ones it lacks), and a country the table has
// no entry for is a plain "no phrasebook entry" answer, never a guessed phrase. Pure logic, no I/O:
// the data is passed in (defaults: the dataset's cities and the shipped table).
import { allDestinations, phrasebookData } from '../data.js';
import type {
  Destination,
  PhrasebookCountryData,
  PhrasebookData,
  PhrasebookLanguage,
  PhrasebookPhrase,
  PhrasebookResult,
} from '../types.js';
import { clip, plain } from './echo.js';
import { PlanError } from './planner.js';
import { resolveDestination } from './search.js';

/** The closing note of every covered answer: what the table is and is not. */
export const PHRASEBOOK_NOTE =
  'Phrases come from a short offline traveller table (13 per language). Romanisation is a simplified reading guide: for languages written in Latin letters it repeats the phrase, and a note flags the main exceptions. Check a phrasebook or a local speaker before relying on a phrase for anything important.';

export interface PhrasebookParams {
  /** A city name, id or alias, resolved like plan_trip's destinations; a country name picks its best-covered city. */
  destination?: string;
}

const joinNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** How many languages and countries the table covers, for the no-entry message. */
export function phrasebookCoverage(book: PhrasebookData): { languages: number; coveredCountries: number; totalCountries: number } {
  const entries = Object.values(book.countries);
  return {
    languages: Object.keys(book.languages).length,
    coveredCountries: entries.filter((c) => Array.isArray(c.languages) && c.languages.length > 0).length,
    totalCountries: entries.length,
  };
}

/** The languages of one country from the table, in the country's order; unknown codes are skipped and noted. */
function languagesFor(entry: PhrasebookCountryData, book: PhrasebookData, notes: string[]): PhrasebookLanguage[] {
  const out: PhrasebookLanguage[] = [];
  for (const code of entry.languages) {
    const lang = book.languages[code];
    if (!lang) {
      notes.push(`The table has no "${code}" entry, so it is left out.`);
      continue;
    }
    const phrases: PhrasebookPhrase[] = [];
    for (const def of book.phrases) {
      const p = lang.phrases?.[def.id];
      if (!p || typeof p.local !== 'string' || !p.local || typeof p.romanization !== 'string' || !p.romanization) continue;
      phrases.push({
        id: def.id,
        english: def.english,
        local: p.local,
        romanization: p.romanization,
        ...(typeof p.note === 'string' && p.note ? { note: p.note } : {}),
      });
    }
    if (!phrases.length) {
      notes.push(`The table has no phrases for ${lang.name}, so it is left out.`);
      continue;
    }
    out.push({ code, name: lang.name, nativeName: lang.nativeName, script: lang.script, phrases });
  }
  return out;
}

/**
 * Essential phrases for a destination's main local language(s), from the shipped table. An unknown
 * destination is a PlanError with close matches (like get_destination); a country the table has no
 * entry for is `covered: false` with the languages it lacks, not an error.
 */
export function phrasebook(
  params: PhrasebookParams,
  dests: Destination[] = allDestinations(),
  book: PhrasebookData = phrasebookData(),
): PhrasebookResult {
  const raw = typeof params.destination === 'string' ? plain(params.destination) : '';
  if (!raw) throw new PlanError('Give a destination: a city name or id, for example Kyoto.');
  const r = resolveDestination(raw, dests);
  if (!r.match) {
    const hint = r.suggestions.length ? ` Did you mean: ${r.suggestions.join(', ')}?` : '';
    throw new PlanError(`Not in the TripCanvas dataset yet: ${clip(raw)}.${hint}`);
  }
  const d = r.match;
  const notes: string[] = [];
  if (r.via === 'country') notes.push(`"${clip(raw)}" is a country, so these phrases are for ${d.name}, ${d.country}.`);

  const entry = book.countries[d.country];
  const base = { destination: { id: d.id, name: d.name, country: d.country }, country: d.country };
  const notCovered = Array.isArray(entry?.notCovered) && entry.notCovered.length ? entry.notCovered : undefined;
  const languages = entry && Array.isArray(entry.languages) ? languagesFor(entry, book, notes) : [];
  const countryNote = typeof entry?.note === 'string' && entry.note ? entry.note : undefined;

  if (!languages.length) {
    return {
      ...base,
      covered: false,
      languages: [],
      ...(notCovered ? { notCovered } : {}),
      ...(countryNote ? { countryNote } : {}),
      ...(notes.length ? { notes } : {}),
    };
  }
  // A language named in notCovered that is also listed as a language of the country is not a gap.
  const stillMissing = notCovered ? notCovered.filter((name) => !languages.some((l) => l.name.toLowerCase() === name.toLowerCase())) : undefined;
  return {
    ...base,
    covered: true,
    languages,
    ...(stillMissing?.length ? { notCovered: stillMissing } : {}),
    ...(countryNote ? { countryNote } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

/** Plain-text answer: the phrases per language (local script, reading guide, English meaning), then notes. */
export function phrasebookSummary(r: PhrasebookResult, book: PhrasebookData = phrasebookData()): string {
  const place = `${r.destination.name}, ${r.country}`;
  const notes = r.notes ?? [];
  if (!r.covered || !r.languages.length) {
    const cov = phrasebookCoverage(book);
    const lacks = r.notCovered?.length ? `: the table has no ${joinNames(r.notCovered)} entry` : '';
    return [
      `No phrasebook entry for ${place} yet${lacks}.`,
      ...(r.countryNote ? [`Note: ${r.countryNote}`] : []),
      ...notes.map((n) => `Note: ${n}`),
      `The table covers ${cov.languages} languages in ${cov.coveredCountries} of the ${cov.totalCountries} countries in the dataset; it does not guess phrases for languages it lacks.`,
    ].join('\n');
  }

  const names = r.languages.map((l) => l.name);
  const count = r.languages[0].phrases.length;
  const head =
    r.languages.length === 1
      ? `Essential phrases for ${place}: ${r.languages[0].name} (${r.languages[0].nativeName}), ${count} phrases.`
      : `Essential phrases for ${place}: ${joinNames(names)}, ${count} phrases each.`;
  const lines: string[] = [head];
  r.languages.forEach((lang, i) => {
    if (r.languages.length > 1) {
      if (i > 0) lines.push('');
      lines.push(`${lang.name} (${lang.nativeName})`);
    }
    for (const p of lang.phrases) {
      lines.push(`- ${p.english} — ${p.local} (${p.romanization})`);
      if (p.note) lines.push(`  ${p.note}`);
    }
  });
  if (r.notCovered?.length) {
    lines.push('', `Note: the table has no ${joinNames(r.notCovered)} entry, so ${r.notCovered.length === 1 ? 'it is' : 'they are'} not shown.`);
  }
  lines.push('', ...(r.countryNote ? [`Note: ${r.countryNote}`] : []), ...notes.map((n) => `Note: ${n}`), PHRASEBOOK_NOTE);
  return lines.join('\n');
}
