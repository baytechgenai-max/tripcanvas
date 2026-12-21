#!/usr/bin/env node
// Summarises the dataset: destinations and sights by region, categories and tags, cost spread.
// Usage: node scripts/dataset-report.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'destinations');
const all = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const sights = all.flatMap((d) => d.pois);
const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
const show = (label, map, limit = 99) => {
  const rows = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  console.log(`${label.padEnd(18)} ${rows.map(([k, n]) => `${k} ${n}`).join(', ')}`);
};
const perPerson = (d, tier) => d.dailyCostUSD[tier].stay / 2 + d.dailyCostUSD[tier].food + d.dailyCostUSD[tier].transport + d.dailyCostUSD[tier].activities + (d.nightlyFeeUSD ?? 0);

console.log(`files      ${readdirSync(dir).filter((f) => f.endsWith('.json')).length}`);
console.log(`cities     ${all.length}`);
console.log(`sights     ${sights.length} (${(sights.length / all.length).toFixed(1)} per city)`);
show('by region', count(all.map((d) => d.region)));
show('by country', count(all.map((d) => d.country)));
show('categories', count(sights.map((p) => p.category)));
show('sight tags', count(sights.flatMap((p) => p.tags)));
show('city tags', count(all.flatMap((d) => d.tags)));
show('best times', count(sights.map((p) => p.bestTime)));
console.log(`closed days  ${sights.filter((p) => p.closedDays?.length).length} sights`);
console.log(`fixed hours  ${sights.filter((p) => p.startTime).length} sights`);
const tiers = ['budget', 'mid', 'luxury'].map((t) => {
  const xs = all.map((d) => perPerson(d, t)).sort((a, b) => a - b);
  return `${t} $${Math.round(xs[0])}–$${Math.round(xs[xs.length - 1])} (median $${Math.round(xs[Math.floor(xs.length / 2)])})`;
});
console.log(`per person/day ${tiers.join('; ')}`);
const months = count(all.flatMap((d) => d.bestMonths));
console.log(`best months  ${[...months.entries()].sort((a, b) => a[0] - b[0]).map(([m, n]) => `${m}:${n}`).join(' ')}`);
