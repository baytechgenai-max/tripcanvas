// A fixed three-city trip written out by hand, so the golden files do not move when the dataset
// does. Lisbon (west of the prime meridian), Madrid and Paris (east of it); a stop whose name has
// every XML special character; a sight with a closing note; a train leg with a change; a day with
// one stop (a pin and no route line) and a day with none (a travel day).
import type { DayPlan, PlannedStop, Trip } from '../src/types.js';

function stop(poiId: string, name: string, lat: number, lon: number, start: string, end: string, durationHours: number, costUSD: number, extra: Partial<PlannedStop> = {}): PlannedStop {
  return { poiId, name, lat, lon, category: 'culture', slot: 'morning', start, end, durationHours, costUSD, blurb: `${name}: go early.`, ...extra };
}

const days: DayPlan[] = [
  {
    day: 1,
    date: '2027-05-10',
    destinationId: 'lisbon',
    city: 'Lisbon',
    title: 'Alfama & Belem',
    walkKm: 4,
    costUSD: 16,
    stops: [
      stop('belem-tower', 'Belem Tower', 38.6916, -9.2160, '09:00', '10:30', 1.5, 8, { category: 'landmark' }),
      stop('jeronimos', 'Jeronimos Monastery', 38.6979, -9.2068, '11:00', '13:00', 2, 12, { slot: 'morning' }),
      stop('tasca', 'Tasca "Zé" & Sons <fado>', 38.7110, -9.1300, '19:30', '21:30', 2, 0, { category: 'food', slot: 'evening', neighborhood: 'Alfama', blurb: "Fado, tapas; book ahead - it's small." }),
    ],
  },
  {
    day: 2,
    date: '2027-05-11',
    destinationId: 'madrid',
    city: 'Madrid',
    title: 'Arrive in Madrid',
    walkKm: 1,
    costUSD: 3.5,
    note: 'Travel day: ease in with one sight.',
    travel: {
      fromId: 'lisbon',
      toId: 'madrid',
      from: 'Lisbon',
      to: 'Madrid',
      distanceKm: 502,
      mode: 'train',
      hours: 10.5,
      costUSD: 95,
      co2Kg: 20,
      via: ['Badajoz'],
    },
    stops: [stop('retiro', 'Retiro Park', 40.4153, -3.6845, '17:00', '19:00', 2, 3.5, { category: 'nature', slot: 'afternoon' })],
  },
  {
    day: 3,
    date: '2027-05-12',
    destinationId: 'madrid',
    city: 'Madrid',
    title: 'Museums',
    walkKm: 3,
    costUSD: 30,
    stops: [
      stop('prado', 'Prado Museum', 40.4138, -3.6921, '09:30', '12:30', 3, 15, { category: 'museum' }),
      stop('reina-sofia', 'Reina Sofia', 40.4082, -3.6945, '14:30', '17:00', 2.5, 15, { category: 'museum', slot: 'afternoon' }),
    ],
  },
  {
    day: 4,
    date: '2027-05-13',
    destinationId: 'paris',
    city: 'Paris',
    title: 'Travel day to Paris',
    walkKm: 0,
    costUSD: 0,
    note: 'Travel day: no sights planned.',
    travel: { fromId: 'madrid', toId: 'paris', from: 'Madrid', to: 'Paris', distanceKm: 1054, mode: 'flight', hours: 3.8, costUSD: 134, co2Kg: 190 },
    stops: [],
  },
  {
    day: 5,
    date: '2027-05-14',
    destinationId: 'paris',
    city: 'Paris',
    title: 'Left Bank',
    walkKm: 5,
    costUSD: 27,
    stops: [
      stop('louvre', 'Louvre Museum', 48.8606, 2.3376, '09:00', '12:00', 3, 22, { category: 'museum' }),
      stop('sainte-chapelle', 'Sainte-Chapelle', 48.8554, 2.3450, '13:00', '14:00', 1, 5, { category: 'landmark', slot: 'afternoon' }),
      stop('eiffel', 'Eiffel Tower', 48.8584, 2.2945, '17:00', '19:00', 2, 0, { category: 'landmark', slot: 'evening', blurb: 'Summit tickets sell out: book ahead.' }),
    ],
  },
];

export const mapsTrip = {
  kind: 'trip',
  id: 'fixture-lisbon-madrid-paris',
  title: 'Lisbon, Madrid & Paris in 5 days',
  totalDays: 5,
  travelers: 2,
  pace: 'balanced',
  startDate: '2027-05-10',
  endDate: '2027-05-14',
  cities: [
    { id: 'lisbon', name: 'Lisbon', country: 'Portugal', countryCode: 'PT', lat: 38.7223, lon: -9.1393, days: 1, tagline: 'Seven hills, trams and custard tarts.', bestMonths: [4, 5, 6, 9, 10] },
    { id: 'madrid', name: 'Madrid', country: 'Spain', countryCode: 'ES', lat: 40.4168, lon: -3.7038, days: 2, tagline: 'Late dinners and great museums.', bestMonths: [4, 5, 6, 9, 10] },
    { id: 'paris', name: 'Paris', country: 'France', countryCode: 'FR', lat: 48.8566, lon: 2.3522, days: 2, tagline: 'Boulevards, bread and the Louvre.', bestMonths: [4, 5, 6, 9, 10] },
  ],
  legs: [days[1].travel!, days[3].travel!],
  days,
  budget: {
    tier: 'mid',
    currency: 'USD',
    travelers: 2,
    total: 2000,
    perPerson: 1000,
    perPersonPerDay: 200,
    breakdown: { stay: 800, food: 600, localTransport: 100, activities: 150, intercity: 350 },
    byCity: [
      { id: 'lisbon', name: 'Lisbon', total: 500 },
      { id: 'madrid', name: 'Madrid', total: 700 },
      { id: 'paris', name: 'Paris', total: 800 },
    ],
    alternatives: { budget: 1200, mid: 2000, luxury: 4000 },
  },
  totals: { distanceKm: 1556, co2Kg: 210, stops: 9, walkKm: 13 },
  tips: ['Lisbon: Tram 28 is crowded; walk the hills instead.', 'Madrid: Dinner starts after 21:00.', 'Paris: Buy a Navigo pass for the week.'],
  warnings: ['Prado Museum is usually closed on Wednesdays, the day it is planned: swap it or check ahead.', 'Reina Sofia is usually closed on Tuesdays, the day it is planned: swap it or check ahead.'],
  request: { destinations: [{ query: 'Lisbon' }, { query: 'Madrid' }, { query: 'Paris' }], days: 5, travelers: 2, pace: 'balanced', interests: [], startDate: '2027-05-10', optimizeRoute: true, excludePois: [] },
} satisfies Trip;
