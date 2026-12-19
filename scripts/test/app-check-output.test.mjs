// The check's output for CI (scripts/app-check/output.mjs, scripts/app-check.mjs): the `--json`
// shape, GitHub workflow annotations (`--format github`), the step summary and the exit status,
// offline and then end to end against a small stdio App (scripts/test/fixtures/app-check-server.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../app-check.mjs';
import { escapeData, escapeProperty, exitCodeFor, githubReport, jsonError, jsonReport, stepSummary } from '../app-check/output.mjs';
import { CHECKER, summarize } from '../app-check/rules.mjs';

const CLI = fileURLToPath(new URL('../app-check.mjs', import.meta.url));
const FIXTURE = fileURLToPath(new URL('./fixtures/app-check-server.mjs', import.meta.url));

const findings = [
  { id: 'ui-tool', level: 'pass', title: '1 of 1 tool(s) declare a UI', detail: 'show -> ui://a/v.html', fix: '' },
  { id: 'tool-annotations', level: 'warn', title: '1 of 1 tool(s) say neither readOnlyHint nor destructiveHint', detail: 'show', fix: 'Declare `annotations: { readOnlyHint: true }`.' },
  { id: 'view-mime', level: 'fail', title: 'ui://a/v.html has mimeType "text/html"', detail: '50% of hosts, a: b\nnext line', fix: 'Serve it, as text/html;profile=mcp-app.' },
  { id: 'oversized-input', level: 'skip', title: 'Oversized input not probed', detail: '', fix: '' },
];

test('--format text|json|github, --json as a shorthand, a clear error otherwise', () => {
  assert.equal(parseArgs(['--', 'node', 's.js']).format, 'text');
  assert.equal(parseArgs(['--json', '--', 'node', 's.js']).format, 'json');
  assert.equal(parseArgs(['--format', 'github', '--', 'node', 's.js']).format, 'github');
  assert.equal(parseArgs(['--format', 'json', '--url', 'http://x/mcp']).format, 'json');
  assert.throws(() => parseArgs(['--format', 'xml', '--', 'node']), /--format wants one of text, json, github/);
  assert.throws(() => parseArgs(['--format']), /--format wants/);
});

test('exit status: 0 when nothing failed, 1 on a failure, warnings fail only with --strict', () => {
  assert.equal(exitCodeFor({ fail: 0, warn: 0 }), 0);
  assert.equal(exitCodeFor({ fail: 0, warn: 2 }), 0);
  assert.equal(exitCodeFor({ fail: 0, warn: 2 }, true), 1);
  assert.equal(exitCodeFor({ fail: 1, warn: 0 }), 1);
});

test('the JSON report has a stable, versioned shape', () => {
  const r = jsonReport({ target: { command: 'node', args: ['s.js'] }, server: { name: 'app', version: '1.0.0' }, options: { render: true, strict: false }, findings, seconds: 1.5 });
  assert.deepEqual(Object.keys(r), ['version', 'checker', 'target', 'server', 'options', 'summary', 'exitCode', 'seconds', 'findings']);
  assert.equal(r.version, 1);
  assert.deepEqual(r.checker, CHECKER);
  assert.match(r.checker.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(r.summary, { pass: 1, warn: 1, fail: 1, skip: 1, total: 3, ok: false });
  assert.equal(r.exitCode, 1);
  assert.deepEqual(r.options, { render: true, strict: false });
  for (const f of r.findings) assert.deepEqual(Object.keys(f), ['id', 'level', 'title', 'detail', 'fix']);
  assert.deepEqual(r.findings.map((f) => f.level), ['pass', 'warn', 'fail', 'skip']);
  const clean = jsonReport({ target: { url: 'http://x/mcp' }, options: { strict: true }, findings: findings.slice(0, 2), seconds: 0 });
  assert.equal(clean.server, null);
  assert.equal(clean.exitCode, 1, 'a warning fails with strict');
  assert.deepEqual(jsonError('connect', 'Could not connect: x'), { version: 1, checker: CHECKER, error: { code: 'connect', message: 'Could not connect: x' }, exitCode: 2 });
});

test('workflow commands escape %, newlines, and in properties : and ,', () => {
  assert.equal(escapeData('50% a\r\nb'), '50%25 a%0D%0Ab');
  assert.equal(escapeProperty('a: b, c%'), 'a%3A b%2C c%25');
});

test('--format github: one ::error per failure, one ::warning per warning, with the fix', () => {
  const out = githubReport(findings).split('\n');
  const annotations = out.filter((l) => /^::(error|warning|notice) /.test(l));
  assert.deepEqual(annotations, [
    '::warning title=MCP App check%3A 1 of 1 tool(s) say neither readOnlyHint nor destructiveHint::show%0AFix: Declare `annotations: { readOnlyHint: true }`.',
    '::error title=MCP App check%3A ui%3A//a/v.html has mimeType "text/html"::50%25 of hosts, a: b%0Anext line%0AFix: Serve it, as text/html;profile=mcp-app.',
  ]);
  assert.ok(out.includes('::group::MCP App check: all 4 findings') && out.includes('::endgroup::'));
  assert.ok(out.includes('PASS  1 of 1 tool(s) declare a UI'), 'the plain report is in a folded group');
  assert.equal(out.at(-1), 'MCP App check failed: 1 passed, 1 warning(s), 1 failed, 1 skipped');
  // With --strict a warning fails the run, so it is an error.
  const strict = githubReport(findings.slice(0, 2), { strict: true });
  assert.match(strict, /^::error title=MCP App check%3A 1 of 1 tool/m);
  assert.doesNotMatch(strict, /^::warning/m);
  assert.match(githubReport(findings.slice(0, 2)), /MCP App check passed: 1 passed, 1 warning\(s\), 0 failed$/);
});

test('the step summary lists every warning and failure with its fix', () => {
  const md = stepSummary({ findings, server: { name: 'app', version: '1.0.0' }, strict: false, seconds: 2 });
  assert.match(md, /^### MCP App check: app 1\.0\.0 failed\n\n1 passed, 1 warning\(s\), 1 failed, 1 skipped in 2 s\./);
  assert.match(md, /\| Level \| Finding \| Detail \| Fix \|/);
  assert.match(md, /\| FAIL \| ui:\/\/a\/v\.html has mimeType "text\/html" \| 50% of hosts, a: b next line \| Serve it, as text\/html;profile=mcp-app\. \|/);
  assert.doesNotMatch(md, /declare a UI/, 'passes are not listed');
});

function run(args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env } });
}

test('end to end: --json on a stdio App, and the exit status for clean, warning and failing Apps', () => {
  const clean = run(['--json', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
  assert.equal(clean.status, 0, clean.stderr);
  const r = JSON.parse(clean.stdout);
  assert.equal(r.version, 1);
  assert.deepEqual(r.server, { name: 'fixture-app', version: '1.2.3' });
  assert.deepEqual(r.target, { command: process.execPath, args: [FIXTURE] });
  assert.equal(r.summary.fail + r.summary.warn, 0, clean.stdout);
  assert.equal(r.exitCode, 0);

  const warn = run(['--json', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn' });
  assert.equal(warn.status, 0, 'a warning alone does not fail');
  assert.deepEqual(JSON.parse(warn.stdout).findings.filter((f) => f.level === 'warn').map((f) => f.id), ['tool-annotations']);
  const strict = run(['--json', '--strict', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn' });
  assert.equal(strict.status, 1, 'with --strict it does');
  assert.equal(JSON.parse(strict.stdout).exitCode, 1);

  const fail = run(['--json', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'fail' });
  assert.equal(fail.status, 1);
  assert.deepEqual(JSON.parse(fail.stdout).findings.filter((f) => f.level === 'fail').map((f) => f.id), ['view-mime']);
});

test('end to end: --format github writes annotations and the step summary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-gh-'));
  try {
    const summary = join(dir, 'summary.md');
    const r = run(['--format', 'github', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn', GITHUB_STEP_SUMMARY: summary });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^::warning title=MCP App check%3A 1 of 1 tool\(s\) say neither readOnlyHint nor destructiveHint::show_word%0AFix: /m);
    assert.match(r.stdout, /^MCP App check passed: \d+ passed, 1 warning\(s\), 0 failed/m);
    const md = readFileSync(summary, 'utf8');
    assert.match(md, /^### MCP App check: fixture-app 1\.2\.3 passed/);
    assert.match(md, /\| WARN \| 1 of 1 tool\(s\) say neither readOnlyHint/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('end to end: no connection or bad usage exits 2, in the chosen format', () => {
  const json = run(['--json', '--', join(tmpdir(), 'no-such-server-binary')]);
  assert.equal(json.status, 2);
  const r = JSON.parse(json.stdout);
  assert.equal(r.error.code, 'connect');
  assert.equal(r.exitCode, 2);
  const usage = run(['--json']);
  assert.equal(usage.status, 2);
  assert.equal(JSON.parse(usage.stdout).error.code, 'usage');
  const gh = run(['--format', 'github', '--', join(tmpdir(), 'no-such-server-binary')]);
  assert.equal(gh.status, 2);
  assert.match(gh.stdout, /^::error title=MCP App check could not run::Could not connect/m);
});

test('summarize counts skips apart from the total', () => {
  assert.deepEqual(summarize(findings), { pass: 1, warn: 1, fail: 1, skip: 1, total: 3, ok: false });
});
