// `--format sarif` (scripts/app-check/sarif.mjs, scripts/app-check.mjs): SARIF 2.1.0 for GitHub code scanning.
// The log is validated against the official OASIS JSON schema when it has been downloaded (see
// the tools/mcp-app-check/README.md); without it that one check is skipped and the rest still run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { outputFormat, parseArgs } from '../app-check.mjs';
import { RULES, artifactFor, sarifError, sarifLevel, sarifReport, stableTitle } from '../app-check/sarif.mjs';
import { CHECKER } from '../app-check/rules.mjs';
import { loadSarifSchema, validate } from './support/json-schema.mjs';

const CLI = fileURLToPath(new URL('../app-check.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/app-check-server.mjs', import.meta.url));
const SRC = fileURLToPath(new URL('../', import.meta.url));

const findings = [
  { id: 'view-read', level: 'pass', title: 'ui://a/v.html can be read', detail: '', fix: '' },
  { id: 'ui-tool', level: 'pass', title: '1 of 1 tool(s) declare a UI', detail: 'show -> ui://a/v.html', fix: '' },
  { id: 'tool-annotations', level: 'warn', title: '1 of 1 tool(s) say neither readOnlyHint nor destructiveHint', detail: 'show', fix: 'Declare `annotations: { readOnlyHint: true }`.' },
  { id: 'view-mime', level: 'fail', title: 'ui://a/v.html has mimeType "text/html"', detail: 'hosts render only text/html;profile=mcp-app', fix: 'Serve it as text/html;profile=mcp-app.' },
  { id: 'coverage', level: 'warn', title: '1 of 2 UI tool(s) never called: their results and views went untested', detail: 'delete_all', fix: 'Give arguments in --calls.' },
  { id: 'oversized-input', level: 'skip', title: 'Oversized input not probed: no top-level string has a maxLength', detail: '', fix: '' },
  { id: 'tool-call', level: 'warn', title: 'a is 1.5 MB', detail: '', fix: 'x' },
  { id: 'tool-call', level: 'warn', title: 'a is 1.5 MB', detail: '', fix: 'x' },
];
const coverage = { tools: 2, called: 1, notCalled: [{ tool: 'delete_all', reason: 'destructive', view: true }] };

const log = (opts = {}) => sarifReport({ findings, server: { name: 'demo', version: '1.0.0' }, target: { command: 'node' }, seconds: 1.2, coverage, ...opts });

test('sarif: the log has the shape GitHub code scanning reads (tool.driver, rules, results, locations, fingerprints)', () => {
  const s = log();
  assert.equal(s.version, '2.1.0');
  assert.match(s.$schema, /sarif-schema-2\.1\.0\.json$/);
  assert.equal(s.runs.length, 1);
  const run = s.runs[0];
  const d = run.tool.driver;
  assert.equal(d.name, 'mcp-app-check');
  assert.equal(d.version, CHECKER.version);
  assert.equal(d.semanticVersion, CHECKER.version);
  assert.match(d.informationUri, /^https:\/\//);
  for (const r of d.rules) {
    assert.ok(r.id && r.name && r.shortDescription.text && r.fullDescription.text, `${r.id}: id, name and both descriptions`);
    assert.ok(r.help.text && r.help.markdown, `${r.id}: help`);
    assert.ok(['error', 'warning', 'note'].includes(r.defaultConfiguration.level));
    assert.ok(r.shortDescription.text.length <= 1024 && r.fullDescription.text.length <= 1024 && r.name.length <= 255);
    assert.ok(!r.help.text.includes('`'), 'help.text is plain text');
  }
  assert.deepEqual([...new Set(d.rules.map((r) => r.id))].length, d.rules.length, 'rule ids are unique');
  for (const res of run.results) {
    assert.equal(d.rules[res.ruleIndex].id, res.ruleId, 'ruleIndex points at the rule');
    assert.equal(res.locations.length, 1);
    const loc = res.locations[0].physicalLocation;
    assert.equal(loc.artifactLocation.uri, 'package.json');
    assert.equal(loc.region.startLine, 1);
    assert.match(res.partialFingerprints.primaryLocationLineHash, /^[0-9a-f]{16}:\d+$/);
    assert.ok(res.message.text.length > 0);
  }
  assert.equal(run.invocations[0].executionSuccessful, true);
});

test('sarif: levels (FAIL error, WARN warning, skip and coverage note) and ids; a PASS is not a result', () => {
  const run = log().runs[0];
  const by = (id) => run.results.filter((r) => r.ruleId === id);
  assert.equal(by('view-mime')[0].level, 'error');
  assert.equal(by('tool-annotations')[0].level, 'warning');
  assert.equal(by('coverage')[0].level, 'note');
  assert.equal(by('oversized-input')[0].level, 'note');
  assert.equal(by('coverage')[0].properties.checkLevel, 'warn', 'the checker\'s own level is kept');
  assert.equal(by('view-read').length + by('ui-tool').length, 0, 'passes are not results');
  assert.equal(run.results.length, 6);
  assert.deepEqual(run.properties.summary, { pass: 2, warn: 4, fail: 1, skip: 1, total: 7, ok: false });
  assert.equal(run.properties.passesAreNotResults, true);
  assert.equal(sarifLevel({ id: 'x', level: 'pass' }), null);
  // --strict changes the exit status, not the levels.
  assert.deepEqual(log({ strict: true }).runs[0].results.map((r) => r.level), run.results.map((r) => r.level));
  assert.equal(log({ strict: true, exitCode: undefined }).runs[0].invocations[0].exitCode, 1);
  // The rule of a finding, and its fix as the rule's help.
  const rule = run.tool.driver.rules.find((r) => r.id === 'view-mime');
  assert.equal(rule.defaultConfiguration.level, 'error');
  assert.match(rule.help.text, /^Serve the view with mimeType "text\/html;profile=mcp-app"/);
  assert.match(by('view-mime')[0].message.text, /^ui:\/\/a\/v\.html has mimeType "text\/html"\nhosts render only .*\nFix: Serve it as /);
});

test('sarif: every check id the code can report has a rule; an unknown id still gets one', () => {
  const ids = new Set();
  for (const f of ['app-check.mjs', ...readdirSync(join(SRC, 'app-check')).filter((f) => /\.mjs$/.test(f) && f !== 'sarif.mjs').map((f) => join('app-check', f))]) {
    const text = readFileSync(join(SRC, f), 'utf8');
    for (const m of text.matchAll(/(?:finding|worst)\('([a-z0-9-]+)'/g)) ids.add(m[1]);
    for (const m of text.matchAll(/\bid: '([a-z0-9-]+)', level:/g)) ids.add(m[1]);
  }
  assert.ok(ids.size >= 25, `found ${ids.size} ids in the source`);
  for (const id of ids) assert.ok(id in RULES, `no SARIF rule for the check "${id}"`);
  for (const id of Object.keys(RULES)) assert.ok(ids.has(id), `the rule "${id}" is for no check`);
  const s = sarifReport({ findings: [{ id: 'brand-new-check', level: 'warn', title: 't', detail: '', fix: '' }] });
  const r = s.runs[0].results[0];
  assert.equal(s.runs[0].tool.driver.rules[r.ruleIndex].id, 'brand-new-check');
});

test('sarif: fingerprints are stable, ignore measurements, tell findings apart and count repeats', () => {
  const a = log().runs[0].results.map((r) => r.partialFingerprints);
  const b = log({ seconds: 99 }).runs[0].results.map((r) => r.partialFingerprints);
  assert.deepEqual(a, b);
  const calls = log().runs[0].results.filter((r) => r.ruleId === 'tool-call').map((r) => r.partialFingerprints.primaryLocationLineHash);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].split(':')[0], calls[1].split(':')[0]);
  assert.deepEqual(calls.map((c) => c.split(':')[1]), ['1', '2']);
  assert.equal(new Set(a.map((p) => p.primaryLocationLineHash.split(':')[0])).size, 5, 'five distinct findings, one repeated');
  assert.match(a[0]['mcpAppCheckFinding/v1'], /^[0-9a-f]{64}:1$/);
  assert.equal(stableTitle('x is 1.5 MB, 230 ms, 4,096 bytes, 12 tool(s)'), 'x is #, #, #, 12 tool(s)');
  const grown = sarifReport({ findings: [{ id: 'view-size', level: 'warn', title: 'ui://a is 1.7 MB', detail: '', fix: '' }] }).runs[0].results[0].partialFingerprints;
  const was = sarifReport({ findings: [{ id: 'view-size', level: 'warn', title: 'ui://a is 1.6 MB', detail: '', fix: '' }] }).runs[0].results[0].partialFingerprints;
  assert.deepEqual(grown, was, 'a size that moves is the same alert');
  const other = sarifReport({ findings: [{ id: 'view-size', level: 'warn', title: 'ui://b is 1.6 MB', detail: '', fix: '' }] }).runs[0].results[0].partialFingerprints;
  assert.notDeepEqual(other, was, 'another view is another alert');
});

test('sarif: valid against the official SARIF 2.1.0 schema (findings, a clean run, a run that could not run)', (t) => {
  const schema = loadSarifSchema();
  if (!schema) return t.skip('the schema is not downloaded (tools/mcp-app-check/README.md, SARIF)');
  assert.deepEqual(validate(schema, log()), []);
  assert.deepEqual(validate(schema, log({ findings: [findings[0]] })), []);
  assert.deepEqual(validate(schema, log({ server: null, coverage: undefined, artifact: { uri: 'packages/app/package.json' } })), []);
  assert.deepEqual(validate(schema, sarifError('connect', 'Could not connect: spawn x ENOENT')), []);
  // The validator itself catches a wrong log.
  const bad = log();
  bad.runs[0].results[0].level = 'fatal';
  delete bad.runs[0].tool.driver.name;
  assert.equal(validate(schema, bad).length, 2);
});

function run(args, env = {}, cwd) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60_000, cwd, env: { ...process.env, GITHUB_STEP_SUMMARY: '', GITHUB_WORKSPACE: '', ...env } });
}

test('end to end: --format sarif on stdio Apps, same exit codes as the other formats, stable across runs, valid', (t) => {
  const schema = loadSarifSchema();
  const cases = [['clean', [], 0], ['warn', [], 0], ['warn', ['--strict'], 1], ['fail', [], 1], ['mixed', [], 0], ['mixed', ['--strict'], 1]];
  for (const [mode, extra, code] of cases) {
    const env = { APP_CHECK_FIXTURE: mode };
    const r = run(['--format', 'sarif', ...extra, '--', process.execPath, FIXTURE], env);
    assert.equal(r.status, code, `${mode} ${extra}: exit ${r.status}\n${r.stderr}`);
    const text = run(['--format', 'text', ...extra, '--', process.execPath, FIXTURE], env);
    assert.equal(text.status, r.status, 'the same exit code as text');
    const s = JSON.parse(r.stdout);
    if (schema) assert.deepEqual(validate(schema, s), [], `${mode}: valid SARIF`);
    assert.equal(s.runs[0].invocations[0].exitCode, code);
  }
  const first = JSON.parse(run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'fail' }).stdout).runs[0];
  const second = JSON.parse(run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'fail' }).stdout).runs[0];
  assert.equal(first.results.length, 1);
  assert.equal(first.results[0].ruleId, 'view-mime');
  assert.equal(first.results[0].level, 'error');
  assert.deepEqual(first.results[0].partialFingerprints, second.results[0].partialFingerprints, 'the same alert in two runs');
  const warn = JSON.parse(run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn' }).stdout).runs[0];
  assert.deepEqual(warn.results.map((r) => [r.ruleId, r.level]), [['tool-annotations', 'warning']]);
  const mixed = JSON.parse(run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'mixed' }).stdout).runs[0];
  assert.deepEqual(mixed.results.map((r) => [r.ruleId, r.level]), [['tool-call', 'note'], ['coverage', 'note']]);
  assert.equal(mixed.properties.coverage.tools, 4);
  const clean = JSON.parse(run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' }).stdout).runs[0];
  assert.deepEqual(clean.results, [], 'a clean App has no results (its passes are not results)');
  assert.ok(clean.properties.summary.pass > 10);
});

test('end to end: --output .sarif writes the file and keeps the terminal format; a run that cannot run gives an exit-2 log and no file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sarif-out-'));
  try {
    const out = join(dir, 'mcp-app-check.sarif');
    const r = run(['--format', 'text', '--output', out, '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'fail' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^MCP App check:/);
    assert.match(r.stderr, /sarif report written to /);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).runs[0].results[0].ruleId, 'view-mime');
    // As with --format json --output x.json: the file has the report, the terminal shows it as text.
    const same = run(['--format', 'sarif', '--output', join(dir, 'x.sarif'), '--', process.execPath, FIXTURE]);
    assert.match(same.stdout, /^MCP App check:/);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'x.sarif'), 'utf8')).runs[0].results, []);
    assert.equal(outputFormat('a/b.SARIF'), 'sarif');
    assert.equal(outputFormat('a.sarif.json'), 'sarif');
    assert.equal(outputFormat('a.json'), 'json');
    const gone = join(dir, 'never.sarif');
    const bad = run(['--format', 'sarif', '--output', gone, '--', join(dir, 'no-such-server')]);
    assert.equal(bad.status, 2);
    const s = JSON.parse(bad.stdout);
    assert.equal(s.runs[0].invocations[0].executionSuccessful, false);
    assert.equal(s.runs[0].invocations[0].toolExecutionNotifications[0].descriptor.id, 'connect');
    assert.deepEqual(s.runs[0].results, []);
    assert.throws(() => readFileSync(gone), /ENOENT/, 'no file when the check could not run');
    const usage = run(['--format', 'sarif', '--watch', '--', 'node', 'x.js']);
    assert.equal(usage.status, 2);
    assert.equal(JSON.parse(usage.stdout).runs[0].invocations[0].toolExecutionNotifications[0].descriptor.id, 'usage');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the location: the nearest package.json relative to the repository root, else the server entry, else package.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sarif-loc-'));
  try {
    const root = join(dir, 'repo');
    mkdirSync(join(root, 'packages', 'app', 'dist'), { recursive: true });
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, 'package.json'), '{}');
    assert.deepEqual(artifactFor({ cwd: root, env: {} }), { uri: 'package.json', source: 'package.json' });
    writeFileSync(join(root, 'packages', 'app', 'package.json'), '{}');
    assert.deepEqual(artifactFor({ cwd: join(root, 'packages', 'app'), env: {} }), { uri: 'packages/app/package.json', source: 'package.json' });
    assert.deepEqual(artifactFor({ cwd: join(root, 'packages', 'app', 'dist'), env: {} }), { uri: 'packages/app/package.json', source: 'package.json' }, 'found from a subfolder');
    assert.equal(artifactFor({ cwd: join(root, 'packages', 'app'), root: join(root, 'packages'), env: {} }).uri, 'app/package.json', 'relative to the given root');
    // No package.json inside the repository: the server's entry file, and never one outside it.
    const bare = join(dir, 'bare');
    mkdirSync(join(bare, '.git'), { recursive: true });
    writeFileSync(join(bare, 'server.py'), 'print(1)');
    assert.deepEqual(artifactFor({ cwd: bare, args: ['python', '-u', 'server.py'], env: {} }), { uri: 'server.py', source: 'server entry' });
    assert.deepEqual(artifactFor({ cwd: bare, args: ['python', '../repo/package.json'], env: {} }), { uri: 'package.json', source: 'default' });
    assert.equal(artifactFor({ cwd: bare, args: [], env: {} }).uri, 'package.json');
    // $GITHUB_WORKSPACE is the root when it is set.
    assert.equal(artifactFor({ cwd: join(root, 'packages', 'app'), env: { GITHUB_WORKSPACE: root } }).uri, 'packages/app/package.json');
    // End to end: a result's location is that file, in forward slashes.
    const r = run(['--format', 'sarif', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'fail' }, join(root, 'packages', 'app'));
    assert.equal(JSON.parse(r.stdout).runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'packages/app/package.json');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseArgs accepts --format sarif and keeps --watch to text', () => {
  assert.equal(parseArgs(['--format', 'sarif', '--', 'node', 's.js']).format, 'sarif');
  assert.throws(() => parseArgs(['--format', 'sarif', '--watch', '--', 'node', 's.js']), /--watch prints text/);
});
