#!/usr/bin/env node
// Self-test of the render half of `npm run check:app` (scripts/app-check/render.mjs): small views,
// each built with the real ext-apps App and carrying one defect, are loaded into the same
// AppBridge host, and each defect must come back at the right level. Needs Chrome, like the e2e.
// Usage: node scripts/app-check-selftest.mjs
//
// Timing: every wait is event-driven except the bound on a view that never connects, so the
// cases use the check's own default bounds (15 s for the handshake, 60 s for the host page to
// load), not tighter ones: a loaded machine makes the run slower, not red. One case pays the
// full 15 s ("never connects"). A run that cannot render at all (no Chrome) is reported as a
// failed case with the reason, not a stack trace.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { LOAD_TIMEOUT_MS, renderChecks } from './app-check/render.mjs';
import { descendants, isAlive } from './app-check/watch.mjs';
import { MCP_APP_MIME } from './app-check/rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** A view: the App SDK bundled with `body` (code that runs with `app`, `out` and `show` in scope). */
async function view(body, { connect = true, capabilities, after = '' } = {}) {
  const src = `
    import { App } from '@modelcontextprotocol/ext-apps';
    const out = document.createElement('p');
    document.body.append(out);
    const app = new App({ name: 'fixture', version: '0' }${capabilities ? `, ${JSON.stringify(capabilities)}` : ''});
    ${body}
    ${connect ? 'await app.connect();' : ''}
    ${after}
  `;
  const js = (
    await build({ stdin: { contents: src, resolveDir: root, loader: 'js' }, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', write: false, logLevel: 'silent' })
  ).outputFiles[0].text;
  return `<!doctype html><meta charset="utf-8"><body><script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script></body>`;
}

const good = `app.ontoolresult = (r) => { out.textContent = r.isError ? (r.content?.[0]?.text ?? 'error') : 'Word: ' + r.structuredContent.word; };`;
const result = { content: [{ type: 'text', text: 'The word is hi.' }], structuredContent: { word: 'hi' } };
const client = { async callTool() { return result; } };

// QA 2026-12-20: a second UI tool (count_words) whose result the view does not know. Each view
// shows "Loading…" on the tool's input, so the DOM changes whatever the result is.
const counted = { content: [{ type: 'text', text: '3 word(s).' }], structuredContent: { text: 'one two three', count: 3 } };
const second = [{ tool: 'count_words', args: { text: 'one two three' }, result: counted }];
const loading = `app.ontoolinput = () => { out.textContent = 'Loading…'; };`;
const wordOnly = `${loading} app.ontoolresult = (r) => { if (r.isError) { out.textContent = r.content?.[0]?.text ?? 'error'; return; } const w = r.structuredContent?.word; out.textContent = typeof w === 'string' ? 'Word: ' + w : 'The result could not be read.'; };`;
const both = `${loading} app.ontoolresult = (r) => { const s = r.structuredContent; out.textContent = r.isError ? (r.content?.[0]?.text ?? 'error') : typeof s?.word === 'string' ? 'Word: ' + s.word : typeof s?.count === 'number' ? s.count + ' words' : 'Unknown result.'; };`;

const cases = [
  ['a correct view', good, {}, { 'view-init': 'pass', 'view-render': 'pass', 'error-result': 'pass', 'view-network': 'pass', 'view-errors': 'pass', 'view-width': 'pass' }],
  // The official examples set app.onerror = console.error; the SDK catches a handler's exception and hands it there.
  ['throws on an error result', `app.onerror = console.error; app.ontoolresult = (r) => { const { word } = r.structuredContent; out.textContent = 'Word: ' + word; };`, {},
    { 'error-result': 'fail' }],
  ['logs an error result but does not show it', `app.ontoolresult = (r) => { if (r.isError) { console.error('Tool result error:', r); return; } out.textContent = 'Word: ' + r.structuredContent.word; };`, {},
    { 'error-result': 'warn' }],
  ['requests a relative path', `${good} fetch('/api/data').catch(() => {});`, {}, { 'view-network': 'fail' }],
  ['requests an undeclared outside URL', `${good} fetch('https://example.invalid/x').catch(() => {});`, {}, { 'view-network': 'fail' }],
  ['requests an outside URL its CSP declares', `${good} fetch('https://api.example.invalid/x').catch(() => {});`, { _meta: { ui: { csp: { connectDomains: ['https://api.example.invalid'] } } } },
    { 'view-network': 'pass' }],
  ['logs a console error while rendering', `${good} console.error('something broke');`, {}, { 'view-errors': 'fail' }],
  ['ignores the result', `app.ontoolresult = () => {};`, {}, { 'view-render': 'warn' }],
  ['never connects to the host', good, {}, { 'view-init': 'fail' }, { connect: false }],
  // 2026-12-20: the view loaded again in a phone-width frame (360 px) with a phone host's context.
  ['is wider than a phone (a fixed 800 px layout)', `${good} const w = document.createElement('div'); w.className = 'board'; w.style.width = '800px'; w.textContent = 'wide'; document.body.append(w);`, {},
    { 'view-width': 'warn', 'view-render': 'pass' }, { detail: { 'view-width': /^<div\.board> is 800 px wide and ends at 80\d px/ } }],
  ['scrolls a wide table inside its own box', `${good} const box = document.createElement('div'); box.style.overflowX = 'auto'; const t = document.createElement('div'); t.style.width = '800px'; t.textContent = 'wide'; box.append(t); document.body.append(box);`, {},
    { 'view-width': 'pass' }],
  // Every UI tool's result is drawn (opts.more) and judged on its own (opts.render: tool -> level, title).
  ['draws the first tool\'s result, shows its "could not read" state for the second\'s', wordOnly, {},
    { 'view-errors': 'pass' }, { more: second, render: { show_word: ['pass'], count_words: ['warn', /looks the same as for a result it cannot read/] } }],
  ['draws both tools\' results', both, {}, { 'view-errors': 'pass' }, { more: second, render: { show_word: ['pass'], count_words: ['pass'] } }],
  ['shows its "could not read" state for the only tool\'s result', `${loading} app.ontoolresult = (r) => { out.textContent = typeof r.structuredContent?.name === 'string' ? 'Hello ' + r.structuredContent.name : 'The result could not be read.'; };`, {},
    { 'view-render': 'warn' }, { render: { show_word: ['warn', /looks the same as for a result it cannot read/] } }],
  ['throws on the second tool\'s result', `app.onerror = console.error; ${loading} app.ontoolresult = (r) => { out.textContent = r.isError ? 'error' : 'Word: ' + r.structuredContent.word.toUpperCase(); };`, {},
    { 'view-errors': 'pass' }, { more: second, render: { show_word: ['pass'], count_words: ['warn', /threw while drawing count_words/] } }],
  ['tells the host it cannot draw the second tool\'s result', `${loading} app.ontoolresult = (r) => { const s = r.structuredContent; if (typeof s?.word === 'string') { out.textContent = 'Word: ' + s.word; return; } out.textContent = 'Got ' + JSON.stringify(s); app.sendLog({ level: 'error', data: 'unknown result' }); };`, {},
    {}, { more: second, render: { show_word: ['pass'], count_words: ['warn', /reported an error to the host/] } }],
  ['narrows its layout when the host says platform mobile', good, {}, { 'view-width': 'pass' },
    { after: `const w = document.createElement('div'); w.style.width = app.getHostContext()?.platform === 'mobile' ? '100%' : '800px'; w.textContent = 'adaptive'; document.body.append(w);` }],
  // ext-apps 2.2.0: view state and display modes, checked only when the view uses them.
  ['saves its state and loads again from it', good, {},
    { 'view-state': 'pass', 'view-errors': 'pass' },
    { after: `const saved = app.getHostContext()?.viewState; if (saved?.version === 1) out.dataset.restored = saved.word; await app.setViewState({ version: 1, word: 'hi' });` }],
  ['throws on the state it saved', good, {},
    { 'view-state': 'fail' },
    { after: `const saved = app.getHostContext()?.viewState; if (saved) out.textContent = saved.list.join(','); await app.setViewState({ version: 1, word: 'hi' });` }],
  ['declares display modes only in its capabilities', good, {}, { 'view-display-modes': 'warn' }, { capabilities: { availableDisplayModes: ['inline', 'fullscreen'] } }],
  ['declares the same display modes on the resource and in its capabilities', good, { uiMeta: { availableDisplayModes: ['fullscreen', 'inline'] } },
    { 'view-display-modes': 'pass' }, { capabilities: { availableDisplayModes: ['inline', 'fullscreen'] } }],
];

let failed = 0;
const t0 = performance.now();
// SELFTEST_ONLY=<text> runs only the cases whose name contains it (while working on one check).
const only = process.env.SELFTEST_ONLY;
for (const [name, body, contentExtra, expect, opts] of cases) {
  if (only && !name.includes(only)) continue;
  let findings = [];
  let got = {};
  try {
    const html = await view(body, opts);
    findings = await renderChecks({
      client,
      view: { html, uiMeta: contentExtra.uiMeta, content: { uri: 'ui://fixture/view.html', mimeType: MCP_APP_MIME, text: html, ...contentExtra } },
      tool: 'show_word',
      args: { word: 'hi' },
      result,
      more: (opts?.more ?? []).map((m) => ({ ...m, view: { html, content: { uri: 'ui://fixture/view.html', mimeType: MCP_APP_MIME, text: html } } })),
    });
    got = Object.fromEntries(findings.map((f) => [f.id, f.level]));
    for (const [tool, [level, re]] of Object.entries(opts?.render ?? {})) {
      const f = findings.filter((x) => x.id === 'view-render' && x.title.includes(`${tool}'s`));
      assert.equal(f.length, 1, `view-render for ${tool}: one line, got ${f.length}`);
      assert.equal(f[0].level, level, `view-render for ${tool}: expected ${level}, got ${f[0].level} (${f[0].title})`);
      if (re) assert.match(f[0].title, re);
    }
    for (const [id, level] of Object.entries(expect)) assert.equal(got[id], level, `${id}: expected ${level}, got ${got[id]}`);
    for (const [id, re] of Object.entries(opts?.detail ?? {})) assert.match(findings.find((f) => f.id === id)?.detail ?? '', re, `${id}: detail`);
    for (const f of findings) if (f.level === 'fail' || f.level === 'warn') assert.ok(f.fix, `${f.id} has no fix`);
    // A view that does not use a 2.2.0 feature gets no line for it.
    for (const id of ['view-state', 'view-display-modes']) if (!(id in expect)) assert.equal(got[id], undefined, `${id} reported for a view that does not use it`);
    console.log(`ok   ${name}: ${[...Object.entries(expect).map(([id, l]) => `${id} ${l}`), ...Object.entries(opts?.render ?? {}).map(([t, [l]]) => `${t} drawn ${l}`)].join(', ')}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}\n     ${JSON.stringify(got)}\n     ${findings.filter((f) => f.level !== 'pass').map((f) => `${f.id}: ${f.detail}`).join(' / ')}`);
  }
}
// End to end, the stranger's loop: an App with two UI tools (scripts/test/fixtures/two-tools-server.mjs)
// whose view draws only show_word's result. The CLI draws count_words's too (with its --call
// arguments) and warns, and --strict fails, saying why; once the view draws both, it passes.
const e2e = [
  ['the CLI on an App with two UI tools, the view drawing only one', wordOnly, 1,
    [/^WARN {2}The view does not draw count_words's result: it looks the same as for a result it cannot read$/m, /^ {6}fix: Handle count_words's result in `app.ontoolresult`/m,
      /^PASS {2}The view drew show_word's result in \d+ ms$/m, /^\d+ passed, 1 warning\(s\), 0 failed \u2014 all 2 tools called \(--strict: warnings fail\)$/m]],
  ['the CLI on the same App once the view draws both', both, 0,
    [/^PASS {2}The view drew show_word's result in \d+ ms$/m, /^PASS {2}The view drew count_words's result in \d+ ms$/m, /^\d+ passed, 0 warning\(s\), 0 failed \u2014 all 2 tools called \(--strict: warnings fail\)$/m]],
];
for (const [name, body, status, expect] of only ? [] : e2e) {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-two-'));
  let out = '';
  try {
    writeFileSync(join(dir, 'view.html'), await view(body));
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'app-check.mjs'), '--render', '--strict', '--call', 'count_words={"text":"one two three"}', '--',
      process.execPath, join(root, 'scripts', 'test', 'fixtures', 'two-tools-server.mjs')], { encoding: 'utf8', env: { ...process.env, APP_CHECK_VIEW: join(dir, 'view.html') } });
    out = `${r.stdout}\n${r.stderr}`;
    assert.equal(r.status, status, `exit ${r.status}, expected ${status}`);
    for (const re of expect) assert.match(r.stdout, re);
    console.log(`ok   ${name}: exit ${status}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}\n${out.split('\n').map((l) => `     ${l}`).join('\n')}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The same loop under --watch: the view is rebuilt to draw both results while the CLI watches it.
// The second run says it kept the browser of the first, and that the warning is fixed; Ctrl+C
// leaves no browser or server behind. Waits only on the CLI's output and exit.
async function watchLoop() {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-watch-'));
  const file = join(dir, 'view.html');
  writeFileSync(file, await view(wordOnly));
  const cli = spawn(process.execPath, [join(root, 'scripts', 'app-check.mjs'), '--render', '--watch', file, '--call', 'count_words={"text":"one two three"}', '--',
    process.execPath, join(root, 'scripts', 'test', 'fixtures', 'two-tools-server.mjs')], { env: { ...process.env, APP_CHECK_VIEW: file }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  let out = '';
  let err = '';
  const exited = new Promise((r) => cli.once('exit', (code) => r(code)));
  const runsDone = (n) => new Promise((resolve, reject) => {
    const test = () => (out.match(/^Watching .* for changes/gm) ?? []).length >= n && (cli.stdout.off('data', test), resolve());
    cli.stdout.on('data', test);
    exited.then((code) => reject(new Error(`the CLI exited (${code}) before run ${n} ended`)));
    test();
  });
  cli.stdout.on('data', (d) => (out += d));
  cli.stderr.on('data', (d) => (err += d));
  try {
    await runsDone(1);
    assert.match(out, /^WARN {2}The view does not draw count_words's result/m);
    writeFileSync(file, await view(both));
    await runsDone(2);
    const two = out.slice(out.indexOf('--- Run 2:'));
    assert.match(two, /^MCP App check: two-tools 1\.0\.0 \(with --render, browser kept from run 1\)$/m);
    assert.match(two, /^Since run 1: 0 new, 1 fixed, 0 unchanged\n {2}- fixed {2}The view does not draw count_words's result/m);
    const browser = await descendants(cli.pid);
    assert.ok(browser.length > 0, 'the browser waits between runs');
    if (process.platform === 'win32') cli.send('mcp-app-check:stop');
    else cli.kill('SIGINT');
    assert.equal(await exited, 0, err);
    assert.deepEqual(browser.filter(isAlive), [], 'no browser process left after Ctrl+C');
    console.log('ok   --watch on the same App: the view rebuilt, the browser kept, the warning fixed, nothing left after Ctrl+C');
  } catch (e) {
    failed++;
    console.log(`FAIL --watch on the same App: ${e.message}\n${`${out}\n${err}`.split('\n').map((l) => `     ${l}`).join('\n')}`);
  } finally {
    if (cli.exitCode === null) cli.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
}
if (!only) await watchLoop();

// The check's own failure (its host page never loads; here a 1 ms bound) is an error the CLI turns
// into exit 2 and the --json error object, not an uncaught exception (QA 2026-12-19, B-5).
const total = only ? cases.filter(([name]) => name.includes(only)).length : cases.length + e2e.length + 2;
if (!only) try {
  const html = await view(good);
  const outcome = await renderChecks({
    client, view: { html, content: { uri: 'ui://fixture/view.html', mimeType: MCP_APP_MIME, text: html } }, tool: 'show_word', args: { word: 'hi' }, result, loadTimeoutMs: 1,
  }).then(() => 'resolved', (e) => e);
  assert.ok(outcome instanceof Error, `expected the check to report it could not run, got ${outcome}`);
  assert.equal(outcome.code, 'browser');
  assert.match(outcome.message, /host page did not load in Chrome within 1 ms/);
  assert.ok(LOAD_TIMEOUT_MS >= 30_000, 'the default load bound is generous');
  console.log('ok   the host page does not load in time: an error with code "browser" (exit 2 in the CLI)');
} catch (e) {
  failed++;
  console.log(`FAIL the host page does not load in time: ${e.message}`);
}
console.log(`\n${total - failed}/${total} cases in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (failed) process.exit(1);
console.log('APP-CHECK SELFTEST OK');
