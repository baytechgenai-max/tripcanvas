// Guards the dataset counts quoted in the docs, the data note and the snapshots against the data
// itself (destinations + verification logs) and the rail graph, so a count edited in one place and
// not another fails here. (A round-22 QA pass found STATUS still saying 117 of 117 rail links and
// docs/EXAMPLES.md still saying 59.)
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

/** Counts the way scripts/verification-status.mjs does: per id, the best entry (checked beats unconfirmed, then latest date). */
function dataCounts() {
  const dataDir = join(root, 'data', 'destinations');
  const logDir = join(root, 'data', 'verification');
  let cities = 0;
  let sights = 0;
  let verified = 0;
  let corrected = 0;
  let unconfirmed = 0;
  const countries = new Set();
  for (const file of readdirSync(dataDir).filter((f) => f.endsWith('.json'))) {
    const dests = JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
    cities += dests.length;
    for (const d of dests) {
      countries.add(d.countryCode);
      sights += d.pois.length;
    }
    const ids = new Set(dests.flatMap((d) => d.pois.map((p) => p.id)));
    const logPath = join(logDir, file);
    if (!existsSync(logPath)) continue;
    const rank = (e) => (e.status === 'unconfirmed' ? 0 : 1);
    const best = new Map();
    for (const e of JSON.parse(readFileSync(logPath, 'utf8'))) {
      if (!ids.has(e.id)) continue;
      const prev = best.get(e.id);
      if (!prev || rank(e) > rank(prev) || (rank(e) === rank(prev) && String(e.checked) > String(prev.checked))) best.set(e.id, e);
    }
    for (const e of best.values()) {
      if (e.status === 'unconfirmed') unconfirmed++;
      else {
        verified++;
        if (e.status === 'corrected') corrected++;
      }
    }
  }
  return { cities, sights, verified, corrected, unconfirmed, countries: countries.size };
}

/** Total and sourced links, read from the rail graph the way provenance.ts computes them. */
function railCounts() {
  const src = read('backend/src/engine/rail.ts');
  const links = src.match(/export const RAIL_LINKS[^=]*=\s*\[(.*?)\n\];/s);
  assert.ok(links, 'RAIL_LINKS is found in rail.ts');
  const unverified = src.match(/export const UNVERIFIED_RAIL_LINKS[^=]*=\s*\[(.*?)\n\];/s);
  assert.ok(unverified, 'UNVERIFIED_RAIL_LINKS is found in rail.ts');
  const total = [...links[1].matchAll(/\['[a-z-]+',\s*'[a-z-]+',\s*[\d.]+\]/g)].length;
  const open = [...unverified[1].matchAll(/\['[a-z-]+',\s*'[a-z-]+'\]/g)].length;
  return { total, verified: total - open };
}

const { cities, sights, verified, corrected, unconfirmed, countries } = dataCounts();
const rail = railCounts();
const verifiedPct = Math.round((100 * verified) / sights);

test('the dataset and rail graph give the counts the docs quote', () => {
  assert.ok(cities > 0 && sights > 0 && verified > 0 && countries > 0);
  assert.ok(rail.total > 0 && rail.verified <= rail.total);
  // Every sight has a verification record: a sight with no log entry would count as neither
  // verified nor unconfirmed, and the docs' "the rest are estimates" would quietly be wrong.
  assert.equal(verified + unconfirmed, sights, 'every sight has a verification record');
  assert.ok(corrected > 0 && corrected < verified, `corrected ${corrected} of verified ${verified}`);
});

test('README quotes the current dataset and rail counts', () => {
  const md = read('README.md');
  assert.match(md, new RegExp(`${cities} cities and ${sights} sights, of which ${verified} are checked`));
  assert.match(md, new RegExp(`${cities} cities and ${sights} points of interest ship`));
  assert.match(md, new RegExp(`\\*\\*${verified} of ${sights}\\s+sights \\(${verifiedPct}%\\)\\*\\*`));
  assert.match(md, new RegExp(`All ${rail.total} of its links take the fastest`));
});

/** Phrasebook coverage from data/phrases.json, counted the way phrasebookCoverage() does. */
function phraseCounts() {
  const book = JSON.parse(read('data/phrases.json'));
  const entries = Object.entries(book.countries);
  const covered = entries.filter(([, c]) => Array.isArray(c.languages) && c.languages.length > 0);
  return {
    languages: Object.keys(book.languages).length,
    total: entries.length,
    covered: covered.length,
    gaps: entries.length - covered.length,
    partial: covered.filter(([, c]) => Array.isArray(c.notCovered) && c.notCovered.length > 0).length,
  };
}

test('README, backend/README, CHANGELOG, STATUS and docs/EXAMPLES quote the current phrasebook coverage', () => {
  // Round 40: the phrasebook docs still said 58 languages in 138 of 140 countries after four
  // more countries joined the dataset (144 countries, 142 covered). docs/EXAMPLES failed
  // check-examples; nothing guarded the phrasebook counts.
  const p = phraseCounts();
  assert.ok(p.languages >= 50 && p.gaps > 0 && p.gaps < p.total, JSON.stringify(p));
  const span = `${p.covered} of the ${p.total}`;
  const readme = read('README.md');
  assert.match(readme, new RegExp(`covering ${span} countries in the dataset`), 'README feature bullet');
  assert.match(readme, new RegExp(`${p.languages} languages, ${p.total} countries`), 'README tools table');
  assert.match(readme, new RegExp(`${p.languages} languages, ${p.total} countries, ${p.covered}\\s+with an entry`), 'README phrasebook section');
  assert.match(readme, new RegExp(`in ${span} countries of the dataset`), 'README phrasebook limits');
  assert.match(read('backend/README.md'), new RegExp(`${p.languages} languages, ${p.total} countries`), 'backend/README tools table');
  assert.match(read('CHANGELOG.md'), new RegExp(`${p.languages} languages, ${p.total} countries: ${p.covered} with an entry`), 'CHANGELOG');
  assert.match(read('docs/EXAMPLES.md'), new RegExp(`The table covers ${p.languages} languages in ${span} countries in the dataset`), 'docs/EXAMPLES phrasebook block');
  const status = read('STATUS.md');
  assert.match(status, new RegExp(`mapped to all ${p.total} dataset countries: ${p.covered} covered`), 'STATUS phrasebook note');
  assert.match(status, new RegExp(`${p.partial + p.gaps} countries carry \`notCovered\`: the ${p.gaps} gaps and ${p.partial} countries where`), 'STATUS notCovered count');
});

test('backend/README, docs/ARCHITECTURE, docs/EXAMPLES and data/SCHEMA quote the current counts', () => {
  assert.match(read('backend/README.md'), new RegExp(`${verified} of ${sights} sights\\s+and ${rail.verified} of ${rail.total} train connections`));
  assert.match(read('docs/ARCHITECTURE.md'), new RegExp(`across all ${cities} cities`));
  const examples = read('docs/EXAMPLES.md');
  assert.match(examples, new RegExp(`${verified} of ${sights} sights and ${rail.verified} of ${rail.total} train connections`));
  assert.match(examples, new RegExp(`published source states \\(all ${rail.total};`));
  assert.match(examples, new RegExp(`none of the ${rail.total} links is in that state`));
  const schema = read('data/SCHEMA.md');
  assert.match(schema, new RegExp(`${rail.total} links in all\\.`));
  assert.match(schema, new RegExp(`\`railLinksVerified\` and \`railLinksTotal\` \\(${rail.verified} of ${rail.total}\\)`));
});

test('the STATUS Data row quotes the current counts', () => {
  const status = read('STATUS.md');
  assert.match(status, new RegExp(`${cities} cities and ${sights} sights shipped as JSON`));
  const row = status.match(/\| Data \| amber \| (\d+) cities \/ (\d+) sights validate; verified (\d+)\/(\d+)/);
  assert.ok(row, 'the Data row has the counts');
  assert.deepEqual(row.slice(1).map(Number), [cities, sights, verified, sights]);
  assert.match(status, new RegExp(`rail times: ${rail.verified} of ${rail.total} links sourced`));
  assert.match(status, new RegExp(`${unconfirmed} sights still ship labelled as estimates`));
  // The Data row's own corrected and unconfirmed figures are the data's, not a stale round's.
  assert.match(status, new RegExp(`, ${corrected} corrected;`), 'the Data row quotes the corrected count');
  assert.match(status, new RegExp(`, ${unconfirmed} still unconfirmed with the reason in each record`), 'the Data row quotes the unconfirmed count');
});

test('the STATUS feature notes, Known gaps and CHANGELOG quote the current counts', () => {
  const status = read('STATUS.md');
  // The MCP surface note is the line every tool result ends with; it had been left at 1118 of 1139
  // sights and 59 of 59 train connections long after the dataset and the graph grew.
  assert.match(
    status,
    new RegExp(`\\("${verified} of ${sights} sights and ${rail.verified} of ${rail.total} train connections are checked against a published source`),
    'STATUS MCP surface quotes the current data note',
  );
  // Known gaps 3: the graph total, and the links still on guide/encyclopedia times (all but the four
  // former gaps, which were checked against the operators' sites; Madrid-Lisbon has no operator figure).
  assert.match(status, new RegExp(`Rail durations: ${rail.total} of ${rail.total} sourced`), 'Known gaps quotes the current rail total');
  assert.match(status, new RegExp(`grown to ${rail.total} links`), 'Known gaps quotes the grown graph');
  assert.match(status, new RegExp(`other ${rail.total - 4} links`), 'Known gaps counts the links still on guide/encyclopedia times');
  // The web demo splits the dataset into one chunk per country, so the Web demo row's chunk count is
  // the country count (it had been left at the 91 countries of round 17).
  assert.match(status, new RegExp(`other countries' data \\(${countries} chunks, `), 'the Web demo row quotes the current chunk count');
  // CHANGELOG quotes the same data note when it describes what every tool result ends with.
  assert.match(
    read('CHANGELOG.md'),
    new RegExp(`"${verified} of ${sights} sights and\\s+${rail.verified} of\\s+${rail.total} train connections are checked against a published source`),
    'CHANGELOG quotes the current data note',
  );
});

test('web-demo-check waits for the current data note', () => {
  assert.match(read('scripts/web-demo-check.mjs'), new RegExp(`/${verified} of ${sights} sights/`));
});

test('both live-off snapshots carry the current dataQuality and explore total', () => {
  const backend = JSON.parse(read('backend/test/snapshots/live-off.json'));
  let checked = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    if (v.dataQuality) {
      assert.equal(v.dataQuality.verifiedSights, verified);
      assert.equal(v.dataQuality.totalSights, sights);
      assert.equal(v.dataQuality.railLinksVerified, rail.verified);
      assert.equal(v.dataQuality.railLinksTotal, rail.total);
      checked++;
    }
    Object.values(v).forEach(walk);
  };
  walk(backend);
  assert.ok(checked >= 5, `expected dataQuality in the snapshot calls, saw ${checked}`);
  assert.match(JSON.stringify(backend), new RegExp(`${verified} of ${sights} sights and ${rail.verified} of ${rail.total} train connections`), 'the snapshot text note carries the counts');
  const explore = backend.calls.find((c) => c.name === 'explore_destinations');
  assert.ok(explore, 'explore_destinations call in the backend snapshot');
  assert.match(explore.result.content[0].text, new RegExp(`Top 5 of ${cities} matches`));
  assert.equal(explore.result.structuredContent.total, cities);
  const frontend = read('frontend/test/snapshots/live-off-dom.json');
  assert.match(frontend, new RegExp(`Top 5 of ${cities} matches`));
});

/** Starter itineraries from data/starter-itineraries.json, counted the way the tool lists them. */
function starterCounts() {
  const table = JSON.parse(read('data/starter-itineraries.json'));
  const items = table.itineraries;
  return { count: items.length, regions: new Set(items.map((s) => s.region)).size };
}

test('README, backend/README, CHANGELOG and docs/EXAMPLES quote the current starter itinerary count', () => {
  const s = starterCounts();
  assert.ok(s.count >= 4 && s.count <= 12 && s.regions === 6, JSON.stringify(s));
  assert.match(read('README.md'), new RegExp(`${s.count} ready-made starter itineraries across all six regions`), 'README feature bullet');
  assert.match(read('README.md'), new RegExp(`lists the ready-made starter itineraries in \`data/starter-itineraries\\.json\`:\\s*${s.count} named example trips across all six regions`), 'README tools paragraph');
  assert.match(read('backend/README.md'), new RegExp(`${s.count} named itineraries from \`data/starter-itineraries\\.json\` across all six regions`), 'backend/README tools row');
  assert.match(read('backend/README.md'), new RegExp(`${s.count} named example trips across all six regions`), 'backend/README tools paragraph');
  assert.match(read('CHANGELOG.md'), new RegExp(`Lists the ${s.count} named\\s+starter itineraries in \`data/starter-itineraries\\.json\` across all six regions`), 'CHANGELOG');
  assert.match(read('docs/EXAMPLES.md'), new RegExp(`TripCanvas starter itineraries \\(${s.count}\\):`), 'docs/EXAMPLES block');
});

/** Tools and prompts as backend/src/server.ts registers them (4 registerAppTool + 21 registerTool = 25; 3 prompts). */
function surfaceCounts() {
  const src = read('backend/src/server.ts');
  const tools = [...src.matchAll(/register(?:App)?Tool\(\s*(?:server,\s*)?'([a-z_]+)'/g)].map((m) => m[1]);
  const prompts = [...src.matchAll(/server\.registerPrompt\(\s*'([a-z-]+)'/g)].map((m) => m[1]);
  return { tools: tools.sort(), prompts: prompts.sort() };
}

test('README, backend/README, docs/ARCHITECTURE, STATUS and the scripts list every registered tool and prompt', () => {
  // Round 47 left 24 tools in the docs; round 48's import_trip makes 25 (3 prompts). Every list a
  // client or reader sees must name them all, so a new tool cannot be registered and left out.
  const { tools, prompts } = surfaceCounts();
  assert.equal(tools.length, 25, `25 tools registered in server.ts, found ${tools.join(', ')}`);
  assert.deepEqual(prompts, ['plan-a-trip', 'starter-trip', 'where-to-go'], '3 prompts registered in server.ts');
  const readme = read('README.md');
  const back = read('backend/README.md');
  for (const name of tools) {
    assert.ok(readme.includes(`| \`${name}\` |`), `README tools table has a row for ${name}`);
    assert.ok(back.includes(`| \`${name}\` |`), `backend/README tools table has a row for ${name}`);
  }
  assert.match(back, /twenty-five tools/, 'backend/README intro quotes 25 tools');
  assert.match(read('docs/ARCHITECTURE.md'), /registers twenty-five tools/, 'docs/ARCHITECTURE quotes 25 tools');
  assert.match(read('docs/ARCHITECTURE.md'), /three prompts \(\`plan-a-trip\`, \`where-to-go\`, \`starter-trip\`\)/, 'docs/ARCHITECTURE quotes the 3 prompts');
  const status = read('STATUS.md');
  assert.match(status, /\*\*MCP surface:\*\* twenty-five tools/, 'STATUS MCP surface quotes 25 tools');
  for (const name of tools) assert.ok(status.includes(`\`${name}\``), `STATUS MCP surface names ${name}`);
  const quickstart = read('scripts/quickstart-check.mjs');
  const smoke = read('scripts/smoke.mjs');
  const web = read('scripts/web-demo-check.mjs');
  for (const name of tools) {
    assert.ok(quickstart.includes(`"${name}"`), `quickstart-check lists ${name}`);
    assert.ok(smoke.includes(`'${name}'`), `smoke lists ${name}`);
    assert.ok(web.includes(`'${name}'`), `web-demo-check lists ${name}`);
  }
  assert.match(smoke, /assert\.equal\(listed\.tools\.length, 25,/, 'smoke SDK client expects 25 tools');
});
