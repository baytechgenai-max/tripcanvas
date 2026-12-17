// The render half of `npm run check:app`: the App's own view inside the official AppBridge
// (scripts/e2e/host.ts) in headless Chrome, driven the way a chat host drives it. Needs Chrome
// (or set APP_CHECK_CHANNEL=chromium). Returns findings in the same shape as checks.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaredDomains, isDeclared } from './rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ERROR_TEXT = 'The tool failed (app-check error result).';
/** A logged JavaScript exception: the App SDK catches a handler's exception and logs it. */
const EXCEPTION = /\b(TypeError|ReferenceError|RangeError|SyntaxError)\b/;

function finding(id, level, title, detail = '', fix = '') {
  return { id, level, title, detail, fix: level === 'pass' || level === 'skip' ? '' : fix };
}

/**
 * `client` is a connected MCP client (the view's own calls go to it), `view` is { html, content }
 * from protocolChecks, `tool` / `args` / `result` one successful call of a tool that uses it.
 */
export async function renderChecks({ client, view, tool, args, result, timeoutMs = 15_000, verbose = false }) {
  const findings = [];
  const { chromium } = await import('playwright-core');
  // The published package ships the host prebuilt (host.js next to this file); in this repository
  // it is bundled from scripts/e2e/host.ts on the fly.
  const prebuilt = join(here, 'host.js');
  const hostJs = existsSync(prebuilt)
    ? readFileSync(prebuilt, 'utf8')
    : (
        await (await import('esbuild')).build({
          entryPoints: [resolve(here, '..', 'e2e', 'host.ts')],
          bundle: true,
          format: 'esm',
          platform: 'browser',
          target: 'es2022',
          write: false,
          logLevel: 'silent',
        })
      ).outputFiles[0].text;
  const hostHtml =
    '<!doctype html><meta charset="utf-8"><title>app-check host</title>' +
    '<body style="margin:0"><iframe id="view" style="width:100%;height:640px;border:0"></iframe>' +
    '<script type="module" src="/host.js"></script></body>';

  const web = createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/call') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const r = await client.callTool(JSON.parse(body), { timeout: timeoutMs });
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r));
      } else if (req.url === '/') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(hostHtml);
      else if (req.url === '/host.js') res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(hostJs);
      else if (req.url === '/view.html') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(view.html);
      else if (req.url === '/favicon.ico') res.writeHead(204).end();
      else res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500).end(String(e?.message ?? e));
    }
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${web.address().port}`;
  const OWN = new Set(['/', '/host.js', '/view.html', '/call', '/favicon.ico']);

  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.APP_CHECK_CHANNEL ?? 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    page.setDefaultTimeout(timeoutMs);
    const errors = []; // console errors and uncaught exceptions, in order
    const uncaught = []; // uncaught exceptions only
    const outside = [];
    const relative = [];
    page.on('pageerror', (e) => {
      errors.push(String(e).slice(0, 200));
      uncaught.push(String(e).slice(0, 200));
    });
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
    page.on('request', (r) => {
      const url = r.url();
      if (/^(data|blob|about):/.test(url)) return;
      if (url.startsWith(base)) {
        const path = new URL(url).pathname;
        if (!OWN.has(path)) relative.push(path);
      } else outside.push(url);
    });

    // 1. The view loads and completes the ui/initialize handshake with the host.
    const t0 = performance.now();
    await page.goto(`${base}/`);
    await page.waitForFunction(() => window.host);
    const ready = await page
      .evaluate((ms) => Promise.race([window.host.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]), timeoutMs)
      .catch(() => false);
    const initMs = performance.now() - t0;
    const frame = page.frames().find((f) => f.url().endsWith('/view.html'));
    if (!ready || !frame) {
      findings.push(
        finding('view-init', 'fail', 'The view never completed ui/initialize with the host', `waited ${(timeoutMs / 1000).toFixed(0)} s`,
          'Create the App with `new App(...)` from @modelcontextprotocol/ext-apps, register its handlers, then `await app.connect()`.'),
      );
      return findings;
    }
    findings.push(finding('view-init', 'pass', `The view loaded and connected to the host in ${initMs.toFixed(0)} ms`));

    // 2. The tool's input and result arrive: the view changes.
    const watch = () =>
      frame.evaluate(() => {
        window.__appCheck = { mutations: 0 };
        // The App SDK measures the page for auto-resize by restyling <html> and <body>: not a render.
        const own = (m) => m.type === 'attributes' && (m.target === document.documentElement || m.target === document.body);
        new MutationObserver((list) => (window.__appCheck.mutations += list.filter((m) => !own(m)).length)).observe(document, {
          subtree: true, childList: true, attributes: true, characterData: true,
        });
      });
    await watch();
    const t1 = performance.now();
    await page.evaluate(({ args, result }) => window.host.input(args).then(() => window.host.raw(result)), { args, result });
    const changed = await frame
      .waitForFunction(() => window.__appCheck.mutations > 0, null, { timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    const renderMs = performance.now() - t1;
    findings.push(
      changed
        ? finding('view-render', 'pass', `The view drew ${tool}'s result in ${renderMs.toFixed(0)} ms`)
        : finding('view-render', 'warn', `The view did not change within 5 s of ${tool}'s result`, 'no DOM change seen (a canvas-only view may still have drawn)',
            'Handle `app.ontoolresult` and draw from `result.structuredContent`.'),
    );

    // 3. An error result (what a host passes on when the call fails): shown, and nothing throws.
    const errorsBefore = errors.length;
    const uncaughtBefore = uncaught.length;
    await page.evaluate((text) => window.host.raw({ isError: true, content: [{ type: 'text', text }] }), ERROR_TEXT);
    const shown = await frame
      .waitForFunction((text) => (document.body?.innerText ?? '').includes(text), ERROR_TEXT, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    const logged = errors.slice(errorsBefore).filter((e) => !uncaught.slice(uncaughtBefore).includes(e));
    const threw = [...uncaught.slice(uncaughtBefore), ...logged.filter((e) => EXCEPTION.test(e))];
    if (threw.length) {
      findings.push(finding('error-result', 'fail', 'The view threw on an error result', threw.slice(0, 2).join(' | '),
        'An error result has `isError: true`, text content and no structuredContent: check for it before reading the data.'));
    } else if (!shown) {
      findings.push(finding('error-result', 'warn', 'The view does not show an error result',
        `the error text never appeared; the user sees the old or an empty view${logged.length ? ` (it logged: ${logged[0].slice(0, 120)})` : ''}`,
        'When `result.isError` is true, show its text instead of the last good result. Set `app.onerror = console.error`, or an exception in a handler is swallowed and this check cannot see it.'));
    } else findings.push(finding('error-result', 'pass', 'The view shows an error result as text and keeps running'));

    // 4. Network: what a real host's CSP would block, and paths that only exist on a dev server.
    const domains = declaredDomains(view.content);
    const blocked = [...new Set(outside)].filter((u) => !isDeclared(u, domains));
    if (relative.length) {
      findings.push(finding('view-network', 'fail', `The view requested ${new Set(relative).size} relative path(s)`, [...new Set(relative)].slice(0, 5).join(', '),
        'A ui:// resource has no origin: inline every asset into the one HTML file.'));
    } else if (blocked.length) {
      findings.push(finding('view-network', 'fail', `The view requested ${blocked.length} outside URL(s) its CSP does not declare`, blocked.slice(0, 5).join(', '),
        'Declare them in the resource\'s `_meta.ui.csp` (connectDomains / resourceDomains) or inline them; a host blocks them otherwise.'));
    } else if (outside.length) {
      findings.push(finding('view-network', 'pass', `The view requested ${new Set(outside).size} outside URL(s), all declared in its CSP`));
    } else findings.push(finding('view-network', 'pass', 'The view made no network requests outside its host'));

    // 5. Console errors and uncaught exceptions anywhere in the run.
    const other = errors.slice(0, errorsBefore);
    findings.push(
      other.length
        ? finding('view-errors', 'fail', `${other.length} console error(s) or uncaught exception(s) while rendering`, other.slice(0, verbose ? 50 : 3).join(' | '),
            'Run the check with --verbose to see every message, fix the first one, run again.')
        : finding('view-errors', 'pass', 'No console errors or uncaught exceptions'),
    );
    return findings;
  } finally {
    await browser?.close();
    await new Promise((r) => web.close(r));
  }
}
