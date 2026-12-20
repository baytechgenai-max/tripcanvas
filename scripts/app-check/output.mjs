// How `npm run check:app` reports: plain text for people, JSON for scripts (`--json`, a stable shape
// with a version number), and GitHub workflow annotations (`--format github`). Pure functions, no
// I/O, so each format is tested offline. The exit status rule lives here too.
import { CHECKER, summarize } from './rules.mjs';

/** The JSON report's shape version. Raised only when a field is removed or changes meaning. */
export const JSON_VERSION = 1;

/** Exit status: 0 nothing failed, 1 a check failed (or, with --strict, warned), 2 usage or connection. */
export const EXIT = { ok: 0, failed: 1, usage: 2 };

export function exitCodeFor(summary, strict = false) {
  return summary.fail || (strict && summary.warn) ? EXIT.failed : EXIT.ok;
}

const MARK = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', skip: 'SKIP' };

/** What the totals line adds under --strict, so an exit 1 with "0 failed" says why. */
export const STRICT_NOTE = ' (--strict: warnings fail)';

/** How each reason a tool was not called reads in the totals line, with what to do about it. */
const NOT_CALLED_TEXT = {
  destructive: ['destructive', 'pass --allow-destructive or give them arguments in --calls'],
  'app-only': ['app-only', 'the view calls them, the check does not'],
  'no-view': ['without a view', 'the check calls only UI tools'],
};

/**
 * How many of the server's tools the check called (`coverage` from protocolChecks), for the totals
 * line: "all 3 tools called", or "2 of 13 tools called, 11 not called (destructive: pass ...)".
 * Empty when there is no coverage to report.
 */
export function coverageText(coverage) {
  if (!coverage || typeof coverage.tools !== 'number') return '';
  const { tools, called, notCalled = [] } = coverage;
  if (!tools) return 'the server lists no tools';
  const noun = tools === 1 ? 'tool' : 'tools';
  if (!notCalled.length) return tools === 1 ? '1 of 1 tool called' : `all ${tools} tools called`;
  const reasons = Object.keys(NOT_CALLED_TEXT).filter((r) => notCalled.some((n) => n.reason === r));
  const parts = reasons.map((r) => {
    const k = notCalled.filter((n) => n.reason === r).length;
    const [label, how] = NOT_CALLED_TEXT[r];
    return `${reasons.length > 1 ? `${k} ` : ''}${label}: ${how}`;
  });
  return `${called} of ${tools} ${noun} called, ${notCalled.length} not called (${parts.join('; ')})`;
}

/** The totals: counts by level, then the tool coverage (when given), then STRICT_NOTE under `strict`. */
export function totalsLine(findings, { strict = false, coverage, seconds } = {}) {
  const s = summarize(findings);
  const cov = coverageText(coverage);
  return `${s.pass} passed, ${s.warn} warning(s), ${s.fail} failed${s.skip ? `, ${s.skip} skipped` : ''}${seconds !== undefined ? ` in ${seconds} s` : ''}${cov ? ` \u2014 ${cov}` : ''}${strict ? STRICT_NOTE : ''}`;
}

/**
 * The plain-text report: one line per finding, details and the fix under warnings and failures,
 * then the totals (the tool coverage when given, STRICT_NOTE under `strict`).
 */
export function report(findings, { verbose = false, strict = false, coverage } = {}) {
  const lines = [];
  for (const f of findings) {
    lines.push(`${MARK[f.level]}  ${f.title}`);
    if (f.detail && (verbose || f.level === 'warn' || f.level === 'fail')) lines.push(`      ${f.detail}`);
    if (f.fix) lines.push(`      fix: ${f.fix}`);
  }
  lines.push('', totalsLine(findings, { strict, coverage }));
  return lines.join('\n');
}

/**
 * The `--json` report. `target` is { command, args } or { url }; `server` what the server said it
 * is (or null). Findings keep their order; every field is always present (empty string when unset).
 */
export function jsonReport({ target, server = null, options = {}, findings, seconds, exitCode, coverage }) {
  const summary = summarize(findings);
  return {
    version: JSON_VERSION,
    checker: { ...CHECKER },
    target,
    server: server ? { name: server.name ?? '', version: server.version ?? '' } : null,
    options: { render: !!options.render, strict: !!options.strict, allowDestructive: !!options.allowDestructive },
    summary,
    coverage: coverage ? { tools: coverage.tools, called: coverage.called, notCalled: (coverage.notCalled ?? []).map(({ tool, reason, view }) => ({ tool, reason, view: !!view })), text: coverageText(coverage) } : null,
    exitCode: exitCode ?? exitCodeFor(summary, options.strict),
    seconds,
    findings: findings.map(({ id, level, title, detail, fix }) => ({ id, level, title, detail: detail ?? '', fix: fix ?? '' })),
  };
}

/**
 * The `--json` report when the check could not run: `usage` (bad options), `connect` (the server
 * could not be started or reached), `browser` (--render, and Chrome could not be started), or
 * `internal` (anything else that stopped the check, e.g. the server broke the protocol).
 */
export function jsonError(code, message) {
  return { version: JSON_VERSION, checker: { ...CHECKER }, error: { code, message }, exitCode: EXIT.usage };
}

// GitHub workflow commands: https://docs.github.com/actions/reference/workflow-commands-for-github-actions
/** A workflow command's message: %, CR and LF escaped. */
export function escapeData(s) {
  return String(s).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** A workflow command's property value (title=...): also ':' and ','. */
export function escapeProperty(s) {
  return escapeData(s).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

/**
 * Text that goes to a GitHub Actions log as plain lines, made unable to run a workflow command.
 * The runner splits output at CR, LF and CRLF, trims leading whitespace, and treats a line that
 * then starts with `::` as a command (.NET whitespace includes U+0085) (`::error`, `::add-mask::`, `::stop-commands::`, ...), and
 * `##[` anywhere in a line as an old-style one. Server-controlled strings (tool names, view console
 * messages, error texts) reach the report, so every line is cleaned: a leading `::` becomes `: :`
 * and `##[` becomes `# #[`. Lines are split the way the runner splits them.
 */
export function neutralizeCommands(text) {
  return String(text)
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/^([\s\u0085]*):(?=:)/, '$1: ').replaceAll('##[', '# #['))
    .join('\n');
}

/**
 * `--format github`: one `::error` per failure and one `::warning` per warning, titled with the
 * finding, the detail and the fix in the message, then the plain report and a summary line. With
 * `strict`, warnings are `::error` too, since they fail the run.
 */
export function githubReport(findings, { strict = false, label = 'MCP App check', verbose = false, coverage } = {}) {
  const lines = [];
  for (const f of findings) {
    if (f.level !== 'fail' && f.level !== 'warn') continue;
    const kind = f.level === 'fail' || strict ? 'error' : 'warning';
    const message = [f.detail, f.fix ? `Fix: ${f.fix}` : ''].filter(Boolean).join('\n') || f.title;
    lines.push(`::${kind} title=${escapeProperty(`${label}: ${f.title}`)}::${escapeData(message)}`);
  }
  const s = summarize(findings);
  // The plain report is the only part not escaped as command data: neutralized line by line.
  lines.push(`::group::${escapeData(`${label}: all ${findings.length} findings`)}`, neutralizeCommands(report(findings, { verbose, strict, coverage })), '::endgroup::');
  const verdict = exitCodeFor(s, strict) ? 'failed' : 'passed';
  // Tool names reach the totals through the coverage text only as counts: nothing to escape.
  lines.push(`${label} ${verdict}: ${totalsLine(findings, { strict, coverage })}`);
  return lines.join('\n');
}

function cell(s) {
  return String(s ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** A Markdown summary for $GITHUB_STEP_SUMMARY: the totals, then every warning and failure with its fix. */
export function stepSummary({ findings, server, target, strict = false, seconds, coverage }) {
  const s = summarize(findings);
  const name = server ? `${server.name} ${server.version ?? ''}`.trim() : target?.url ?? [target?.command, ...(target?.args ?? [])].join(' ');
  const verdict = exitCodeFor(s, strict) ? 'failed' : 'passed';
  const lines = [
    `### MCP App check: ${cell(name)} ${verdict}`,
    '',
    `${cell(totalsLine(findings, { strict, coverage, seconds }))}.`,
  ];
  const bad = findings.filter((f) => f.level === 'fail' || f.level === 'warn');
  if (bad.length) {
    lines.push('', '| Level | Finding | Detail | Fix |', '|---|---|---|---|');
    for (const f of bad) lines.push(`| ${MARK[f.level]} | ${cell(f.title)} | ${cell(f.detail)} | ${cell(f.fix)} |`);
  }
  return `${lines.join('\n')}\n`;
}

// `--format junit`, as in the standalone mcp-app-check 0.3.0.

/** Text for XML: the five special characters escaped, control characters dropped. */
export function escapeXml(s) {
  return String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * JUnit XML (the shape CI systems read: one testsuite, one testcase per finding). A failure is a
 * <failure>; a warning passes, with its text in <system-out>, unless `strict`, where it fails;
 * a skip is <skipped/>.
 */
export function junitReport({ findings, server = null, target, strict = false, seconds = 0, coverage }) {
  const s = summarize(findings);
  const name = server ? `${server.name} ${server.version ?? ''}`.trim() : target?.url ?? [target?.command, ...(target?.args ?? [])].join(' ');
  const failures = s.fail + (strict ? s.warn : 0);
  const cases = findings.map((f) => {
    const head = `<testcase classname="${escapeXml(`${CHECKER.name}.${f.id}`)}" name="${escapeXml(`${MARK[f.level]} ${f.title}`)}" time="0">`;
    const body = [f.detail, f.fix ? `Fix: ${f.fix}` : ''].filter(Boolean).join('\n');
    if (f.level === 'fail' || (strict && f.level === 'warn')) return `${head}<failure message="${escapeXml(f.title)}" type="${f.level}">${escapeXml(body)}</failure></testcase>`;
    if (f.level === 'skip') return `${head}<skipped message="${escapeXml(f.title)}"/></testcase>`;
    if (f.level === 'warn') return `${head}<system-out>${escapeXml(`WARN ${f.title}\n${body}`)}</system-out></testcase>`;
    return `${head}</testcase>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="${escapeXml(CHECKER.name)}" tests="${findings.length}" failures="${failures}" errors="0" skipped="${s.skip}" time="${seconds}">`,
    `<testsuite name="${escapeXml(`MCP App check: ${name}`)}" tests="${findings.length}" failures="${failures}" errors="0" skipped="${s.skip}" time="${seconds}">`,
    ...(coverage ? [`<properties><property name="coverage" value="${escapeXml(coverageText(coverage))}"/><property name="tools" value="${coverage.tools}"/><property name="toolsCalled" value="${coverage.called}"/></properties>`] : []),
    ...cases,
    '</testsuite>',
    '</testsuites>',
  ].join('\n');
}
