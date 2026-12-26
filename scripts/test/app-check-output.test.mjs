// The check's output for CI (scripts/app-check/output.mjs, scripts/app-check.mjs): the `--json`
// shape, GitHub workflow annotations (`--format github`), the step summary and the exit status,
// offline and then end to end against a small stdio App (scripts/test/fixtures/app-check-server.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../app-check.mjs';
import { coverageText, escapeData, escapeProperty, escapeXml, exitCodeFor, githubReport, jsonError, jsonReport, junitReport, neutralizeCommands, report, stepSummary } from '../app-check/output.mjs';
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

test('a missing option value, or another option where the value belongs, is refused by name', () => {
  assert.throws(() => parseArgs(['--calls', '--', 'node', 's.js']), /--calls wants a file name/);
  assert.throws(() => parseArgs(['--url']), /--url wants an address/);
  assert.throws(() => parseArgs(['--url', '--render']), /--url wants an address/);
  assert.throws(() => parseArgs(['--output']), /--output wants a file name/);
  assert.throws(() => parseArgs(['--output', '--strict', '--', 'node']), /--output wants a file name/);
  const dir = mkdtempSync(join(tmpdir(), 'app-check-calls-'));
  try {
    assert.throws(() => parseArgs(['--calls', join(dir, 'missing.json'), '--', 'node']), /--calls .*missing\.json: no such file/);
    assert.throws(() => parseArgs(['--calls', dir, '--', 'node']), /--calls .*: is a folder, not a file/);
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{ not json');
    assert.throws(() => parseArgs(['--calls', bad, '--', 'node']), /--calls .*bad\.json: not valid JSON/);
    const good = join(dir, 'good.json');
    writeFileSync(good, JSON.stringify({ show: { city: 'Lisbon' } }));
    const opts = parseArgs(['--calls', good, '--', 'node', 's.js']);
    assert.deepEqual(opts.calls, { show: { city: 'Lisbon' } });
    assert.equal(opts.callSources.show, `--calls ${good}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the JSON report has a stable, versioned shape', () => {
  const r = jsonReport({ target: { command: 'node', args: ['s.js'] }, server: { name: 'app', version: '1.0.0' }, options: { render: true, strict: false }, findings, seconds: 1.5 });
  // `coverage` added within version 1 (round 13, 2026-12-21): null when the report has none.
  assert.deepEqual(Object.keys(r), ['version', 'checker', 'target', 'server', 'options', 'summary', 'coverage', 'exitCode', 'seconds', 'findings']);
  assert.equal(r.coverage, null);
  assert.equal(r.version, 1);
  assert.deepEqual(r.checker, CHECKER);
  assert.match(r.checker.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(r.summary, { pass: 1, warn: 1, fail: 1, skip: 1, total: 3, ok: false });
  assert.equal(r.exitCode, 1);
  assert.deepEqual(r.options, { render: true, strict: false, allowDestructive: false });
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

/**
 * Every line GitHub's runner would read as a workflow command: it splits at CR, LF and CRLF,
 * trims leading whitespace, and runs `::name...` lines and old-style `##[name]` anywhere.
 */
function commandLines(out) {
  // (A line that is already a `::` command is not parsed again for `##[`.)
  return out.split(/\r\n|\r|\n/).filter((l) => /^[\s\u0085]*::/.test(l) || l.includes('##['));
}

// Server-controlled strings (tool names, error texts, console messages) reach the report; in a
// GitHub log they must not become commands: ::error, ::add-mask::, ::stop-commands:: (QA B-4).
test('--format github: no server string can start a workflow command', () => {
  const evil = [
    { id: 'tool-call', level: 'warn', title: 'show_word\n::error title=INJECTED::y returned an error', detail: 'no\n::add-mask::secret\r::warning::cr\n  \t::stop-commands::tok\n\u0085::notice::nel\nx ##[error]old', fix: 'Pass --call.' },
    { id: 'ui-tool', level: 'pass', title: 'ok\r\n::error::crlf', detail: '::debug::v', fix: '' },
  ];
  for (const verbose of [false, true]) {
    const out = githubReport(evil, { verbose });
    assert.deepEqual(commandLines(out), [
      '::warning title=MCP App check%3A show_word%0A%3A%3Aerror title=INJECTED%3A%3Ay returned an error::no%0A::add-mask::secret%0D::warning::cr%0A  \t::stop-commands::tok%0A\u0085::notice::nel%0Ax ##[error]old%0AFix: Pass --call.',
      '::group::MCP App check: all 2 findings',
      '::endgroup::',
    ], out);
    assert.match(out, /^: :error title=INJECTED::y returned an error$/m, 'still readable in the folded report');
    assert.match(out, /^ {2}\t: :stop-commands::tok$/m);
    assert.match(out, /# #\[error\]old/);
  }
  assert.equal(neutralizeCommands('a::b\n ::c'), 'a::b\n : :c', 'only a leading :: is a command');
});

test('the step summary lists every warning and failure with its fix', () => {
  const md = stepSummary({ findings, server: { name: 'app', version: '1.0.0' }, strict: false, seconds: 2 });
  assert.match(md, /^### MCP App check: app 1\.0\.0 failed\n\n1 passed, 1 warning\(s\), 1 failed, 1 skipped in 2 s\./);
  assert.match(md, /\| Level \| Finding \| Detail \| Fix \|/);
  assert.match(md, /\| FAIL \| ui:\/\/a\/v\.html has mimeType "text\/html" \| 50% of hosts, a: b next line \| Serve it, as text\/html;profile=mcp-app\. \|/);
  assert.doesNotMatch(md, /declare a UI/, 'passes are not listed');
});

test('--format junit: one testcase per finding; failures fail, warnings fail only with --strict, skips skip; strings escaped', () => {
  assert.equal(parseArgs(['--format', 'junit', '--', 'node', 's.js']).format, 'junit');
  const evil = '<script>alert(1)</script> & "q" \u0007';
  const all = [...findings, { id: 'tool-description', level: 'warn', title: `odd: ${evil}`, detail: evil, fix: 'Describe it.' }];
  const xml = junitReport({ findings: all, server: { name: 'demo', version: '1.0.0' }, target: { command: 'node' }, seconds: 1.2 });
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.equal((xml.match(/<testcase /g) ?? []).length, 5);
  assert.match(xml, /<testsuite name="MCP App check: demo 1.0.0" tests="5" failures="1" errors="0" skipped="1"/);
  assert.match(xml, /classname="mcp-app-check.view-mime"[^>]*><failure message="ui:\/\/a\/v.html has mimeType &quot;text\/html&quot;" type="fail">/);
  assert.match(xml, /<skipped message="Oversized input not probed"\/>/);
  assert.match(xml, /classname="mcp-app-check.tool-annotations"[^>]*><system-out>WARN /);
  assert.ok(!xml.includes('<script>'), 'server text is escaped');
  assert.ok(!xml.includes('\u0007'), 'control characters are dropped (not valid in XML 1.0)');
  assert.equal(escapeXml(`a&<>"'`), 'a&amp;&lt;&gt;&quot;&#39;');
  const strict = junitReport({ findings: all, target: { url: 'http://x/mcp' }, strict: true });
  assert.match(strict, /failures="3"/);
  assert.match(strict, /classname="mcp-app-check.tool-annotations"[^>]*><failure [^>]*type="warn"/);
});

function run(args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env } });
}

// QA 2026-12-20: "19 passed, 2 warning(s), 0 failed" and exit 1 under --strict, with no reason given.
test('--strict says on the totals line that warnings fail, in text and in the GitHub log', () => {
  const two = findings.slice(0, 2);
  assert.equal(report(two).split('\n').at(-1), '1 passed, 1 warning(s), 0 failed');
  assert.equal(report(two, { strict: true }).split('\n').at(-1), '1 passed, 1 warning(s), 0 failed (--strict: warnings fail)');
  assert.match(githubReport(two, { strict: true }), /^MCP App check failed: 1 passed, 1 warning\(s\), 0 failed \(--strict: warnings fail\)$/m);
  const r = run(['--strict', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn' });
  assert.equal(r.status, 1);
  // Round 13: the tool coverage sits between the counts and the --strict note.
  assert.match(r.stdout, /^\d+ passed, 1 warning\(s\), 0 failed \u2014 1 of 1 tool called \(--strict: warnings fail\)$/m);
  const plain = run(['--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'warn' });
  assert.equal(plain.status, 0);
  assert.match(plain.stdout, /^\d+ passed, 1 warning\(s\), 0 failed \u2014 1 of 1 tool called$/m);
});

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

test('end to end: a destructive UI tool is not called unless --call names it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-destructive-'));
  try {
    const marker = join(dir, 'called');
    const env = { APP_CHECK_FIXTURE: 'destructive', APP_CHECK_MARKER: marker };
    const r = run(['--json', '--', process.execPath, FIXTURE], env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(marker), false, 'the server never ran delete_all_trips');
    const call = JSON.parse(r.stdout).findings.find((f) => f.id === 'tool-call');
    assert.equal(call.level, 'skip');
    assert.match(call.detail, /--call delete_all_trips=<json>/);
    const text = run(['--', process.execPath, FIXTURE], env);
    assert.match(text.stdout, /^SKIP {2}delete_all_trips not called: it declares destructiveHint: true$/m);
    const given = run(['--json', '--call', 'delete_all_trips={}', '--', process.execPath, FIXTURE], env);
    assert.equal(given.status, 0, given.stderr);
    assert.equal(readFileSync(marker, 'utf8'), 'called\n', 'called once, with the given arguments, and not probed');
    rmSync(marker);
    const allowed = run(['--json', '--allow-destructive', '--', process.execPath, FIXTURE], env);
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.equal(JSON.parse(allowed.stdout).options.allowDestructive, true);
    assert.ok(existsSync(marker), '--allow-destructive calls it');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('end to end: --format github on a server whose error text carries workflow commands', () => {
  const r = run(['--format', 'github', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'inject' });
  assert.equal(r.status, 0, r.stderr);
  const lines = commandLines(r.stdout);
  assert.ok(lines.length >= 3, r.stdout);
  for (const l of lines) assert.match(l, /^::(warning title=MCP App check%3A |group::MCP App check: |endgroup::$)/, `not a command of ours: ${JSON.stringify(l)}`);
  assert.match(r.stdout, /^: :error title=INJECTED::y/m);
});

// When the check cannot run (here: --render and no browser) the answer is still the documented
// one: the --json error object and exit 2, not an empty stdout and a stack trace (QA B-5).
test('end to end: no browser for --render exits 2 with the error object, in every format', () => {
  const env = { APP_CHECK_FIXTURE: 'clean', APP_CHECK_CHANNEL: 'app-check-no-such-browser' };
  const json = run(['--render', '--json', '--', process.execPath, FIXTURE], env);
  assert.equal(json.status, 2, json.stdout + json.stderr);
  const r = JSON.parse(json.stdout);
  assert.equal(r.error.code, 'browser');
  assert.match(r.error.message, /Could not start the browser \(channel "app-check-no-such-browser"\).*APP_CHECK_CHANNEL=chromium/);
  assert.equal(r.exitCode, 2);
  assert.doesNotMatch(json.stderr, /^\s+at /m, 'no stack trace');
  const gh = run(['--render', '--format', 'github', '--', process.execPath, FIXTURE], env);
  assert.equal(gh.status, 2);
  assert.match(gh.stdout, /^::error title=MCP App check could not run::Could not start the browser/m);
  const text = run(['--render', '--', process.execPath, FIXTURE], env);
  assert.equal(text.status, 2);
  assert.match(text.stderr, /Could not start the browser/);
  assert.doesNotMatch(text.stderr, /^\s+at /m);
});

test('end to end: a server that breaks the protocol mid-check exits 2 with an "internal" error object', () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-broken-'));
  try {
    // Initializes, then answers tools/list with a string instead of a list.
    const server = join(dir, 'broken.mjs');
    writeFileSync(server, `import { createInterface } from 'node:readline';
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
  if (m.method === 'initialize') reply({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'broken', version: '0' } });
  else if (m.method === 'tools/list') reply({ tools: '::error::not a list' });
});
`);
    const json = run(['--json', '--', process.execPath, server]);
    assert.equal(json.status, 2, json.stdout + json.stderr);
    const r = JSON.parse(json.stdout);
    assert.equal(r.error.code, 'internal');
    assert.match(r.error.message, /^The check stopped: .*tools\/list/);
    assert.doesNotMatch(json.stderr, /^\s+at /m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('summarize counts skips apart from the total', () => {
  assert.deepEqual(summarize(findings), { pass: 1, warn: 1, fail: 1, skip: 1, total: 3, ok: false });
});

test('end to end: --format junit on a stdio App is JUnit XML on stdout, exit 0', () => {
  const r = run(['--format', 'junit', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<testsuites name="mcp-app-check" tests="\d+" failures="0"/);
  assert.match(r.stdout, /<testsuite name="MCP App check: fixture-app 1.2.3"/);
});

// Round 13 (2026-12-21), dogfooding: a run "passed" with 11 of 13 tools never called (they declare
// destructiveHint: true), and a --calls entry for a renamed tool was dropped without a word. The
// totals line now always says how many tools were called; an uncalled UI tool is a `coverage`
// warning and an entry for a tool the server does not list a `calls-unknown-tool` warning, so
// --strict fails on both.
const COVERAGE = {
  tools: 13,
  called: 2,
  notCalled: Array.from({ length: 11 }, (_, i) => ({ tool: `delete_${i}`, reason: 'destructive', view: true })),
};

test('the totals line says how many tools were called, in every format', () => {
  const two = findings.slice(0, 2);
  const cov = '2 of 13 tools called, 11 not called (destructive: pass --allow-destructive or give them arguments in --calls)';
  assert.equal(coverageText(COVERAGE), cov);
  assert.equal(coverageText({ tools: 3, called: 3, notCalled: [] }), 'all 3 tools called');
  assert.equal(coverageText({ tools: 1, called: 1, notCalled: [] }), '1 of 1 tool called');
  assert.equal(coverageText({ tools: 0, called: 0, notCalled: [] }), 'the server lists no tools');
  assert.equal(coverageText(undefined), '', 'no coverage given: the totals line as before');
  assert.equal(
    coverageText({ tools: 4, called: 1, notCalled: [{ tool: 'a', reason: 'destructive', view: true }, { tool: 'b', reason: 'no-view', view: false }, { tool: 'c', reason: 'app-only', view: true }] }),
    '1 of 4 tools called, 3 not called (1 destructive: pass --allow-destructive or give them arguments in --calls; 1 app-only: the view calls them, the check does not; 1 without a view: the check calls only UI tools)',
  );
  assert.equal(report(two, { coverage: COVERAGE }).split('\n').at(-1), `1 passed, 1 warning(s), 0 failed \u2014 ${cov}`);
  assert.equal(report(two, { coverage: COVERAGE, strict: true }).split('\n').at(-1), `1 passed, 1 warning(s), 0 failed \u2014 ${cov} (--strict: warnings fail)`);
  assert.match(githubReport(two, { coverage: COVERAGE }), new RegExp(`^MCP App check passed: 1 passed, 1 warning\\(s\\), 0 failed \u2014 2 of 13 tools called, 11 not called \\(destructive: `, 'm'));
  assert.match(stepSummary({ findings: two, server: { name: 'app' }, seconds: 2, coverage: COVERAGE }), /^1 passed, 1 warning\(s\), 0 failed in 2 s \u2014 2 of 13 tools called, 11 not called/m);
  assert.match(junitReport({ findings: two, server: { name: 'app' }, coverage: COVERAGE }), /<properties><property name="coverage" value="2 of 13 tools called, 11 not called \(destructive: [^"]*"\/><property name="tools" value="13"\/><property name="toolsCalled" value="2"\/><\/properties>/);
  assert.doesNotMatch(junitReport({ findings: two, server: { name: 'app' } }), /<properties>/);
  const json = jsonReport({ target: { command: 'node', args: [] }, findings: two, seconds: 0, coverage: COVERAGE });
  assert.deepEqual(Object.keys(json.coverage), ['tools', 'called', 'notCalled', 'text']);
  assert.deepEqual([json.coverage.tools, json.coverage.called, json.coverage.notCalled.length, json.coverage.text], [13, 2, 11, cov]);
  assert.deepEqual(json.coverage.notCalled[0], { tool: 'delete_0', reason: 'destructive', view: true });
});

test('end to end: an uncalled destructive UI tool is a coverage warning; --strict fails; the totals count it', () => {
  const env = { APP_CHECK_FIXTURE: 'mixed' };
  const r = run(['--json', '--', process.execPath, FIXTURE], env);
  assert.equal(r.status, 0, 'a warning, not a failure');
  const j = JSON.parse(r.stdout);
  assert.deepEqual([j.coverage.tools, j.coverage.called], [4, 1]);
  assert.deepEqual(j.coverage.notCalled, [
    { tool: 'delete_all_trips', reason: 'destructive', view: true },
    { tool: 'save_note', reason: 'app-only', view: true },
    { tool: 'server_time', reason: 'no-view', view: false },
  ]);
  const cov = j.findings.filter((f) => f.id === 'coverage');
  assert.equal(cov.length, 1, 'one coverage finding, for the UI tool the model can call');
  assert.equal(cov[0].level, 'warn');
  assert.equal(cov[0].title, '1 of 2 UI tool(s) never called: their results and views went untested');
  assert.equal(cov[0].detail, 'delete_all_trips (it declares destructiveHint: true)');
  assert.match(cov[0].fix, /^For delete_all_trips: give real arguments in --calls .*--allow-destructive.*\.$/);
  const strict = run(['--strict', '--', process.execPath, FIXTURE], env);
  assert.equal(strict.status, 1, strict.stdout);
  assert.match(strict.stdout, /^WARN {2}1 of 2 UI tool\(s\) never called: their results and views went untested$/m);
  assert.match(strict.stdout, /^\d+ passed, 1 warning\(s\), 0 failed, \d+ skipped \u2014 1 of 4 tools called, 3 not called \(1 destructive: pass --allow-destructive or give them arguments in --calls; 1 app-only: [^;]+; 1 without a view: the check calls only UI tools\) \(--strict: warnings fail\)$/m);
  // Given arguments, it is called: no coverage warning, --strict passes; the app-only and the
  // view-less tool are reported in the totals, not warned about.
  const given = run(['--strict', '--call', 'delete_all_trips={}', '--call', 'server_time={}', '--', process.execPath, FIXTURE], env);
  assert.equal(given.status, 0, given.stdout);
  assert.doesNotMatch(given.stdout, /never called/);
  // An entry for a tool the check does not call is said, not dropped: a skip, not a warning.
  assert.match(given.stdout, /^SKIP {2}--call gives arguments for server_time, which the check does not call: it has no view; the check calls only UI tools$/m);
  assert.match(given.stdout, /\u2014 2 of 4 tools called, 2 not called \(1 app-only: .*; 1 without a view: /);
});

test('end to end: arguments for a tool the server does not list are a warning that --strict fails on', () => {
  const dir = mkdtempSync(join(tmpdir(), 'app-check-unknown-'));
  try {
    const file = join(dir, 'calls.json');
    writeFileSync(file, JSON.stringify({ show_wrd: { word: 'hi' }, show_word: { word: 'hello' } }));
    const r = run(['--json', '--calls', file, '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    const unknown = j.findings.filter((f) => f.id === 'calls-unknown-tool');
    assert.equal(unknown.length, 1, r.stdout);
    assert.equal(unknown[0].level, 'warn');
    assert.equal(unknown[0].title, `--calls ${file} gives arguments for show_wrd, a tool the server does not list`);
    assert.equal(unknown[0].fix, "No tool named show_wrd; the server's tools are: show_word: rename the entry to the tool's current name or remove it.");
    assert.equal(j.coverage.text, '1 of 1 tool called');
    const strict = run(['--strict', '--calls', file, '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
    assert.equal(strict.status, 1, strict.stdout);
    assert.match(strict.stdout, /^WARN {2}--calls .*calls\.json gives arguments for show_wrd, a tool the server does not list$/m);
    // The same for --call; a name that differs only in case, - or _ is named as the likely rename.
    const flag = run(['--json', '--strict', '--call', 'Show-Word={"word":"hi"}', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
    assert.equal(flag.status, 1);
    const f = JSON.parse(flag.stdout).findings.find((x) => x.id === 'calls-unknown-tool');
    assert.equal(f.title, '--call gives arguments for Show-Word, a tool the server does not list');
    assert.match(f.fix, /: rename the entry to show_word or remove it\.$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('end to end: every tool called: the totals say so, and there is no coverage finding', () => {
  const r = run(['--json', '--strict', '--', process.execPath, FIXTURE], { APP_CHECK_FIXTURE: 'clean' });
  assert.equal(r.status, 0, r.stdout);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.coverage, { tools: 1, called: 1, notCalled: [], text: '1 of 1 tool called' });
  assert.equal(j.findings.filter((f) => /^(coverage|calls-)/.test(f.id)).length, 0);
});
