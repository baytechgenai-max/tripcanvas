#!/usr/bin/env node
// Self-test of the render half of `npm run check:app` (scripts/app-check/render.mjs): small views,
// each built with the real ext-apps App and carrying one defect, are loaded into the same
// AppBridge host, and each defect must come back at the right level. Needs Chrome, like the e2e.
// Usage: node scripts/app-check-selftest.mjs
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { renderChecks } from './app-check/render.mjs';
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

const cases = [
  ['a correct view', good, {}, { 'view-init': 'pass', 'view-render': 'pass', 'error-result': 'pass', 'view-network': 'pass', 'view-errors': 'pass' }],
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
for (const [name, body, contentExtra, expect, opts] of cases) {
  const html = await view(body, opts);
  const findings = await renderChecks({
    client,
    view: { html, uiMeta: contentExtra.uiMeta, content: { uri: 'ui://fixture/view.html', mimeType: MCP_APP_MIME, text: html, ...contentExtra } },
    tool: 'show_word',
    args: { word: 'hi' },
    result,
    timeoutMs: 4000,
  });
  const got = Object.fromEntries(findings.map((f) => [f.id, f.level]));
  try {
    for (const [id, level] of Object.entries(expect)) assert.equal(got[id], level, `${id}: expected ${level}, got ${got[id]}`);
    for (const f of findings) if (f.level === 'fail' || f.level === 'warn') assert.ok(f.fix, `${f.id} has no fix`);
    // A view that does not use a 2.2.0 feature gets no line for it.
    for (const id of ['view-state', 'view-display-modes']) if (!(id in expect)) assert.equal(got[id], undefined, `${id} reported for a view that does not use it`);
    console.log(`ok   ${name}: ${Object.entries(expect).map(([id, l]) => `${id} ${l}`).join(', ')}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}\n     ${JSON.stringify(got)}\n     ${findings.filter((f) => f.level !== 'pass').map((f) => `${f.id}: ${f.detail}`).join(' / ')}`);
  }
}
console.log(`\n${cases.length - failed}/${cases.length} cases in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (failed) process.exit(1);
console.log('APP-CHECK SELFTEST OK');
