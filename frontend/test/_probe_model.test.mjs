import { test } from 'node:test';
const { readModel } = await import('../src/ui/model.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');
const { exploreDestinations } = await import('../../backend/src/engine/search.ts');
const { allDestinations } = await import('../../backend/src/data.ts');
const dests = allDestinations();
function rng(seed){let a=seed;return()=>{a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
test('probe', () => {
  const stats = { warnings: 0, via: 0, stops: 0, tags: 0, reasons: 0, tips: 0, maxText: 0, rejected: 0, plans: 0, excl: 0 };
  const check = (o, label) => {
    const wire = JSON.parse(JSON.stringify(o));
    const m = readModel(wire);
    if (!m || 'error' in m) { stats.rejected++; if (stats.rejected < 6) console.log('REJECTED', label, m && m.error); }
  };
  const textMax = (o) => { let mx = 0; JSON.stringify(o, (k, v) => { if (typeof v === 'string' && v.length > mx) mx = v.length; return v; }); return mx; };
  // all pairs, both modes
  for (const a of dests) for (const b of dests) {
    if (a === b) continue;
    for (const travelMode of ['auto', 'train']) {
      const t = planTrip({ destinations: [a.id, b.id], travelMode, optimizeRoute: false });
      stats.plans++;
      for (const l of t.legs) stats.via = Math.max(stats.via, l.via?.length ?? 0, ...(l.alternatives ?? []).map((x) => x.via?.length ?? 0));
      check(t, `${a.id}-${b.id}`);
    }
  }
  const rand = rng(1213); const int = (n) => Math.floor(rand() * n); const pick = (xs) => xs[int(xs.length)];
  const tagsAll = [...new Set(dests.flatMap((d) => [...d.tags, ...d.pois.flatMap((p) => [p.category, ...p.tags])]))];
  for (let i = 0; i < 4000; i++) {
    const n = 1 + int(12);
    const shuffled = [...dests].sort(() => rand() - 0.5).slice(0, n);
    const days = rand() < 0.5 ? undefined : Math.max(n, int(61));
    const args = {
      destinations: shuffled.map((d) => rand() < 0.3 ? { query: d.name, days: 1 + int(rand() < 0.2 ? 60 : 8) } : d.name),
      days, pace: pick(['relaxed', 'balanced', 'packed']), style: rand() < 0.5 ? pick(['budget', 'mid', 'luxury']) : undefined,
      budgetUSD: rand() < 0.4 ? 100 + int(50000) : undefined,
      startDate: rand() < 0.6 ? `2027-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}` : undefined,
      month: rand() < 0.3 ? 1 + int(12) : undefined,
      travelMode: rand() < 0.5 ? 'train' : 'auto', travelers: 1 + int(12),
      interests: Array.from({ length: int(30) }, () => rand() < 0.8 ? pick(tagsAll) : 'zz' + int(1000)),
      optimizeRoute: rand() < 0.7,
      excludePois: rand() < 0.3 ? shuffled.flatMap((d) => d.pois.map((p) => p.id)).filter(() => rand() < 0.5) : undefined,
    };
    let t; try { t = planTrip(args); } catch (e) { if (e.name !== 'PlanError') throw e; continue; }
    stats.plans++;
    stats.warnings = Math.max(stats.warnings, t.warnings.length);
    stats.tips = Math.max(stats.tips, t.tips.length);
    stats.stops = Math.max(stats.stops, ...t.days.map((d) => d.stops.length));
    stats.excl = Math.max(stats.excl, t.request.excludePois.length);
    stats.maxText = Math.max(stats.maxText, textMax(t));
    check(t, JSON.stringify(args).slice(0, 200));
  }
  for (let i = 0; i < 2000; i++) {
    const r = exploreDestinations({ month: rand() < 0.7 ? 1 + int(12) : undefined, interests: Array.from({ length: int(40) }, () => rand() < 0.7 ? pick(tagsAll) : 'zz' + int(99)), maxDailyUSD: rand() < 0.5 ? 1 + int(600) : undefined, region: rand() < 0.4 ? pick(['asia','europe','americas','africa','middle-east','oceania']) : undefined, style: rand()<0.5? pick(['budget','mid','luxury']) : undefined, limit: 1 + int(24) }, dests);
    stats.tags = Math.max(stats.tags, ...r.results.map((x) => x.tags.length), 0);
    stats.reasons = Math.max(stats.reasons, ...r.results.map((x) => x.reasons.length), 0);
    stats.maxText = Math.max(stats.maxText, textMax(r));
    check(r, 'explore');
  }
  console.log(JSON.stringify(stats));
});
