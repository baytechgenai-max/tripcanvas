// The browser demo's page: a form where the AI model would be, the real view in an iframe behind
// the AppBridge host (scripts/e2e/host.ts), and a panel showing what the model gets back.
// Shared by `npm run demo` (the server runs in Node) and the static web demo
// (scripts/build-web-demo.mjs: the server runs in the tab). The ids are read by scripts/e2e-host.mjs
// and scripts/web-demo-check.mjs: keep #dest, #days, #japan, #october, #rail, #explore, #suggest, #compare, #status, #view.

/**
 * @param {{ inBrowser?: boolean, sights?: { verified: number, total: number }, rail?: { verified: number, total: number }, cities?: number, preload?: string[] }} [options]
 *   inBrowser: the static build, whose server runs in the page; it says so and loads host.js relatively.
 *   preload: files the page needs at once (the dataset index and the data chunk of the starter trip), fetched in parallel with host.js.
 */
export function demoPage({ inBrowser = false, sights, rail, cities, preload = [] } = {}) {
  const facts =
    sights && cities
      ? `${cities} cities and ${sights.total} sights; ${sights.verified} of the sights${rail ? ` and ${rail.verified} of ${rail.total} train connections` : ''} are checked against a published source, the rest are estimates`
      : 'planning estimates, not live prices';
  const intro = inBrowser
    ? `<p>The form stands in for the AI model. Below it is the real TripCanvas MCP App, and the real MCP server
    runs in this tab: the planner and the dataset are bundled into the page, so nothing you type leaves your browser.</p>`
    : `<p>The form stands in for the AI model. Everything below it is the real MCP App, talking to the real server.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TripCanvas demo${inBrowser ? ': the reference MCP App, in your browser' : ''}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%23c2410c'/%3E%3Cpath d='M2 16h28M16 2c5 4 5 24 0 28M16 2c-5 4-5 24 0 28' stroke='%23fff' stroke-width='2' fill='none'/%3E%3C/svg%3E">
<meta name="description" content="Plan a trip on a live globe. TripCanvas is an open-source MCP App: an offline travel planner that renders inside AI chats. This demo runs it in a plain web page.">
<style>
  :root { color-scheme: light dark; --bg: #f6f5f2; --card: #fff; --fg: #1c1b19; --fg2: #5f5d57; --line: #e4e2dc; --accent: #c2410c; --code: #efede8; }
  @media (prefers-color-scheme: dark) { :root { --bg: #151514; --card: #1e1d1b; --fg: #f2f0ea; --fg2: #a8a59c; --line: #3b3a36; --accent: #ff8a4c; --code: #262522; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { max-width: 820px; margin: 0 auto; padding: 16px 12px 40px; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  p { color: var(--fg2); margin: 0 0 12px; }
  form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 10px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
  label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--fg2); }
  label.wide { grid-column: 1 / -1; }
  input { font: inherit; color: var(--fg); background: transparent; border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; min-width: 0; }
  .row { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  button { font: inherit; font-weight: 600; border: 0; border-radius: 999px; padding: 7px 16px; cursor: pointer; background: var(--accent); color: #fff; }
  @media (prefers-color-scheme: dark) { button { color: #1c1b19; } }
  button.alt { background: transparent; color: var(--fg); border: 1px solid var(--line); }
  #status { color: var(--fg2); font-size: 13px; }
  iframe { display: block; width: 100%; height: 900px; border: 1px solid var(--line); border-radius: 12px; margin-top: 12px; background: var(--card); }
  details { margin-top: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px; }
  summary { cursor: pointer; font-weight: 600; }
  pre { white-space: pre-wrap; word-break: break-word; background: var(--code); border-radius: 8px; padding: 8px; margin: 6px 0 4px; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; max-height: 320px; overflow: auto; }
  .small { font-size: 12px; margin: 8px 0 0; }
  input:focus-visible, input:focus-within, button:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  /* Phones (and any touch screen): 44 px touch targets. */
  @media (max-width: 520px), (pointer: coarse) {
    input, button { min-height: 44px; }
    summary { padding: 12px 0; }
  }
</style>
</head>
<body>
<main>
  <h1>${inBrowser ? 'TripCanvas, the reference MCP App' : 'TripCanvas demo'}</h1>
  ${intro}
  <form id="f">
    <label class="wide">Cities, comma separated<input id="dest" value="Tokyo, Kyoto, Osaka" required></label>
    <label>Days<input id="days" type="number" min="1" max="60" value="8"></label>
    <label>Travelers<input id="trav" type="number" min="1" max="12" value="2"></label>
    <label>Budget, USD<input id="budget" type="number" min="1" value="4000"></label>
    <label>Start date<input id="start" type="date"></label>
    <label class="wide">Interests, comma separated<input id="int" value="food"></label>
    <div class="row">
      <button type="submit">Plan trip</button>
      <button type="button" class="alt" id="explore">Where should I go?</button>
      <button type="button" class="alt" id="suggest">Suggest a trip</button>
      <button type="button" class="alt" id="compare">Compare two trips</button>
      <button type="button" class="alt" id="japan">8 days in Japan</button>
      <button type="button" class="alt" id="october">October in Europe</button>
      <button type="button" class="alt" id="rail">Rail through Europe</button>
      <span id="status" role="status"></span>
    </div>
  </form>
  <details id="model">
    <summary>What the model sees</summary>
    <p class="small">Every tool result has two halves: plain text for the model (and for hosts without MCP Apps), and
    <code>structuredContent</code> that only the view reads. When you change something in the view, it tells the model with
    <code>ui/update-model-context</code>.</p>
    <p class="small" id="model-meta">No result yet.</p>
    <pre id="model-text"></pre>
    <p class="small" id="context-meta">The view has not updated the model's context yet.</p>
    <pre id="context-text" hidden></pre>
  </details>
  <iframe id="view" title="TripCanvas" sandbox="allow-scripts"></iframe>
  <p class="small">Data: ${facts}. Check prices, opening days and timetables before you travel.</p>
  <p class="small">Open source (MIT): <a href="https://github.com/baytechgenai-max/tripcanvas" rel="noopener">TripCanvas on GitHub</a>. Fork it to build your own MCP App. The same repository holds <a href="https://github.com/baytechgenai-max/tripcanvas#check-your-mcp-app-in-one-command" rel="noopener">mcp-app-check</a>, which tests any MCP App server the way a host would.</p>
</main>
<script>
  window.HOST_THEME = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  window.HOST_SAVE = true;
  window.HOST_AUTOSIZE = true;
</script>
${inBrowser ? preload.map((href) => `<link rel="modulepreload" href="${href}">\n`).join('') : ''}<script type="module" src="${inBrowser ? 'host.js' : '/host.js'}"></script>
<script type="module">
  const el = (id) => document.getElementById(id);
  const val = (id) => el(id).value.trim();
  const list = (id) => val(id).split(',').map((s) => s.trim()).filter(Boolean);
  const status = (text) => { el('status').textContent = text; };
  const kb = (s) => (new TextEncoder().encode(s).length / 1024).toFixed(1) + ' kB';
  window.addEventListener('host:result', (e) => {
    const { name, result } = e.detail;
    const text = (result.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\\n');
    const structured = result.structuredContent ? JSON.stringify(result.structuredContent) : '';
    el('model-meta').textContent = name + (result.isError ? ' (error)' : '') + ': text ' + kb(text) + (structured ? ', structuredContent ' + kb(structured) + ' (for the view only)' : '');
    el('model-text').textContent = text;
  });
  window.addEventListener('host:context', (e) => {
    const blocks = (e.detail && e.detail.content) || [];
    el('context-meta').textContent = 'The view last told the model:';
    el('context-text').hidden = false;
    el('context-text').textContent = blocks.map((b) => b.text || '').join('\\n');
  });
  async function bridge() {
    while (!window.host) await new Promise((r) => setTimeout(r, 50));
    await window.host.ready;
    return window.host;
  }
  function planArgs() {
    const a = { destinations: list('dest') };
    if (val('days')) a.days = Number(val('days'));
    if (val('trav')) a.travelers = Number(val('trav'));
    if (val('budget')) a.budgetUSD = Number(val('budget'));
    if (val('start')) a.startDate = val('start');
    if (list('int').length) a.interests = list('int');
    return a;
  }
  async function run(name, args) {
    status('Working...');
    try {
      const failed = await (await bridge()).show(name, args);
      status(failed ? 'The server returned an error (see the view).' : '');
    } catch (e) {
      status(String(e.message || e));
    }
  }
  el('f').addEventListener('submit', (e) => { e.preventDefault(); run('plan_trip', planArgs()); });
  el('explore').addEventListener('click', () => {
    const month = val('start') ? Number(val('start').slice(5, 7)) : new Date().getMonth() + 1;
    run('explore_destinations', { month, interests: list('int'), limit: 8 });
  });
  // Where should I go? for a month, length, party and budget: the view draws a card per
  // suggestion and each card's Plan this trip button plans that destination.
  el('suggest').addEventListener('click', () => {
    const month = val('start') ? Number(val('start').slice(5, 7)) : new Date().getMonth() + 1;
    const a = { month };
    if (val('days')) a.days = Number(val('days'));
    if (val('trav')) a.travellers = Number(val('trav'));
    if (val('budget')) a.budget = Number(val('budget'));
    if (list('int').length) a.interests = list('int');
    run('suggest_trip', a);
  });
  // Compare two trips: the form's trip (A) against the same cities for two days fewer on the
  // budget tier (B). The view draws both side by side, A minus B, with the differences highlighted.
  el('compare').addEventListener('click', () => {
    const a = planArgs();
    const b = { destinations: a.destinations, travellers: a.travelers, style: 'budget' };
    if (a.days) b.days = Math.max(1, a.days - 2);
    if (a.startDate) b.startDate = a.startDate;
    if (a.interests) b.interests = a.interests;
    run('compare_trips', { a, b });
  });
  // Starter buttons fill the form, plan at a good time of year, and adopt the day count.
  async function preset(cities, month, extra) {
    el('dest').value = cities.join(', ');
    const year = new Date().getFullYear() + 1;
    const start = new Date(Date.UTC(year, month - 1, 1));
    while (start.getUTCDay() !== 5) start.setUTCDate(start.getUTCDate() + 1);
    el('start').value = start.toISOString().slice(0, 10);
    // No total days: let each city have its ideal stay, then show that count in the form.
    el('days').value = '';
    status('Working...');
    try {
      const h = await bridge();
      const args = { ...planArgs(), ...(extra || {}) };
      await h.show('plan_trip', args);
      const result = await h.showJson('plan_trip', args);
      if (result.isError) status(result.content[0].text);
      else {
        el('days').value = String(result.structuredContent.totalDays);
        status('');
      }
    } catch (e) {
      status(String(e.message || e));
    }
  }
  // The button promises 8 days, so it asks for 8 (the ideal stays would add up to 12).
  el('japan').addEventListener('click', () => preset(['Tokyo', 'Kyoto', 'Osaka'], 4, { days: 8 }));
  el('october').addEventListener('click', () => preset(['Lisbon', 'Barcelona', 'Rome'], 10));
  el('rail').addEventListener('click', () => preset(['Madrid', 'Paris', 'Rome'], 10, { travelMode: 'train' }));
  // A shared trip (the page's #t=..., from "plan --share") is planned by the view itself, so the
  // starter trip is not asked for: it would only replace the shared one. A link that does not
  // decode leaves sharedTrip unset and the starter trip runs as usual, with no message about it.
  bridge().then((h) => {
    if (h.sharedTrip) status('Showing the shared trip.');
    else run('plan_trip', planArgs());
  });
</script>
</body>
</html>`;
}
