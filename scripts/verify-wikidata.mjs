#!/usr/bin/env node
// Checks the sights still unverified (`npm run verification -- --list`) against Wikipedia and
// Wikidata, and writes the results into data/verification/<file>.json.
//
//   node scripts/verify-wikidata.mjs                 fetch (cached) and print what it would record
//   node scripts/verify-wikidata.mjs --write         also write the verification logs
//   node scripts/verify-wikidata.mjs --ids a,b       only these sight ids
//   node scripts/verify-wikidata.mjs --review        print the sights a person must look at (--all: every sight)
//   node scripts/verify-wikidata.mjs --offline       decide from the cache only, no requests
//   node scripts/verify-wikidata.mjs --batch         look the titles up 50 to a request on the action API
//                                                    (as --recheck does) instead of one REST summary each;
//                                                    use it for a large batch of new sights
//   node scripts/verify-wikidata.mjs --evidence out.json   save the evidence each decision used
//   node scripts/verify-wikidata.mjs --recheck --report out.json
//                                                    re-run the matcher over the sights verified before
//                                                    the 2026-12-15 pass (checked before 2026-12-14) and
//                                                    list where it disagrees; read-only, never writes
//
// Requests go one at a time with a pause, under a descriptive User-Agent, and every response is
// cached in $TMPDIR/tripcanvas-verify-cache (override with --cache DIR), so a rerun costs nothing.
// The decision logic lives in scripts/verify/match.mjs and is tested offline against recorded
// evidence. A record is only "confirmed" or "corrected" with a source URL and the date it was
// retrieved; a sight the sources do not settle stays "unconfirmed" with the reason.
//
// Two reviewed inputs steer it:
//   scripts/verify/aliases.json      { "<sight id>": "<Wikipedia title>" }  the page that is this
//                                    sight when its name differs ("Hofbrauhaus" is Hofbräuhaus am Platzl,
//                                    not the brewery it redirects to); no other page can stand in,
//                                    and the distance check still applies.
//   scripts/verify/corrections.json  [{ "id", "why" }]  sights a person reviewed and wants moved to
//                                    the source point; only applied with --write.
//   scripts/verify/rejections.json   { "<sight id>": { "titles": [...], "why" } }  pages a person found
//                                    are not the sight (a neighbourhood named after a garden, the island a
//                                    market stands on); they never confirm it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { correction, decide, namesMatch } from './verify/match.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data', 'destinations');
const logDir = join(root, 'data', 'verification');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const cacheDir = arg('--cache') || join(tmpdir(), 'tripcanvas-verify-cache');
const onlyIds = arg('--ids')?.split(',');
const WRITE = process.argv.includes('--write');
const OFFLINE = process.argv.includes('--offline'); // use only cached responses (preview a run in progress)
const RECHECK = process.argv.includes('--recheck'); // consistency re-check of the older verified records
const RECHECK_BEFORE = '2026-12-14'; // records checked before this date predate the Wikipedia/Wikidata pass
if (RECHECK && WRITE) throw new Error('--recheck is read-only; it cannot --write');
const BATCH = RECHECK || process.argv.includes('--batch'); // titles 50 to a request (the REST endpoint rate-limits long runs)
const UA = 'TripCanvas-data-verifier/0.1 (offline travel dataset coordinate check; sequential, cached)';
const DELAY_MS = 4000;
let backoffMs = 0; // grows by 1 s after each 429, so a busy limiter sees fewer retries

const aliases = JSON.parse(readFileSync(join(root, 'scripts', 'verify', 'aliases.json'), 'utf8'));
const corrections = JSON.parse(readFileSync(join(root, 'scripts', 'verify', 'corrections.json'), 'utf8'));
const rejections = JSON.parse(readFileSync(join(root, 'scripts', 'verify', 'rejections.json'), 'utf8'));
const rejected = (id) => rejections[id]?.titles || [];

mkdirSync(cacheDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hkDate = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' });

/**
 * GET a JSON URL through the cache; returns { body, retrieved } (body null for a 404).
 * Honours Retry-After on 429: the action API is rate-limited per address, and this machine is shared.
 */
async function getJson(url, delayMs = DELAY_MS) {
  const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (OFFLINE) throw new Error(`offline: not cached: ${url}`);
  for (let attempt = 1; ; attempt++) {
    await sleep(delayMs + backoffMs);
    const res = await fetch(url, { headers: { 'user-agent': UA, 'api-user-agent': UA } });
    if (res.ok || res.status === 404) {
      const rec = { url, retrieved: new Date().toISOString(), body: res.ok ? await res.json() : null };
      writeFileSync(file, JSON.stringify(rec));
      return rec;
    }
    if (attempt >= 10 || (res.status !== 429 && res.status < 500)) throw new Error(`${res.status} for ${url}`);
    const wait = Math.min(120, Number(res.headers.get('retry-after')) || 10 * attempt) + 1;
    console.error(`  ${res.status}, waiting ${wait} s`);
    backoffMs = Math.min(6000, backoffMs + 1000);
    await sleep(wait * 1000);
  }
}

/** A candidate from a REST page summary (served from Wikipedia's edge cache). */
function summaryCandidate(body, asked) {
  if (!body || body.namespace?.id !== 0) return null;
  return {
    title: body.title,
    qid: body.wikibase_item,
    lat: body.coordinates?.lat,
    lon: body.coordinates?.lon,
    description: body.description || '',
    disambiguation: body.type === 'disambiguation',
    via: 'title',
    redirectFrom: asked,
  };
}

const WP = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&redirects=1&prop=coordinates|pageprops|description&ppprop=wikibase_item|disambiguation&colimit=max';

/** Pages from a Wikipedia query response, with the input title that redirected to each. */
function pagesOf(body, via) {
  const q = body.query || {};
  const back = new Map();
  for (const n of q.normalized || []) back.set(n.to, n.from);
  for (const r of q.redirects || []) back.set(r.to, back.get(r.from) || r.from);
  return (q.pages || [])
    .filter((p) => !p.missing && p.ns === 0)
    .map((p) => ({
      title: p.title,
      qid: p.pageprops?.wikibase_item,
      lat: p.coordinates?.[0]?.lat,
      lon: p.coordinates?.[0]?.lon,
      description: p.description || '',
      disambiguation: p.pageprops && 'disambiguation' in p.pageprops,
      via,
      redirectFrom: via === 'title' ? back.get(p.title) || p.title : undefined,
    }));
}

// Phase 1 asks the REST page summary for the sight's own name (and a reviewed alias, and
// "Name (City)"): edge-cached, cheap. Only when that settles nothing does phase 2 spend two
// rate-limited action-API calls: a full-text search and the pages near the file point.
async function gather(poi, dest) {
  const byTitle = new Map();
  let retrieved = '';
  const take = (rec, list) => {
    if (rec.retrieved > retrieved) retrieved = rec.retrieved;
    for (const c of list) {
      if (!c) continue;
      const had = byTitle.get(c.title);
      if (!had) byTitle.set(c.title, c);
      else if (!Number.isFinite(had.lat) && Number.isFinite(c.lat)) Object.assign(had, { lat: c.lat, lon: c.lon }); // the REST summary can omit coordinates
      else if (c.via === 'title') byTitle.set(c.title, { ...c, lat: c.lat ?? had.lat, lon: c.lon ?? had.lon });
    }
  };
  const settled = () =>
    decide({ poi, dest, retrieved: '2000-01-01', alias: aliases[poi.id], rejected: rejected(poi.id), candidates: [...byTitle.values()] }).status === 'confirmed';
  const titles = [...new Set([aliases[poi.id], poi.name, `${poi.name} (${dest.name})`].filter(Boolean))];
  if (batched.size) {
    // --recheck looked the titles up 50 to a request (the REST endpoint rate-limits a long run).
    for (const t of [...titles, citedTitle(poi.id)].filter(Boolean)) {
      const hit = batched.get(t);
      if (hit) take(hit.rec, [{ ...hit.page, redirectFrom: t }]);
    }
  } else for (const t of titles) {
    const rec = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}`, 1500);
    take(rec, [summaryCandidate(rec.body, t)]);
    if (settled()) break;
  }
  if (!settled()) {
    for (const [url, via] of [
      [`${WP}&generator=search&gsrlimit=6&gsrsearch=${encodeURIComponent(`${poi.name} ${dest.name}`)}`, 'search'],
      [`${WP}&generator=geosearch&ggslimit=40&ggsradius=5000&ggscoord=${poi.lat}|${poi.lon}`, 'geo'],
    ]) {
      const rec = await getJson(url, DELAY_MS);
      take(rec, pagesOf(rec.body, via));
      if (settled()) break;
    }
  }
  return { candidates: [...byTitle.values()], retrieved: hkDate(retrieved) };
}

/** Every Wikidata entity already in the cache for this kind of request, so a rerun only asks for new ids. */
function cachedEntities(props) {
  const found = new Map();
  for (const f of readdirSync(cacheDir)) {
    const rec = JSON.parse(readFileSync(join(cacheDir, f), 'utf8'));
    if (!rec.url.startsWith('https://www.wikidata.org/') || !rec.url.includes(`props=${props}&`)) continue;
    for (const [id, e] of Object.entries(rec.body?.entities || {})) if (!e.missing) found.set(id, { e, retrieved: rec.retrieved });
  }
  return found;
}

/** Fetches the entities not cached yet, 50 to a request. */
async function entities(ids, props, extra = '') {
  const have = cachedEntities(props);
  const missing = ids.filter((id) => !have.has(id));
  for (let i = 0; i < missing.length; i += 50) {
    const url = `https://www.wikidata.org/w/api.php?format=json&action=wbgetentities&props=${props}&${extra}ids=${missing.slice(i, i + 50).join('|')}`;
    const rec = await getJson(url).catch((e) => {
      if (OFFLINE) return { body: {} };
      throw e;
    });
    for (const [id, e] of Object.entries(rec.body?.entities || {})) if (!e.missing) have.set(id, { e, retrieved: rec.retrieved });
  }
  return have;
}

/** Adds Wikidata P625 and P31 labels to the candidates that could matter. */
async function addWikidata(items) {
  const want = new Set();
  for (const ev of items)
    for (const c of ev.candidates)
      if (c.qid && (c.title === aliases[ev.poi.id] || namesMatch(ev.poi.name, c.title, ev.dest.name) || (c.via === 'title' && namesMatch(ev.poi.name, c.redirectFrom, ev.dest.name))))
        want.add(c.qid);
  const got = await entities([...want].sort(), 'claims');
  const claims = new Map();
  for (const id of want) {
    const e = got.get(id)?.e;
    if (!e) continue;
    const coord = e.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
    const p31 = (e.claims?.P31 || []).map((s) => s.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const site = e.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
    claims.set(id, { lat: coord?.latitude, lon: coord?.longitude, precision: coord?.precision ?? undefined, p31ids: p31, website: site, retrieved: got.get(id).retrieved });
  }
  const classIds = [...new Set([...claims.values()].flatMap((c) => c.p31ids))].sort();
  const labelled = await entities(classIds, 'labels', 'languages=en&');
  const label = (id) => labelled.get(id)?.e?.labels?.en?.value || id;
  for (const ev of items)
    for (const c of ev.candidates) {
      const w = c.qid && claims.get(c.qid);
      if (!w) continue;
      c.wikidata = { lat: w.lat, lon: w.lon, precision: w.precision, p31: w.p31ids.map(label), website: w.website };
      if (hkDate(w.retrieved) > ev.retrieved) ev.retrieved = hkDate(w.retrieved);
    }
}

// The sights still to check, as verification-status.mjs --list counts them.
const files = readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort();
const open = [];
for (const file of files) {
  const dests = JSON.parse(readFileSync(join(dataDir, file), 'utf8'));
  const logPath = join(logDir, file);
  const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : [];
  const done = new Set(log.filter((x) => x.status !== 'unconfirmed').map((x) => x.id));
  const older = new Map(log.filter((x) => x.status !== 'unconfirmed' && String(x.checked) < RECHECK_BEFORE).map((x) => [x.id, x]));
  for (const dest of dests)
    for (const poi of dest.pois)
      if ((RECHECK ? older.has(poi.id) : !done.has(poi.id)) && (!onlyIds || onlyIds.includes(poi.id)))
        open.push({ file, poi, old: older.get(poi.id), dest: { name: dest.name, lat: dest.lat, lon: dest.lon, countryCode: dest.countryCode, region: dest.region } });
}

// --recheck: the cited Wikipedia title of each older record, and a batched title lookup.
const citedTitles = new Map(open.filter((x) => /^https:\/\/en\.wikipedia\.org\/wiki\//.test(x.old?.source || '')).map((x) => [x.poi.id, decodeURIComponent(x.old.source.split('/wiki/')[1]).replace(/_/g, ' ')]));
function citedTitle(id) {
  return citedTitles.get(id);
}
const batched = new Map();
if (BATCH) {
  const want = [...new Set(open.flatMap(({ poi, dest }) => [aliases[poi.id], poi.name, `${poi.name} (${dest.name})`, citedTitle(poi.id)].filter(Boolean)))];
  for (let i = 0; i < want.length; i += 50) {
    const chunk = want.slice(i, i + 50);
    const rec = await getJson(`${WP}&titles=${encodeURIComponent(chunk.join('|'))}`, DELAY_MS);
    const q = rec.body?.query || {};
    const fwd = new Map(chunk.map((t) => [t, t]));
    for (const n of q.normalized || []) for (const [k, v] of fwd) if (v === n.from) fwd.set(k, n.to);
    for (const r of q.redirects || []) for (const [k, v] of fwd) if (v === r.from) fwd.set(k, r.to);
    const pages = new Map(pagesOf(rec.body, 'title').map((p) => [p.title, p]));
    for (const t of chunk) if (pages.has(fwd.get(t))) batched.set(t, { rec, page: pages.get(fwd.get(t)) });
  }
  console.error(`  batched title lookup: ${batched.size} of ${want.length} titles are pages`);
}

for (const [i, item] of open.entries()) {
  try {
    Object.assign(item, await gather(item.poi, item.dest));
  } catch (e) {
    if (!OFFLINE) throw e;
    item.pending = true;
  }
  if (i % 25 === 24) console.error(`  fetched ${i + 1}/${open.length}`);
}
if (OFFLINE) {
  if (WRITE) throw new Error('--offline cannot --write');
  open.splice(0, open.length, ...open.filter((x) => !x.pending));
}
await addWikidata(open);

const results = open.map((ev) => ({ ev, result: decide({ ...ev, alias: aliases[ev.poi.id], rejected: rejected(ev.poi.id) }) }));
if (arg('--evidence')) writeFileSync(arg('--evidence'), `${JSON.stringify(open.map(({ poi, dest, retrieved, candidates }) => ({ poi, dest, retrieved, alias: aliases[poi.id], rejected: rejected(poi.id), candidates: candidates.filter((c, i) => i < 4 || c.wikidata || c.title === aliases[poi.id]) })), null, 1)}\n`);

const count = { confirmed: 0, review: 0, unconfirmed: 0 };
for (const { result } of results) count[result.status]++;
console.log(`checked ${results.length} sights: ${count.confirmed} confirmed, ${count.review} need review, ${count.unconfirmed} with no matching page`);
if (process.argv.includes('--review'))
  for (const { ev, result } of results.filter((r) => process.argv.includes('--all') || r.result.status !== 'confirmed'))
    console.log(`\n[${result.reason}] ${ev.poi.id} (${ev.poi.category}) "${ev.poi.name}" ${ev.poi.lat}, ${ev.poi.lon}\n  ${result.entry.note}`);

if (RECHECK && arg('--report')) {
  // One row per older record: what it cites, and what the matcher finds today. A disagreement is
  // the matcher not confirming, or confirming from a different Wikipedia page than the one cited.
  const wikiTitle = (u) => (/^https:\/\/en\.wikipedia\.org\/wiki\//.test(u || '') ? decodeURIComponent(u.split('/wiki/')[1]).replace(/_/g, ' ') : null);
  const rows = results.map(({ ev, result }) => {
    const cited = wikiTitle(ev.old.source);
    const page = result.candidate?.title;
    const differentPage = Boolean(cited && page && result.status === 'confirmed' && cited !== page);
    return {
      id: ev.poi.id, file: ev.file, name: ev.poi.name, category: ev.poi.category, lat: ev.poi.lat, lon: ev.poi.lon, city: ev.dest.name,
      old: ev.old, matcher: result.status, reason: result.reason, page, distance: result.distance && Math.round(result.distance),
      tolerance: result.tolerance, note: result.entry.note, disagrees: result.status !== 'confirmed' || differentPage, differentPage,
    };
  });
  writeFileSync(arg('--report'), `${JSON.stringify(rows, null, 1)}\n`);
  console.log(`recheck: ${rows.filter((r) => r.disagrees).length} of ${rows.length} older records disagree with the matcher`);
}
if (!WRITE) process.exit(0);

// Reviewed corrections: move the sight, record "corrected". Each must have a page that names it.
const corrById = new Map(corrections.map((c) => [c.id, c]));
const moves = new Map();
for (const r of results) {
  const corr = corrById.get(r.ev.poi.id);
  if (!corr) continue;
  if (!r.result.candidate) throw new Error(`correction for ${r.ev.poi.id} has no matching page`);
  const fixed = correction(r.result, r.ev.poi, r.ev.retrieved, corr.why);
  r.result = { ...r.result, status: 'corrected', entry: fixed.entry };
  moves.set(r.ev.poi.id, { file: r.ev.file, old: r.ev.poi, lat: fixed.lat, lon: fixed.lon });
}
for (const [id, m] of moves) {
  const path = join(dataDir, m.file);
  const text = readFileSync(path, 'utf8');
  // The sight's own text runs from its id to the next "id" (files keep one sight per line or spread over lines).
  const at = text.indexOf(`"id": "${id}"`);
  const end = text.indexOf('"id":', at + 1) < 0 ? text.length : text.indexOf('"id":', at + 1);
  const span = text.slice(at, end);
  const esc = (n) => String(n).replace('.', '\\.');
  const next = span
    .replace(new RegExp(`("lat":\\s*)${esc(m.old.lat)}(?![0-9])`), `$1${m.lat}`)
    .replace(new RegExp(`("lon":\\s*)${esc(m.old.lon)}(?![0-9])`), `$1${m.lon}`);
  if (at < 0 || next === span || next.split(String(m.lat)).length < 2 || next.split(String(m.lon)).length < 2) throw new Error(`could not move ${id} in ${m.file}`);
  writeFileSync(path, text.slice(0, at) + next + text.slice(end));
}

// Write the logs in each file's own layout (one entry per line, or indented).
const oneLine = (e) => `{ ${Object.entries(e).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }`;
for (const file of files) {
  const mine = results.filter((r) => r.ev.file === file);
  if (!mine.length) continue;
  const logPath = join(logDir, file);
  const before = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '[]\n';
  const log = JSON.parse(before);
  // Keep untouched lines byte for byte in one-entry-per-line files, so the diff shows only new records.
  const kept = new Map();
  for (const line of before.split('\n')) {
    const body = line.trim().replace(/,$/, '');
    if (!body.startsWith('{')) continue;
    try {
      kept.set(JSON.stringify(JSON.parse(body)), body);
    } catch {}
  }
  for (const { result } of mine) {
    const entry = { ...result.entry };
    const prev = log.filter((x) => x.id === entry.id);
    if (prev.some((x) => x.status !== 'unconfirmed')) continue; // never overwrite a checked record
    const earlier = prev.map((x) => x.note).filter(Boolean);
    if (entry.status === 'unconfirmed' && earlier.length) entry.note += ` Earlier note (${prev[0].checked}): ${earlier[earlier.length - 1]}`;
    const i = log.findIndex((x) => x.id === entry.id);
    const rest = log.filter((x) => x.id !== entry.id);
    if (i >= 0) rest.splice(Math.min(i, rest.length), 0, entry);
    else rest.push(entry);
    log.splice(0, log.length, ...rest);
  }
  const compact = /\n {2}\{ "id"/.test(before);
  writeFileSync(logPath, compact ? `[\n${log.map((e) => `  ${kept.get(JSON.stringify(e)) || oneLine(e)}`).join(',\n')}\n]\n` : `${JSON.stringify(log, null, 2)}\n`);
}
console.log(`wrote ${results.length} records; moved ${moves.size} sights`);
