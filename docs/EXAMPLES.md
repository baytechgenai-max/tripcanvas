# What the text looks like

These are real outputs from the built server, captured through MCP calls on 2026-12-03 (the `explore_destinations` block refreshed on 2026-12-21, when 20 cities were added and again when 14 more were, and the train block's last lines on 2026-12-21, when the train times were sourced). They are
what a host shows when it does no rendering at all; with MCP Apps the same data drives the globe and
itinerary view. Costs and times are planning estimates, not live prices. Each text result ends with
a one-line note saying so (1879 of 1929 sights and 71 of 71 train connections checked against a
published source; the rest unverified estimates); the blocks below leave that line out.

## `plan_trip`: 4 days in Lisbon, 10 May 2027, two travelers, food lovers, $2,000

```
4 days in Lisbon for 2 (balanced pace, mid budget).
Estimated total: $1,192, about $149 per person per day.
Day 1 - Lisbon: Belem & Graca. 09:00 Jeronimos Monastery; 10:45 Belem Tower; 12:00 Pasteis de Belem; 18:00 Miradouro da Senhora do Monte
Day 2 - Lisbon: Martim Moniz, Alfama & more. 09:00 Tram 28; 10:10 Alfama; 13:20 Sao Jorge Castle; 20:00 Bairro Alto
Day 3 - Lisbon: Sintra. 09:30 Sintra and Pena Palace. Day trip: leave Lisbon by about 08:45 (about 0.5 h each way).
Day 4 - Lisbon: Baixa, Estrela & more. 09:00 Praca do Comercio and Baixa; 10:50 Estrela Basilica and Garden; 13:15 Carmo Convent; 14:35 National Tile Museum (Museu Nacional do Azulejo); 18:00 Time Out Market
```

Notice how it behaves: the Sintra excursion gets its own day, a closed sight is not scheduled on
its closing day when dates are known, and the evenings go to viewpoints and food streets.

## `explore_destinations`: October, food and history, at most $120 per person per day

```
Top 5 of 37 matches for October:
1. Jaipur, India. Strong for food, history. October is prime season. About $76/day per person, under your $120 cap. Highlights: Amber Fort, Hawa Mahal, City Palace.
2. Hanoi, Vietnam. Strong for food, history. October is prime season. About $81/day per person, under your $120 cap. Highlights: Old Quarter, Temple of Literature, Ho Chi Minh Mausoleum.
3. Tunis, Tunisia. Strong for food, history. October is prime season. About $88/day per person, under your $120 cap. Highlights: Medina of Tunis, Zitouna Mosque, Souk El Attarine.
4. Fez, Morocco. Strong for food, history. October is prime season. About $96/day per person, under your $120 cap. Highlights: Fes el-Bali Medina, Bou Inania Madrasa, Al-Attarine Madrasa.
5. Belgrade, Serbia. Strong for food, history. October is prime season. About $113/day per person, under your $120 cap. Highlights: Zemun, Belgrade Fortress, Skadarlija.
```

## `plan_trip`: Madrid, Paris and Rome by train

```
10 days: Madrid → Paris → Rome for 2 (balanced pace, mid budget).
Estimated total: $4,618, about $231 per person per day.
Day 1 - Madrid: Paseo del Prado, Retiro & more. 09:00 Thyssen-Bornemisza Museum; 11:15 Retiro Park; 18:00 Gran Via
Day 2 - Madrid: Palacio & Centro. 09:00 Royal Palace of Madrid; 11:40 Plaza Mayor; 13:45 Puerta del Sol; 18:00 Mercado de San Miguel
Day 3 - Madrid: Paseo del Prado, Atocha & more. 09:00 Prado Museum; 13:15 Reina Sofia Museum; 18:00 Templo de Debod
Day 4 - Paris: Open day in Paris [train from Madrid via Barcelona, about 10.6 h]. Travel day: arrive from Madrid and settle in.
Day 5 - Paris: 1st arrondissement, Ile de la Cite & more. 09:00 Louvre Museum; 13:45 Sainte-Chapelle; 14:55 Notre-Dame Cathedral; 18:00 Canal Saint-Martin
Day 6 - Paris: Tuileries, 6th arrondissement & more. 09:00 Musee de l'Orangerie; 10:50 Luxembourg Gardens; 13:35 Musee d'Orsay; 16:25 Marche des Enfants Rouges
Day 7 - Paris: Champs-Elysees, Montmartre & more. 09:00 Arc de Triomphe; 10:25 Sacre-Coeur and Montmartre; 14:20 Pantheon and the Latin Quarter; 18:00 Eiffel Tower
Day 8 - Rome: Piazza di Spagna [train from Paris via Milan, about 11.7 h]. 20:45 Spanish Steps and Pincio Terrace
Day 9 - Rome: Monti, Centro Storico & more. 09:00 Colosseum and Roman Forum; 13:45 Pantheon; 14:30 Capitoline Museums; 18:00 Trevi Fountain
Day 10 - Rome: Vatican, Centro Storico & more. 09:00 Vatican Museums and Sistine Chapel; 13:40 St Peter's Basilica; 15:25 Piazza Navona; 18:00 Trastevere
Notes: Madrid to Paris is a long haul (about 10.6 h door to door). Paris to Rome is a long haul (about 11.7 h door to door).
Both train times are taken from published journey times.
```

`travelMode: "train"` takes the train on every leg that has one (this route would fly by default);
arrival days start after the journey, so a train that gets in at dinner time leaves the day open
or keeps only an evening sight. Each leg also carries the flight as the alternative, with its time,
price and CO2, so a host can show both. Train times come from a graph of direct services, each
timed by the fastest regular service a published source states (all 59; the record is
`data/sources/2026-12-21-rail.json`), plus 45 minutes per change and half an hour to and from the
stations; a leg that changes trains names where (`via`). Neither Madrid to Paris nor Paris to Rome
has a through train: Madrid to Paris is 10.6 h via Barcelona and $159 by rail against 3.8 h and $134
by air, with about a quarter of the CO2 (47 kg against 190 kg). The notes flag both legs as long
hauls, and the last line says the train times are sourced: every link on both routes cites a
published journey time, so `structuredContent.dataQuality` has `railTimesVerified: true` and
`trainTimes: { total: 2, verified: 2 }`. A train time with no timetable behind it would get `false` and a line naming the leg that is an
estimate; none of the 59 links is in that state now (Lisbon to Madrid has no through train, and is
timed as a rail trip with changes via Badajoz from Seat61's 2027 timetable).

## `export_trip`: two days in Kyoto as Markdown

```markdown
# 2 days in Kyoto

2027-04-12 to 2027-04-13 · 2 travelers · balanced pace · mid budget

## Budget

**$570** total, $285 per person, $143 per person per day.

| Item | Estimate |
|---|---:|
| Stay | $160 |
| Food | $220 |
| Local transport | $48 |
| Activities | $142 |

## Itinerary

### Day 1 - Kyoto: Fushimi, Higashiyama & more (2027-04-12)

- **09:00-11:30** Fushimi Inari Taisha (free): Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.
```

The same tool with `format: "ics"` returns a calendar with one event per stop and an all-day event
for each journey between cities, with floating local times.

## `get_destination`: Kyoto (first lines)

```
Kyoto, Japan: A thousand years of temples, gardens and geisha lanes in Japan's old imperial capital.
Best months: March, April, May, October, November. Recommended stay: 2 to 4 days.
Per person per day (room shared by two): budget $67, mid $172, luxury $605.
Average highs by month (C): 9, 10, 14, 20, 25, 28, 32, 33, 29, 23, 17, 11. Rainy days: 7, 8, 11, 10, 11, 13, 13, 9, 11, 9, 7, 7.
Currency JPY; languages: Japanese; time zone Asia/Tokyo; airport KIX.

Sights:
- Fushimi Inari Taisha (temple, 2.5 h, free, best in the morning): Thousands of vermilion torii gates climbing Mt Inari; start before 8am, the full loop takes about two hours.
- Kinkaku-ji (Golden Pavilion) (temple, 1 h, $3.50, best in the morning): Zen temple whose top two floors are covered in gold leaf, reflected in a pond; a one-way path, about 45 minutes.
```

The full record (coordinates, tags, closing days) is in the tool's structured content.
