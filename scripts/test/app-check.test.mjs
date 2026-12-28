// `npm run check:app` (scripts/app-check.mjs): the rules offline, the protocol checks against a
// real SDK server in memory (a correct App passes everything) and against fake clients that each
// carry one defect (each defect is caught, with a fix). The render half is run by the gate on the
// built TripCanvas and on the generated skeleton (`npm run check:app`, `npm run skeleton:check`).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { McpServer, InMemoryTransport } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { protocolChecks } from '../app-check/checks.mjs';
import { parseArgs, report, writeOutputFile } from '../app-check.mjs';
import {
  MCP_APP_MIME,
  isDeclared,
  legacyUriProblem,
  limitGaps,
  overLimitArgs,
  sampleArgs,
  summarize,
  uiUriOf,
  viewReferences,
} from '../app-check/rules.mjs';

const byId = (findings, id) => findings.filter((f) => f.id === id);
const levelOf = (findings, id) => byId(findings, id).map((f) => f.level);

test('limitGaps names unbounded strings and lists, and accepts bounded ones', () => {
  const schema = {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 50 },
      note: { type: 'string' },
      mode: { type: 'string', enum: ['a', 'b'] },
      day: { type: 'string', format: 'date' },
      tags: { type: 'array', items: { type: 'string' } },
      stops: { type: 'array', maxItems: 3, items: { type: 'object', properties: { id: { type: 'string' } } } },
      where: { anyOf: [{ type: 'string', maxLength: 9 }, { type: 'array', items: { type: 'string', maxLength: 9 } }] },
    },
  };
  assert.deepEqual(limitGaps(schema).sort(), [
    'note: string without maxLength',
    'stops[].id: string without maxLength',
    'tags: list without maxItems',
    'tags[]: string without maxLength',
    'where: list without maxItems',
  ]);
  assert.deepEqual(limitGaps({ type: 'object', properties: { n: { type: 'number' } } }), []);
});

test('sampleArgs fills required fields from defaults, enums, unions and bounds', () => {
  const schema = {
    type: 'object',
    required: ['city', 'days', 'mode', 'when', 'list', 'flag'],
    properties: {
      city: { type: 'string', minLength: 6, maxLength: 8 },
      days: { type: 'integer', minimum: 2 },
      mode: { type: 'string', enum: ['train', 'fly'] },
      when: { anyOf: [{ type: 'null' }, { type: 'string', default: 'May' }] },
      list: { type: 'array', minItems: 1, items: { type: 'number', default: 7 } },
      flag: { type: 'boolean' },
      optional: { type: 'string' },
    },
  };
  assert.deepEqual(sampleArgs(schema), { city: 'Lisbon', days: 2, mode: 'train', when: 'May', list: [7], flag: false });
});

test('overLimitArgs goes one character over the first top-level string limit', () => {
  const schema = { type: 'object', properties: { n: { type: 'number' }, q: { anyOf: [{ type: 'string', maxLength: 4 }, { type: 'array' }] } } };
  const over = overLimitArgs(schema, { n: 1 });
  assert.equal(over.field, 'q');
  assert.equal(over.limit, 4);
  assert.deepEqual(over.args, { n: 1, q: 'xxxxx' });
  assert.equal(overLimitArgs({ type: 'object', properties: { q: { type: 'string' } } }), undefined);
});

test('viewReferences separates relative paths from outside URLs and ignores inline data', () => {
  const html = `<!doctype html><link rel="stylesheet" href="/assets/app.css"><link rel="canonical" href="/x">
    <script type="module" src="./main.js"></script><script src="https://cdn.example.com/lib.js"></script>
    <img src="data:image/png;base64,AAAA"><img src='//img.example.org/a.png'><style>@import url("https://fonts.example.net/f.css");</style>
    <a href="/not-loaded">link</a>`;
  const refs = viewReferences(html);
  assert.deepEqual(refs.relative.sort(), ['./main.js', '/assets/app.css']);
  assert.deepEqual(refs.absolute.sort(), ['https://cdn.example.com/lib.js', 'https://fonts.example.net/f.css', 'https://img.example.org/a.png']);
  assert.deepEqual(viewReferences('<script>const a = 1</script><div>hi</div>'), { absolute: [], relative: [] });
});

// In the wild (2026-12-20): open-mcp-apps 0.10.1 ships a view whose inline script has the comment
// "the inline code after a <script src=react> expects React": a tag in script text loads nothing.
test('viewReferences counts only real tags, not tags in script or style text or in comments', () => {
  const html = `<!doctype html><title>a <img src="/t.png"></title>
    <script type="module">// the inline code after a <script src=react> expects React
      const tpl = '<link rel="stylesheet" href="/x.css">'; /* @import url("https://no.example.com/a.css"); */</script>
    <!-- <script src="./old.js"></script> -->
    <textarea><img src="/typed.png"></textarea>
    <style>/* @import url("https://commented.example.com/c.css"); */ .a { color: red } @import url("https://fonts.example.net/f.css");</style>
    <script src="./real.js"></script><img src="https://img.example.org/a.png">`;
  const refs = viewReferences(html);
  assert.deepEqual(refs.relative, ['./real.js']);
  assert.deepEqual(refs.absolute.sort(), ['https://fonts.example.net/f.css', 'https://img.example.org/a.png']);
  // An unclosed script swallows the rest of the document, as in a browser.
  assert.deepEqual(viewReferences('<script>let a = 1; <img src="/x.png">'), { absolute: [], relative: [] });
});

test('isDeclared matches exact hosts and *.domain wildcards only', () => {
  assert.ok(isDeclared('https://api.example.com/x', ['https://api.example.com']));
  assert.ok(isDeclared('https://a.b.example.com/x', ['*.example.com']));
  assert.ok(!isDeclared('https://example.com.evil.net/x', ['*.example.com']));
  assert.ok(!isDeclared('https://other.com/x', ['https://api.example.com']));
  assert.ok(!isDeclared('not a url', ['*']));
});

test('uiUriOf reads the nested key and the older flat key', () => {
  assert.equal(uiUriOf({ _meta: { ui: { resourceUri: 'ui://a/v.html' } } }), 'ui://a/v.html');
  assert.equal(uiUriOf({ _meta: { 'ui/resourceUri': 'ui://b/v.html' } }), 'ui://b/v.html');
  assert.equal(uiUriOf({}), undefined);
});

test('legacyUriProblem: the deprecated flat key alone or disagreeing is a problem; mirrored by registerAppTool it is not', () => {
  const URI = 'ui://a/v.html';
  assert.equal(legacyUriProblem({ name: 't', _meta: { ui: { resourceUri: URI } } }), undefined);
  assert.equal(legacyUriProblem({ name: 't', _meta: { ui: { resourceUri: URI }, 'ui/resourceUri': URI } }), undefined);
  assert.match(legacyUriProblem({ name: 't', _meta: { 'ui/resourceUri': URI } }).text, /^t declares its view only under the deprecated _meta\["ui\/resourceUri"\]/);
  assert.match(legacyUriProblem({ name: 't', _meta: { ui: { resourceUri: URI }, 'ui/resourceUri': 'ui://a/old.html' } }).text, /two different views/);
  assert.equal(legacyUriProblem({ name: 't' }), undefined);
});

/** A correct App, built with the real SDK and ext-apps helpers, served in memory. */
async function goodApp() {
  const server = new McpServer({ name: 'good-app', version: '1.0.0' });
  const URI = 'ui://good-app/view.html';
  registerAppTool(
    server,
    'show_word',
    {
      title: 'Show a word',
      description: 'Shows a word in a card.',
      inputSchema: z.object({ word: z.string().max(20), tags: z.array(z.string().max(10)).max(3).optional() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: URI } },
    },
    async ({ word }) => ({ content: [{ type: 'text', text: `The word is ${word}.` }], structuredContent: { word } }),
  );
  server.registerTool(
    'count',
    { description: 'Counts letters.', inputSchema: z.object({ word: z.string().max(20) }), annotations: { readOnlyHint: true } },
    async ({ word }) => ({ content: [{ type: 'text', text: String(word.length) }] }),
  );
  registerAppResource(server, 'View', URI, {}, async () => ({
    contents: [{ uri: URI, mimeType: RESOURCE_MIME_TYPE, text: '<!doctype html><title>v</title><script type="module">document.title = "ok"</script>' }],
  }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test('a correct App built with the SDK passes every protocol check', async () => {
  const client = await goodApp();
  try {
    const { findings } = await protocolChecks(client);
    const s = summarize(findings);
    assert.equal(s.fail, 0, report(findings));
    assert.equal(s.warn, 0, report(findings));
    for (const id of ['ui-tool', 'view-mime', 'view-listed', 'view-self-contained', 'view-size', 'tool-description', 'tool-annotations', 'input-limits', 'tool-call', 'text-fallback', 'structured-content', 'oversized-input']) {
      assert.deepEqual(levelOf(findings, id), ['pass'], `${id}: ${report(findings)}`);
    }
    // registerAppTool writes the deprecated flat key next to the new one: that is not flagged.
    const { tools } = await client.listTools();
    assert.equal(tools.find((t) => t.name === 'show_word')._meta['ui/resourceUri'], 'ui://good-app/view.html');
    assert.deepEqual(byId(findings, 'ui-legacy-key'), []);
    assert.match(byId(findings, 'oversized-input')[0].title, /show_word\.word at 21 characters \(limit 20\) refused/);
  } finally {
    await client.close();
  }
});

/** A fake client: one tool with a UI, its view, and a handler, each overridable to add a defect. */
function fakeClient({ tool = {}, view = {}, listed = true, call } = {}) {
  const URI = 'ui://fake/view.html';
  const t = {
    name: 'show',
    description: 'Shows it.',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', required: ['q'], properties: { q: { type: 'string', maxLength: 10 } } },
    _meta: { ui: { resourceUri: URI } },
    ...tool,
  };
  const content = { uri: URI, mimeType: MCP_APP_MIME, text: '<!doctype html><p>hi</p>', ...view };
  const defaultCall = ({ arguments: args }) =>
    String(args.q ?? '').length > 10
      ? { isError: true, content: [{ type: 'text', text: 'q: at most 10 characters' }] }
      : { content: [{ type: 'text', text: `got ${args.q}` }], structuredContent: { q: args.q } };
  return {
    calls: [],
    async listTools() {
      return { tools: [t] };
    },
    async listResources() {
      return { resources: listed ? [{ uri: URI, name: 'v' }] : [] };
    },
    async readResource() {
      return { contents: [content] };
    },
    async callTool(params) {
      this.calls.push(params);
      return (call ?? defaultCall)(params);
    },
  };
}

test('the fake baseline passes, so each case below adds exactly one defect', async () => {
  const { findings } = await protocolChecks(fakeClient());
  const s = summarize(findings);
  assert.deepEqual([s.fail, s.warn], [0, 0], report(findings));
});

test('each defect is caught at the right level, with a fix', async () => {
  const cases = [
    ['no UI on any tool', { tool: { _meta: {} } }, 'ui-tool', 'fail'],
    ['wrong MIME type', { view: { mimeType: 'text/html' } }, 'view-mime', 'fail'],
    ['view not listed', { listed: false }, 'view-listed', 'warn'],
    ['relative script', { view: { text: '<!doctype html><script type="module" src="/assets/index.js"></script>' } }, 'view-self-contained', 'fail'],
    ['undeclared CDN', { view: { text: '<script src="https://cdn.example.com/x.js"></script>' } }, 'view-self-contained', 'fail'],
    ['huge view', { view: { text: `<p>${'x'.repeat(1_600_000)}</p>` } }, 'view-size', 'warn'],
    ['no description', { tool: { description: '' } }, 'tool-description', 'warn'],
    ['no annotations', { tool: { annotations: undefined } }, 'tool-annotations', 'warn'],
    ['no input limit', { tool: { inputSchema: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } } } }, 'input-limits', 'warn'],
    ['no text content', { call: () => ({ content: [], structuredContent: { q: 1 } }) }, 'text-fallback', 'fail'],
    ['no structuredContent', { call: () => ({ content: [{ type: 'text', text: 'hi' }] }) }, 'structured-content', 'warn'],
    ['limit published, not enforced', { call: ({ arguments: a }) => ({ content: [{ type: 'text', text: `got ${a.q}` }], structuredContent: {} }) }, 'oversized-input', 'fail'],
    [
      'refusal echoes the flood',
      { call: ({ arguments: a }) => (a.q.length > 10 ? { isError: true, content: [{ type: 'text', text: `bad: ${a.q.repeat(500)}` }] } : { content: [{ type: 'text', text: 'ok' }], structuredContent: {} }) },
      'oversized-input',
      'warn',
    ],
    ['only the deprecated _meta["ui/resourceUri"]', { tool: { _meta: { 'ui/resourceUri': 'ui://fake/view.html' } } }, 'ui-legacy-key', 'warn'],
    ['deprecated key disagrees with _meta.ui.resourceUri', { tool: { _meta: { ui: { resourceUri: 'ui://fake/view.html' }, 'ui/resourceUri': 'ui://fake/old.html' } } }, 'ui-legacy-key', 'warn'],
    ['tool call throws', { call: () => { throw new Error('boom'); } }, 'tool-call', 'fail'],
  ];
  for (const [name, setup, id, level] of cases) {
    const { findings } = await protocolChecks(fakeClient(setup));
    const hits = byId(findings, id);
    assert.ok(hits.some((f) => f.level === level), `${name}: expected ${id} ${level}\n${report(findings)}`);
    for (const f of hits.filter((h) => h.level === level)) assert.ok(f.fix.length > 20, `${name}: ${id} has no fix`);
  }
});

test('a CDN declared in _meta.ui.csp is accepted', async () => {
  const { findings } = await protocolChecks(
    fakeClient({ view: { text: '<script src="https://cdn.example.com/x.js"></script>', _meta: { ui: { csp: { resourceDomains: ['https://cdn.example.com'] } } } } }),
  );
  assert.deepEqual(levelOf(findings, 'view-self-contained'), ['pass']);
});

test('--call arguments are used instead of generated ones', async () => {
  const client = fakeClient();
  await protocolChecks(client, { calls: { show: { q: 'Lisbon' } } });
  assert.deepEqual(client.calls[0].arguments, { q: 'Lisbon' });
  assert.equal(client.calls[1].arguments.q.length, 11, 'the oversized probe builds on the given arguments');
});

// A destructive tool (destructiveHint: true) is never called with made-up arguments by default:
// the check would delete or change the developer's real data (QA 2026-12-19, B-3).
test('a tool that declares destructiveHint: true is called only when named in --call or with --allow-destructive', async () => {
  const destructive = { tool: { name: 'delete_all', annotations: { destructiveHint: true } } };
  const spared = fakeClient(destructive);
  const { findings } = await protocolChecks(spared);
  assert.deepEqual(spared.calls, [], 'not called, not probed');
  const skip = byId(findings, 'tool-call');
  assert.deepEqual(skip.map((f) => f.level), ['skip']);
  assert.match(skip[0].title, /delete_all not called: it declares destructiveHint: true/);
  assert.match(skip[0].detail, /--call delete_all=<json>.*--allow-destructive/);
  assert.deepEqual(levelOf(findings, 'oversized-input'), ['skip']);
  assert.equal(summarize(findings).fail, 0);

  const named = fakeClient(destructive);
  const n = await protocolChecks(named, { calls: { delete_all: { q: 'one' } } });
  assert.deepEqual(named.calls.map((c) => c.arguments), [{ q: 'one' }], 'called once with the given arguments, no oversized probe');
  assert.deepEqual(levelOf(n.findings, 'tool-call'), ['pass']);
  assert.deepEqual(levelOf(n.findings, 'oversized-input'), ['skip']);

  const allowed = fakeClient(destructive);
  const a = await protocolChecks(allowed, { allowDestructive: true });
  assert.equal(allowed.calls.length, 2, 'generated call and oversized probe');
  assert.deepEqual(levelOf(a.findings, 'oversized-input'), ['pass']);

  // Entrypoints: a host opens the tool with {}; the check does not, for a destructive tool.
  const ep = fakeClient({ tool: { name: 'delete_all', annotations: { destructiveHint: true }, inputSchema: { type: 'object', properties: {} }, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'global' }] } } } });
  const e = await protocolChecks(ep);
  assert.deepEqual(ep.calls, []);
  assert.deepEqual(levelOf(e.findings, 'entrypoints'), ['skip']);
  // Only the explicit hint counts: readOnlyHint false alone is not destructive.
  const plain = fakeClient({ tool: { name: 'delete_all', annotations: { readOnlyHint: false } } });
  await protocolChecks(plain);
  assert.ok(plain.calls.length >= 1);
});

test('the command line: stdio or URL, repeatable --call, clear errors', () => {
  const a = parseArgs(['--render', '--call', 'plan={"d":1}', '--', 'node', 'server.js', '--stdio']);
  assert.deepEqual([a.render, a.command, a.args, a.calls], [true, 'node', ['server.js', '--stdio'], { plan: { d: 1 } }]);
  assert.equal(parseArgs(['--url', 'http://127.0.0.1:3001/mcp']).url, 'http://127.0.0.1:3001/mcp');
  assert.throws(() => parseArgs([]), /either/);
  assert.throws(() => parseArgs(['--url', 'x', '--', 'node']), /either/);
  assert.throws(() => parseArgs(['--call', 'plan={bad', '--', 'node']), /not valid JSON/);
  assert.throws(() => parseArgs(['--nope', '--', 'node']), /unknown option/);
  assert.equal(parseArgs(['--', 'node']).allowDestructive, false);
  assert.equal(parseArgs(['--allow-destructive', '--', 'node']).allowDestructive, true);
});

test('--help, -h and --version answer with exit 0 and connect to nothing (the first thing a new user types)', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const { CHECKER } = await import('../app-check/rules.mjs');
  const { infoRequest } = await import('../app-check.mjs');
  const cli = fileURLToPath(new URL('../app-check.mjs', import.meta.url));
  for (const flag of ['--help', '-h']) {
    const r = spawnSync(process.execPath, [cli, flag], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 0, `${flag}: ${r.stderr}`);
    assert.match(r.stdout, /^Usage: node scripts\/app-check\.mjs/);
  }
  for (const flag of ['--version', '-v']) {
    const r = spawnSync(process.execPath, [cli, flag], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 0, `${flag}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), CHECKER.version);
  }
  // After `--`, the flags belong to the server's command, not to the check.
  assert.equal(infoRequest(['--', 'node', 'server.js', '--help']), undefined);
});

test('--calls reads a file of arguments per tool', () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-'));
  try {
    const file = join(dir, 'calls.json');
    writeFileSync(file, JSON.stringify({ plan: { d: 2 }, other: {} }));
    assert.deepEqual(parseArgs(['--calls', file, '--', 'node', 's.js']).calls, { plan: { d: 2 }, other: {} });
    writeFileSync(file, '[1]');
    assert.throws(() => parseArgs(['--calls', file, '--', 'node']), /want \{/);
    assert.throws(() => parseArgs(['--calls', join(dir, 'none.json'), '--', 'node']), /no such file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the command runs when started through a symlinked path (macOS /tmp is one)', async () => {
  const { spawnSync } = await import('node:child_process');
  const { symlinkSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'app-check-link-'));
  try {
    const scripts = fileURLToPath(new URL('..', import.meta.url));
    symlinkSync(scripts, join(dir, 'scripts'), 'dir');
    for (const entry of ['app-check.mjs', 'make-skeleton.mjs']) {
      const r = spawnSync(process.execPath, [join(dir, 'scripts', entry)], { encoding: 'utf8' });
      // With no arguments both print their usage and exit 2; a silent exit 0 means main never ran.
      assert.equal(r.status, 2, `${entry} through a symlink exited ${r.status}: ${r.stderr}`);
      assert.match(r.stderr, /Usage/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ext-apps 2.2.0 (2026-12-16): entrypoints on tools and display modes on views, checked only
// where an App declares them.
test('entrypoints: well-formed, on a UI tool, and the tool answers {} as a host opens it', async () => {
  const open = { inputSchema: { type: 'object', properties: { q: { type: 'string', maxLength: 10 } } } };
  const cases = [
    ['a global entrypoint the tool answers', { tool: { ...open, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'global' }] } } } }, 'pass'],
    ['a thread entrypoint plus an unknown type', { tool: { ...open, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'thread' }, { type: 'sidebar' }] } } } }, 'warn'],
    ['a malformed entry', { tool: { ...open, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'global' }, 'global'] } } } }, 'fail'],
    ['not a list', { tool: { ...open, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: { type: 'global' } } } } }, 'fail'],
    ['a required field the host cannot give', { tool: { _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'global' }] } } } }, 'fail'],
    ['the tool refuses {}', {
      tool: { ...open, _meta: { ui: { resourceUri: 'ui://fake/view.html', entrypoints: [{ type: 'global' }] } } },
      call: ({ arguments: a }) => (a.q ? { content: [{ type: 'text', text: 'ok' }], structuredContent: {} } : { isError: true, content: [{ type: 'text', text: 'Give q.' }] }),
    }, 'fail'],
  ];
  for (const [name, setup, level] of cases) {
    const { findings } = await protocolChecks(fakeClient(setup));
    assert.deepEqual(levelOf(findings, 'entrypoints'), [level], `${name}\n${report(findings)}`);
    if (level !== 'pass') assert.match(byId(findings, 'entrypoints')[0].fix, /entrypoints/);
  }
  const refused = await protocolChecks(fakeClient(cases[5][1]));
  assert.match(byId(refused.findings, 'entrypoints')[0].detail, /called with \{\} as a host opens it, it returned an error: Give q\./);
  // Nothing declared, nothing reported.
  assert.deepEqual(levelOf((await protocolChecks(fakeClient())).findings, 'entrypoints'), []);
});

test('display modes on the view resource: known modes, and the preferred one among them', async () => {
  const cases = [
    ['inline and fullscreen, preferring inline', { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'inline' }, 'pass'],
    ['an unknown mode', { availableDisplayModes: ['inline', 'sidebar'] }, 'warn'],
    ['an empty list', { availableDisplayModes: [] }, 'warn'],
    ['preferring a mode it does not list', { availableDisplayModes: ['inline'], preferredDisplayMode: 'pip' }, 'fail'],
    ['not a list', { availableDisplayModes: 'inline' }, 'fail'],
  ];
  for (const [name, ui, level] of cases) {
    const { findings } = await protocolChecks(fakeClient({ view: { _meta: { ui } } }));
    assert.deepEqual(levelOf(findings, 'display-modes'), [level], `${name}\n${report(findings)}`);
  }
  assert.deepEqual(levelOf((await protocolChecks(fakeClient())).findings, 'display-modes'), []);
});

// Round 13: coverage counts what was sent a tools/call. An app-only tool that declares entrypoints
// is called with {} (as a host opens it), so it counts as called and its --calls entry is not
// "unused"; without entrypoints it is reported as app-only, and its entry as a calls-unused skip.
test('coverage: an app-only tool opened with {} through its entrypoints counts as called', async () => {
  const app = { tool: { inputSchema: { type: 'object', properties: {} }, _meta: { ui: { resourceUri: 'ui://fake/view.html', visibility: ['app'], entrypoints: [{ type: 'global' }] } } } };
  const opened = fakeClient(app);
  const a = await protocolChecks(opened, { calls: { show: {} } });
  assert.deepEqual(opened.calls.map((c) => c.arguments), [{}]);
  assert.deepEqual(a.coverage, { tools: 1, called: 1, notCalled: [] });
  assert.equal(byId(a.findings, 'calls-unused').length, 0);
  const plain = fakeClient({ tool: { _meta: { ui: { resourceUri: 'ui://fake/view.html', visibility: ['app'] } } } });
  const p = await protocolChecks(plain, { calls: { show: { q: 'x' } }, callSources: { show: '--call' } });
  assert.deepEqual(plain.calls, []);
  assert.deepEqual(p.coverage.notCalled, [{ tool: 'show', reason: 'app-only', view: true }]);
  assert.equal(byId(p.findings, 'coverage').length, 0, 'an app-only tool is reported, not warned about');
  assert.deepEqual(byId(p.findings, 'calls-unused').map((f) => [f.level, f.title]), [['skip', '--call gives arguments for show, which the check does not call: only the view calls it (visibility: ["app"])']]);
});


test('--output refuses a symbolic link at the report path, so a planted link cannot redirect the write', async () => {
  const { lstatSync, readFileSync, symlinkSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'app-check-out-'));
  try {
    // A regular file (new or existing) is written as before.
    const plain = join(dir, 'report.json');
    writeOutputFile(plain, '{"a":1}\n');
    writeOutputFile(plain, '{"a":2}\n');
    assert.equal(readFileSync(plain, 'utf8'), '{"a":2}\n');
    const victim = join(dir, 'victim.txt');
    writeFileSync(victim, 'keep me\n');
    const link = join(dir, 'out.sarif');
    let linked = true;
    try {
      symlinkSync(victim, link, 'file');
    } catch (e) {
      linked = false; // Windows without developer mode cannot make symlinks.
      assert.ok(['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS', 'UNKNOWN'].includes(String(e?.code)), String(e?.code));
    }
    if (linked) {
      assert.throws(() => writeOutputFile(link, 'report'), /symbolic link/);
      assert.equal(readFileSync(victim, 'utf8'), 'keep me\n', 'the link target is untouched');
      assert.ok(lstatSync(link).isSymbolicLink(), 'the link is left as it was');
    }
    assert.throws(() => writeOutputFile(dir, 'report'), /not a regular file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
