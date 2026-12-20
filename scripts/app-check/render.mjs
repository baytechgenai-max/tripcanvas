// The render half of `npm run check:app`: the App's own view inside the official AppBridge
// (scripts/e2e/host.ts) in headless Chrome, driven the way a chat host drives it. Needs Chrome
// (or set APP_CHECK_CHANNEL=chromium). Returns findings in the same shape as checks.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISPLAY_MODES, declaredDomains, isDeclared } from './rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ERROR_TEXT = 'The tool failed (app-check error result).';
/** A logged JavaScript exception: the App SDK catches a handler's exception and logs it. */
const EXCEPTION = /\b(TypeError|ReferenceError|RangeError|SyntaxError)\b/;
/** The view state (ext-apps 2.2.0) the check's host accepts: bytes of the state as compact JSON. */
export const VIEW_STATE_MAX_BYTES = 65_536;

/** The host page's script, run before host.js: offer view state, with `saved` handed back. */
function offerViewState(page, saved) {
  return page.addInitScript((offer) => {
    if (window === window.top) window.HOST_VIEW_STATE = offer;
  }, { maxBytes: VIEW_STATE_MAX_BYTES, saved });
}

/**
 * The phone-width pass: the view is loaded again in a frame this wide (a phone in portrait), with
 * the host context a phone host sends (`platform: "mobile"`, touch, no hover, the container's
 * width; MCP Apps' McpUiHostContext, ext-apps 2.2.0), and must not be wider than its frame.
 */
export const PHONE_WIDTH = 360;
export const PHONE_HEIGHT = 700;
export const PHONE_CONTEXT = {
  platform: 'mobile',
  deviceCapabilities: { touch: true, hover: false },
  containerDimensions: { width: PHONE_WIDTH, maxHeight: PHONE_HEIGHT },
};

function sameList(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function finding(id, level, title, detail = '', fix = '') {
  return { id, level, title, detail, fix: level === 'pass' || level === 'skip' ? '' : fix };
}

/** How long the check's own host page may take to load (event-driven: a fast machine waits ms). */
export const LOAD_TIMEOUT_MS = 60_000;

/**
 * The check itself could not run (no browser, its own host page never loaded): not a finding
 * about the App. The CLI turns it into the `--json` error object and exit 2. `code` is `browser`.
 */
export function cannotRun(code, message) {
  return Object.assign(new Error(message), { code, cannotRun: true });
}

function firstLine(e) {
  return String(e?.message ?? e).split('\n').find((l) => l.trim()) ?? String(e);
}

const CHROME_FIX = 'Install Google Chrome, or run `npx playwright-core install chromium` and set APP_CHECK_CHANNEL=chromium; or run without --render.';

/**
 * Open the check's host page (which then loads the view in its iframe). Waits for the host
 * script, not the page's load event, so a view whose outside requests never finish does not
 * look like a broken checker; the view's own handshake is timed separately.
 */
async function openHost(page, base, loadTimeoutMs) {
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: loadTimeoutMs });
    await page.waitForFunction(() => window.host, null, { timeout: loadTimeoutMs });
  } catch (e) {
    throw cannotRun('browser', `The check's own host page did not load in Chrome within ${loadTimeoutMs >= 1000 ? `${(loadTimeoutMs / 1000).toFixed(0)} s` : `${loadTimeoutMs} ms`} (is the machine overloaded?): ${firstLine(e)}`);
  }
}

/**
 * `client` is a connected MCP client (the view's own calls go to it), `view` is { html, content }
 * from protocolChecks, `tool` / `args` / `result` one successful call of a tool that uses it.
 */
export async function renderChecks({ client, view, tool, args, result, timeoutMs = 15_000, loadTimeoutMs = LOAD_TIMEOUT_MS, verbose = false }) {
  const findings = [];
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    throw cannotRun('browser', '--render needs the playwright-core package: npm install playwright-core (and Google Chrome).');
  }
  // In this repository the host is bundled from scripts/e2e/host.ts on the fly, so an edit to it
  // counts at once. The standalone package and an install from git (`npx github:...`, whose
  // `prepare` writes it) carry no host.ts, only the prebuilt host.js next to this file.
  const source = resolve(here, '..', 'e2e', 'host.ts');
  const prebuilt = join(here, 'host.js');
  const hostJs = !existsSync(source) && existsSync(prebuilt)
    ? readFileSync(prebuilt, 'utf8')
    : (
        await (await import('esbuild')).build({
          entryPoints: [source],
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
    const channel = process.env.APP_CHECK_CHANNEL ?? 'chrome';
    try {
      browser = await chromium.launch({ channel, headless: true });
    } catch (e) {
      throw cannotRun('browser', `Could not start the browser (channel "${channel}"): ${firstLine(e).replace(/\.?\s*$/, '.')} ${CHROME_FIX}`);
    }
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    page.setDefaultTimeout(timeoutMs);
    const errors = []; // console errors and uncaught exceptions, in order
    const uncaught = []; // uncaught exceptions only
    const outside = [];
    const relative = [];
    await offerViewState(page, null);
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
    await openHost(page, base, loadTimeoutMs);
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
    try {
      await afterInit({ page, frame, view, tool, args, result, errors, uncaught, outside, relative, browser, base, timeoutMs, loadTimeoutMs, verbose, findings });
    } catch (e) {
      if (e?.cannotRun) throw e;
      // The page with the view crashed or stopped answering after it connected: say so, keep
      // what was found, and let the run end normally.
      findings.push(finding('view-render', 'fail', `The render check stopped early: ${firstLine(e).slice(0, 120)}`, String(e?.message ?? e).slice(0, 300),
        'The page with the view crashed or stopped answering. Run again with --verbose; if it repeats, open the view in a browser and look for an endless loop or a crash.'));
    }
    return findings;
  } finally {
    await browser?.close().catch(() => {});
    await new Promise((r) => web.close(r));
  }
}

/** Steps 2 to 6, after the handshake: drawing, an error result, network, console, view state. */
async function afterInit({ page, frame, view, tool, args, result, errors, uncaught, outside, relative, browser, base, timeoutMs, loadTimeoutMs, verbose, findings }) {
  // Display modes (ext-apps 2.2.0): the resource's list is what hosts read before rendering; the
  // view's appCapabilities.availableDisplayModes is deprecated but should still carry the same
  // list for older hosts. Checked only when either declares modes.
  const appModes = (await page.evaluate(() => window.host.appCapabilities?.()?.availableDisplayModes ?? null).catch(() => null)) ?? undefined;
  const resModes = Array.isArray(view.uiMeta?.availableDisplayModes) ? view.uiMeta.availableDisplayModes : undefined;
  if (appModes || resModes) {
    const fix = 'Declare the modes on the resource (`_meta.ui.availableDisplayModes`, ext-apps 2.2.0), and pass the same list as `availableDisplayModes` in the App\'s capabilities (`new App(info, { availableDisplayModes })`) for hosts that do not read the resource yet.';
    if (appModes && !resModes) {
      findings.push(finding('view-display-modes', 'warn', `The view declares display modes ${appModes.join(', ')} only in its capabilities`, 'appCapabilities.availableDisplayModes is deprecated: hosts read the resource\'s _meta.ui before the view loads', fix));
    } else if (resModes && !appModes) {
      findings.push(finding('view-display-modes', 'warn', 'The view does not repeat its display modes in its capabilities', `the resource declares ${resModes.join(', ')}; hosts that do not read it yet see none`, fix));
    } else if (!sameList(appModes.filter((m) => DISPLAY_MODES.includes(m)), resModes.filter((m) => DISPLAY_MODES.includes(m)))) {
      findings.push(finding('view-display-modes', 'warn', 'The view\'s display modes differ from its resource\'s', `capabilities: ${appModes.join(', ')}; resource: ${resModes.join(', ')}`, fix));
    } else findings.push(finding('view-display-modes', 'pass', `The view and its resource declare the same display modes (${resModes.join(', ')})`));
  }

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
  // 6. View state (ext-apps 2.2.0): when the view saved state during the run, render it again
  // with that state handed back, as a host does after a reload. Checked only when it saves.
  const saves = await page.evaluate(() => window.host.viewStates ?? []).catch(() => []);
  if (saves.length) findings.push(await restoreCheck({ browser, base, saves, args, result, timeoutMs, loadTimeoutMs, verbose }));
  // 7. A phone-width frame: the view, loaded fresh at that width, fits in it.
  findings.push(await phoneWidthCheck({ browser, base, args, result, timeoutMs, loadTimeoutMs }));
}

/**
 * How far a view sticks out of its frame: the document's width against the frame's, and the
 * first element (in document order) that starts the overflow, for the detail. Runs in the view.
 */
function measureOverflow() {
  const d = document.documentElement;
  const frameWidth = d.clientWidth;
  const contentWidth = Math.max(d.scrollWidth, document.body?.scrollWidth ?? 0);
  let culprit = null;
  if (contentWidth > frameWidth + 1) {
    for (const el of document.body?.querySelectorAll('*') ?? []) {
      const r = el.getBoundingClientRect();
      const parent = el.parentElement?.getBoundingClientRect();
      if (r.width > 0 && r.right > frameWidth + 1 && (!parent || parent.right <= frameWidth + 1 || el.parentElement === document.body)) {
        const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
        culprit = { tag: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}`, width: Math.round(r.width), right: Math.round(r.right) };
        break;
      }
    }
  }
  return { frameWidth, contentWidth, culprit };
}

/** Load the view in a phone-width frame, draw the same result, and measure its width. */
async function phoneWidthCheck({ browser, base, args, result, timeoutMs, loadTimeoutMs }) {
  const fix = 'Let the layout shrink with its frame: no fixed widths over about 320 px, `max-width: 100%` on images, canvases and video, wide tables in a wrapper with `overflow-x: auto`, a canvas sized from its container (a ResizeObserver) rather than a constant. The host context says `platform: "mobile"` and gives `containerDimensions` on a phone.';
  const page = await browser.newPage({ viewport: { width: PHONE_WIDTH, height: PHONE_HEIGHT }, hasTouch: true });
  try {
    page.setDefaultTimeout(timeoutMs);
    await page.addInitScript((extra) => {
      if (window === window.top) window.HOST_CONTEXT = extra;
    }, PHONE_CONTEXT);
    await openHost(page, base, loadTimeoutMs);
    const ready = await page
      .evaluate((ms) => Promise.race([window.host.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]), timeoutMs)
      .catch(() => false);
    const frame = page.frames().find((f) => f.url().endsWith('/view.html'));
    if (!ready || !frame) return finding('view-width', 'skip', `Phone width not measured: the view did not connect again in a ${PHONE_WIDTH} px frame`);
    await page.evaluate(({ args, result }) => window.host.input(args).then(() => window.host.raw(result)), { args, result });
    // Let it draw: two frames, then a moment for layout that waits on a timer or a ResizeObserver.
    await frame.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 500)))));
    const m = await frame.evaluate(measureOverflow);
    if (m.contentWidth > m.frameWidth + 1) {
      const where = m.culprit ? `<${m.culprit.tag}> is ${m.culprit.width} px wide and ends at ${m.culprit.right} px` : 'the document is wider than its frame';
      return finding('view-width', 'warn', `The view is ${m.contentWidth} px wide in a ${m.frameWidth} px frame (phone width)`,
        `${where}; on a phone the user scrolls sideways or the host cuts it off`, fix);
    }
    return finding('view-width', 'pass', `The view fits a ${PHONE_WIDTH} px frame (phone width)`);
  } finally {
    await page.close().catch(() => {});
  }
}

/** Load the view again with the last state it saved, then draw the same result: it must not throw. */
async function restoreCheck({ browser, base, saves, args, result, timeoutMs, loadTimeoutMs, verbose }) {
  const saved = [...saves].reverse().find((v) => v && typeof v === 'object') ?? null;
  const bytes = Buffer.byteLength(JSON.stringify(saved ?? null));
  const fix = 'Read `app.getHostContext()?.viewState` after `connect()` and check its shape (keep a `version` field) before using it; a state saved by an older build of the view comes back too.';
  if (!saved) return finding('view-state', 'pass', `The view saved its state ${saves.length} time(s), last as null (cleared)`);
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  try {
    page.setDefaultTimeout(timeoutMs);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
    await offerViewState(page, saved);
    await openHost(page, base, loadTimeoutMs);
    const ready = await page
      .evaluate((ms) => Promise.race([window.host.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]), timeoutMs)
      .catch(() => false);
    if (!ready) return finding('view-state', 'fail', 'The view does not load again from the state it saved', `never completed ui/initialize with its saved state (${bytes} bytes) handed back`, fix);
    await page.evaluate(({ args, result }) => window.host.input(args).then(() => window.host.raw(result)), { args, result });
    // Give a restore that throws asynchronously (after a frame or a timer) a moment to surface.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 300))));
    if (errors.length) {
      return finding('view-state', 'fail', 'The view throws when it loads again from the state it saved', errors.slice(0, verbose ? 10 : 2).join(' | '), fix);
    }
    return finding('view-state', 'pass', `The view saved its state ${saves.length} time(s) (${bytes} bytes) and loads again from it without errors`);
  } finally {
    await page.close().catch(() => {});
  }
}
