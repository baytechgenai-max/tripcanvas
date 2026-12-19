// The leak scan for anything this repo publishes as a static site (the web demo): it must carry no
// absolute local paths, no secrets, no source maps or env files, and nothing that names the person
// who built it. Personal details are never written into the repo: the scan reads them from the
// machine it runs on (home directory, user name, git identity), so it catches them without listing them.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, relative } from 'node:path';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Content rules: [name, pattern]. Every match is a finding. */
export const RULES = [
  ['absolute macOS path', /\/Users\/[A-Za-z0-9._-]+/],
  ['absolute Linux home path', /\/home\/[a-z_][a-z0-9_-]*\//],
  ['absolute Windows path', /[A-Za-z]:\\\\?Users\\\\?[A-Za-z0-9._-]+/],
  ['temporary folder path', /\/(?:private\/)?var\/folders\/|\/tmp\/[A-Za-z0-9._-]+\//],
  ['file URL with a path', /file:\/\/\/[A-Za-z~]/], // the view builds file:///${name} download URIs: not a path
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['API key (OpenAI/Anthropic style)', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/],
  ['Stripe key', /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Cloudflare token assignment', /\bCLOUDFLARE_(?:API_TOKEN|ACCOUNT_ID)\s*[=:]/],
  ['e-mail address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/],
];

/**
 * Addresses that may appear: none today. Add one only after checking where it comes from (for
 * example a licence header in a bundled package), with that reason next to it.
 */
export const ALLOWED_EMAILS = new Set([]);

/** File names that must never be published. */
const BAD_FILES = [/\.map$/, /(^|\/)\.env/, /(^|\/)\.git(\/|$)/, /\.pem$/, /\.key$/, /(^|\/)\.npmrc$/, /(^|\/)\.DS_Store$/];

/**
 * Account names shared by many machines (containers, CI runners, dev boxes). They say nothing about who built
 * the bundle and occur in any JS bundle ("node", "user", "root"), so they are not treated as identifiers.
 */
export const GENERIC_ACCOUNTS = new Set(['root', 'node', 'user', 'users', 'runner', 'admin', 'administrator', 'ubuntu', 'debian', 'vagrant', 'docker', 'guest', 'test', 'build', 'builder', 'ec2-user', 'codespace', 'gitpod', 'vscode', 'www-data', 'app']);

/**
 * Public by design: the project's GitHub account. The demo links to the repository under it, and
 * maintainers commit as it, so it is not a leak when it appears in the bundle.
 */
export const PUBLIC_IDENTITIES = new Set(['baytechgenai-max']);

/** The machine's own identifiers: home directory, user name, git name and e-mail (only when long enough to be specific). */
export function localIdentifiers({ home = homedir(), username } = {}) {
  const ids = new Set();
  const add = (s) => {
    const v = String(s ?? '').trim();
    if (v.length >= 4) ids.add(v);
  };
  const generic = (name) => GENERIC_ACCOUNTS.has(String(name ?? '').trim().toLowerCase());
  // A home folder named after a generic account (/root, /home/node) is as unspecific as the name itself.
  const homeName = String(home ?? '').split(/[\\/]/).filter(Boolean).pop();
  if (!generic(homeName)) add(home);
  try {
    const name = username ?? userInfo().username;
    if (!generic(name)) add(name);
  } catch {
    // no user record (some containers)
  }
  for (const key of ['user.name', 'user.email']) {
    try {
      const value = execFileSync('git', ['config', '--get', key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (!PUBLIC_IDENTITIES.has(value.trim().toLowerCase())) add(value);
    } catch {
      // not set
    }
  }
  return [...ids];
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

/**
 * Scan a folder. Returns findings `{ file, rule, sample }` (empty when clean).
 * @param {string} dir
 * @param {{ identifiers?: string[] }} [options] identifiers: extra strings that must not appear (defaults to localIdentifiers()).
 */
export function scanForLeaks(dir, { identifiers = localIdentifiers() } = {}) {
  const found = [];
  const rules = [...RULES, ...identifiers.map((id) => [`local identifier (${id.length} characters)`, new RegExp(escape(id), 'i')])];
  for (const path of files(dir)) {
    const file = relative(dir, path);
    for (const bad of BAD_FILES) if (bad.test(file)) found.push({ file, rule: 'file that must not be published', sample: file });
    const text = readFileSync(path, 'latin1');
    for (const [rule, pattern] of rules) {
      const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
      for (const m of text.matchAll(global)) {
        if (rule === 'e-mail address' && ALLOWED_EMAILS.has(m[0].toLowerCase())) continue;
        // An identifier is reported by rule only, so the report does not print it either.
        const sample = rule.startsWith('local identifier') ? '(hidden)' : text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20).replace(/\s+/g, ' ');
        found.push({ file, rule, sample });
        break;
      }
    }
  }
  return found;
}
