# 2026-12-23: Tehran and Isfahan (Iran), Baghdad (Iraq) (branch `r22/cities-asia`)

Three new destinations in two countries the dataset did not have: **Tehran** and **Isfahan** (Iran) and
**Baghdad** (Iraq), in `data/destinations/middle-east-iran-iraq.json`, 15 sights each, every sight's
coordinates from Wikidata P625 of the item linked to its English Wikipedia article
(`data/sources/2026-12-23-r22-cities-asia.json`, retrieved 2026-12-23; every coordinate matches its
source point to the fourth decimal, 0-5 m), all 45 recorded `confirmed` in
`data/verification/middle-east-iran-iraq.json`.

| | Before (`62c2e99`) | After |
|---|---|---|
| Countries | 118 | 120 |
| Cities | 175 | 178 |
| Sights | 2438 | 2483 |
| Verified against an outside source | 2360 (96.8%) | 2405 (96.9%) |
| Corrected | 28 | 28 |

**Tehran (15):** Golestan Palace, Azadi Tower, National Museum of Iran, Grand Bazaar, Milad Tower,
Tabiat Bridge, Treasury of National Jewels, Sa'dabad Complex, Niavaran Complex, Tehran Museum of
Contemporary Art, Carpet Museum of Iran, Abgineh Museum, Darband, Tajrish, Tochal.
5 free public places, 10 estimates.

**Isfahan (15):** Naqsh-e Jahan Square, Shah Mosque, Sheikh Lotfollah Mosque, Ali Qapu, Chehel Sotoun,
Si-o-se-pol, Khaju Bridge, Vank Cathedral, Jameh Mosque of Isfahan, Hasht Behesht, Qeysarie Gate,
Chaharbagh Boulevard, Monar Jonban, Fire Temple of Isfahan (Marbin Fortress), Mount Soffeh.
6 free public places, 9 estimates.

**Baghdad (15):** National Museum of Iraq, Mutanabbi Street, Al-Kadhimiya Mosque, Al-Shaheed Monument,
Taq Kasra (35 km), Abbasid Palace, Mustansiriyya Madrasah, Victory Arch, Firdos Square, Abu Hanifa
Mosque, Freedom Monument, Umm al-Qura Mosque, Baghdad Tower, Baghdad Zoo, Dur-Kurigalzu (33 km).
9 free public places, 6 estimates. None is from a Wikivoyage listing; no closing days are set (same
known gap as round 21: the planner does not avoid a museum's weekly closing day).

## Method

- From this machine `en.wikipedia.org` and `nominatim.openstreetmap.org` did not resolve and direct
  connections to `www.wikidata.org` timed out at the TLS handshake; a local HTTP proxy
  (`127.0.0.1:7890`) reached `www.wikidata.org` (action API: `sites=enwiki&titles=...` → sitelinks
  and P625, then `ids=...` for the chosen items, sequential and cached), `archive-api.open-meteo.com`,
  `api.worldbank.org` and `open.er-api.com`. Titles were checked for the right item: "Shah Mosque"
  resolved to a disambiguation page, so Shah Mosque (Isfahan) Q643098 was used; "Fin Garden" resolved
  to the garden in Yazd, 200 km away, and was rejected; "Tochal" is the mountain (Q1516096).
- Centres: Wikidata Q3616 Tehran (35.68889, 51.38972), Q42053 Isfahan (32.6525, 51.67472), Q1530
  Baghdad (33.31528, 44.36611), rounded to four decimals.
- Climate: Open-Meteo ERA5 archive at each centre, 2015-2024 (grid elevation 1169 m Tehran, 1579 m
  Isfahan, 35 m Baghdad): mean daily maximum per month and, from `precipitation_sum`, the mean number
  of days with at least 1 mm (the count scaled to a 30.4375-day month).
  - Tehran highs 9, 11, 16, 22, 29, 35, 37, 36, 32, 24, 15, 10; rainy days 7, 8, 9, 6, 4, 1, 0, 0, 1, 3, 6, 6.
  - Isfahan highs 10, 14, 19, 24, 30, 36, 37, 36, 32, 25, 16, 11; rainy days 3, 5, 5, 5, 3, 0, 0, 0, 0, 1, 4, 3.
  - Baghdad highs 17, 19, 24, 31, 37, 43, 45, 45, 42, 35, 24, 18; rainy days 4, 5, 5, 3, 1, 0, 0, 0, 0, 1, 4, 4.
- Daily costs, anchor Belgrade (budget $71, mid $158, luxury $445 a day in total): the World Bank
  2024 price level `PA.NUS.PRVT.PP / PA.NUS.FCRF` (the method of rounds 15-19, not round 21's raw PPP
  ratio, which is not comparable across currencies).
  - **Baghdad:** Iraq 559.02 / 1300.00 = 0.430; Serbia 50.58 / 108.21 = 0.467; factor 0.92. Budget
    $66, mid $145, luxury $410 a day in total (mid is $83 a day per person in `explore_destinations`).
  - **Tehran and Isfahan:** Iran's World Bank series cannot be used: `PA.NUS.PRVT.PP` 2024 is 113,984.9
    (2020: 32,272.2) while `PA.NUS.FCRF` is fixed at 42,000 rial per USD (no 2024 value), giving a
    price level of 2.7 that ignores the market rate (1,875,838 rial per USD on open.er-api.com,
    2026-12-22), while the market-rate level (0.061) would price a foreign visitor's dollar hotels and
    higher foreigner entry fees far too low. So the tiers are an **editorial** estimate: Belgrade's
    tiers scaled by 0.70. Budget $50, mid $111, luxury $312 a day in total (mid $80 a day per person).
    This is stated in the source record's `priceLevelNote` and each city's `dailyCost.note`.
- Durations, best time of day, tags, taglines, blurbs and tips are editorial. Sight prices are
  editorial estimates (`estimate` in the source record) or free public places.

## Left out

- **Yangon (Myanmar)** was not attempted: the World Bank has no value of `PA.NUS.PRVT.PP` for Myanmar
  (noted in `2026-12-21-r16-countries2.json`), so its daily costs cannot be anchored by the same
  method. It is the first candidate for the next round, with a different anchor if the World Bank
  series is still missing.
- Tehran: the City Theater of Tehran, Laleh Park and Mellat Park have Wikidata coordinates but were
  left out to keep 15 sights; Masoudieh Palace and the Imam Khomeini (Shah) Mosque of Tehran have no
  English Wikipedia item with P625.
- Isfahan: Seyyed Mosque, Darb-e Imam, Isfahan Grand Bazaar and New Julfa have coordinates but were
  left out to keep 15 sights.
- Baghdad: Al-Khilani Mosque, Al-Sarai Mosque, Al-Wazeer Mosque, Mirjan Mosque and Liberation Square
  have coordinates but were left out to keep 15 sights; Al-Askari Shrine (Samarra) is 125 km away
  and Babylon about 90 km, outside the 90 km limit.

## Counts updated

`backend/src/engine/provenance.ts` (VERIFIED_SIGHTS 2405, TOTAL_SIGHTS 2483), README (three places and
an About-the-data bullet for the three cities), `backend/README.md`, `docs/EXAMPLES.md` (the disclaimer
line and the October explore header, 47 -> 50 matches; Tehran enters at 3rd, so the top five changed:
Fez drops to 6th), `docs/ARCHITECTURE.md` (178 cities), `scripts/web-demo-check.mjs` (2405 of 2483),
the two `live-off` snapshots (re-recorded on purpose: `UPDATE_SNAPSHOTS=1`), STATUS.md.

The `Iran` alias on Isfahan was dropped: the first matching city wins an exact alias, so "Iran" would
have resolved to Isfahan for Isfahan's own alias; "Iran" stays on Tehran only (15 sights, 5 ideal days
against Isfahan's 4, so the country name resolves to Tehran).

## Gates

Run from a copy under `~/.cache/vibe-r13/r22-cities-asia/repo` (esbuild hangs under `~/Documents`),
Node 24. Machine load was 120-270 through the round, so `heavy.sh trip` would not start a job (it
starts only under load 80) and the gates were run directly at `nice -n 19` on the cache copy.

- `npm run typecheck`: clean. `npm run build`: OK; view `dist/index.html` 336.28 kB (101.40 kB gzip),
  server `dist/index.js` 219.9 kB.
- `npm run validate:data`: OK, 178 destinations, 2483 points of interest in 49 files.
- `npm run verification -- --strict`: OK, 2405 / 2483 (97%), 28 corrected; `middle-east-iran-iraq.json`
  45 / 45.
- `npm test`: backend 318/318, view 125/125, scripts 136/136, Worker 5/5. (First run failed one
  invariant, "Iran" resolving to Isfahan; fixed by the alias change above. The snapshot test was
  re-recorded after the counts edit.)
- `npm run examples`: OK, all 8 blocks (`explore_destinations` October header 47 -> 50, Tehran 3rd).
- `npm run smoke`: OK.
- `npm run web:build`: no leaks; 120 chunks. `npm run web:check` (headless Chrome, mock keychain,
  under the machine-wide browser lock): OK, no outside requests, no CSP violations, no page errors,
  axe-core clean in light and dark. Gzip: `dataset-index.js` 26.7 kB (budget 30), largest chunk us.js
  10.6 kB (budget 16), host.js 159.8 kB (175), view.html 98.5 kB (115), index.html 3.9 kB (6),
  120 chunks 280.2 kB; first load 195.3 kB (budget 200).

## Not done

- No rail links were sourced for the three cities (Iran and Iraq are not in the rail graph).
- No further cities: Yangon is next, blocked on the World Bank price level as above.
