// Traveller phrasebook (round 39): `phrasebook` returns 13 essential phrases (local script,
// romanised reading guide, English meaning) for a destination's main local language(s), from the
// shipped table data/phrases.json. The table covers every country in the dataset: multi-language
// countries list every language it has (with a note on the ones it lacks), and a country with no
// table entry answers "No phrasebook entry" with the languages it lacks instead of guessing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { allDestinations, phrasebookData, phrasebookPath, resetPhrasebookCache } from '../src/data.js';
import { PlanError } from '../src/engine/planner.js';
import {
  PHRASEBOOK_NOTE,
  phrasebook,
  phrasebookCoverage,
  phrasebookSummary,
} from '../src/engine/phrasebook.js';
import { createServer } from '../src/server.js';
import type { Destination, PhrasebookData, PhrasebookResult } from '../src/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dests = allDestinations();
const book = phrasebookData();

/** The phrase ids every language must carry, in the order the table lists them. */
const PHRASE_IDS = ['hello', 'please', 'thank_you', 'yes', 'no', 'excuse_me', 'sorry', 'goodbye', 'how_much', 'where_is', 'help', 'water', 'food'];

async function connect() {
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'phrasebook-test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, close: () => client.close() };
}

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: PhrasebookResult & { dataQuality?: { estimates: boolean } };
};

const plainText = (r: ToolResult): string => r.content[0].text ?? '';

/** A tiny book for synthetic tests: two phrases only unless overridden. */
function tinyBook(overrides: Partial<PhrasebookData> = {}): PhrasebookData {
  return {
    version: 1,
    phrases: [
      { id: 'hello', english: 'Hello' },
      { id: 'water', english: 'Water' },
    ],
    languages: {
      aa: {
        name: 'Aan',
        nativeName: 'Aan',
        script: 'Latin',
        phrases: { hello: { local: 'aaloo', romanization: 'aaloo' }, water: { local: 'aawa', romanization: 'aawa', note: 'Say it slowly.' } },
      },
      bb: {
        name: 'Bee',
        nativeName: 'Beebee',
        script: 'Bee script',
        phrases: { hello: { local: 'bilo', romanization: 'bi-lo' }, water: { local: 'bibu', romanization: 'bi-bu' } },
      },
    },
    countries: {
      Aaland: { languages: ['aa'] },
      BeeLand: { languages: ['bb', 'aa'], note: 'Two languages are spoken.' },
      GapLand: { languages: [], notCovered: ['Gapish'], note: 'Only Gapish is spoken here.' },
    },
    ...overrides,
  };
}

const tinyDest = (id: string, name: string, country: string, countryCode: string): Destination => ({
  id,
  name,
  country,
  countryCode,
  aliases: [],
  lat: 0,
  lon: 0,
  region: 'europe',
  timezone: 'Europe/Oslo',
  currency: 'EUR',
  languages: [],
  tagline: '',
  tags: [],
  bestMonths: [1],
  climate: { avgHighC: [], rainyDays: [] },
  dailyCostUSD: {} as Destination['dailyCostUSD'],
  minDays: 1,
  idealDays: 1,
  pois: [],
  tips: [],
});

const tinyDests: Destination[] = [
  tinyDest('alpha', 'Alpha', 'Aaland', 'AL'),
  tinyDest('beta', 'Beta', 'BeeLand', 'BL'),
  tinyDest('gamma', 'Gamma', 'GapLand', 'GL'),
  tinyDest('delta', 'Delta', 'NowhereLand', 'NL'),
];

test('phrasebook is registered read-only, closed-world and text only, with a required destination', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'phrasebook');
    assert.ok(tool, 'phrasebook is registered');
    assert.equal(tool.annotations?.readOnlyHint, true);
    assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool._meta?.ui, undefined, 'phrasebook has no view');
    const props = tool.inputSchema.properties as Record<string, { type?: string; minLength?: number; maxLength?: number; description?: string }>;
    assert.deepEqual(Object.keys(props), ['destination']);
    assert.deepEqual([...(tool.inputSchema.required ?? [])], ['destination']);
    assert.equal(props.destination.type, 'string');
    assert.equal(props.destination.maxLength, 200);
    assert.match(props.destination.description ?? '', /Kyoto/);
    assert.match(tool.description ?? '', /13 phrases/);
    assert.match(tool.description ?? '', /No phrasebook entry/);
    assert.match(tool.description ?? '', /not a guess/i);
  } finally {
    await close();
  }
});

test('data/phrases.json has the expected structure and covers every country in the dataset', () => {
  const file = JSON.parse(readFileSync(join(root, 'data', 'phrases.json'), 'utf8')) as PhrasebookData;
  assert.equal(file.version, 1);
  assert.ok(file.note && file.note.length > 20, 'the table carries a note on what it is');
  assert.deepEqual(file.phrases.map((p) => p.id), PHRASE_IDS, 'the 13 phrase ids, in order');
  for (const p of file.phrases) assert.ok(p.english.trim().length > 0, `${p.id} has an English meaning`);

  const langs = Object.entries(file.languages);
  assert.ok(langs.length >= 50, `only ${langs.length} languages`);
  for (const [code, lang] of langs) {
    assert.ok(lang.name.trim() && lang.nativeName.trim() && lang.script.trim(), `${code}: name, native name and script`);
    assert.deepEqual(Object.keys(lang.phrases), PHRASE_IDS, `${code}: every phrase, in order`);
    for (const id of PHRASE_IDS) {
      const p = lang.phrases[id];
      assert.ok(p.local.trim().length > 0 && p.local === p.local.trim(), `${code}.${id}: local script`);
      assert.ok(p.romanization.trim().length > 0 && p.romanization === p.romanization.trim(), `${code}.${id}: romanisation`);
      assert.ok(!/[\r\n\t]/.test(p.local) && !/[\r\n\t]/.test(p.romanization), `${code}.${id}: one line`);
      assert.ok(!/[\u0000-\u001f]/.test(p.local + p.romanization), `${code}.${id}: no control characters`);
      if (p.note !== undefined) assert.ok(p.note.trim().length > 0 && p.note === p.note.trim(), `${code}.${id}: note is not blank`);
    }
  }

  // Every dataset country has an entry, and the table has no stray countries.
  const datasetCountries = [...new Set(dests.map((d) => d.country))].sort();
  assert.deepEqual(Object.keys(file.countries).sort(), datasetCountries, 'the country list is the dataset country list');
  const used = new Set<string>();
  let gaps = 0;
  for (const [country, entry] of Object.entries(file.countries)) {
    assert.ok(Array.isArray(entry.languages), `${country}: languages array`);
    assert.equal(new Set(entry.languages).size, entry.languages.length, `${country}: no repeated language`);
    for (const code of entry.languages) {
      assert.ok(file.languages[code], `${country}: unknown language ${code}`);
      used.add(code);
    }
    if (!entry.languages.length) {
      gaps++;
      assert.ok(entry.note && entry.note.trim(), `${country}: a gap says why`);
      assert.ok(entry.notCovered?.length, `${country}: a gap names the languages it lacks`);
    }
    if (entry.notCovered !== undefined) {
      assert.ok(entry.notCovered.length > 0 && entry.notCovered.every((n) => n.trim().length > 0), `${country}: notCovered names`);
    }
    if (entry.note !== undefined) assert.ok(entry.note.trim().length > 0, `${country}: note is not blank`);
  }
  assert.deepEqual([...used].sort(), Object.keys(file.languages).sort(), 'every language in the table is used by a country');
  assert.ok(gaps >= 1, 'the table is honest about at least one country with no entry');
  assert.ok(gaps <= 10, `too many gaps (${gaps}): the table should cover the dataset`);
  assert.deepEqual(phrasebookCoverage(file), {
    languages: Object.keys(file.languages).length,
    coveredCountries: Object.keys(file.countries).length - gaps,
    totalCountries: datasetCountries.length,
  });
  assert.equal(phrasebookPath(), join(root, 'data', 'phrases.json'));
});

test('a single-language destination returns 13 phrases with local script, romanisation and English meaning', async () => {
  const { client, close } = await connect();
  try {
    const r = (await client.callTool({ name: 'phrasebook', arguments: { destination: 'Kyoto' } })) as ToolResult;
    assert.ok(!r.isError, plainText(r));
    const s = r.structuredContent!;
    assert.deepEqual(Object.keys(s).sort(), ['country', 'covered', 'dataQuality', 'destination', 'languages']);
    assert.deepEqual(s.destination, { id: 'kyoto', name: 'Kyoto', country: 'Japan' });
    assert.equal(s.country, 'Japan');
    assert.equal(s.covered, true);
    assert.equal(s.languages.length, 1);
    const ja = s.languages[0];
    assert.equal(ja.code, 'ja');
    assert.equal(ja.name, 'Japanese');
    assert.equal(ja.nativeName, '日本語');
    assert.equal(ja.phrases.length, 13);
    assert.deepEqual(ja.phrases.map((p) => p.id), PHRASE_IDS);
    assert.deepEqual(ja.phrases[0], { id: 'hello', english: 'Hello', local: 'こんにちは', romanization: 'konnichiwa' });
    for (const p of ja.phrases) {
      assert.ok(p.english && p.local && p.romanization, `${p.id} has all three fields`);
      assert.ok(p.local !== p.english, `${p.id} is in the local script, not English`);
    }
    assert.deepEqual(ja.phrases.find((p) => p.id === 'where_is'), {
      id: 'where_is',
      english: 'Where is the toilet?',
      local: 'トイレはどこですか？',
      romanization: 'toire wa doko desu ka?',
    });
    assert.match(ja.phrases.find((p) => p.id === 'sorry')!.note ?? '', /Sumimasen covers both/);

    const text = plainText(r);
    const lines = text.split('\n');
    assert.equal(lines[0], 'Essential phrases for Kyoto, Japan: Japanese (日本語), 13 phrases.');
    assert.ok(lines.includes('- Hello — こんにちは (konnichiwa)'));
    assert.ok(lines.includes('- Where is the toilet? — トイレはどこですか？ (toire wa doko desu ka?)'));
    assert.ok(lines.includes('  Sumimasen covers both "sorry" and "excuse me"; ごめんなさい (gomen nasai) is a more direct apology.'));
    assert.ok(lines.includes('- Water — 水 (mizu)'));
    assert.ok(lines.includes('- Food — 食べ物 (tabemono)'));
    assert.equal(lines.filter((l) => l.startsWith('- ')).length, 13);
    assert.equal(lines.at(-1), PHRASEBOOK_NOTE);
    assert.equal(text, phrasebookSummary(phrasebook({ destination: 'Kyoto' })));
    for (const p of ja.phrases) assert.ok(text.includes(p.local) && text.includes(p.romanization) && text.includes(p.english));
  } finally {
    await close();
  }
});

test('a city id, an alias, a country name and a small typo all resolve, and the country read is noted', async () => {
  const byId = phrasebook({ destination: 'kyoto' });
  assert.equal(byId.destination.id, 'kyoto');
  assert.equal(byId.covered, true);
  const byTypo = phrasebook({ destination: 'Koyto' });
  assert.equal(byTypo.destination.id, 'kyoto');
  const country = phrasebook({ destination: 'Japan' });
  assert.equal(country.destination.id, 'tokyo');
  assert.equal(country.country, 'Japan');
  assert.ok(country.notes?.some((n) => /"Japan" is a country, so these phrases are for Tokyo, Japan\./.test(n)), JSON.stringify(country.notes));
  assert.match(phrasebookSummary(country), /Note: "Japan" is a country, so these phrases are for Tokyo, Japan\./);
  // A country read as its best-covered city gives the country's phrases.
  const lebanon = phrasebook({ destination: 'Lebanon' });
  assert.deepEqual(lebanon.languages.map((l) => l.code), ['ar', 'fr']);
});

test('multi-language countries list every language the table has, with the country note and the ones it lacks', async () => {
  const zurich = phrasebook({ destination: 'Zurich' });
  assert.equal(zurich.covered, true);
  assert.deepEqual(zurich.languages.map((l) => l.code), ['de', 'fr', 'it']);
  assert.deepEqual(zurich.notCovered, ['Romansh']);
  assert.match(zurich.countryNote ?? '', /four national languages.*Romansh/);
  const text = phrasebookSummary(zurich);
  assert.equal(
    text.split('\n')[0],
    'Essential phrases for Zurich, Switzerland: German, French and Italian, 13 phrases each.',
  );
  assert.ok(text.includes('\nGerman (Deutsch)\n- Hello — Hallo (ha-LO)\n'));
  assert.ok(text.includes('\nFrench (Français)\n- Hello — Bonjour (bon-ZHOOR)\n'));
  assert.ok(text.includes('\nItalian (Italiano)\n- Hello — Buongiorno (bwon-JOR-no)'));
  assert.match(text, /Note: the table has no Romansh entry, so it is not shown\./);
  assert.match(text, /Note: Switzerland has four national languages/);
  assert.equal(text.split('\n').filter((l) => l.startsWith('- ')).length, 39);
  for (const lang of zurich.languages) {
    assert.equal(lang.phrases.length, 13);
    for (const p of lang.phrases) assert.ok(text.includes(`${p.english} — ${p.local} (${p.romanization})`), `${lang.code}.${p.id} in the text`);
  }

  const expected: Record<string, string[]> = {
    Brussels: ['fr', 'nl'],
    Paphos: ['el', 'tr'],
    Toronto: ['en', 'fr'],
    Jaipur: ['hi', 'en'],
    Mumbai: ['hi', 'en'],
    Singapore: ['en', 'zh', 'ms'],
    'Hong Kong': ['yue', 'en'],
    Windhoek: ['en', 'af', 'de'],
    Casablanca: ['ar', 'fr'],
    'Mexico City': ['es'],
  };
  for (const [city, codes] of Object.entries(expected)) {
    const r = phrasebook({ destination: city });
    assert.equal(r.covered, true, city);
    assert.deepEqual(r.languages.map((l) => l.code), codes, city);
  }
  // Belgium's note names its three official languages; Hong Kong's note says Cantonese first.
  assert.match(phrasebook({ destination: 'Brussels' }).countryNote ?? '', /three official languages/);
  assert.match(phrasebook({ destination: 'Hong Kong' }).countryNote ?? '', /Cantonese is the main spoken language/);
});

test('a country the table has no entry for says so with its languages, and is not an error', async () => {
  const { client, close } = await connect();
  try {
    const r = (await client.callTool({ name: 'phrasebook', arguments: { destination: 'Thimphu' } })) as ToolResult;
    assert.ok(!r.isError, 'no entry is a plain answer, not an error');
    const s = r.structuredContent!;
    assert.deepEqual(Object.keys(s).sort(), ['country', 'countryNote', 'covered', 'dataQuality', 'destination', 'languages', 'notCovered']);
    assert.deepEqual(s.destination, { id: 'thimphu', name: 'Thimphu', country: 'Bhutan' });
    assert.equal(s.covered, false);
    assert.deepEqual(s.languages, []);
    assert.deepEqual(s.notCovered, ['Dzongkha']);
    assert.match(s.countryNote ?? '', /Dzongkha is the national language/);
    const text = plainText(r);
    assert.equal(text.split('\n')[0], 'No phrasebook entry for Thimphu, Bhutan yet: the table has no Dzongkha entry.');
    assert.match(text, /Note: Dzongkha is the national language/);
    assert.match(text, /The table covers \d+ languages in \d+ of the \d+ countries in the dataset; it does not guess phrases/);
    assert.ok(!text.includes('- Hello'), 'no guessed phrase is shown');
    assert.equal(text, phrasebookSummary(phrasebook({ destination: 'Thimphu' })));

    const ethiopia = phrasebook({ destination: 'Addis Ababa' });
    assert.equal(ethiopia.covered, false);
    assert.deepEqual(ethiopia.notCovered, ['Amharic', 'Oromo', 'Somali', 'Tigrinya']);
    assert.equal(
      phrasebookSummary(ethiopia).split('\n')[0],
      'No phrasebook entry for Addis Ababa, Ethiopia yet: the table has no Amharic, Oromo, Somali and Tigrinya entry.',
    );
  } finally {
    await close();
  }
});

test('partial coverage is honest: English is shown where it is official, and the local languages it lacks are named', () => {
  const sriLanka = phrasebook({ destination: 'Kandy' });
  assert.equal(sriLanka.covered, true);
  assert.deepEqual(sriLanka.languages.map((l) => l.code), ['en']);
  assert.deepEqual(sriLanka.notCovered, ['Sinhala', 'Tamil']);
  const slText = phrasebookSummary(sriLanka);
  assert.match(slText, /Note: Sinhala and Tamil are the main languages/);
  // A country name picks its best-covered city and says so (Sri Lanka -> Kandy).
  const country = phrasebook({ destination: 'Sri Lanka' });
  assert.equal(country.destination.id, 'kandy');
  assert.deepEqual(country.languages.map((l) => l.code), ['en']);
  assert.match(phrasebookSummary(country), /Note: "Sri Lanka" is a country, so these phrases are for Kandy, Sri Lanka\./);
  assert.ok(slText.includes('- Hello — Hello (Hello)'));
  assert.match(slText, /Note: the table has no Sinhala and Tamil entry, so they are not shown\./);

  const malta = phrasebook({ destination: 'Valletta' });
  assert.deepEqual(malta.languages.map((l) => l.code), ['en']);
  assert.deepEqual(malta.notCovered, ['Maltese']);
  const maltaText = phrasebookSummary(malta);
  assert.match(maltaText, /Note: the table has no Maltese entry, so it is not shown\./);

  const rwanda = phrasebook({ destination: 'Kigali' });
  assert.deepEqual(rwanda.languages.map((l) => l.code), ['en', 'fr']);
  assert.deepEqual(rwanda.notCovered, ['Kinyarwanda']);
  assert.equal(rwanda.languages[1].phrases[0].local, 'Bonjour');
});

test('every destination in the dataset answers without error and agrees with the table', () => {
  const seen = new Set<string>();
  for (const d of dests) {
    const r = phrasebook({ destination: d.id });
    seen.add(r.country);
    assert.equal(r.destination.id, d.id, d.id);
    assert.equal(r.country, d.country, d.id);
    const entry = book.countries[d.country];
    assert.ok(entry, `${d.id}: ${d.country} is in the table`);
    if (!entry.languages.length) {
      assert.equal(r.covered, false, d.id);
      assert.deepEqual(r.languages, [], d.id);
      assert.deepEqual(r.notCovered, entry.notCovered, d.id);
      continue;
    }
    assert.equal(r.covered, true, d.id);
    assert.deepEqual(r.languages.map((l) => l.code), entry.languages, d.id);
    for (const lang of r.languages) {
      assert.equal(lang.phrases.length, 13, `${d.id}/${lang.code}`);
      assert.deepEqual(lang.phrases.map((p) => p.id), PHRASE_IDS, `${d.id}/${lang.code}`);
      for (const p of lang.phrases) assert.ok(p.english && p.local && p.romanization, `${d.id}/${lang.code}.${p.id}`);
    }
    const text = phrasebookSummary(r);
    assert.ok(text.startsWith(`Essential phrases for ${d.name}, ${d.country}: `), d.id);
    assert.ok(text.endsWith(PHRASEBOOK_NOTE), d.id);
  }
  assert.equal(seen.size, new Set(dests.map((d) => d.country)).size, 'every dataset country was reached');
  // Repeated calls are byte-identical.
  assert.equal(phrasebookSummary(phrasebook({ destination: 'zurich' })), phrasebookSummary(phrasebook({ destination: 'Zurich' })));
});

test('an unknown destination is an error with close matches, and a blank one is refused', async () => {
  assert.throws(() => phrasebook({ destination: 'Atlantis' }), (e: unknown) => {
    assert.ok(e instanceof PlanError);
    assert.match(e.message, /^Not in the TripCanvas dataset yet: Atlantis\. Did you mean: /);
    return true;
  });
  assert.throws(() => phrasebook({ destination: '' }), /Give a destination: a city name or id, for example Kyoto\./);
  assert.throws(() => phrasebook({ destination: '   ' }), /Give a destination/);
  assert.throws(() => phrasebook({}), /Give a destination/);

  const { client, close } = await connect();
  try {
    const bad = (await client.callTool({ name: 'phrasebook', arguments: { destination: 'Atlantis' } })) as ToolResult;
    assert.equal(bad.isError, true);
    assert.match(plainText(bad), /^Not in the TripCanvas dataset yet: Atlantis\./);
    const blank = (await client.callTool({ name: 'phrasebook', arguments: { destination: '   ' } })) as ToolResult;
    assert.equal(blank.isError, true);
    assert.match(plainText(blank), /Give a destination/);
    // Schema refusals: missing, empty beyond min(1) handled by the engine, non-string.
    const missing = (await client.callTool({ name: 'phrasebook', arguments: {} })) as ToolResult;
    assert.equal(missing.isError, true);
    const wrong = (await client.callTool({ name: 'phrasebook', arguments: { destination: 42 } })) as ToolResult;
    assert.equal(wrong.isError, true);
    const huge = (await client.callTool({ name: 'phrasebook', arguments: { destination: 'x'.repeat(201) } })) as ToolResult;
    assert.equal(huge.isError, true);
    // A hostile string is quoted safely.
    const hostile = (await client.callTool({ name: 'phrasebook', arguments: { destination: 'Zz\u202e\u0000'.repeat(5) } })) as ToolResult;
    assert.equal(hostile.isError, true);
    assert.ok(!plainText(hostile).includes('\u202e'));
  } finally {
    await close();
  }
});

test('phrasebook cites no view, never guesses and leaves the other tools alone', async () => {
  const { client, close } = await connect();
  try {
    const tools = (await client.listTools()).tools;
    assert.equal(tools.filter((t) => t.name === 'phrasebook').length, 1);
    assert.equal(tools.length, 22);
    for (const name of ['plan_trip', 'explore_destinations', 'suggest_trip', 'compare_trips', 'export_trip', 'collection']) {
      assert.ok(tools.find((t) => t.name === name), `${name} is still registered`);
    }
  } finally {
    await close();
  }
});

test('the engine reads a synthetic table: missing codes are skipped and noted, unknown countries are gaps', () => {
  const b = tinyBook();
  const alpha = phrasebook({ destination: 'Alpha' }, tinyDests, b);
  assert.equal(alpha.covered, true);
  assert.deepEqual(alpha.languages.map((l) => l.code), ['aa']);
  assert.deepEqual(alpha.languages[0].phrases, [
    { id: 'hello', english: 'Hello', local: 'aaloo', romanization: 'aaloo' },
    { id: 'water', english: 'Water', local: 'aawa', romanization: 'aawa', note: 'Say it slowly.' },
  ]);
  const alphaText = phrasebookSummary(alpha, b);
  assert.equal(
    alphaText.split('\n').slice(0, 4).join('\n'),
    ['Essential phrases for Alpha, Aaland: Aan (Aan), 2 phrases.', '- Hello — aaloo (aaloo)', '- Water — aawa (aawa)', '  Say it slowly.'].join('\n'),
  );

  const beta = phrasebook({ destination: 'Beta' }, tinyDests, b);
  assert.equal(beta.covered, true);
  assert.deepEqual(beta.languages.map((l) => l.code), ['bb', 'aa']);
  assert.equal(beta.countryNote, 'Two languages are spoken.');
  const betaText = phrasebookSummary(beta, b);
  assert.ok(betaText.includes('Essential phrases for Beta, BeeLand: Bee and Aan, 2 phrases each.'));
  assert.ok(betaText.includes('Bee (Beebee)\n- Hello — bilo (bi-lo)'));
  assert.ok(betaText.includes('Aan (Aan)\n- Hello — aaloo (aaloo)'));
  assert.match(betaText, /Note: Two languages are spoken\./);

  const gamma = phrasebook({ destination: 'Gamma' }, tinyDests, b);
  assert.equal(gamma.covered, false);
  assert.deepEqual(gamma.notCovered, ['Gapish']);
  assert.equal(phrasebookSummary(gamma, b).split('\n')[0], 'No phrasebook entry for Gamma, GapLand yet: the table has no Gapish entry.');
  assert.match(phrasebookSummary(gamma, b), /The table covers 2 languages in 2 of the 3 countries in the dataset/);

  // A country missing from the table altogether is a gap with no notCovered, not a crash.
  const delta = phrasebook({ destination: 'Delta' }, tinyDests, b);
  assert.equal(delta.covered, false);
  assert.equal(delta.notCovered, undefined);
  assert.deepEqual(delta.languages, []);
  assert.equal(phrasebookSummary(delta, b).split('\n')[0], 'No phrasebook entry for Delta, NowhereLand yet.');
  assert.equal(phrasebookSummary(delta, b).split('\n')[1], 'The table covers 2 languages in 2 of the 3 countries in the dataset; it does not guess phrases for languages it lacks.');

  // A country naming a language code the table lacks: skipped, noted, and still covered by the rest.
  const partial = tinyBook({ countries: { BeeLand: { languages: ['bb', 'zz', 'aa'], notCovered: ['Bee'] } } });
  const r = phrasebook({ destination: 'Beta' }, tinyDests, partial);
  assert.deepEqual(r.languages.map((l) => l.code), ['bb', 'aa']);
  assert.ok(r.notes?.some((n) => /no "zz" entry/.test(n)));
  assert.equal(r.notCovered, undefined, 'a notCovered language that is shown is not a gap');

  // A language with no readable phrases is left out; with none left the country is a gap.
  const broken = tinyBook({ languages: { aa: { name: 'Aan', nativeName: 'Aan', script: 'Latin', phrases: {} } } });
  const onlyBroken = phrasebook({ destination: 'Alpha' }, tinyDests, broken);
  assert.equal(onlyBroken.covered, false);
  assert.ok(onlyBroken.notes?.some((n) => /no phrases for Aan/.test(n)));
});

test('the phrase table is loaded from data/phrases.json and the cache resets cleanly', () => {
  resetPhrasebookCache();
  const again = phrasebookData();
  const onDisk = JSON.parse(readFileSync(join(root, 'data', 'phrases.json'), 'utf8')) as PhrasebookData;
  assert.deepEqual(again, onDisk);
  assert.equal(phrasebookCoverage(again).totalCountries, new Set(dests.map((d) => d.country)).size);
});
