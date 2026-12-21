// `--format sarif`: the report as SARIF 2.1.0, so the findings show up in GitHub code scanning
// (the Security tab and the pull request checks, through github/codeql-action/upload-sarif) and in
// any SARIF viewer. This is the standalone mcp-app-check's src/check/sarif.mjs; only the rule catalog
// (the checks this copy has) differs. No app-specific words: a skeleton copies this folder.
//
// References:
//   [SARIF]  OASIS, "Static Analysis Results Interchange Format (SARIF) Version 2.1.0", Committee
//            Specification (OASIS Standard, 2020-03-27; errata 01, 2023-08-15):
//            https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html
//            JSON schema: https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json
//   [GitHub] "SARIF support for code scanning", which properties code scanning reads and which it
//            needs (required, recommended, limits):
//            https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/sarif-support-for-code-scanning
//
// What is reported, and how:
//   - One rule per check id (`tool.driver.rules`: id, name, shortDescription, fullDescription,
//     help = the checker's one-sentence fix, defaultConfiguration.level, tags, precision,
//     problem.severity [GitHub: reportingDescriptor]). The whole catalog is always listed, so the
//     rule metadata does not change from run to run.
//   - One result per finding that is not a PASS. A PASS is "this habit holds": it is not a problem
//     to track, and a code scanning alert for it would be noise, so passes are not results (they
//     are counted in the run's properties.summary).
//   - level [SARIF 3.27.10]: FAIL is `error`, WARN is `warning`, a SKIP (something the check did
//     not do) and the `coverage` finding (tools the check never called) are `note`. `--strict`
//     changes the exit status, not the levels: the levels say how bad a finding is, the exit
//     status says whether the run failed. Every result keeps the checker's own level in
//     properties.checkLevel. `kind` stays at its default `fail`, which is the only kind a level
//     may accompany [SARIF 3.27.9].
//   - Locations. The checker reads a running server, not source files, so a finding has no line of
//     code. [GitHub] says "At least one location is required for code scanning to display a
//     result" and reads only the first one, with the file path relative to the repository root; a
//     result with only a logical location (the server, a tool) is not shown. So every result points
//     at one stable artifact, line 1 of the nearest package.json of the folder the check ran in
//     (the server's own package.json when the check runs in the server's folder), else the
//     server's entry file, else a package.json at the root. The logical location carries what the
//     finding is about (the server). Consequence, stated plainly in the README: an alert lives on
//     that file's first line, so it appears in the Security tab and in the pull request's "Code
//     scanning results" check, but not as an inline annotation in the diff unless line 1 of that
//     file is in the diff; the inline annotations are what `--format github` is for.
//   - partialFingerprints [SARIF 3.27.17, GitHub "Fingerprint generation"]: code scanning uses
//     `primaryLocationLineHash` to match a result across runs and commits. Without one the upload
//     action computes it from the file's line, which would change whenever package.json's first
//     line does and would be identical for every result. So we supply our own: a hash of the rule
//     id and the finding's title with its measurements (sizes, durations) taken out, with an
//     occurrence number (`<hash>:<n>`) for titles that repeat. The same server problem gives the
//     same fingerprint in every run; a different tool or view gives a different one.
//   - exit status is the same as in every other format: the caller decides it (exitCodeFor).
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { CHECKER, summarize } from './rules.mjs';

export const SARIF_VERSION = '2.1.0';
export const SARIF_SCHEMA = 'https://docs.oasis-open.org/sarif/sarif/v2.1.0/errata01/os/schemas/sarif-schema-2.1.0.json';
export const INFORMATION_URI = 'https://github.com/baytechgenai-max/mcp-app-check';

/** Overrides for the three fields a copy of the checker has to set for itself. */
const DEFAULTS = { informationUri: INFORMATION_URI };

/**
 * The checks, one rule each. `level` is the level a finding of the rule usually has (a result
 * can differ); `help` is the one-sentence fix, the same advice the findings carry. `area` becomes
 * a tag, so alerts can be filtered by it.
 */
export const RULES = {
  'ui-tool': { name: 'ToolDeclaresUi', area: 'tools', level: 'error', short: 'At least one tool declares an MCP Apps UI.', full: 'An MCP App is a tool whose `_meta.ui.resourceUri` points at a ui:// view. Without it no host shows a view; a tool that only declares ChatGPT\'s `openai/outputTemplate` renders in ChatGPT alone.', help: 'Point the tool at its view with `_meta: { ui: { resourceUri: "ui://<app>/view.html" } }` (registerAppTool from @modelcontextprotocol/ext-apps/server does it).' },
  'ui-legacy-key': { name: 'ToolUsesDeprecatedUriKey', area: 'tools', level: 'warning', short: 'A tool points at its view only with the deprecated _meta["ui/resourceUri"].', full: 'ext-apps 2.2.0 deprecates the flat key `_meta["ui/resourceUri"]` in favour of `_meta.ui.resourceUri`; a host that reads only the new key shows no view.', help: 'Move the view to `_meta: { ui: { resourceUri: "ui://<app>/view.html" } }` (registerAppTool writes both keys, which is fine).' },
  'view-read': { name: 'ViewReadable', area: 'view', level: 'error', short: 'The view resource can be read.', full: 'The ui:// resource a tool points at must be readable with resources/read. If reading it fails there is nothing for a host to render.', help: 'Register the view with registerAppResource so resources/read answers for its ui:// URI.' },
  'view-mime': { name: 'ViewMimeType', area: 'view', level: 'error', short: 'The view is served as text/html;profile=mcp-app.', full: 'MCP Apps hosts render only resources with the MIME type `text/html;profile=mcp-app`; the older ChatGPT type `text/html+skybridge` is not rendered by other hosts.', help: 'Serve the view with mimeType "text/html;profile=mcp-app" (RESOURCE_MIME_TYPE from @modelcontextprotocol/ext-apps/server).' },
  'view-listed': { name: 'ViewListed', area: 'view', level: 'warning', short: 'The view is in resources/list with the MCP Apps MIME type.', full: 'Reading a view works without listing it, but some hosts prefetch views from resources/list and decide from the listed MIME type which resources are views.', help: 'Register the view with registerAppResource so it appears in resources/list as "text/html;profile=mcp-app".' },
  'view-self-contained': { name: 'ViewSelfContained', area: 'view', level: 'error', short: 'The view loads nothing it does not declare.', full: 'A ui:// resource has no origin, so relative script, style and image paths load nothing, and the host\'s Content-Security-Policy blocks outside origins unless `_meta.ui.csp` declares them.', help: 'Build the view into one self-contained HTML file, or declare each outside origin in `_meta.ui.csp` (`resourceDomains`, `connectDomains`).' },
  'display-modes': { name: 'DisplayModesWellFormed', area: 'view', level: 'error', short: 'The view\'s display modes are well formed (ext-apps 2.2.0).', full: '`availableDisplayModes` must be a list of "inline", "fullscreen" and "pip", and `preferredDisplayMode` must be one of them.', help: 'List the modes the view supports in `_meta.ui.availableDisplayModes` ("inline", "fullscreen", "pip") and put `preferredDisplayMode` among them.' },
  'view-size': { name: 'ViewSize', area: 'view', level: 'warning', short: 'The view is not very large.', full: 'Every chat turn that shows the view loads it, so a view over about 1.5 MB makes each turn slow.', help: 'Inline less: drop unused dependencies, tree-shake and compress data; a minimal view is about 230 kB.' },
  'tool-description': { name: 'ToolDescribed', area: 'tools', level: 'warning', short: 'Every tool has a description.', full: 'The description is what the model reads to decide when to call a tool; without one the tool is chosen blind.', help: 'Give every tool a description saying what it does and when to use it.' },
  'tool-annotations': { name: 'ToolAnnotated', area: 'tools', level: 'warning', short: 'Every tool says whether it is read-only or destructive.', full: 'Hosts use `readOnlyHint`, `destructiveHint` and `openWorldHint` to decide whether to ask the user before a call.', help: 'Declare `annotations: { readOnlyHint: true }` (or destructiveHint / openWorldHint) on every tool.' },
  'input-limits': { name: 'InputBounded', area: 'tools', level: 'warning', short: 'Every string and list in a tool\'s input schema is bounded.', full: 'Hosts and models see the limits in the schema, and oversized input is refused at validation instead of reaching the server\'s code.', help: 'Bound every string and list in the input schema (zod `.max(n)`, Pydantic `Field(max_length=n)`).' },
  'tool-call': { name: 'ToolCallSucceeds', area: 'tools', level: 'error', short: 'A UI tool answers a call made with given or generated arguments.', full: 'The check calls each UI tool the model can call, with the arguments of `--call` / `--calls` or ones generated from the input schema; a protocol error or an error result means the tool, its result and its view went untested. A tool not called because it is destructive or behind authorization is a skip.', help: 'Pass real arguments with `--call <tool>=<json>` (or `--calls file.json`), or give the schema field an example the check and the model can read.' },
  'text-fallback': { name: 'TextFallback', area: 'tools', level: 'warning', short: 'The result has readable text content besides structuredContent.', full: 'Hosts without MCP Apps show only the text, and it is what the model reasons over; a result with no content at all shows and tells nothing (the specification says a tool MUST return a meaningful content array).', help: 'Return a readable summary in `content` as well as `structuredContent`.' },
  'structured-content': { name: 'StructuredContent', area: 'tools', level: 'warning', short: 'The result carries the view\'s data in structuredContent.', full: 'A view that has to parse text meant for the model breaks when the wording changes.', help: 'Return the data the view draws in `structuredContent`.' },
  entrypoints: { name: 'EntrypointsWellFormed', area: 'tools', level: 'error', short: 'The tool\'s _meta.ui.entrypoints are well formed (ext-apps 2.2.0).', full: 'A host opens an entrypoint by calling the tool with `{}`, so the list must hold objects with a "global" or "thread" type on a tool with a UI, and the tool must accept `{}`.', help: 'Declare `_meta.ui.entrypoints` as a list of `{ type: "global" }` or `{ type: "thread" }` on a tool with a UI and make the tool answer `{}`.' },
  'oversized-input': { name: 'OversizedInputRefused', area: 'tools', level: 'error', short: 'A tool refuses input over its published limit, quickly and briefly.', full: 'The check sends a string longer than the schema\'s maxLength; the tool must refuse it within a second and under 4 KB, not accept it or echo the input back.', help: 'Add a limit (`.max(n)`) to the field so validation refuses it, and keep the error short without echoing the input.' },
  coverage: { name: 'ToolCoverage', area: 'coverage', level: 'note', short: 'Some UI tools were never called, so their results and views went untested.', full: 'A UI tool the model can call was not called because it declares destructiveHint or answered 401, so the run says nothing about it. This is a note: a gap in what was checked, not a defect.', help: 'Give real arguments in `--calls` (with the server on throwaway data), pass `--allow-destructive`, or pass `--header "Authorization: Bearer <token>"`.' },
  'calls-unknown-tool': { name: 'CallsForUnknownTool', area: 'coverage', level: 'warning', short: 'An arguments entry names a tool the server does not list.', full: 'Arguments in `--call` / `--calls` for a tool the server does not list are not used, so the tool falls back to generated arguments; the usual cause is a renamed tool.', help: 'Rename the entry to the tool\'s current name, or remove it.' },
  'calls-unused': { name: 'CallsNotUsed', area: 'coverage', level: 'note', short: 'An arguments entry is for a tool the check does not call.', full: 'App-only tools and tools without a view are not called by the check, so their entries in `--calls` are not used.', help: 'Remove the entry, or leave it for a run that calls the tool.' },
  'view-init': { name: 'ViewInitializes', area: 'render', level: 'error', short: 'The view completes ui/initialize with the host.', full: 'With `--render` the view is loaded in headless Chrome under the official AppBridge and must finish the ui/initialize handshake; a view that never does is a blank frame in every host.', help: 'Create the App with `new App(...)` from @modelcontextprotocol/ext-apps, register its handlers, then `await app.connect()`.' },
  'view-display-modes': { name: 'ViewDisplayModes', area: 'render', level: 'warning', short: 'The view repeats its resource\'s display modes in its capabilities.', full: 'The App\'s `availableDisplayModes` capability should match the ones the resource declares in `_meta.ui`: hosts that do not read the resource yet see none, and declaring them only in the capabilities is deprecated.', help: 'Declare the modes on the resource (`_meta.ui.availableDisplayModes`) and pass the same list in the App\'s capabilities (`new App(info, { availableDisplayModes })`).' },
  'view-render': { name: 'ViewDrawsResult', area: 'render', level: 'warning', short: 'The view draws each UI tool\'s result.', full: 'With `--render` the view is sent the tool\'s result in the official AppBridge and must change what it shows; a view that throws, reports an error, draws nothing or looks as it does for an unreadable result shows an empty or wrong frame in chat.', help: 'Handle the tool\'s result in `app.ontoolresult` and draw the fields its `structuredContent` has, telling the results of several tools apart by those fields.' },
  'error-result': { name: 'ViewShowsErrorResult', area: 'render', level: 'error', short: 'The view shows an error result as text and keeps running.', full: 'A tool result with `isError: true` has text content and no structuredContent; a view that reads the data without checking throws, or shows nothing.', help: 'Check `isError` (and that `structuredContent` exists) before reading the data, and show the error text.' },
  'view-network': { name: 'ViewNetwork', area: 'render', level: 'error', short: 'The view requests only what its CSP declares.', full: 'The view\'s relative paths load nothing in a ui:// resource, and requests to outside origins are blocked unless `_meta.ui.csp` declares them.', help: 'Inline the asset, or declare its origin in `_meta.ui.csp` (`resourceDomains`, `connectDomains`).' },
  'view-errors': { name: 'ViewRunsWithoutErrors', area: 'render', level: 'error', short: 'The view logs no console error or uncaught exception.', full: 'An uncaught exception or a console error while the view loads and draws the result is a defect the user sees as a broken frame.', help: 'Fix the error the finding quotes; run again with `--render --verbose` to see every one.' },
  'view-state': { name: 'ViewRestoresState', area: 'render', level: 'error', short: 'The view loads again from the state it saved.', full: 'A view that saves a view state must load again from it without throwing, including a state an older build of the view saved.', help: 'Read `app.getHostContext()?.viewState` after `connect()` and check its shape (keep a `version` field) before using it.' },
  'view-width': { name: 'ViewFitsPhoneWidth', area: 'render', level: 'warning', short: 'The view fits a 360 px wide frame.', full: 'On a phone host the view must not be wider than its frame; otherwise the user scrolls sideways or the host cuts it off.', help: 'Let the layout shrink with its frame (no fixed widths over about 320 px, `max-width: 100%` on images and canvases, wide tables in an `overflow-x: auto` wrapper).' },
};

/** Checks that are a note whatever level the finding has: a gap in what was checked. */
const NOTE_RULES = new Set(['coverage']);

/** The SARIF level of a finding (see the header): fail error, warn warning, skip and coverage note. null for a pass. */
export function sarifLevel(finding) {
  if (finding.level === 'pass') return null;
  if (finding.level === 'fail') return 'error';
  if (finding.level === 'skip' || NOTE_RULES.has(finding.id)) return 'note';
  return 'warning';
}

/** A title without its measurements (sizes, durations), so a size that moves does not make a new alert. */
export function stableTitle(title) {
  return String(title ?? '')
    .replace(/\d[\d,]*(?:\.\d+)?\s?(?:ms|kB|KB|MB|bytes|B|s)\b/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `<hash>:<n>` fingerprints for each result, n counting repeats of the same hash from 1. */
function fingerprintsFor(results) {
  const seen = new Map();
  return results.map((f) => {
    const key = `${f.id}\n${stableTitle(f.title)}`;
    const full = createHash('sha256').update(key).digest('hex');
    const n = (seen.get(full) ?? 0) + 1;
    seen.set(full, n);
    return { primaryLocationLineHash: `${full.slice(0, 16)}:${n}`, 'mcpAppCheckFinding/v1': `${full}:${n}` };
  });
}

const stripTicks = (s) => s.replaceAll('`', '');

function ruleDescriptor(id, meta) {
  const level = meta.level;
  return {
    id,
    name: meta.name,
    shortDescription: { text: meta.short },
    fullDescription: { text: meta.full },
    help: { text: `${stripTicks(meta.help)}`, markdown: `**Fix:** ${meta.help}` },
    defaultConfiguration: { level },
    properties: {
      tags: ['mcp-apps', meta.area],
      precision: 'high',
      'problem.severity': level === 'error' ? 'error' : level === 'warning' ? 'warning' : 'recommendation',
    },
  };
}

/** The rules to list: the whole catalog (in id order), then any id the catalog does not know. */
function rulesFor(findings) {
  const ids = Object.keys(RULES);
  const extra = [...new Set(findings.map((f) => f.id).filter((id) => !(id in RULES)))].sort();
  return [
    ...ids.map((id) => ruleDescriptor(id, RULES[id])),
    ...extra.map((id) => ruleDescriptor(id, { name: id.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase()), area: 'other', level: 'warning', short: `The check "${id}" found a problem.`, full: `A finding of the check "${id}".`, help: 'Follow the fix in the finding\'s message.' })),
  ];
}

/**
 * The artifact every result points at (see the header, "Locations"): `{ uri, source }`, the path
 * relative to the repository root with forward slashes. `root` is the repository root (default:
 * $GITHUB_WORKSPACE, else the nearest folder with a .git, else `cwd`); `cwd` where the check ran;
 * `args` the server command's words, for the fallback to the entry file.
 */
export function artifactFor({ cwd = process.cwd(), root, args = [], env = process.env, exists = existsSync, isFile = (p) => statSync(p).isFile() } = {}) {
  const here = resolve(cwd);
  const top = resolve(root || env.GITHUB_WORKSPACE || gitRoot(here, exists) || here);
  const inside = (p) => !relative(top, p).startsWith('..') && !isAbsolute(relative(top, p));
  const rel = (p) => relative(top, p).split(sep).join('/');
  // The nearest package.json at or above the folder the check ran in, not above the repository.
  for (let dir = here; inside(dir); dir = dirname(dir)) {
    const f = join(dir, 'package.json');
    if (exists(f)) return { uri: rel(f), source: 'package.json' };
    if (dir === top || dirname(dir) === dir) break;
  }
  for (const a of args) {
    const f = resolve(here, String(a));
    let ok = false;
    try { ok = !String(a).startsWith('-') && exists(f) && isFile(f) && inside(f); } catch { /* not a file */ }
    if (ok) return { uri: rel(f), source: 'server entry' };
  }
  return { uri: 'package.json', source: 'default' };
}

function gitRoot(from, exists) {
  for (let dir = from; ; dir = dirname(dir)) {
    if (exists(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return undefined;
  }
}

function serverName(server) {
  return server?.name ? `${server.name}${server.version ? ` ${server.version}` : ''}` : 'MCP server';
}

/**
 * The SARIF log (an object; the caller JSON.stringify's it). `artifact` is `{ uri }` from
 * artifactFor (default `package.json`). `options.informationUri` is for a copy of the checker with
 * its own home page.
 */
export function sarifReport({ findings, server = null, target, strict = false, seconds = 0, coverage, exitCode, artifact = { uri: 'package.json' } }, options = {}) {
  const { informationUri } = { ...DEFAULTS, ...options };
  const rules = rulesFor(findings);
  const index = new Map(rules.map((r, i) => [r.id, i]));
  const bad = findings.filter((f) => f.level !== 'pass');
  const prints = fingerprintsFor(bad);
  const name = serverName(server);
  const results = bad.map((f, i) => {
    const level = sarifLevel(f);
    const fix = f.fix ? `Fix: ${f.fix}` : '';
    return {
      ruleId: f.id,
      ruleIndex: index.get(f.id),
      level,
      message: { text: [f.title, f.detail, fix].filter(Boolean).join('\n') },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: artifact.uri },
          region: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 },
        },
        logicalLocations: [{ name, fullyQualifiedName: name, kind: 'module' }],
      }],
      partialFingerprints: prints[i],
      properties: { checkLevel: f.level, ...(f.detail ? { detail: f.detail } : {}), ...(f.fix ? { fix: f.fix } : {}) },
    };
  });
  const s = summarize(findings);
  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [{
      tool: { driver: { name: CHECKER.name, version: CHECKER.version, semanticVersion: CHECKER.version, informationUri, rules } },
      invocations: [{ executionSuccessful: true, exitCode: exitCode ?? (s.fail || (strict && s.warn) ? 1 : 0) }],
      results,
      properties: {
        server: server ? { name: server.name ?? '', version: server.version ?? '' } : null,
        summary: s,
        strict: !!strict,
        seconds,
        coverage: coverage ? { tools: coverage.tools, called: coverage.called, notCalled: (coverage.notCalled ?? []).map(({ tool, reason }) => ({ tool, reason })) } : null,
        passesAreNotResults: true,
        locationNote: `Every result points at line 1 of ${artifact.uri}: the check reads a running server, so a finding has no source line of its own.`,
      },
    }],
  };
}

/** The SARIF log when the check could not run (`code` as in jsonError): no results, the reason as a notification, exit 2. */
export function sarifError(code, message, options = {}) {
  const { informationUri } = { ...DEFAULTS, ...options };
  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [{
      tool: { driver: { name: CHECKER.name, version: CHECKER.version, semanticVersion: CHECKER.version, informationUri, rules: rulesFor([]) } },
      invocations: [{
        executionSuccessful: false,
        exitCode: 2,
        toolExecutionNotifications: [{ level: 'error', message: { text: message }, descriptor: { id: code } }],
      }],
      results: [],
    }],
  };
}
