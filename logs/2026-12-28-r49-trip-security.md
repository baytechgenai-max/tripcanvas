# 2026-12-28: security and parser hardening of the exporters, CLI file writes and setup parsers (branch `r49/trip-security`)

Round 49, security slice on main `3aac1ef` (round 47–48 work: `export_trip` in eight formats,
`import_trip`, `plan_gaps`, `starter_itineraries`, the view and the scripts). Round 48 fuzzed the
MCP tool handlers; this branch audited the rest: every exporter with hostile trip data, prototype
keys in the readers, CLI and setup file writes, the regexes and parsers for super-linear time, the
size limits, and what errors say. Every real gap found was fixed with a failing-first test.

## What was probed

- **Every exporter with a hostile trip** (`backend/test/exporters-hardening.test.ts`): a Tokyo +
  Kyoto trip with every string field set to `<script>alert("x&y")</script> 'q' "><svg onload=...>
  [x](javascript:alert(1)) ![i](http://e/x.png) ]]> \0 \u202e` — title, city, day title, note,
  stop start/end/name/category/blurb, travel from/to/via and an alternative's via, return travel,
  warnings, tips, by-city names and taglines — and, separately, non-string days, walkKm and
  hours. Run through Markdown, HTML, CSV, iCalendar, KML, GPX, GeoJSON and the JSON trip file;
  the HTML output was also parsed as a document and the iCalendar with ical.js.
- **CSV formula cells**: a cell starting with `=`, `+`, `-`, `@`, a tab or a CR
  (`=HYPERLINK("http://evil","click")`, `=cmd|calc`, `@SUM(A1)`, `+2`, `-1+1`) in date, city,
  sight id, name, category and times.
- **iCalendar structure**: hostile `startDate`, hostile day `date` (`2027-04-05\nDESCRIPTION:evil`),
  hostile trip `id` (`trip\r\nX-EVIL:1`), a non-numeric day number; `export_trip` with an invalid
  start date.
- **Prototype pollution**: `__proto__`, `constructor` and `prototype` keys in a re-signed trip
  file's request (top level, a destination object, an order entry), in a CRC-signed share token
  payload (top level and beside fields), and as planner arguments (destinations, interests,
  avoid, mustSee, excludePois); own `__proto__` keys through `canonicalJson`; `Object.prototype`
  checked after every call. Lookups keyed by typed text were read (`starters.ts` `REGION_WORDS`,
  `phrasebook` tables, `railoptions` aliases, `findsight`/`search` caches).
- **File writes**: `plan --ics/--csv/--html` (a symlink planted at the output name pointing at a
  file outside the folder, a directory as the target, `.` as the target, a missing parent
  folder, an existing regular file); `setup --write`'s temporary file (a symlink planted at
  `<file>.tripcanvas-<pid>.tmp`); `app-check --output` (a symlink at the report path, a
  directory); the demo and web-demo static servers (fixed routes only; `web-demo-check`'s server
  already checks `file.startsWith(dir + sep)`); dataset loading (`TRIPCANVAS_DATA_DIR`, an
  operator setting).
- **Time**: the engine's regexes and helpers at their documented maximums and beyond
  (`resolveDestination` 200 and 2 000 chars, `resolveSight`, `findSight` 60 chars, `norm` 5 000,
  `explore_destinations` interests 2 000 chars and 1 000 comma pieces, `canonicalJson`,
  `sha256Hex`), doubled sizes compared for quadratic growth; the setup parsers on adversarial
  files (long unterminated comments and strings, many quotes, long TOML arrays, many lines, many
  entries, many JSONC servers and comments).
- **Size and output**: the largest legal trip (12 cities, 60 days, 151 stops) through all eight
  exporters and `import_trip`; the export/import of a hostile-request trip file; the MCP error
  paths (`guarded` in `server.ts`, the HTTP JSON error handler in `index.ts`).

## What broke, and what changed

1. **Markdown export wrote every field raw except the warnings.** `tripToMarkdown` escaped only
   `warnings`; the title, city, day title/date, note, stop times/name/blurb, travel lines, return
   travel and tips went out as typed, so `<script>`, `<img onerror>` or `[x](javascript:...)` in
   a trip field became live Markdown HTML. Now every inline field goes through `mdLine`
   (`plain` — control and reordering marks dropped, white space collapsed — then the Markdown
   marks backslash-escaped) and notes, blurbs, warnings and tips through `mdBlock` (each line
   escaped, line breaks kept). `backend/test/golden/trip.md` was refreshed for the one fixture
   sight named `Tasca "Zé" & Sons <fado>`, now `\<fado\>`; no dataset string carries a Markdown
   mark, so plain trips read byte-identically.
2. **CSV formula injection.** `csvField` wrote a cell starting with `=`, `+`, `-`, `@`, a tab or a
   CR as typed. Excel, Sheets and LibreOffice run it as a formula; quoting does not stop that.
   Those cells now get a leading apostrophe before RFC 4180 quoting (`'=HYPERLINK(""…""…)`
   quoted); no plain trip value starts with one, so normal CSV is unchanged.
3. **iCalendar dates and the trip id were taken on trust.** A day date that is not a real date
   reached `addDays`, which threw a `RangeError: Invalid time value`; a hostile `startDate`
   (`2027-04-05\r\nEND:VEVENT…`) and a hostile trip `id` (`trip\r\nX-EVIL:1`) put their own lines
   into the file (UID and DTSTAMP). Dates are now checked as real `YYYY-MM-DD` (an unusable day
   date falls back to the start date, as an undated day did; `export_trip` refuses a calendar
   whose start date is not a real date), a non-numeric day number falls back to the day's
   position, and the UID id is cut to one token (`[A-Za-z0-9._@-]`; planner ids are base-36, so
   real UIDs are unchanged).
4. **Raw numbers in the HTML and GPX exports, and a missing KML colour.** `tripToHtml` wrote
   `id="day-${d.day}"`, the "Day N" heading, walkKm and travel hours raw; `tripToGpx` wrote
   `<number>${md.day.day}</number>` raw. A non-numeric value (a string with a quote) could leave
   its attribute or element. They are escaped now (`h(String(...))`, `el('number', …)`), and
   `colorIndex` treats a non-finite day as day 1, so a hostile day no longer yields
   `<Style id="dayNaN">` / `<color>undefined</color>`. KML, GPX, GeoJSON and HTML already passed
   the hostile-string case.
5. **`plan --ics/--csv/--html` followed symbolic links.** The default writer was `writeFileSync`,
   which follows a link: in a shared or downloaded folder a planted `out.ics -> ~/.zshrc`
   redirected the write (and a directory, FIFO or device was written to). The writer now
   `lstat`s the path (refusing a symlink, a directory and anything that is not a regular file),
   opens with `O_NOFOLLOW` where the platform has it, and writes through the descriptor. Its
   "cannot write …" message now gives the path the user typed plus a plain reason (`ENOENT: no
   such file or directory`, `EISDIR: it is a directory`, `ELOOP: refusing to write through a
   symbolic link`) instead of Node's own message, which ends with the absolute resolved path. A
   mocked or unknown error keeps its first line only.
6. **`setup --write`'s temporary file could be a planted link.** `writeAtomic` wrote
   `<file>.tripcanvas-<pid>.tmp` with `writeFileSync` (following a link there) and renamed it over
   the config: a link planted at that name sent the config text to its target and was then
   renamed into the config's place. The temp file is created new (`O_CREAT | O_EXCL`), with a
   counter when a leftover from a crashed run has the name, then written through the descriptor.
7. **Quadratic YAML reading in `setup-yaml.ts` (Goose's `config.yaml`).** `lineNo` did
   `text.slice(0, at).split("\n").length` for every line, and each entry was located in the line
   list with `indexOf`: a 180 kB config (20 000 field lines) spent **22,418 ms of CPU** before a
   single error; 64 kB of entry lines took 1.3 s and grew 4× per doubling. Line numbers and
   positions are kept from the single scan (`Line.number`, `Line.index`), so the same 180 kB now
   takes about 0.15 s (41 ms for 64 kB in the probe), linear.
8. **`app-check --output` followed symbolic links** (`writeFileSync` at the report path). It now
   uses `writeOutputFile`: a symlink or non-regular file at the path is refused with a clear
   message; an existing regular file is overwritten as before.

## What held (no bug found)

- Prototype keys: the trip file refuses unknown `__proto__`/`constructor` keys at every level;
  share tokens ignore extra payload keys and rebuild the request from checked fields; planner
  arguments are refused as ordinary unknown words; `canonicalJson` keeps an own `__proto__` key
  as data. `Object.prototype` was untouched after every probe.
- Time: `resolveDestination`, `resolveSight`, `findSight`, `norm`, `explore_destinations`,
  `canonicalJson` and `sha256Hex` scale linearly at and past their limits (all under 10 ms on
  2 000-character inputs; 88 ms for `findSight` at its 60-character cap, the same at n=50 and
  n=500). `blankJsonComments`, `scanToml` and `planJson` stay linear on 200 kB adversarial text.
- Size: the largest legal trip (60 days, 151 stops) exports in 0.6–6 ms per format (16–159 kB)
  and its JSON trip file (9,615 bytes of the 131,072-byte limit) imports in 13 ms.
- Errors: MCP tool errors are PlanError messages (clipped user text, no paths) or the fixed
  internal-error text; the HTTP JSON error handler sends no stack; `guarded` logs the exception
  to the server's stderr only.

## Tests and gates

- New: `backend/test/exporters-hardening.test.ts` (4 tests: Markdown escaping, CSV formula cells,
  iCalendar dates/ids, HTML/GPX/KML numeric slots); `cli-plan.test.ts` +1 (symlink, directory,
  missing parent, no absolute path in the message, regular file still overwritten);
  `setup.test.ts` +1 (temp-file symlink; fails without the fix);
  `setup-yaml.test.ts` +1 (linear time; fails at 22,418 ms without the fix);
  `scripts/test/app-check.test.mjs` +1 (`--output` symlink and non-file; fails without the fix).
- Backend **742/742** (was 735; +7), UI **234/234**, worker 5/5; scripts 195 tests (194 + 1 new,
  1 skipped). Scripts in the full-suite run: timing-sensitive tests in the untouched
  `app-check-connect`/`app-check-watch` files failed under the machine's high load (waiting line
  printed before the child's stdout arrived; a watch run outliving its timing window) and pass
  when run on their own; see "Limits".
- `npm run typecheck` clean; `npm run validate:data` OK (202 destinations, 2,843 sights, 69
  files, phrasebook 58 languages in 142 of 144 countries, 9 starter itineraries); `npm run build`
  OK (view 362.44 kB / 107.46 kB gzip; server `dist/index.js` 536.4 kb); `npm run smoke` OK
  (25 tools, 3 prompts); `npm run examples` OK (all blocks, including `plan --ics/csv/html -` and
  `export_trip html`); `npm run web:build` OK (index.html 11.3 kB, host.js 832.4 kB,
  dataset-index.js 145.2 kB, 144 chunks 753.7 kB, view.html 354.0 kB; no leaks). `npm run examples`
  hit its 10 s initialize timeout once when run at nice 19 under load ~65 (the owner's game) and
  passed at nice 10 and in the earlier queued run.

## Limits

- The write protections are checks plus `O_NOFOLLOW`/`O_EXCL` on the final path component. A
  directory in the middle of a user-given path (`--ics someoneelse/x.ics`) is followed as the
  user pointed it; on Windows `O_NOFOLLOW` does not exist and only the `lstat` check applies;
  `--output` uses `lstat` only. Tests that make symlinks skip that part on Windows without
  developer mode.
- `scripts/preview.mjs` and `scripts/build-web-demo.mjs` write into a chosen output folder with
  fixed file names and were left as they are (developer scripts).
- CSV formula neutralisation is the leading-apostrophe convention: a spreadsheet shows the text
  with the apostrophe as a value prefix (it marks the cell as text); other readers see it
  literally. A cell whose first character is a space and then `=` is not treated as a formula
  (spreadsheets do not run it either).
- The scripts timing tests (`app-check-connect`, `app-check-watch`) are sensitive to machine
  load; nothing in this branch changed their code.
