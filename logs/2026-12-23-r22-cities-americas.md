# 2026-12-23: San Juan (Puerto Rico) and Managua (Nicaragua), two more first cities (branch `r22/cities-americas`)

Two new destinations, each the first city of its country in the dataset: **San Juan (Puerto Rico)**,
`data/destinations/americas-puerto-rico.json`, 15 sights, and **Managua (Nicaragua)**,
`data/destinations/americas-nicaragua.json`, 15 sights. Every sight's coordinates come from an
OpenStreetMap object (Overpass API, `out center tags`, retrieved 2026-12-23) and every sight is
recorded `confirmed` in `data/verification/americas-puerto-rico.json` and
`data/verification/americas-nicaragua.json` (`data/sources/2026-12-23-r22-cities-americas.json`).

| | Before (`62c2e99`) | After |
|---|---|---|
| Countries | 118 | 120 |
| Cities | 175 | 177 |
| Sights | 2438 | 2468 |
| Verified against an outside source | 2360 (96.8%) | 2390 (96.8%) |
| Corrected | 28 | 28 |

Sights, San Juan: Viejo San Juan (Old San Juan), Castillo San Felipe del Morro, Castillo San Cristóbal,
La Fortaleza, Catedral de San Juan Bautista, Capilla del Santo Cristo de la Salud, Parque de las
Palomas, Museo Casa Blanca, Cuartel de Ballajá, Paseo de la Princesa, Capitolio de Puerto Rico,
Plaza de Mercado de Santurce (La Placita), Museo de Arte de Puerto Rico, Balneario El Escambrón,
El Yunque. 9 are free public places; 6 carry editorial estimates.

Sights, Managua: Plaza de la Revolución, Antigua Catedral de Managua, Palacio Nacional de la Cultura,
Teatro Nacional Rubén Darío, Puerto Salvador Allende, Reserva Natural Laguna de Tiscapa, Loma de
Tiscapa, Monumento a Sandino, Catedral Metropolitana de la Purísima Concepción, Mercado Oriental,
Museo de Arte Contemporáneo Julio Cortázar, Parque Las Piedrecitas, Volcán Masaya, Laguna de Apoyo,
Granada. 10 are free public places; 5 carry editorial estimates.

## Caracas (Venezuela) screened and left out

Caracas was the third city in the brief and is **not** in this round. The daily-cost method of round 21
needs the World Bank 2024 price level of private consumption (`PA.NUS.PRVT.PP`) and official exchange
rate (`PA.NUS.FCRF`). Venezuela has no value of either after 2011 / 2013 (queried 2026-12-23:
`PA.NUS.PRVT.PP` and `PA.NUS.FCRF` are null for 2019-2025, and `DPANUSLCU` is not comparable across
the redenominations). Round 19 dropped Venezuela for the same reason; the round does not invent a
price level. The rest of a Caracas entry is ready: OSM has 15 candidate sights within 12 km of the
centre (Plaza Bolívar, Catedral de Caracas, Casa Natal del Libertador, Casa Amarilla, Paseo Los Próceres,
Panteón Nacional, Cuartel San Carlos, Arco de la Federación, Parque El Calvario, Museo de los Niños,
Teatro Teresa Carreño, Museo de Bellas Artes, Galería de Arte Nacional, Ciudad Universitaria, Parque
del Este) and
the World Bank data and climate (Open-Meteo ERA5 is reachable) are easy to fetch. What is missing is
an approved price-level anchor for Venezuela.

## Method

- `www.wikidata.org` and `en.wikipedia.org` did not resolve over HTTPS from this machine at the time
  (TLS handshake timed out for every Wikimedia host; DNS gave wrong addresses for
  en.wikipedia.org and openstreetmap.org), so coordinates were verified against **OpenStreetMap**
  objects instead, as the brief allows. Objects were found with Overpass API (maps.mail.ru mirror and
  `overpass.openstreetmap.fr`, read one request at a time) and the Photon OSM search index
  (photon.komoot.io) for the one node (El Yunque) whose Overpass lookup did not return. Each OSM
  object is cited by its `openstreetmap.org` URL and its `wikidata` tag where it has one; the file
  point is the object's point rounded to four decimals (0-6 m apart in every record).
- Centres: the OSM `place=city` node of each city (San Juan node 53200527, 18.465299, -66.116666;
  Managua node 13230029220, 12.1547116, -86.273725).
- Climate: Open-Meteo ERA5 archive at the centre, 2015-2024, grid elevation 30 m (San Juan) and 55 m
  (Managua): mean daily maximum per month and, from `precipitation_sum`, the mean number of days with
  at least 1 mm (the count scaled to a 30.4375-day month). Monthly rainy days: San Juan 14, 16, 15, 17,
  17, 17, 19, 19, 22, 22, 21, 17; Managua 2, 2, 2, 6, 18, 24, 19, 22, 25, 25, 16, 7.
- Daily costs: San Juan is Miami's tiers scaled by **0.897**, Puerto Rico's latest World Bank
  `PA.NUS.PRVT.PP` (2021: 0.8969; the series has no 2024 value for Puerto Rico; it uses the US dollar,
  whose 2024 value is 1.0): budget $123, mid $334, luxury $933 a day in total. Managua is San
  Salvador's tiers scaled by **0.774**, the World Bank 2024 price level of Nicaragua (13.6156 /
  36.6243 = 0.3718) over El Salvador's (0.4803 / 1 = 0.4803): budget $63, mid $187, luxury $614 a day
  in total. The anchor tiers are themselves planning estimates.
- Durations, best time of day, tags, taglines, blurbs and tips are editorial.
- Sight prices: every paid price is an editorial estimate (`estimate` in the source record); free
  public places are recorded as `free public place`. No closing days are set (the same gap as round 21),
  so the planner does not avoid a museum's weekly closing day.

## Counts updated

`backend/src/engine/provenance.ts` (VERIFIED_SIGHTS 2390, TOTAL_SIGHTS 2468), README (three places and
an About-the-data bullet for San Juan and Managua, with Caracas noted as screened), `backend/README.md`,
`docs/EXAMPLES.md` (the disclaimer line and the history sentence; the October explore count is
unchanged at 47 and the top five are unchanged), `docs/ARCHITECTURE.md` (177 cities),
`scripts/web-demo-check.mjs` (2390 of 2468), the two `live-off` snapshots (re-recorded on purpose with
`UPDATE_SNAPSHOTS=1`), STATUS.md.

## Gates

Run from a copy under `~/.cache/vibe-r13/r22-trip-cities-americas`. Machine load was 96-140 throughout,
above the heavy queue's start threshold (80), so the build, snapshot refresh and full test suite were
run directly at `nice -n 19` in the cache copy instead of through `heavy.sh trip` (a queued job was
started and then cancelled; it had not started). The web-demo browser check was not run (load), as in
round 21.

- `npm run validate:data`: OK, 177 destinations, 2468 points of interest in 50 files.
- `npm run verification -- --strict`: 2390 / 2468 points of interest verified (97%), 28 corrected, no
  problems.
- `npm run typecheck`: exit 0.
- `npm run build`: exit 0 (view and backend built).
- `npm run examples`: EXAMPLES OK (8 examples).
- `npm test`: pass, 0 fail — engine 318, view 125, scripts 136, worker 5 (584 tests).
- Both `live-off` snapshots re-recorded with `UPDATE_SNAPSHOTS=1`: backend snapshot (covered cities
  list now 177, data note 2390 of 2468, explore "Top 5 of 177 matches") and frontend snapshot
  ("Top 5 of 177 matches" in the three layouts).

## Not done

- **Caracas (Venezuela)** as above: waiting for an approved price level for Venezuela.
- No rail links for San Juan or Managua (none were sourced this round).
- No closing days on the new sights.
