// `setup` (backend/src/setup.ts, setup-write.ts, setup-main.ts): the printed config and the edits
// to each host's file, run in a temporary HOME / APPDATA / XDG folder and a temporary project, never
// against a real config. The `claude` CLI is a fake that edits the temporary file; nothing real runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  clineFiles,
  bashWord,
  configFile,
  continueEnvProblem,
  continueShownFile,
  continueYaml,
  crushLiteral,
  entryFor,
  gooseShownFile,
  HOSTS,
  npxSpec,
  parseResolved,
  parseSetupArgs,
  rooFiles,
  serverWords,
  setupText,
  SETUP_USAGE,
  shellQuote,
  type ClineEditor,
  type Host,
  type RooEditor,
  type SetupInput,
  type VscodeFile,
} from '../src/setup.js';
import { blankJsonComments, blankTrailingCommas, ConfigError, openCodeServersEntry, planJson, planYaml, removeJson, removeYaml, runSetupWrite, scanToml, type ClaudeCli } from '../src/setup-write.js';
import { setupMain } from '../src/setup-main.js';

interface Sandbox {
  root: string;
  home: string;
  project: string;
  env: Record<string, string>;
  input: SetupInput;
}

function sandbox(): Sandbox {
  const root = mkdtempSync(join(tmpdir(), 'tripcanvas-setup-'));
  const home = join(root, 'home');
  const project = join(root, 'project');
  mkdirSync(home);
  mkdirSync(project);
  // Built from scratch: no CLAUDE_CONFIG_DIR, CODEX_HOME, GEMINI_CLI_HOME or QWEN_HOME from the real environment.
  const env = { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), XDG_CONFIG_HOME: join(home, '.config'), PATH: '' };
  const input: SetupInput = {
    script: join(root, 'clone', 'backend', 'dist', 'index.js'),
    node: 'node',
    nodeAbsolute: join(root, 'node', 'bin', 'node'),
    project,
    platform: process.platform,
  };
  return { root, home, project, env, input };
}

const noClaude: ClaudeCli = {
  find: () => null,
  run: () => {
    throw new Error('the claude CLI must not run here');
  },
};

interface RunOptions {
  yes?: boolean;
  confirm?: ((q: string) => Promise<boolean>) | null;
  global?: boolean;
  vscodeFile?: VscodeFile;
  /** Cline: which settings file. Roo Code with global: which editor's storage. */
  editor?: ClineEditor;
  /** Replaces the sandbox's environment (Cline's CLINE_* variables). */
  env?: Record<string, string | undefined>;
  input?: SetupInput;
  claude?: ClaudeCli;
}

async function run(s: Sandbox, host: Host, action: 'write' | 'remove', o: RunOptions = {}): Promise<{ code: number; out: string }> {
  let out = '';
  const code = await runSetupWrite({
    action,
    host,
    yes: o.yes ?? true,
    global: o.global ?? false,
    ...(o.vscodeFile ? { vscodeFile: o.vscodeFile } : {}),
    ...(o.editor ? { editor: o.editor } : {}),
    input: o.input ?? s.input,
    home: s.home,
    env: o.env ?? s.env,
    confirm: o.confirm === undefined ? null : o.confirm,
    out: (t) => {
      out += t;
    },
    claude: o.claude ?? noClaude,
    now: () => new Date(2026, 11, 21, 3, 4, 5),
  });
  return { code, out };
}

const fileOf = (s: Sandbox, host: Host, global = false) => configFile(host, s.input, { home: s.home, env: s.env, global });
const rooFile = (s: Sandbox, editor?: RooEditor) => configFile('roo', s.input, { home: s.home, env: s.env, global: true, ...(editor ? { editor } : {}) });
const clineFile = (s: Sandbox, editor?: ClineEditor) => configFile('cline', s.input, { home: s.home, env: s.env, ...(editor ? { editor } : {}) });
const backups = (file: string) => (existsSync(dirname(file)) ? readdirSync(dirname(file)).filter((f) => f.startsWith(`${basename(file)}.tripcanvas-`) && f.endsWith('.bak')) : []);
const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** The tripcanvas entry and the other servers in a host's file, parsed. */
function servers(host: Host, text: string): Record<string, unknown> {
  if (host === 'codex') {
    const out: Record<string, Record<string, string>> = {};
    for (const st of scanToml(text)) if (st.kind === 'kv' && st.path[0] === 'mcp_servers') (out[st.path[1]!] ??= {})[st.path[2]!] = st.value!;
    return out;
  }
  const parsed = JSON.parse(blankTrailingCommas(blankJsonComments(text))) as Record<string, Record<string, unknown>>;
  return parsed[host === 'vscode' ? 'servers' : host === 'opencode' || host === 'kilo' || host === 'crush' ? 'mcp' : host === 'zed' ? 'context_servers' : 'mcpServers'] ?? {};
}

/** A file with another server, comments where the host allows them, odd indentation, and optionally a stale tripcanvas entry. */
function fixture(host: Host, stale: boolean): { text: string; keep: string[] } {
  const old = '"/old/place/backend/dist/index.js"';
  switch (host) {
    case 'codex':
      return {
        text: `model = "gpt-5"\n\n# my servers\n[mcp_servers.other]\ncommand = "other-server"\nargs = ["--flag"]\n${stale ? `\n[mcp_servers.tripcanvas]\ncommand = "node"\nargs = [${old}]\n` : ''}`,
        keep: ['model = "gpt-5"', '# my servers', '[mcp_servers.other]\ncommand = "other-server"\nargs = ["--flag"]'],
      };
    case 'opencode':
    case 'kilo':
      // JSONC as OpenCode's (and Kilo's) docs write it: comments and trailing commas.
      return {
        text: `{\n  "$schema": "https://opencode.ai/config.json",\n  // kept: a comment at the top\n  "mcp": {\n    "other": {\n      "type": "local",\n      "command": ["other-server", "--flag"],\n      "environment": { "TOKEN": "{env:TOKEN}" },\n    }, // kept: after the other server\n${stale ? `    "tripcanvas": { "type": "local", "command": ["node", ${old}], "enabled": true },\n` : ''}  },\n  "model": "anthropic/claude-sonnet-5-5",\n}\n`,
        keep: ['  // kept: a comment at the top', '    }, // kept: after the other server\n', '      "environment": { "TOKEN": "{env:TOKEN}" },', '  "model": "anthropic/claude-sonnet-5-5",\n}\n'],
      };
    case 'zed':
      // Zed's settings are JSONC: comments and trailing commas, the flat { command, args } entry.
      return {
        text: `// Zed settings\n{\n  "theme": "One Dark",\n  "context_servers": {\n    "other": {\n      "command": "other-server",\n      "args": ["--flag"],\n    }, // kept: after the other server\n${stale ? `    "tripcanvas": { "command": "node", "args": [${old}] },\n` : ''}  },\n  "agent": { "default_model": { "provider": "anthropic", "model": "claude-sonnet-4" } },\n}\n`,
        keep: ['// Zed settings', '  "theme": "One Dark",', '      "args": ["--flag"],\n    }, // kept: after the other server\n', '  "agent": { "default_model": { "provider": "anthropic", "model": "claude-sonnet-4" } },\n}\n'],
      };
    case 'crush':
      // Plain JSON as Crush's docs write it ($schema, options), its own `type` on each entry.
      return {
        text: `{\n  "$schema": "https://charm.land/crush.json",\n  "options": { "debug": false },\n  "mcp": {\n    "other": {\n      "type": "stdio",\n      "command": "other-server",\n      "args": ["--flag"]\n    }${stale ? `,\n    "tripcanvas": {\n      "type": "stdio",\n      "command": "node",\n      "args": [${old}]\n    }` : ''}\n  }\n}\n`,
        keep: ['  "$schema": "https://charm.land/crush.json",', '  "options": { "debug": false },', '    "other": {\n      "type": "stdio",\n      "command": "other-server",\n      "args": ["--flag"]\n    }'],
      };
    case 'vscode':
    case 'cursor':
    case 'gemini':
    case 'qwen':
    case 'copilot': {
      const key = host === 'vscode' ? 'servers' : 'mcpServers';
      return {
        text: `{\n    // kept: a comment at the top\n    "theme": "dark",\n    "${key}": {\n        "other": { "command": "other-server", "args": ["--flag"] } /* kept: inline */${stale ? `,\n        "tripcanvas": { "command": "node", "args": [${old}] }` : ''}\n    }\n}\n`,
        // The comment after the other server stays (on its line: a comma may come before it).
        keep: ['    // kept: a comment at the top', '    "theme": "dark",', '        "other": { "command": "other-server", "args": ["--flag"] }', ' /* kept: inline */'],
      };
    }
    default:
      return {
        text: `{\n    "numStartups": 3,\n    "mcpServers": {\n        "other": {\n            "command": "other-server",\n            "args": ["--flag"]\n        }${stale ? `,\n        "tripcanvas": {\n            "command": "node",\n            "args": [${old}]\n        }` : ''}\n    }\n}\n`,
        keep: ['    "numStartups": 3,', '        "other": {\n            "command": "other-server",\n            "args": ["--flag"]\n        }'],
      };
  }
}

function assertEntry(s: Sandbox, host: Host, text: string): void {
  const entry = entryFor(host, s.input);
  const got = servers(host, text).tripcanvas as Record<string, unknown> | undefined;
  assert.ok(got, `${host}: the tripcanvas entry is there`);
  if (host === 'codex') {
    const codex = entryFor('codex', s.input);
    assert.equal(got.command, JSON.stringify(codex.command));
    assert.equal(got.args, `[${codex.args.map((a) => JSON.stringify(a)).join(', ')}]`);
  } else assert.deepEqual(got, entry);
}

// Continue (a block file of TripCanvas's own) and Goose (config.yaml, which must exist) are YAML: their own tests are further down.
for (const host of HOSTS.filter((h) => h !== 'continue' && h !== 'goose')) {
  test(`${host}: a new file, then a re-run changes nothing, then --remove undoes it`, async () => {
    const s = sandbox();
    try {
      const file = fileOf(s, host);
      const first = await run(s, host, 'write');
      assert.equal(first.code, 0, first.out);
      assert.match(first.out, /^\+.*tripcanvas/m, 'the diff is shown');
      const written = readFileSync(file, 'utf8');
      assertEntry(s, host, written);
      assert.deepEqual(backups(file), [], 'nothing to back up for a new file');

      const again = await run(s, host, 'write');
      assert.equal(again.code, 0);
      assert.match(again.out, /nothing to change/);
      assert.equal(readFileSync(file, 'utf8'), written, 'a re-run leaves the file as it was');
      assert.deepEqual(backups(file), [], 'and makes no backup');

      const removed = await run(s, host, 'remove');
      assert.equal(removed.code, 0, removed.out);
      assert.equal(servers(host, readFileSync(file, 'utf8')).tripcanvas, undefined);
      assert.equal(backups(file).length, 1, 'the remove backed up the file first');
      assert.match((await run(s, host, 'remove')).out, /nothing to remove/);
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });

  test(`${host}: other servers, comments and indentation are kept; a backup is made; --remove gives the file back`, async () => {
    const s = sandbox();
    try {
      const file = fileOf(s, host);
      const { text, keep } = fixture(host, false);
      put(file, text);
      const { code, out } = await run(s, host, 'write');
      assert.equal(code, 0, out);
      const written = readFileSync(file, 'utf8');
      assertEntry(s, host, written);
      for (const k of keep) assert.ok(written.includes(k), `${host} keeps ${JSON.stringify(k)}`);
      const [copy, ...more] = backups(file);
      assert.equal(more.length, 0);
      assert.match(copy!, /\.tripcanvas-20261221-030405\.bak$/);
      assert.equal(readFileSync(join(dirname(file), copy!), 'utf8'), text, 'the backup is the original');
      assert.match(out, /Backed up the original to /);

      assert.match((await run(s, host, 'write')).out, /nothing to change/);
      assert.equal(readFileSync(file, 'utf8'), written);

      assert.equal((await run(s, host, 'remove')).code, 0);
      assert.equal(readFileSync(file, 'utf8'), text, `${host}: --remove gives back the file byte for byte`);
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });

  test(`${host}: a stale tripcanvas entry is replaced, nothing else changes`, async () => {
    const s = sandbox();
    try {
      const file = fileOf(s, host);
      const { text, keep } = fixture(host, true);
      put(file, text);
      const { code, out } = await run(s, host, 'write');
      assert.equal(code, 0, out);
      assert.match(out, /^Update the tripcanvas entry/m);
      const written = readFileSync(file, 'utf8');
      assertEntry(s, host, written);
      assert.ok(!written.includes('/old/place/'), 'the old path is gone');
      for (const k of keep) assert.ok(written.includes(k), `${host} keeps ${JSON.stringify(k)}`);
      assert.deepEqual(Object.keys(servers(host, written)).sort(), ['other', 'tripcanvas']);
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });

  test(`${host}: a file that does not parse is refused and left alone`, async () => {
    const s = sandbox();
    try {
      const file = fileOf(s, host);
      const broken = host === 'codex' ? '[mcp_servers.other\ncommand = "x"\n' : '{ "mcpServers": { "other": { "command": "x", } \n';
      put(file, broken);
      for (const action of ['write', 'remove'] as const) {
        const { code, out } = await run(s, host, action);
        assert.equal(code, 1, out);
        assert.match(out, /not valid (JSON|TOML)/);
        assert.match(out, /Nothing changed/);
      }
      assert.equal(readFileSync(file, 'utf8'), broken);
      assert.deepEqual(backups(file), []);
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });

  test(`${host}: with no terminal and no --yes nothing is written; "no" changes nothing; "yes" writes`, async () => {
    const s = sandbox();
    try {
      const file = fileOf(s, host);
      const none = await run(s, host, 'write', { yes: false, confirm: null });
      assert.equal(none.code, 1);
      assert.match(none.out, /Nothing written: this is not a terminal/);
      assert.match(none.out, /^\+.*tripcanvas/m, 'the change is still shown');
      assert.ok(!existsSync(file), 'no file was created');

      const { text } = fixture(host, false);
      put(file, text);
      assert.equal((await run(s, host, 'write', { yes: false, confirm: null })).code, 1);
      const questions: string[] = [];
      const no = await run(s, host, 'write', { yes: false, confirm: async (q) => (questions.push(q), false) });
      assert.equal(no.code, 0);
      assert.match(no.out, /Nothing changed/);
      assert.equal(readFileSync(file, 'utf8'), text);
      assert.deepEqual(backups(file), []);
      assert.match(questions[0]!, /Write this change to .*\? \[y\/N\]/);

      assert.equal((await run(s, host, 'write', { yes: false, confirm: async () => true })).code, 0);
      assertEntry(s, host, readFileSync(file, 'utf8'));
      assert.equal(backups(file).length, 1);
    } finally {
      rmSync(s.root, { recursive: true, force: true });
    }
  });
}

test('the files are where each host reads them, inside the temporary HOME, APPDATA and project', () => {
  const s = sandbox();
  try {
    const opts = { home: '/h', env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming', XDG_CONFIG_HOME: '/h/.xdg' } };
    const mac = { platform: 'darwin' as const, project: '/p' };
    const win = { platform: 'win32' as const, project: 'C:\\p' };
    const linux = { platform: 'linux' as const, project: '/p' };
    assert.equal(configFile('claude-desktop', mac, opts), '/h/Library/Application Support/Claude/claude_desktop_config.json');
    assert.equal(configFile('claude-desktop', win, opts), 'C:\\Users\\u\\AppData\\Roaming\\Claude\\claude_desktop_config.json');
    assert.equal(configFile('claude-desktop', linux, opts), '/h/.xdg/Claude/claude_desktop_config.json');
    assert.equal(configFile('vscode', mac, opts), '/p/.vscode/mcp.json');
    assert.equal(configFile('claude-code', mac, opts), '/h/.claude.json');
    assert.equal(configFile('claude-code', mac, { ...opts, env: { CLAUDE_CONFIG_DIR: '/c' } }), '/c/.claude.json');
    assert.equal(configFile('codex', mac, opts), '/h/.codex/config.toml');
    assert.equal(configFile('cursor', mac, opts), '/p/.cursor/mcp.json');
    assert.equal(configFile('cursor', mac, { ...opts, global: true }), '/h/.cursor/mcp.json');
    assert.equal(configFile('gemini', mac, opts), '/h/.gemini/settings.json');
    assert.equal(configFile('opencode', mac, opts), '/p/opencode.json');
    assert.equal(configFile('opencode', mac, { ...opts, global: true }), '/h/.xdg/opencode/opencode.json');
    assert.equal(configFile('copilot', mac, opts), '/h/.copilot/mcp-config.json');
    assert.equal(configFile('copilot', mac, { ...opts, env: { COPILOT_HOME: '/c/copilot', XDG_CONFIG_HOME: '/x' } }), '/c/copilot/mcp-config.json', 'COPILOT_HOME replaces ~/.copilot, XDG is not used');
    assert.equal(configFile('copilot', win, { home: 'C:\\Users\\u', env: {} }), 'C:\\Users\\u\\.copilot\\mcp-config.json');
    assert.equal(configFile('copilot', win, { home: 'C:\\Users\\u', env: { COPILOT_HOME: 'D:\\cp' } }), 'D:\\cp\\mcp-config.json');
    assert.equal(configFile('vscode', mac, { ...opts, vscodeFile: 'root' }), '/p/.mcp.json');
    assert.equal(configFile('vscode', win, { ...opts, vscodeFile: 'root' }), 'C:\\p\\.mcp.json');
    assert.equal(configFile('vscode', mac, { ...opts, vscodeFile: 'vscode' }), '/p/.vscode/mcp.json');
    for (const host of HOSTS) {
      for (const global of [false, true]) {
        const file = fileOf(s, host, global);
        assert.ok(file.startsWith(s.root), `${host}: ${file} is in the sandbox`);
      }
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('opencode: the file opencode mcp add would pick; the global folder follows OPENCODE_CONFIG_DIR and XDG_CONFIG_HOME, on every platform', () => {
  const has = (...files: string[]) => ({ home: '/h', env: {}, exists: (file: string) => files.includes(file) });
  const mac = { platform: 'darwin' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  assert.equal(configFile('opencode', mac, has()), '/p/opencode.json');
  assert.equal(configFile('opencode', mac, has('/p/opencode.jsonc')), '/p/opencode.jsonc');
  assert.equal(configFile('opencode', mac, has('/p/opencode.jsonc', '/p/opencode.json')), '/p/opencode.json');
  assert.equal(configFile('opencode', mac, has('/p/.opencode/opencode.jsonc')), '/p/.opencode/opencode.jsonc');
  assert.equal(configFile('opencode', mac, { ...has(), global: true }), '/h/.config/opencode/opencode.json');
  assert.equal(configFile('opencode', mac, { ...has('/h/.config/opencode/opencode.jsonc'), global: true }), '/h/.config/opencode/opencode.jsonc');
  assert.equal(configFile('opencode', mac, { home: '/h', env: { XDG_CONFIG_HOME: '/x', OPENCODE_CONFIG_DIR: '/oc' }, global: true }), '/oc/opencode.json');
  assert.equal(configFile('opencode', mac, { home: '/h', env: { OPENCODE_CONFIG_DIR: '/oc' } }), '/p/opencode.json', 'the project file does not move');
  // Windows: built with the Windows path module, as the code builds it; OpenCode keeps the XDG layout there too.
  assert.equal(configFile('opencode', win, has()), 'C:\\p\\opencode.json');
  assert.equal(configFile('opencode', win, { ...has(), home: 'C:\\Users\\u', global: true }), 'C:\\Users\\u\\.config\\opencode\\opencode.json');
  // The entry: Cursor's, as one command array, switched on.
  const clone: SetupInput = { script: '/c/backend/dist/index.js', node: 'node', nodeAbsolute: '/n/bin/node', project: '/p', platform: 'darwin' };
  assert.deepEqual(entryFor('opencode', clone), { type: 'local', command: ['/n/bin/node', '/c/backend/dist/index.js'], enabled: true });
});

test('opencode: JSONC with trailing commas, a stale or switched-off entry replaced, OpenCode 2\'s own mcp.servers pointed out, not edited', async () => {
  const oc = { comments: true, trailingCommas: true, key: 'mcp' };
  const entry = { type: 'local' as const, command: ['/n/bin/node', '/c/backend/dist/index.js'], enabled: true as const };
  const texts = [
    '{\n  "mcp": {\n    "a": { "type": "remote", "url": "https://x" },\n  },\n}\n',
    '{\r\n  "model": "x", // the default\r\n}\r\n',
    '{"mcp": {"a": {"type": "local", "command": ["a"]},},}',
    '{\n  // nothing yet\n  "mcp": {},\n}\n',
  ];
  for (const text of texts) {
    const added = planJson(text, entry, oc);
    assert.equal(added.status, 'add');
    assert.deepEqual((JSON.parse(blankTrailingCommas(blankJsonComments(added.text))) as { mcp: Record<string, unknown> }).mcp.tripcanvas, entry);
    if (text.includes('\r\n')) assert.ok(!/[^\r]\n/.test(added.text), 'CRLF stays CRLF');
    assert.equal(planJson(added.text, entry, oc).status, 'same');
    const removed = removeJson(added.text, oc);
    if (text.includes('"mcp"')) assert.equal(removed.text, text, `round trip of ${JSON.stringify(text)}`);
    else assert.equal(removed.text, '{\r\n  "model": "x", // the default\r\n  "mcp": {},\r\n}\r\n');
  }
  // Written without "enabled", or with an empty environment: the same server. Switched off: stale.
  assert.equal(planJson(`{"mcp": {"tripcanvas": {"type": "local", "command": ${JSON.stringify(entry.command)}, "environment": {}}}}`, entry, oc).status, 'same');
  assert.equal(planJson(`{"mcp": {"tripcanvas": ${JSON.stringify({ ...entry, enabled: false })}}}`, entry, oc).status, 'update');
  assert.equal(planJson(`{"mcp": {"tripcanvas": {"type": "remote", "url": "https://x"}}}`, entry, oc).status, 'update');
  // Trailing commas only where OpenCode allows them; `{,}` is still broken; a comma in a string is not one.
  assert.throws(() => planJson('{"mcpServers": {"a": {},},}', { command: 'x', args: [] }), /not valid JSON/);
  assert.throws(() => planJson('{"mcp": {,}}', entry, oc), /comments and trailing commas allowed/);
  assert.equal(blankTrailingCommas('{"a": ",}", "b": [1,],}'), '{"a": ",}", "b": [1 ] }');
  // OpenCode 2's own form of the same name: noticed.
  const native = '{"mcp": {"servers": {"tripcanvas": {"type": "local", "command": ["old"]}}}}';
  assert.equal(openCodeServersEntry(native), true);
  const s = sandbox();
  try {
    const file = fileOf(s, 'opencode');
    put(file, native);
    const { code, out } = await run(s, 'opencode', 'write');
    assert.equal(code, 0, out);
    assert.match(out, /"mcp" > "servers" > "tripcanvas" \(OpenCode 2's own form\)/);
    assert.match(out, /does not draw MCP Apps views/);
    assert.match(out, /the tools still answer in text/);
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { mcp: { servers: unknown; tripcanvas: unknown } };
    assert.deepEqual(parsed.mcp.servers, { tripcanvas: { type: 'local', command: ['old'] } });
    assert.deepEqual(parsed.mcp.tripcanvas, entryFor('opencode', s.input));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('opencode: an opencode.jsonc already in the project is the file used; --global writes $XDG_CONFIG_HOME/opencode in the temporary HOME', async () => {
  const s = sandbox();
  try {
    const jsonc = join(s.project, 'opencode.jsonc');
    put(jsonc, '{\n  "model": "x", // the default\n}\n');
    assert.equal((await run(s, 'opencode', 'write')).code, 0);
    assert.ok(!existsSync(join(s.project, 'opencode.json')));
    assertEntry(s, 'opencode', readFileSync(jsonc, 'utf8'));
    assert.ok(readFileSync(jsonc, 'utf8').startsWith('{\n  "model": "x", // the default\n  "mcp": {\n'));
    const global = await run(s, 'opencode', 'write', { global: true });
    assert.equal(global.code, 0, global.out);
    assertEntry(s, 'opencode', readFileSync(join(s.env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), 'utf8'));
    assert.match(global.out, /Start opencode in any folder/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cursor --global writes ~/.cursor/mcp.json in the temporary HOME', async () => {
  const s = sandbox();
  try {
    assert.equal((await run(s, 'cursor', 'write', { global: true })).code, 0);
    assertEntry(s, 'cursor', readFileSync(join(s.home, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(!existsSync(join(s.project, '.cursor')));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('claude-code: with claude on PATH its own commands make the change (a fake here), stale entry removed first', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'claude-code');
    const calls: string[][] = [];
    const fake: ClaudeCli = {
      find: () => '/fake/bin/claude',
      run: (exe, args) => {
        assert.equal(exe, '/fake/bin/claude');
        calls.push(args);
        const text = existsSync(file) ? readFileSync(file, 'utf8') : null;
        if (args[1] === 'remove') writeFileSync(file, removeJson(text).text);
        else writeFileSync(file, planJson(text, { ...(JSON.parse(args[5]!) as { command: string; args: string[] }), env: {} } as never).text);
        return { status: 0, stdout: '', stderr: '' };
      },
    };
    put(file, fixture('claude-code', true).text);
    const { code, out } = await run(s, 'claude-code', 'write', { claude: fake });
    assert.equal(code, 0, out);
    assert.deepEqual(calls.map((c) => c.slice(0, 5).join(' ')), ['mcp remove --scope user tripcanvas', 'mcp add-json --scope user tripcanvas']);
    assert.deepEqual(JSON.parse(calls[1]![5]!), entryFor('claude-code', s.input));
    assert.match(out, /Claude Code's own command makes the change/);
    assert.equal(backups(file).length, 1);
    calls.length = 0;
    assert.match((await run(s, 'claude-code', 'write', { claude: fake })).out, /nothing to change/);
    assert.equal(calls.length, 0);
    assert.equal((await run(s, 'claude-code', 'remove', { claude: fake })).code, 0);
    assert.deepEqual(calls.map((c) => c.slice(0, 5).join(' ')), ['mcp remove --scope user tripcanvas']);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('the server line: node and the built bundle from a clone; a pinned npx line from the npx cache', () => {
  const clone: SetupInput = { script: '/c/backend/dist/index.js', node: 'node', nodeAbsolute: '/n/bin/node', project: '/p', platform: 'darwin' };
  assert.deepEqual(serverWords(clone), ['node', '/c/backend/dist/index.js']);
  assert.deepEqual(entryFor('claude-desktop', clone), { command: '/n/bin/node', args: ['/c/backend/dist/index.js'] });
  assert.deepEqual(entryFor('vscode', clone), { type: 'stdio', command: '/n/bin/node', args: ['/c/backend/dist/index.js'] });
  assert.deepEqual(entryFor('codex', clone), { command: 'node', args: ['/c/backend/dist/index.js'] });

  const resolved = 'git+ssh://git@github.com/baytechgenai-max/tripcanvas.git#5acad2e0123456789abcdef0123456789abcdef0';
  assert.deepEqual(parseResolved(resolved), { source: 'github:baytechgenai-max/tripcanvas', commit: '5acad2e0123456789abcdef0123456789abcdef0' });
  assert.equal(parseResolved('https://user:token@github.com/o/r.git#' + 'a'.repeat(40))!.source, 'github:o/r');
  const script = '/u/.npm/_npx/abc/node_modules/tripcanvas/backend/dist/index.js';
  // Keyed the way npxSpec builds the path, so the test holds on Windows too.
  const files: Record<string, string> = { [join(dirname(script), 'install.json')]: JSON.stringify({ resolved }) };
  const read = (f: string) => {
    if (!(f in files)) throw new Error('ENOENT');
    return files[f]!;
  };
  assert.deepEqual(npxSpec(script, read), { spec: 'github:baytechgenai-max/tripcanvas#5acad2e', commit: '5acad2e' });
  assert.deepEqual(npxSpec(script, () => {
    throw new Error('ENOENT');
  }), { spec: 'github:baytechgenai-max/tripcanvas#main', commit: null });

  const npx: SetupInput = { ...clone, script, npx: { spec: 'github:baytechgenai-max/tripcanvas#5acad2e', commit: '5acad2e', npx: 'npx', npxAbsolute: '/n/bin/npx' } };
  assert.deepEqual(serverWords(npx), ['npx', '-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve']);
  assert.deepEqual(entryFor('claude-desktop', npx), {
    command: '/n/bin/npx',
    args: ['-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve'],
    env: { PATH: '/n/bin:/usr/local/bin:/usr/bin:/bin' },
  });
  assert.deepEqual(serverWords({ ...npx, platform: 'win32' }), ['cmd', '/c', 'npx', '-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve']);
  assert.equal(entryFor('claude-desktop', { ...npx, platform: 'win32' }).env, undefined);
  const text = setupText(npx, { home: '/h', env: {} });
  assert.match(text, /pinned to commit 5acad2e/);
  assert.match(text, /npx -y github:baytechgenai-max\/tripcanvas#5acad2e serve --help/);
  assert.match(text, /npx -y github:baytechgenai-max\/tripcanvas#5acad2e setup --write claude-desktop/);
});

test('the printed setup names every host, says where the globe draws, and writes nothing', () => {
  const s = sandbox();
  try {
    const text = setupText(s.input, { home: s.home, env: s.env });
    assert.match(text, /Claude Desktop and VS Code are MCP Apps hosts: the globe and\nthe itinerary draw there/);
    for (const name of ['Claude Desktop', 'VS Code', 'Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'OpenCode', 'GitHub Copilot CLI', 'Cline', 'Roo Code', 'Kilo Code', 'Zed', 'Continue', 'Goose', 'Qwen Code']) assert.ok(text.includes(name), name);
    assert.ok(text.includes(`Roo Code, for this folder: merge this into "mcpServers" in ${join(s.project, '.roo', 'mcp.json')} (every project:`), 'the Roo Code file');
    assert.match(text, /Roo Code's chat does not draw the globe or the itinerary: the tools answer in text there/);
    assert.ok(text.includes(`"mcpServers": {\n        "tripcanvas": { "type": "stdio", "command": ${JSON.stringify(s.input.nodeAbsolute)}, "args": [${JSON.stringify(s.input.script)}] }`), 'Roo Code: absolute Node, type stdio');
    assert.ok(text.includes(`Kilo Code, for this folder: merge this into "mcp" in ${join(s.project, 'kilo.json')} (or .kilo/kilo.jsonc; every project: ${join(s.env.XDG_CONFIG_HOME, 'kilo', 'kilo.json')}, --write kilo --global)`), 'the Kilo Code file');
    assert.match(text, /Kilo Code does not draw the globe or the itinerary: the tools answer in text there/);
    assert.ok(text.includes(`"mcp": {\n        "tripcanvas": { "type": "local", "command": [${JSON.stringify(s.input.nodeAbsolute)}, ${JSON.stringify(s.input.script)}], "enabled": true }`), 'Kilo Code: one command array, switched on');
    assert.ok(text.includes(`Zed, for this folder: merge this into "context_servers" in ${join(s.project, '.zed', 'settings.json')} (every project: ${s.input.platform === 'win32' ? '%APPDATA%\\Zed\\settings.json' : '~/.config/zed/settings.json'}, --write zed --global)`), 'the Zed file');
    assert.match(text, /Zed starts a project's server only in a trusted worktree\. Zed does not draw the globe or the itinerary: the tools answer in text there/);
    assert.ok(text.includes(`"context_servers": {\n        "tripcanvas": { "command": ${JSON.stringify(s.input.nodeAbsolute)}, "args": [${JSON.stringify(s.input.script)}] }`), 'Zed: absolute Node, no type');
    assert.ok(text.includes(`merge this into "mcpServers" in ${clineFile(s, 'shared')} (the file Cline 4.x reads;`), 'the Cline file');
    assert.match(text, /Cline's chat does not draw the globe or the itinerary: the tools answer in text there/);
    assert.ok(text.includes(`"mcpServers": {\n        "tripcanvas": { "type": "stdio", "command": ${JSON.stringify(s.input.nodeAbsolute)}, "args": [${JSON.stringify(s.input.script)}] }`), 'Cline: absolute Node, type stdio');
    assert.ok(text.includes('saoudrizwan.claude-dev'), "Cline 3.x's file is named");
    assert.ok(text.includes(`merge this into "mcpServers" in ${join(s.home, '.copilot', 'mcp-config.json')}`), 'the Copilot CLI file');
    assert.match(text, /Copilot CLI is a terminal: it does not draw the globe or the itinerary, the tools answer in text there/);
    assert.ok(text.includes(`"mcpServers": {\n        "tripcanvas": { "type": "local", "command": ${JSON.stringify(s.input.node)}, "args": [${JSON.stringify(s.input.script)}], "tools": ["*"] }`));
    assert.match(text, /\.vscode\/mcp\.json deprecated \(removed February 2027\): add --vscode-file root/);
    assert.ok(text.includes(join(s.project, '.mcp.json')), 'the root file is named');
    assert.ok(text.includes(`merge this into ${join(s.project, 'opencode.json')}`), 'the OpenCode project file');
    assert.match(text, /OpenCode's terminal does not draw the globe or the itinerary: the tools answer in text there/);
    assert.ok(text.includes(`"mcp": {\n        "tripcanvas": { "type": "local", "command": [${JSON.stringify(s.input.nodeAbsolute)}, ${JSON.stringify(s.input.script)}], "enabled": true }`));
    // A temp path on Windows (RUNNER~1) is quoted, as the printed line must be.
    const script = shellQuote(s.input.script, s.input.platform);
    assert.ok(text.includes(`claude mcp add --scope user tripcanvas -- node ${script}`));
    assert.ok(text.includes(`codex mcp add tripcanvas -- node ${script}`));
    assert.ok(text.includes(JSON.stringify(s.input.nodeAbsolute)), 'desktop apps get an absolute node');
    assert.deepEqual(readdirSync(s.home), []);
    assert.deepEqual(readdirSync(s.project), []);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('setup arguments: hosts, flags and mistakes', () => {
  assert.deepEqual(parseSetupArgs([]), { action: 'print', yes: false, global: false });
  assert.deepEqual(parseSetupArgs(['--write', 'vscode', 'proj', '--yes']), { action: 'write', host: 'vscode', folder: 'proj', yes: true, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'cursor', '--global', '-y']), { action: 'remove', host: 'cursor', yes: true, global: true });
  assert.deepEqual(parseSetupArgs(['--write', 'opencode', '--global']), { action: 'write', host: 'opencode', yes: false, global: true });
  assert.throws(() => parseSetupArgs(['--write', 'gemini', '--global']), /--global is for --write \/ --remove cursor, opencode, roo, kilo, zed or continue only/);
  assert.deepEqual(parseSetupArgs(['--write', 'zed', '--global', '--yes']), { action: 'write', host: 'zed', yes: true, global: true });
  assert.deepEqual(parseSetupArgs(['--remove', 'zed']), { action: 'remove', host: 'zed', yes: false, global: false });
  assert.throws(() => parseSetupArgs(['--write', 'zed', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
  assert.deepEqual(parseSetupArgs(['--write', 'roo', '-y']), { action: 'write', host: 'roo', yes: true, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'kilo', '--global']), { action: 'remove', host: 'kilo', yes: false, global: true });
  assert.deepEqual(parseSetupArgs(['--write', 'roo', '--global', '--editor', 'cursor']), { action: 'write', host: 'roo', yes: false, global: true, editor: 'cursor' });
  for (const bad of [['--write', 'roo', '--editor', 'code'], ['--write', 'roo', '--global', '--editor', 'shared'], ['--write', 'kilo', '--global', '--editor', 'code']]) assert.throws(() => parseSetupArgs(bad), Error);
  assert.deepEqual(parseSetupArgs(['--write', 'copilot', '-y']), { action: 'write', host: 'copilot', yes: true, global: false });
  assert.throws(() => parseSetupArgs(['--write', 'copilot', '--global']), /--global is for/);
  assert.deepEqual(parseSetupArgs(['--write', 'cline', '-y']), { action: 'write', host: 'cline', yes: true, global: false });
  for (const editor of ['shared', 'code', 'insiders', 'vscodium', 'cursor', 'windsurf']) assert.equal(parseSetupArgs(['--remove', 'cline', '--editor', editor]).editor, editor);
  for (const bad of [['--write', 'cline', '--editor'], ['--write', 'cline', '--editor', 'zed'], ['--write', 'codex', '--editor', 'code'], ['--editor', 'code'], ['--write', 'cline', '--global']]) assert.throws(() => parseSetupArgs(bad), Error);
  assert.throws(() => parseSetupArgs(['--write', 'cline', '--editor', 'zed']), /--editor needs shared/);
  assert.throws(() => parseSetupArgs(['--write', 'cursor', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
  assert.deepEqual(parseSetupArgs(['--write', 'vscode', '--vscode-file', 'root']), { action: 'write', host: 'vscode', yes: false, global: false, vscodeFile: 'root' });
  assert.deepEqual(parseSetupArgs(['--remove', 'vscode', '--vscode-file', 'vscode']), { action: 'remove', host: 'vscode', yes: false, global: false, vscodeFile: 'vscode' });
  assert.throws(() => parseSetupArgs(['--write', 'vscode', '--vscode-file']), /--vscode-file needs root/);
  assert.throws(() => parseSetupArgs(['--write', 'vscode', '--vscode-file', 'both']), /--vscode-file needs root/);
  assert.throws(() => parseSetupArgs(['--write', 'cursor', '--vscode-file', 'root']), /--vscode-file is for --write \/ --remove vscode only/);
  assert.throws(() => parseSetupArgs(['--vscode-file', 'root']), /--vscode-file is for/);
  assert.throws(() => parseSetupArgs(['--write', 'vscode', '--vscode-file', 'root', '--global']), /--global is for/);
  assert.equal(parseSetupArgs(['--help']).action, 'help');
  assert.throws(() => parseSetupArgs(['--write']), /needs a host/);
  assert.throws(() => parseSetupArgs(['--write', 'notepad']), /unknown host "notepad"/);
  assert.throws(() => parseSetupArgs(['--write', 'vscode', '--remove', 'vscode']), /one of --write or --remove/);
  assert.throws(() => parseSetupArgs(['--global']), /--global is for/);
  assert.throws(() => parseSetupArgs(['--frobnicate']), /unknown flag/);
  assert.throws(() => parseSetupArgs(['a', 'b']), /one folder only/);
});

test('setupMain: a usage mistake exits 2; --write in a temporary project; no terminal means nothing written', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    assert.equal(await setupMain(['--write', 'notepad'], s.input.script, io), 2);
    assert.match(err, /unknown host/);
    assert.equal(await setupMain(['--write', 'vscode'], s.input.script, io), 1);
    assert.ok(!existsSync(join(s.project, '.vscode')));
    assert.equal(await setupMain(['--write', 'vscode', '--yes'], s.input.script, io), 0);
    assertEntry(s, 'vscode', readFileSync(join(s.project, '.vscode', 'mcp.json'), 'utf8'));
    assert.match(out, /the globe and the itinerary should draw in the chat when the setting chat\.mcp\.apps\.enabled is on/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('the entry point: `setup` prints and writes (never serves); stdin not a terminal writes nothing without --yes', () => {
  const s = sandbox();
  try {
    const entry = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.ts');
    const env = { ...s.env, PATH: process.env.PATH ?? '' };
    const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', entry, 'setup', ...args], { cwd: join(dirname(entry), '..'), env, encoding: 'utf8', input: '', timeout: 60_000 });
    const printed = cli();
    assert.equal(printed.status, 0, printed.stderr);
    assert.match(printed.stdout, /MCP Apps hosts/);
    const asked = cli('--write', 'claude-desktop');
    assert.equal(asked.status, 1, asked.stderr);
    assert.match(asked.stdout, /Nothing written: this is not a terminal/);
    const file = configFile('claude-desktop', { ...s.input, platform: process.platform }, { home: s.home, env: s.env });
    assert.ok(!existsSync(file));
    const yes = cli('--write', 'claude-desktop', '--yes');
    assert.equal(yes.status, 0, yes.stdout + yes.stderr);
    const entryWritten = (JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: Record<string, { args: string[] }> }).mcpServers.tripcanvas!;
    assert.equal(entryWritten.args.at(-1), entry, 'the entry starts the script that ran setup');
    // OpenCode: the project's opencode.json (the folder given), written, run again, taken out.
    const oc = join(s.project, 'opencode.json');
    const ocYes = cli('--write', 'opencode', s.project, '--yes');
    assert.equal(ocYes.status, 0, ocYes.stdout + ocYes.stderr);
    const ocEntry = (JSON.parse(readFileSync(oc, 'utf8')) as { mcp: Record<string, { type: string; command: string[]; enabled: boolean }> }).mcp.tripcanvas!;
    assert.equal(ocEntry.type, 'local');
    assert.equal(ocEntry.enabled, true);
    assert.equal(ocEntry.command.at(-1), entry);
    assert.match(cli('--write', 'opencode', s.project, '--yes').stdout, /nothing to change/);
    assert.equal(cli('--remove', 'opencode', s.project, '--yes').status, 0);
    assert.deepEqual(JSON.parse(readFileSync(oc, 'utf8')), { mcp: {} });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// GitHub Copilot CLI: the generic guarantees run in the HOSTS loop above; these are its own parts.
test('copilot: the entry is Copilot\'s own shape; COPILOT_HOME moves the file; a file made here is private; comments are kept', async () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('copilot', s.input), { type: 'local', command: 'node', args: [s.input.script], tools: ['*'] });
    const own = join(s.root, 'my-copilot');
    s.env.COPILOT_HOME = own;
    const file = join(own, 'mcp-config.json');
    assert.equal(fileOf(s, 'copilot'), file);
    const { code, out } = await run(s, 'copilot', 'write');
    assert.equal(code, 0, out);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { mcpServers: { tripcanvas: { type: 'local', command: 'node', args: [s.input.script], tools: ['*'] } } });
    assert.ok(!existsSync(join(s.home, '.copilot')), 'the real ~/.copilot place is not used when COPILOT_HOME is set');
    // The terminal host: the globe does not draw, the tools answer in text.
    assert.match(out, /Copilot CLI is a terminal, so the globe and the itinerary do not draw there: the tools still answer in text/);
    assert.match(out, /\/mcp reload/);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600, 'a new file is private, as Copilot makes it');
    // An existing file keeps its mode.
    delete s.env.COPILOT_HOME;
    const other = fileOf(s, 'copilot');
    put(other, '{\n  // mine\n  "mcpServers": {}\n}\n');
    assert.equal((await run(s, 'copilot', 'write')).code, 0);
    assert.ok(readFileSync(other, 'utf8').includes('// mine'), 'the comment stays');
    // A server that says `stdio` (which Copilot accepts) or leaves out `tools` (default all) is the same server.
    put(other, JSON.stringify({ mcpServers: { tripcanvas: { type: 'stdio', command: 'node', args: [s.input.script] } } }));
    assert.match((await run(s, 'copilot', 'write')).out, /nothing to change/);
    // A switched-down tools list is another entry: it is replaced.
    put(other, JSON.stringify({ mcpServers: { tripcanvas: { type: 'local', command: 'node', args: [s.input.script], tools: ['plan_trip'] } } }));
    assert.match((await run(s, 'copilot', 'write')).out, /^Update the tripcanvas entry/m);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('copilot and the root .mcp.json read $ in a command as a variable: a path with one is refused, nothing written', async () => {
  const s = sandbox();
  try {
    const odd: SetupInput = { ...s.input, script: join(s.root, 'a$HOME', 'backend', 'dist', 'index.js') };
    for (const [host, o] of [['copilot', {}], ['vscode', { vscodeFile: 'root' as const }]] as const) {
      let out = '';
      const code = await runSetupWrite({ action: 'write', host, yes: true, global: false, ...o, input: odd, home: s.home, env: s.env, confirm: null, out: (t) => void (out += t), claude: noClaude });
      assert.equal(code, 1, out);
      assert.match(out, /reads \$ in a server's command and arguments as an environment variable/);
      assert.match(out, /Nothing changed/);
    }
    assert.ok(!existsSync(join(s.home, '.copilot')));
    assert.ok(!existsSync(join(s.project, '.mcp.json')));
    // --remove has no entry to get wrong: it still works.
    assert.equal((await run(s, 'copilot', 'write')).code, 0);
    let out = '';
    assert.equal(await runSetupWrite({ action: 'remove', host: 'copilot', yes: true, global: false, input: odd, home: s.home, env: s.env, confirm: null, out: (t) => void (out += t), claude: noClaude }), 0, out);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// VS Code's project-root .mcp.json, behind --vscode-file root (off by default).
const rootOpts = { vscodeFile: 'root' as const };
const rootFile = (s: Sandbox) => configFile('vscode', s.input, { home: s.home, env: s.env, vscodeFile: 'root' });
const rootServers = (text: string) => (JSON.parse(text) as { mcpServers?: Record<string, unknown> }).mcpServers ?? {};

test('vscode --vscode-file root: a new .mcp.json, a re-run changes nothing, --remove undoes it; the default file is not touched', async () => {
  const s = sandbox();
  try {
    const file = rootFile(s);
    assert.equal(file, join(s.project, '.mcp.json'));
    const first = await run(s, 'vscode', 'write', rootOpts);
    assert.equal(first.code, 0, first.out);
    assert.match(first.out, /^\+.*tripcanvas/m, 'the diff is shown');
    const written = readFileSync(file, 'utf8');
    // The VS Code entry (type stdio, absolute paths), under mcpServers.
    assert.deepEqual(rootServers(written).tripcanvas, entryFor('vscode', s.input));
    assert.ok(!existsSync(join(s.project, '.vscode')), '.vscode/mcp.json is left alone');
    assert.match(first.out, /workspace-root \.mcp\.json/);
    assert.match(first.out, /chat\.mcp\.workspaceRootConfig\.enabled/);
    assert.match(first.out, /Claude Code and GitHub Copilot CLI read this \.mcp\.json too/);
    assert.match(first.out, /chat\.mcp\.apps\.enabled/);

    const again = await run(s, 'vscode', 'write', rootOpts);
    assert.match(again.out, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), written);
    assert.deepEqual(backups(file), []);

    assert.equal((await run(s, 'vscode', 'remove', rootOpts)).code, 0);
    assert.equal(rootServers(readFileSync(file, 'utf8')).tripcanvas, undefined);
    assert.equal(backups(file).length, 1);
    assert.match((await run(s, 'vscode', 'remove', rootOpts)).out, /nothing to remove/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('vscode --vscode-file root: other servers and the layout are kept, a backup is made, --remove gives the file back; stale replaced', async () => {
  const s = sandbox();
  try {
    const file = rootFile(s);
    const old = '"/old/place/backend/dist/index.js"';
    const text = `{\n    "other": 1,\n    "mcpServers": {\n        "other": {\n            "command": "other-server",\n            "args": ["--flag"]\n        }\n    }\n}\n`;
    put(file, text);
    assert.equal((await run(s, 'vscode', 'write', rootOpts)).code, 0);
    const written = readFileSync(file, 'utf8');
    assert.deepEqual(rootServers(written).tripcanvas, entryFor('vscode', s.input));
    for (const k of ['    "other": 1,', '        "other": {\n            "command": "other-server",\n            "args": ["--flag"]\n        }']) assert.ok(written.includes(k), `keeps ${JSON.stringify(k)}`);
    const [copy, ...more] = backups(file);
    assert.equal(more.length, 0);
    assert.match(copy!, /^\.mcp\.json\.tripcanvas-20261221-030405\.bak$/);
    assert.equal(readFileSync(join(dirname(file), copy!), 'utf8'), text, 'the backup is the original');
    assert.equal((await run(s, 'vscode', 'remove', rootOpts)).code, 0);
    assert.equal(readFileSync(file, 'utf8'), text, 'byte for byte');

    const stale = text.replace('\n    }\n}\n', `,\n        "tripcanvas": { "type": "stdio", "command": "node", "args": [${old}] }\n    }\n}\n`);
    put(file, stale);
    const { code, out } = await run(s, 'vscode', 'write', rootOpts);
    assert.equal(code, 0, out);
    assert.match(out, /^Update the tripcanvas entry/m);
    const fresh = readFileSync(file, 'utf8');
    assert.ok(!fresh.includes('/old/place/'));
    assert.deepEqual(Object.keys(rootServers(fresh)).sort(), ['other', 'tripcanvas']);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('vscode --vscode-file root: an unparseable file (comments too: Claude Code reads it as plain JSON) is refused; no terminal and no --yes writes nothing', async () => {
  const s = sandbox();
  try {
    const file = rootFile(s);
    for (const broken of ['{ "mcpServers": { "other": { "command": "x", } \n', '{\n  // a comment\n  "mcpServers": {}\n}\n']) {
      put(file, broken);
      for (const action of ['write', 'remove'] as const) {
        const { code, out } = await run(s, 'vscode', action, rootOpts);
        assert.equal(code, 1, out);
        assert.match(out, /not valid JSON/);
        assert.match(out, /Nothing changed/);
      }
      assert.equal(readFileSync(file, 'utf8'), broken);
      assert.deepEqual(backups(file), []);
    }
    rmSync(file);
    const none = await run(s, 'vscode', 'write', { ...rootOpts, yes: false, confirm: null });
    assert.equal(none.code, 1);
    assert.match(none.out, /Nothing written: this is not a terminal/);
    assert.match(none.out, /^\+.*tripcanvas/m);
    assert.ok(!existsSync(file));
    const questions: string[] = [];
    const no = await run(s, 'vscode', 'write', { ...rootOpts, yes: false, confirm: async (q) => (questions.push(q), false) });
    assert.equal(no.code, 0);
    assert.match(no.out, /Nothing changed/);
    assert.ok(!existsSync(file));
    assert.equal(questions[0], `Write this change to ${file}? [y/N] `);
    assert.equal((await run(s, 'vscode', 'write', { ...rootOpts, yes: false, confirm: async () => true })).code, 0);
    assert.ok(rootServers(readFileSync(file, 'utf8')).tripcanvas);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('vscode without --vscode-file: byte-identical to before (.vscode/mcp.json, key servers, no .mcp.json); --vscode-file vscode is the same', async () => {
  const s = sandbox();
  try {
    const file = join(s.project, '.vscode', 'mcp.json');
    for (const o of [{}, { vscodeFile: 'vscode' as const }]) {
      const first = await run(s, 'vscode', 'write', o);
      assert.equal(first.code, 0, first.out);
      assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify({ servers: { tripcanvas: { type: 'stdio', command: s.input.nodeAbsolute, args: [s.input.script] } } }, null, 2)}\n`);
      assert.match(first.out, /press Start above the tripcanvas entry in \.vscode\/mcp\.json/);
      assert.ok(!existsSync(join(s.project, '.mcp.json')));
      assert.equal((await run(s, 'vscode', 'remove', o)).code, 0);
      rmSync(file);
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('setupMain: --vscode-file root and copilot end to end in a temporary project and COPILOT_HOME', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    s.env.COPILOT_HOME = join(s.root, 'cp');
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    assert.equal(await setupMain(['--write', 'vscode', '--vscode-file', 'root'], s.input.script, io), 1, 'no terminal and no --yes');
    assert.ok(!existsSync(join(s.project, '.mcp.json')));
    assert.equal(await setupMain(['--write', 'vscode', '--vscode-file', 'root', '--yes'], s.input.script, io), 0);
    assert.deepEqual(rootServers(readFileSync(join(s.project, '.mcp.json'), 'utf8')).tripcanvas, entryFor('vscode', s.input));
    assert.equal(await setupMain(['--write', 'cursor', '--vscode-file', 'root'], s.input.script, io), 2);
    assert.match(err, /--vscode-file is for --write \/ --remove vscode only/);
    assert.equal(await setupMain(['--write', 'copilot', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(s.root, 'cp', 'mcp-config.json'), 'utf8')), { mcpServers: { tripcanvas: entryFor('copilot', s.input) } });
    assert.equal(await setupMain(['--remove', 'copilot', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(s.root, 'cp', 'mcp-config.json'), 'utf8')), { mcpServers: {} });
    assert.match(out, /--vscode-file root|workspace-root/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline: the shared 4.x file, or an editor\'s 3.x file; the environment variables Cline\'s own code reads', () => {
  const posix = { platform: 'linux' as const, project: '/p' };
  const mac = { platform: 'darwin' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  const options = { home: '/home/ana', env: {} };
  const shared = '/home/ana/.cline/data/settings/cline_mcp_settings.json';
  const under = (folder: string) => `${folder}/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json`;
  assert.equal(configFile('cline', posix, options), shared);
  assert.equal(configFile('cline', posix, { ...options, editor: 'shared' }), shared);
  assert.equal(configFile('cline', posix, { ...options, editor: 'code' }), under('/home/ana/.config/Code'));
  assert.equal(configFile('cline', mac, { ...options, editor: 'code' }), under('/home/ana/Library/Application Support/Code'));
  assert.equal(configFile('cline', posix, { ...options, editor: 'insiders' }), under('/home/ana/.config/Code - Insiders'));
  assert.equal(configFile('cline', posix, { ...options, editor: 'vscodium' }), under('/home/ana/.config/VSCodium'));
  assert.equal(configFile('cline', posix, { ...options, editor: 'cursor' }), under('/home/ana/.config/Cursor'));
  assert.equal(configFile('cline', posix, { ...options, editor: 'windsurf' }), under('/home/ana/.config/Windsurf'));
  // Linux: an absolute $XDG_CONFIG_HOME moves VS Code's folder, a relative one does not.
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' }, editor: 'code' }), under('/srv/xdg/Code'));
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: 'rel' }, editor: 'code' }), under('/home/ana/.config/Code'));
  // 4.x: CLINE_MCP_SETTINGS_PATH, else CLINE_DATA_DIR/settings, else CLINE_DIR/data/settings (empty counts as unset).
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { CLINE_DIR: '/srv/cline' } }), '/srv/cline/data/settings/cline_mcp_settings.json');
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { CLINE_DIR: '/srv/cline', CLINE_DATA_DIR: '/srv/data' } }), '/srv/data/settings/cline_mcp_settings.json');
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { CLINE_DIR: '/srv/cline', CLINE_DATA_DIR: '/srv/data', CLINE_MCP_SETTINGS_PATH: '/srv/mcp.json' } }), '/srv/mcp.json');
  assert.equal(configFile('cline', posix, { home: '/home/ana', env: { CLINE_DIR: '', CLINE_DATA_DIR: '  ', CLINE_MCP_SETTINGS_PATH: '' } }), shared);
  // Without --editor: the shared file if it exists, else the first 3.x file that exists, else the shared one.
  const has = (...files: string[]) => ({ home: '/home/ana', env: {}, exists: (file: string) => files.includes(file) });
  const code3 = under('/home/ana/.config/Code');
  const cursor3 = under('/home/ana/.config/Cursor');
  assert.equal(configFile('cline', posix, has()), shared);
  assert.equal(configFile('cline', posix, has(code3)), code3);
  assert.equal(configFile('cline', posix, has(cursor3, code3)), code3);
  assert.equal(configFile('cline', posix, has(cursor3)), cursor3);
  assert.equal(configFile('cline', posix, has(code3, shared)), shared);
  assert.equal(configFile('cline', posix, { ...has(shared), editor: 'code' }), code3, '--editor wins over what exists');
  assert.equal(clineFiles(path.posix, 'linux', '/home/ana', {}).shared, shared);
  // Windows.
  const w = { home: 'C:\\Users\\Ana Li', env: {} };
  assert.equal(configFile('cline', win, w), 'C:\\Users\\Ana Li\\.cline\\data\\settings\\cline_mcp_settings.json');
  assert.equal(configFile('cline', win, { ...w, editor: 'code' }), 'C:\\Users\\Ana Li\\AppData\\Roaming\\Code\\User\\globalStorage\\saoudrizwan.claude-dev\\settings\\cline_mcp_settings.json');
  assert.equal(configFile('cline', win, { home: w.home, env: { APPDATA: 'D:\\Roaming', CLINE_DIR: 'D:\\cline' }, editor: 'vscodium' }), 'D:\\Roaming\\VSCodium\\User\\globalStorage\\saoudrizwan.claude-dev\\settings\\cline_mcp_settings.json');
  assert.equal(configFile('cline', win, { home: w.home, env: { CLINE_DIR: 'D:\\cline' } }), 'D:\\cline\\data\\settings\\cline_mcp_settings.json');
});

test('cline: the entry is Claude Desktop\'s (absolute Node; PATH through npx) with Cline\'s own type; no --root, the server is not tied to a folder', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('cline', s.input), { type: 'stdio', command: s.input.nodeAbsolute, args: [s.input.script] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#abc1234', commit: 'abc1234', npx: 'npx', npxAbsolute: '/opt/node/bin/npx' } };
    const entry = entryFor('cline', viaNpx);
    assert.equal(entry.type, 'stdio');
    assert.equal(entry.command, '/opt/node/bin/npx');
    assert.deepEqual(entry.args, ['-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve']);
    assert.ok(entry.env?.PATH, 'a PATH with Node\'s folder first');
    assert.deepEqual(entryFor('cline', { ...viaNpx, platform: 'win32' }), { type: 'stdio', command: 'cmd', args: ['/c', 'npx', '-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve'] });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline: the shared 4.x file by default; the reply says the globe does not draw, how to reach Cline 3.x\'s file, and what Cline asks', async () => {
  const s = sandbox();
  try {
    const file = clineFile(s);
    const { code, out } = await run(s, 'cline', 'write');
    assert.equal(code, 0, out);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { mcpServers: { tripcanvas: entryFor('cline', s.input) } });
    assert.ok(out.includes(file));
    assert.match(out, /the settings file Cline 4\.x reads/);
    assert.match(out, /--editor code/);
    assert.match(out, /does not draw MCP Apps views/);
    assert.match(out, /the tools still answer in text/);
    assert.match(out, /MCP Servers panel/);
    assert.ok(!existsSync(clineFile(s, 'code')));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline: without --editor an existing 3.x file is the one written; --editor decides; the shared file wins once it exists; --remove finds the entry and names the others', async () => {
  const s = sandbox();
  try {
    const code3 = clineFile(s, 'code');
    put(code3, '{\n  "mcpServers": {}\n}\n');
    let r = await run(s, 'cline', 'write');
    assert.equal(r.code, 0, r.out);
    assert.equal((servers('cline', readFileSync(code3, 'utf8')).tripcanvas as { type: string }).type, 'stdio');
    assert.ok(!existsSync(clineFile(s, 'shared')));
    assert.match(r.out, /Cline 3\.x's file in VS Code's storage/);
    assert.match(r.out, /--editor shared/);
    // --remove finds the entry where it is.
    r = await run(s, 'cline', 'remove');
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(code3, 'utf8'), '{\n  "mcpServers": {}\n}\n');
    assert.ok(!existsSync(clineFile(s, 'shared')));
    // --editor cursor makes Cursor's file though VS Code's exists.
    r = await run(s, 'cline', 'write', { editor: 'cursor' });
    assert.equal(r.code, 0, r.out);
    assert.ok(existsSync(clineFile(s, 'cursor')));
    assert.match(r.out, /Cursor's storage/);
    // --editor shared, and the shared file once it exists, win over the 3.x files.
    assert.equal((await run(s, 'cline', 'write', { editor: 'shared' })).code, 0);
    assert.ok(existsSync(clineFile(s, 'shared')));
    put(code3, '{\n  "mcpServers": {}\n}\n');
    const moved: SetupInput = { ...s.input, script: join(s.root, 'moved', 'index.js') };
    assert.equal((await run(s, 'cline', 'write', { input: moved })).code, 0);
    assert.ok(readFileSync(clineFile(s, 'shared'), 'utf8').includes('moved'));
    assert.equal(readFileSync(code3, 'utf8'), '{\n  "mcpServers": {}\n}\n');
    // --remove with no --editor takes it out of the first file that has it, and names the others.
    r = await run(s, 'cline', 'remove');
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`${clineFile(s, 'cursor')} has a tripcanvas entry too: run this again with --editor cursor`), r.out);
    assert.ok(!readFileSync(clineFile(s, 'shared'), 'utf8').includes('tripcanvas'));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline: disabled, autoApprove, timeout and metadata are the user\'s: not a difference, kept on update; the CLI\'s nested form is the same entry', async () => {
  const s = sandbox();
  try {
    const file = clineFile(s);
    const base = entryFor('cline', s.input);
    const mine = { disabled: true, autoApprove: ['plan_trip'], timeout: 120, metadata: { note: 'x' } };
    const text = `${JSON.stringify({ mcpServers: { tripcanvas: { ...base, ...mine } } }, null, 2)}\n`;
    put(file, text);
    let r = await run(s, 'cline', 'write');
    assert.match(r.out, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), text);
    // Cline 4's CLI writes { transport: {...}, disabled }: the same server.
    const nested = `${JSON.stringify({ mcpServers: { tripcanvas: { transport: { type: 'stdio', command: base.command, args: base.args }, disabled: false } } }, null, 2)}\n`;
    put(file, nested);
    r = await run(s, 'cline', 'write');
    assert.match(r.out, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), nested);
    // The clone moved: the command changes, the user's keys stay.
    put(file, text);
    const moved: SetupInput = { ...s.input, script: join(s.root, 'moved', 'index.js') };
    r = await run(s, 'cline', 'write', { input: moved });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(servers('cline', readFileSync(file, 'utf8')).tripcanvas, { ...entryFor('cline', moved), ...mine });
    assert.equal(backups(file).length, 1);
    // A key that is not Cline's own makes the entry stale.
    put(file, JSON.stringify({ mcpServers: { tripcanvas: { ...base, cwd: '/elsewhere' } } }));
    r = await run(s, 'cline', 'write');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(servers('cline', readFileSync(file, 'utf8')).tripcanvas, base);
    // Other servers (with Cline's own keys) stay as they were.
    const other = { command: 'other-server', args: [], disabled: false, autoApprove: ['x'], timeout: 60 };
    put(file, `${JSON.stringify({ mcpServers: { other } }, null, 2)}\n`);
    assert.equal((await run(s, 'cline', 'write')).code, 0);
    assert.deepEqual(servers('cline', readFileSync(file, 'utf8')), { other, tripcanvas: base });
    assert.equal((await run(s, 'cline', 'remove')).code, 0);
    assert.deepEqual(servers('cline', readFileSync(file, 'utf8')), { other });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline reads strict JSON: comments are refused and the file left alone; so is a path Cline would expand (${env:...}) and a relative CLINE_* path', async () => {
  const s = sandbox();
  try {
    const file = clineFile(s);
    const commented = '{\n  // mine\n  "mcpServers": {}\n}\n';
    put(file, commented);
    let r = await run(s, 'cline', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /not valid JSON/);
    assert.equal(readFileSync(file, 'utf8'), commented);
    rmSync(file);
    const odd: SetupInput = { ...s.input, script: '/opt/${env:HOME}/tripcanvas/index.js' };
    r = await run(s, 'cline', 'write', { input: odd });
    assert.equal(r.code, 1);
    assert.match(r.out, /Cline reads \${env:NAME}/);
    assert.ok(!existsSync(file));
    // A plain $ is not Cline's syntax.
    assert.equal((await run(s, 'cline', 'write', { input: { ...s.input, script: '/opt/$HOME/tripcanvas/index.js' } })).code, 0);
    for (const name of ['CLINE_DIR', 'CLINE_DATA_DIR', 'CLINE_MCP_SETTINGS_PATH']) {
      r = await run(s, 'cline', 'write', { env: { ...s.env, [name]: 'relative/cline' } });
      assert.equal(r.code, 1, name);
      assert.ok(r.out.includes(`${name} is "relative/cline", a relative path`), r.out);
      assert.ok(!existsSync(join(s.project, 'relative')));
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('cline: the environment variables Cline reads move the file; setupMain --editor end to end', async () => {
  const s = sandbox();
  try {
    const dir = join(s.root, 'cline-dir');
    assert.equal((await run(s, 'cline', 'write', { env: { ...s.env, CLINE_DIR: dir } })).code, 0);
    assert.ok(existsSync(join(dir, 'data', 'settings', 'cline_mcp_settings.json')));
    const exact = join(s.root, 'somewhere', 'mcp.json');
    assert.equal((await run(s, 'cline', 'write', { env: { ...s.env, CLINE_DIR: dir, CLINE_MCP_SETTINGS_PATH: exact } })).code, 0);
    assert.equal((servers('cline', readFileSync(exact, 'utf8')).tripcanvas as { type: string }).type, 'stdio');
    assert.ok(!existsSync(clineFile(s)));

    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    assert.equal(await setupMain(['--write', 'cline'], s.input.script, io), 1, 'no terminal and no --yes');
    assert.ok(!existsSync(clineFile(s)));
    assert.equal(await setupMain(['--write', 'cline', '--yes'], s.input.script, io), 0, out);
    assert.deepEqual(JSON.parse(readFileSync(clineFile(s), 'utf8')), { mcpServers: { tripcanvas: entryFor('cline', s.input) } });
    assert.equal(await setupMain(['--write', 'cline', '--editor', 'zed'], s.input.script, io), 2);
    assert.match(err, /--editor needs shared/);
    assert.equal(await setupMain(['--write', 'cline', '--editor', 'code', '--yes'], s.input.script, io), 0);
    assert.ok(existsSync(clineFile(s, 'code')));
    assert.equal(await setupMain(['--remove', 'cline', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(clineFile(s), 'utf8')), { mcpServers: {} });
    assert.equal(await setupMain(['--remove', 'cline', '--editor', 'code', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(clineFile(s, 'code'), 'utf8')), { mcpServers: {} });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo: the project\'s .roo/mcp.json, or mcp_settings.json in an editor\'s globalStorage; the first editor that has one', () => {
  const posix = { platform: 'linux' as const, project: '/p' };
  const mac = { platform: 'darwin' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  const options = { home: '/home/ana', env: {} };
  const under = (folder: string) => `${folder}/User/globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json`;
  const global = { ...options, global: true };
  assert.equal(configFile('roo', posix, options), '/p/.roo/mcp.json');
  // No file anywhere: VS Code's.
  assert.equal(configFile('roo', posix, global), under('/home/ana/.config/Code'));
  assert.equal(configFile('roo', mac, global), under('/home/ana/Library/Application Support/Code'));
  for (const [editor, folder] of [['code', 'Code'], ['insiders', 'Code - Insiders'], ['vscodium', 'VSCodium'], ['cursor', 'Cursor'], ['windsurf', 'Windsurf']] as const) {
    assert.equal(configFile('roo', posix, { ...global, editor }), under(`/home/ana/.config/${folder}`));
  }
  assert.equal(configFile('roo', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' }, global: true }), under('/srv/xdg/Code'));
  assert.equal(configFile('roo', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: 'rel' }, global: true }), under('/home/ana/.config/Code'));
  const has = (...files: string[]) => ({ ...global, exists: (file: string) => files.includes(file) });
  const cursor = under('/home/ana/.config/Cursor');
  const insiders = under('/home/ana/.config/Code - Insiders');
  assert.equal(configFile('roo', posix, has(cursor)), cursor);
  assert.equal(configFile('roo', posix, has(cursor, insiders)), insiders);
  assert.equal(configFile('roo', posix, { ...has(cursor), editor: 'vscodium' }), under('/home/ana/.config/VSCodium'));
  // The project file does not move with the editor, nor with what exists.
  assert.equal(configFile('roo', posix, { ...options, editor: 'cursor', exists: () => true }), '/p/.roo/mcp.json');
  assert.equal(rooFiles(path.posix, 'linux', '/home/ana', {}).windsurf, under('/home/ana/.config/Windsurf'));
  // Windows.
  assert.equal(configFile('roo', win, { home: 'C:\\Users\\Ana Li', env: {} }), 'C:\\p\\.roo\\mcp.json');
  assert.equal(configFile('roo', win, { home: 'C:\\Users\\Ana Li', env: {}, global: true }), 'C:\\Users\\Ana Li\\AppData\\Roaming\\Code\\User\\globalStorage\\rooveterinaryinc.roo-cline\\settings\\mcp_settings.json');
  assert.equal(configFile('roo', win, { home: 'C:\\Users\\Ana Li', env: { APPDATA: 'D:\\Roaming' }, global: true, editor: 'cursor' }), 'D:\\Roaming\\Cursor\\User\\globalStorage\\rooveterinaryinc.roo-cline\\settings\\mcp_settings.json');
});

test('kilo: the file kilo mcp add would pick (.kilo, .kilocode, the folder; kilo before opencode, jsonc before json); the XDG folder or $KILO_CONFIG_DIR for --global', () => {
  const posix = { platform: 'linux' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  const has = (...files: string[]) => ({ home: '/home/ana', env: {}, exists: (file: string) => files.includes(file) });
  const options = { home: '/home/ana', env: {} };
  assert.equal(configFile('kilo', posix, options), '/p/kilo.json');
  assert.equal(configFile('kilo', posix, has('/p/kilo.jsonc')), '/p/kilo.jsonc');
  assert.equal(configFile('kilo', posix, has('/p/kilo.jsonc', '/p/kilo.json')), '/p/kilo.jsonc');
  assert.equal(configFile('kilo', posix, has('/p/opencode.json', '/p/kilo.json')), '/p/kilo.json');
  assert.equal(configFile('kilo', posix, has('/p/opencode.jsonc')), '/p/opencode.jsonc');
  assert.equal(configFile('kilo', posix, has('/p/kilo.json', '/p/.kilo/kilo.jsonc')), '/p/.kilo/kilo.jsonc');
  assert.equal(configFile('kilo', posix, has('/p/kilo.json', '/p/.kilocode/kilo.json')), '/p/.kilocode/kilo.json');
  assert.equal(configFile('kilo', posix, has('/p/.kilocode/kilo.json', '/p/.kilo/opencode.json')), '/p/.kilo/opencode.json');
  // --global: the four names in the user folder only; the project's files do not count.
  assert.equal(configFile('kilo', posix, { ...options, global: true }), '/home/ana/.config/kilo/kilo.json');
  assert.equal(configFile('kilo', posix, { ...has('/home/ana/.config/kilo/kilo.jsonc'), global: true }), '/home/ana/.config/kilo/kilo.jsonc');
  assert.equal(configFile('kilo', posix, { ...has('/p/kilo.jsonc', '/home/ana/.config/kilo/.kilo/kilo.jsonc'), global: true }), '/home/ana/.config/kilo/kilo.json');
  assert.equal(configFile('kilo', { ...posix, platform: 'darwin' }, { ...options, global: true }), '/home/ana/.config/kilo/kilo.json');
  assert.equal(configFile('kilo', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' }, global: true }), '/srv/xdg/kilo/kilo.json');
  assert.equal(configFile('kilo', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg', KILO_CONFIG_DIR: '/srv/kc' }, global: true }), '/srv/kc/kilo.json');
  assert.equal(configFile('kilo', posix, { home: '/home/ana', env: { KILO_CONFIG_DIR: '' }, global: true }), '/home/ana/.config/kilo/kilo.json');
  assert.equal(configFile('kilo', posix, { home: '/home/ana', env: { KILO_CONFIG_DIR: '/srv/kc' } }), '/p/kilo.json', 'the project file does not move');
  // Windows keeps the XDG layout too.
  assert.equal(configFile('kilo', win, { home: 'C:\\Users\\Ana Li', env: {} }), 'C:\\p\\kilo.json');
  assert.equal(configFile('kilo', win, { home: 'C:\\Users\\Ana Li', env: {}, global: true }), 'C:\\Users\\Ana Li\\.config\\kilo\\kilo.json');
  assert.equal(configFile('kilo', win, { home: 'C:\\Users\\Ana Li', env: { KILO_CONFIG_DIR: 'D:\\kc' }, global: true }), 'D:\\kc\\kilo.json');
});

test('roo and kilo: the entries are Cline\'s and OpenCode\'s, with the PATH npx needs; no --root, the server is not tied to a folder', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('roo', s.input), { type: 'stdio', command: s.input.nodeAbsolute, args: [s.input.script] });
    assert.deepEqual(entryFor('kilo', s.input), { type: 'local', command: [s.input.nodeAbsolute, s.input.script], enabled: true });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#abc1234', commit: 'abc1234', npx: 'npx', npxAbsolute: '/opt/node/bin/npx' } };
    const roo = entryFor('roo', viaNpx);
    assert.equal(roo.type, 'stdio');
    assert.equal(roo.command, '/opt/node/bin/npx');
    assert.deepEqual(roo.args, ['-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve']);
    assert.ok(roo.env?.PATH, 'a PATH with Node\'s folder first');
    const kilo = entryFor('kilo', viaNpx);
    assert.deepEqual(kilo.command, ['/opt/node/bin/npx', '-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve']);
    assert.deepEqual(kilo.environment, roo.env);
    const win: SetupInput = { ...viaNpx, platform: 'win32' };
    assert.deepEqual(entryFor('roo', win), { type: 'stdio', command: 'cmd', args: ['/c', 'npx', '-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve'] });
    assert.deepEqual(entryFor('kilo', win), { type: 'local', command: ['cmd', '/c', 'npx', '-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve'], enabled: true });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo: the project\'s .roo/mcp.json by default; the reply says the globe does not draw, that the file wins over the global one, and what Roo asks', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'roo');
    assert.equal(file, join(s.project, '.roo', 'mcp.json'));
    const { code, out } = await run(s, 'roo', 'write');
    assert.equal(code, 0, out);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { mcpServers: { tripcanvas: entryFor('roo', s.input) } });
    assert.ok(out.includes(file));
    assert.match(out, /Edit Project MCP/);
    assert.match(out, /wins over the global file/);
    assert.match(out, /does not draw MCP Apps views/);
    assert.match(out, /the tools still answer in text/);
    assert.match(out, /alwaysAllow/);
    assert.ok(!existsSync(rooFile(s)), 'no global file was made');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo --global: mcp_settings.json in VS Code\'s storage; the first editor that has one; --editor decides; other copies are named', async () => {
  const s = sandbox();
  try {
    const global = { global: true };
    // No file anywhere: VS Code's, said so.
    let r = await run(s, 'roo', 'write', global);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /No Roo Code settings file was found/);
    assert.match(r.out, /global settings file in VS Code's storage/);
    assert.ok(rooFile(s, 'code').includes(join('globalStorage', 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json')));
    assert.deepEqual(JSON.parse(readFileSync(rooFile(s, 'code'), 'utf8')), { mcpServers: { tripcanvas: entryFor('roo', s.input) } });
    assert.ok(!existsSync(fileOf(s, 'roo')), 'the project file was not made');
    // Cursor and Insiders have a file; the first that exists is written, the other is named.
    rmSync(rooFile(s, 'code'));
    put(rooFile(s, 'cursor'), '{\n  "mcpServers": {}\n}\n');
    put(rooFile(s, 'insiders'), '{\n  "mcpServers": {}\n}\n');
    r = await run(s, 'roo', 'write', global);
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /No Roo Code settings file/);
    assert.equal((servers('roo', readFileSync(rooFile(s, 'insiders'), 'utf8')).tripcanvas as { type: string }).type, 'stdio');
    assert.ok(!existsSync(rooFile(s, 'code')));
    assert.match(r.out, /VS Code Insiders's storage/);
    assert.ok(r.out.includes(`${rooFile(s, 'cursor')} exists too: run this again with --editor cursor`), r.out);
    assert.match(r.out, /roo-cline\.customStoragePath/);
    // --editor decides, whatever exists.
    r = await run(s, 'roo', 'write', { ...global, editor: 'cursor' });
    assert.equal(r.code, 0, r.out);
    assert.ok(readFileSync(rooFile(s, 'cursor'), 'utf8').includes('tripcanvas'));
    // --remove finds the entry where it is, and names the other copy.
    r = await run(s, 'roo', 'remove', global);
    assert.equal(r.code, 0, r.out);
    assert.ok(!readFileSync(rooFile(s, 'insiders'), 'utf8').includes('tripcanvas'));
    assert.ok(r.out.includes(`${rooFile(s, 'cursor')} has a tripcanvas entry too: run this again with --editor cursor`), r.out);
    assert.equal((await run(s, 'roo', 'remove', global)).code, 0);
    assert.equal(readFileSync(rooFile(s, 'cursor'), 'utf8'), '{\n  "mcpServers": {}\n}\n');
    // --editor shared is Cline's, not Roo's.
    r = await run(s, 'roo', 'write', { ...global, editor: 'shared' });
    assert.equal(r.code, 1);
    assert.match(r.out, /Cline's own file/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo: disabled, alwaysAllow, timeout, watchPaths and disabledTools are the user\'s: not a difference, kept on update; cwd and another transport are stale', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'roo');
    const base = entryFor('roo', s.input);
    const mine = { disabled: false, alwaysAllow: ['plan_trip'], timeout: 120, watchPaths: ['/x'], disabledTools: ['other'] };
    const text = `${JSON.stringify({ mcpServers: { tripcanvas: { ...base, ...mine } } }, null, 2)}\n`;
    put(file, text);
    let r = await run(s, 'roo', 'write');
    assert.match(r.out, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), text);
    // Roo reads a missing type as stdio when there is a command.
    const untyped = `${JSON.stringify({ mcpServers: { tripcanvas: { command: base.command, args: base.args, ...mine } } }, null, 2)}\n`;
    put(file, untyped);
    r = await run(s, 'roo', 'write');
    assert.match(r.out, /nothing to change/);
    // The clone moved: the command changes, the user's keys stay.
    put(file, text);
    const moved: SetupInput = { ...s.input, script: join(s.root, 'moved', 'index.js') };
    r = await run(s, 'roo', 'write', { input: moved });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(servers('roo', readFileSync(file, 'utf8')).tripcanvas, { ...entryFor('roo', moved), ...mine });
    assert.equal(backups(file).length, 1);
    // A cwd (the global entry relies on Roo's default) or another transport is not ours.
    for (const stale of [{ ...base, cwd: '/elsewhere' }, { type: 'streamable-http', url: 'https://example.com/mcp' }]) {
      put(file, JSON.stringify({ mcpServers: { tripcanvas: stale } }));
      r = await run(s, 'roo', 'write');
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(servers('roo', readFileSync(file, 'utf8')).tripcanvas, base);
    }
    // A file with no mcpServers gets the key, and --remove leaves an empty one.
    put(file, '{\n  "other": 1\n}\n');
    assert.equal((await run(s, 'roo', 'write')).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { other: 1, mcpServers: { tripcanvas: base } });
    assert.equal((await run(s, 'roo', 'remove')).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { other: 1, mcpServers: {} });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo reads strict JSON: comments are refused and the file left alone; so is a path Roo would expand (${env:...}, ${workspaceFolder})', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'roo');
    const commented = '{\n  // mine\n  "mcpServers": {}\n}\n';
    put(file, commented);
    let r = await run(s, 'roo', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /not valid JSON/);
    assert.equal(readFileSync(file, 'utf8'), commented);
    rmSync(file);
    for (const script of ['/opt/${env:HOME}/tripcanvas/index.js', '/opt/${workspaceFolder}/tripcanvas/index.js']) {
      const odd: SetupInput = { ...s.input, script };
      r = await run(s, 'roo', 'write', { input: odd });
      assert.equal(r.code, 1);
      assert.match(r.out, /Roo Code reads \${env:NAME} and \${workspaceFolder}/);
      assert.match(r.out, /Nothing changed/);
      assert.ok(!existsSync(file));
    }
    // A plain $ is not Roo's syntax.
    assert.equal((await run(s, 'roo', 'write', { input: { ...s.input, script: '/opt/$HOME/tripcanvas/index.js' } })).code, 0);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kilo: the project\'s kilo.json, or the file it already has; the reply says the globe does not draw and how to check', async () => {
  const s = sandbox();
  try {
    let r = await run(s, 'kilo', 'write');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(s, 'kilo'), 'utf8')), { mcp: { tripcanvas: entryFor('kilo', s.input) } });
    assert.match(r.out, /kilo mcp list/);
    assert.match(r.out, /does not draw MCP Apps views/);
    assert.match(r.out, /the tools still answer in text/);
    // An existing .kilo/kilo.jsonc is the file kilo mcp add would use: comments and trailing commas stay.
    rmSync(fileOf(s, 'kilo'));
    const jsonc = join(s.project, '.kilo', 'kilo.jsonc');
    const text = '{\n  // mine\n  "mcp": {\n    "github": { "type": "local", "command": ["gh-mcp"], },\n  },\n}\n';
    put(jsonc, text);
    r = await run(s, 'kilo', 'write');
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(jsonc), r.out);
    assert.ok(!existsSync(join(s.project, 'kilo.json')));
    const after = readFileSync(jsonc, 'utf8');
    assert.ok(after.includes('// mine'));
    assert.equal((servers('kilo', after).tripcanvas as { enabled: boolean }).enabled, true);
    // --remove finds the file that has the entry, even when kilo mcp add would pick another one first.
    put(join(s.project, 'kilo.jsonc'), '{}\n');
    r = await run(s, 'kilo', 'remove');
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(jsonc, 'utf8'), text);
    assert.equal(readFileSync(join(s.project, 'kilo.jsonc'), 'utf8'), '{}\n');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kilo --global: kilo.json in $XDG_CONFIG_HOME/kilo or $KILO_CONFIG_DIR; a user-set timeout is kept, a switched-off entry is switched on', async () => {
  const s = sandbox();
  try {
    const dir = join(s.env.XDG_CONFIG_HOME, 'kilo');
    assert.equal((await run(s, 'kilo', 'write', { global: true })).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'kilo.json'), 'utf8')), { mcp: { tripcanvas: entryFor('kilo', s.input) } });
    assert.ok(!existsSync(fileOf(s, 'kilo')), 'the project file was not made');
    const other = join(s.root, 'kilo-profile');
    assert.equal((await run(s, 'kilo', 'write', { global: true, env: { ...s.env, KILO_CONFIG_DIR: other } })).code, 0);
    assert.ok(existsSync(join(other, 'kilo.json')));
    // timeout is the user's; enabled: false is not.
    const file = fileOf(s, 'kilo');
    const base = entryFor('kilo', s.input);
    put(file, JSON.stringify({ mcp: { tripcanvas: { ...base, timeout: 20000 } } }));
    let r = await run(s, 'kilo', 'write');
    assert.match(r.out, /nothing to change/);
    put(file, JSON.stringify({ mcp: { tripcanvas: { ...base, enabled: false, timeout: 20000 } } }));
    r = await run(s, 'kilo', 'write');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(servers('kilo', readFileSync(file, 'utf8')).tripcanvas, { ...base, enabled: true, timeout: 20000 });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kilo substitutes {env:NAME} and {file:path} in its config: a path with either is refused', async () => {
  const s = sandbox();
  try {
    for (const script of ['/opt/{env:HOME}/tripcanvas/index.js', '/opt/{file:x}/tripcanvas/index.js']) {
      const r = await run(s, 'kilo', 'write', { input: { ...s.input, script } });
      assert.equal(r.code, 1);
      assert.match(r.out, /Kilo Code reads \{env:NAME\} and \{file:path\}/);
      assert.ok(!existsSync(fileOf(s, 'kilo')));
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('roo and kilo: setupMain end to end; --editor goes with roo --global', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    assert.equal(await setupMain(['--write', 'roo'], s.input.script, io), 1, 'no terminal and no --yes');
    assert.ok(!existsSync(fileOf(s, 'roo')));
    assert.equal(await setupMain(['--write', 'roo', '--yes'], s.input.script, io), 0, out);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(s, 'roo'), 'utf8')), { mcpServers: { tripcanvas: entryFor('roo', s.input) } });
    assert.equal(await setupMain(['--write', 'roo', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to change/);
    assert.equal(await setupMain(['--write', 'roo', '--editor', 'code', '--yes'], s.input.script, io), 2);
    assert.match(err, /--editor picks the editor of Roo Code's user file/);
    assert.equal(await setupMain(['--write', 'roo', '--global', '--editor', 'shared', '--yes'], s.input.script, io), 2);
    assert.equal(await setupMain(['--write', 'roo', '--global', '--editor', 'windsurf', '--yes'], s.input.script, io), 0);
    assert.ok(existsSync(rooFile(s, 'windsurf')));
    assert.equal(await setupMain(['--remove', 'roo', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(s, 'roo'), 'utf8')), { mcpServers: {} });
    assert.equal(await setupMain(['--write', 'kilo', '--yes'], s.input.script, io), 0);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(s, 'kilo'), 'utf8')), { mcp: { tripcanvas: entryFor('kilo', s.input) } });
    assert.equal(await setupMain(['--remove', 'kilo', '--yes'], s.input.script, io), 0);
    assert.equal(await setupMain(['--remove', 'kilo', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to remove/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('zed: the project\'s .zed/settings.json, or the user file: ~/.config/zed on macOS and Linux, $XDG_CONFIG_HOME/zed on Linux, %APPDATA%\\Zed on Windows', () => {
  const posix = { platform: 'linux' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  const options = { home: '/home/ana', env: {} };
  assert.equal(configFile('zed', posix, options), '/p/.zed/settings.json');
  assert.equal(configFile('zed', posix, { ...options, global: true }), '/home/ana/.config/zed/settings.json');
  assert.equal(configFile('zed', { ...posix, platform: 'darwin' }, { home: '/Users/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' }, global: true }), '/Users/ana/.config/zed/settings.json', 'macOS ignores XDG_CONFIG_HOME');
  assert.equal(configFile('zed', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' }, global: true }), '/srv/xdg/zed/settings.json');
  assert.equal(configFile('zed', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: 'rel', FLATPAK_XDG_CONFIG_HOME: '' }, global: true }), '/home/ana/.config/zed/settings.json', 'a relative XDG_CONFIG_HOME is ignored');
  assert.equal(configFile('zed', posix, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg', FLATPAK_XDG_CONFIG_HOME: '/flat/config' }, global: true }), '/flat/config/zed/settings.json');
  assert.equal(configFile('zed', win, { home: 'C:\\Users\\Ana Li', env: { APPDATA: 'D:\\Roaming' }, global: true }), 'D:\\Roaming\\Zed\\settings.json');
  assert.equal(configFile('zed', win, { home: 'C:\\Users\\Ana Li', env: {}, global: true }), 'C:\\Users\\Ana Li\\AppData\\Roaming\\Zed\\settings.json');
  assert.equal(configFile('zed', win, { home: 'C:\\Users\\Ana Li', env: {} }), 'C:\\p\\.zed\\settings.json');
});

test('zed: the entry is the flat { command, args, env }, no type; absolute Node, the PATH through npx; no --root, the server is not tied to a folder', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('zed', s.input), { command: s.input.nodeAbsolute, args: [s.input.script] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#abc1234', commit: 'abc1234', npx: 'npx', npxAbsolute: '/opt/node/bin/npx' } };
    const zed = entryFor('zed', viaNpx);
    assert.equal(zed.command, '/opt/node/bin/npx');
    assert.deepEqual(zed.args, ['-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve']);
    assert.deepEqual(zed.env, entryFor('roo', viaNpx).env);
    assert.ok(zed.env?.PATH, "a PATH with Node's folder first");
    assert.deepEqual(entryFor('zed', { ...viaNpx, platform: 'win32' }), { command: 'cmd', args: ['/c', 'npx', '-y', 'github:baytechgenai-max/tripcanvas#abc1234', 'serve'] });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('zed: the project\'s .zed/settings.json; the reply says to trust the worktree, that the globe does not draw, and how to check', async () => {
  const s = sandbox();
  try {
    const r = await run(s, 'zed', 'write');
    assert.equal(r.code, 0, r.out);
    const file = fileOf(s, 'zed');
    assert.equal(file, join(s.project, '.zed', 'settings.json'));
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { context_servers: { tripcanvas: { command: s.input.nodeAbsolute, args: [s.input.script] } } });
    assert.match(r.out, /trusted/);
    assert.match(r.out, /MCP Servers/);
    assert.match(r.out, /does not draw MCP Apps views/);
    assert.match(r.out, /the tools still answer in text/);
    // Nothing else was written: no user settings, no other project file.
    assert.deepEqual(readdirSync(join(s.project, '.zed')), ['settings.json']);
    assert.ok(!existsSync(join(s.home, '.config', 'zed')));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('zed --global: Zed\'s own settings.json, the same entry; the project file is not made', async () => {
  const s = sandbox();
  try {
    const user = fileOf(s, 'zed', true);
    const folder = process.platform === 'win32' ? join(s.env.APPDATA!, 'Zed') : process.platform === 'darwin' ? join(s.home, '.config', 'zed') : join(s.env.XDG_CONFIG_HOME!, 'zed');
    assert.equal(user, join(folder, 'settings.json'));
    const r = await run(s, 'zed', 'write', { global: true });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(JSON.parse(readFileSync(user, 'utf8')), { context_servers: { tripcanvas: entryFor('zed', s.input) } });
    assert.ok(!existsSync(fileOf(s, 'zed')), 'the project file was not made');
    assert.match(r.out, /applies to every project/);
    assert.equal((await run(s, 'zed', 'remove', { global: true })).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(user, 'utf8')), { context_servers: {} });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('zed: an entry in the older nested shape is replaced; the user\'s enabled, remote and timeout stay; the same entry is "nothing to change"', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'zed');
    const flat = entryFor('zed', s.input);
    // Nested command with `source`, as Zed wrote it before its own migration.
    put(file, '{\n  // mine\n  "context_servers": {\n    "tripcanvas": { "source": "custom", "command": { "path": "node", "args": ["/old/index.js"] } }\n  }\n}\n');
    let r = await run(s, 'zed', 'write');
    assert.equal(r.code, 0, r.out);
    assert.ok(readFileSync(file, 'utf8').includes('// mine'));
    assert.deepEqual(servers('zed', readFileSync(file, 'utf8')).tripcanvas, flat);
    // Switched off in Zed's MCP Servers screen, with a timeout: kept, and the same entry is nothing to change.
    put(file, JSON.stringify({ context_servers: { tripcanvas: { ...flat, enabled: false, timeout: 120 } } }));
    r = await run(s, 'zed', 'write');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /nothing to change/);
    put(file, JSON.stringify({ context_servers: { tripcanvas: { enabled: false, remote: true, timeout: 120, command: 'node', args: ['/old/index.js'] } } }));
    r = await run(s, 'zed', 'write');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(servers('zed', readFileSync(file, 'utf8')).tripcanvas, { ...flat, enabled: false, remote: true, timeout: 120 });
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('zed: a file with no context_servers gets one, the rest untouched; the keys of other tools are not Zed\'s; setupMain end to end', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'zed');
    put(file, '{\n  // theme\n  "theme": "One Light",\n  "mcpServers": { "not": "zed\'s" }\n}\n');
    assert.equal((await run(s, 'zed', 'write')).code, 0);
    const after = readFileSync(file, 'utf8');
    assert.ok(after.includes('// theme'));
    assert.deepEqual(JSON.parse(blankJsonComments(after)), { theme: 'One Light', mcpServers: { not: "zed's" }, context_servers: { tripcanvas: entryFor('zed', s.input) } });
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    assert.equal(await setupMain(['--remove', 'zed', '--yes'], s.input.script, io), 0, out + err);
    assert.deepEqual(servers('zed', readFileSync(file, 'utf8')), {});
    assert.equal(await setupMain(['--remove', 'zed', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to remove/);
    assert.equal(await setupMain(['--write', 'zed', '--editor', 'code', '--yes'], s.input.script, io), 2);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// Continue (continue.dev): a block file of TripCanvas's own, .continue/mcpServers/tripcanvas.yaml in the project or in
// Continue's global folder; Continue's block shape (name, version, schema, one mcpServers entry). Ported from Vibe Atlas f474ee2.
test('continue: the project\'s block file, or the one in ~/.continue (an absolute $CONTINUE_GLOBAL_DIR moves it, a relative one is refused), on every platform', () => {
  const posix = { platform: 'linux' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  assert.equal(configFile('continue', posix, { home: '/home/ana', env: {} }), '/p/.continue/mcpServers/tripcanvas.yaml');
  assert.equal(configFile('continue', posix, { home: '/home/ana', env: {}, global: true }), '/home/ana/.continue/mcpServers/tripcanvas.yaml');
  assert.equal(configFile('continue', { ...posix, platform: 'darwin' }, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/x' }, global: true }), '/home/ana/.continue/mcpServers/tripcanvas.yaml', 'XDG is not used');
  assert.equal(configFile('continue', posix, { home: '/home/ana', env: { CONTINUE_GLOBAL_DIR: '/srv/continue' }, global: true }), '/srv/continue/mcpServers/tripcanvas.yaml');
  assert.equal(configFile('continue', posix, { home: '/home/ana', env: { CONTINUE_GLOBAL_DIR: 'rel' }, global: true }), '/home/ana/.continue/mcpServers/tripcanvas.yaml');
  assert.equal(configFile('continue', win, { home: 'C:\\Users\\Ana Li', env: {}, global: true }), 'C:\\Users\\Ana Li\\.continue\\mcpServers\\tripcanvas.yaml');
  assert.equal(configFile('continue', win, { home: 'C:\\Users\\Ana Li', env: {} }), 'C:\\p\\.continue\\mcpServers\\tripcanvas.yaml');
  assert.match(continueEnvProblem(path.posix, { CONTINUE_GLOBAL_DIR: 'rel/dir' }) ?? '', /relative path/);
  assert.equal(continueEnvProblem(path.posix, { CONTINUE_GLOBAL_DIR: '/abs' }), null);
  assert.equal(continueEnvProblem(path.posix, {}), null);
});

test('continue: the entry is Zed\'s (absolute Node, the PATH through npx); the YAML is Continue\'s block shape, strings double-quoted, the user\'s connectionTimeout kept', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('continue', s.input), { command: s.input.nodeAbsolute, args: [s.input.script] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#abc1234', commit: 'abc1234', npx: 'npx', npxAbsolute: '/opt/node/bin/npx' } };
    assert.deepEqual(entryFor('continue', viaNpx), entryFor('zed', viaNpx));
    assert.ok(entryFor('continue', viaNpx).env?.PATH);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
  const entry = { command: '/n/node', args: ['/a/index.js'], env: { PATH: '/n' } };
  assert.equal(continueYaml(entry), 'name: TripCanvas\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: tripcanvas\n    type: stdio\n    command: "/n/node"\n    args:\n      - "/a/index.js"\n    env:\n      PATH: "/n"\n');
  assert.ok(continueYaml({ command: 'C:\\Program Files\\nodejs\\node.exe', args: [] }, '\r\n', '30').includes('    connectionTimeout: 30\r\n    type: stdio\r\n    command: "C:\\\\Program Files\\\\nodejs\\\\node.exe"\r\n'));
  // plan: add, same, update (line endings kept), refused when it is another file's; remove only ours.
  assert.deepEqual(planYaml(null, entry), { status: 'add', text: continueYaml(entry) });
  assert.equal(planYaml('  \n', entry).status, 'add');
  assert.equal(planYaml(continueYaml(entry), entry).status, 'same');
  assert.deepEqual(planYaml(continueYaml({ ...entry, command: '/old/node' }, '\r\n'), entry), { status: 'update', text: continueYaml(entry, '\r\n') });
  assert.throws(() => planYaml('name: Other\nmcpServers:\n  - name: tripcanvas\n', entry), ConfigError);
  assert.throws(() => planYaml('name: TripCanvas\nversion: 1\n', entry), ConfigError);
  assert.deepEqual(removeYaml(continueYaml(entry)), { status: 'remove', text: '' });
  assert.equal(removeYaml(null).status, 'absent');
  assert.equal(removeYaml('name: Other\nmcpServers:\n  - name: tripcanvas\n').status, 'absent');
});

test('continue: the project\'s block file is written whole, nothing else is; the reply says Agent mode, that the globe should draw, and cn', async () => {
  const s = sandbox();
  try {
    const r = await run(s, 'continue', 'write');
    assert.equal(r.code, 0, r.out);
    const file = fileOf(s, 'continue');
    assert.equal(file, join(s.project, '.continue', 'mcpServers', 'tripcanvas.yaml'));
    assert.equal(readFileSync(file, 'utf8'), continueYaml(entryFor('continue', s.input)));
    assert.ok(r.out.includes(`+++ ${file}`), 'the diff is shown');
    assert.match(r.out, /^\+name: TripCanvas$/m);
    assert.match(r.out, /Agent mode/);
    assert.match(r.out, /the globe and the itinerary should draw there/);
    assert.match(r.out, /cn command line reads ~\/\.continue\/config\.yaml/);
    assert.deepEqual(readdirSync(join(s.project, '.continue')), ['mcpServers']);
    assert.deepEqual(readdirSync(join(s.project, '.continue', 'mcpServers')), ['tripcanvas.yaml']);
    assert.ok(!existsSync(join(s.home, '.continue')), 'the global folder is not touched');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('continue: a re-run changes nothing, a moved clone is an update with a backup, --remove deletes the file (the backup keeps it)', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'continue');
    assert.equal((await run(s, 'continue', 'write')).code, 0);
    const written = readFileSync(file, 'utf8');
    let r = await run(s, 'continue', 'write');
    assert.match(r.out, /nothing to change/);
    assert.deepEqual(backups(file), []);
    const moved = { ...s.input, script: join(s.root, 'moved', 'backend', 'dist', 'index.js') };
    r = await run(s, 'continue', 'write', { input: moved });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Update the tripcanvas entry/m);
    assert.equal(readFileSync(file, 'utf8'), continueYaml(entryFor('continue', moved)));
    const [copy] = backups(file);
    assert.equal(readFileSync(join(dirname(file), copy!), 'utf8'), written);
    r = await run(s, 'continue', 'remove', { input: moved });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Removed TripCanvas from Continue/);
    assert.match(r.out, /^-name: TripCanvas$/m);
    assert.ok(!existsSync(file), 'the block file is gone');
    // Both backups (the update's and the removal's) have the earlier files; nothing was named in the stamp twice.
    assert.equal(readdirSync(dirname(file)).filter((f) => f.endsWith('.bak')).length, 2);
    assert.match((await run(s, 'continue', 'remove')).out, /does not exist: nothing to remove/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('continue --global: the block file in ~/.continue (or an absolute $CONTINUE_GLOBAL_DIR); a relative $CONTINUE_GLOBAL_DIR is refused', async () => {
  const s = sandbox();
  try {
    const user = join(s.home, '.continue', 'mcpServers', 'tripcanvas.yaml');
    assert.equal(fileOf(s, 'continue', true), user);
    let r = await run(s, 'continue', 'write', { global: true });
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(user, 'utf8'), continueYaml(entryFor('continue', s.input)));
    assert.ok(!existsSync(fileOf(s, 'continue')), 'the project file was not made');
    assert.match(r.out, /applies to every project/);
    assert.equal((await run(s, 'continue', 'remove', { global: true })).code, 0);
    assert.ok(!existsSync(user));
    const custom = join(s.root, 'elsewhere', 'continue-data');
    assert.equal((await run(s, 'continue', 'write', { global: true, env: { ...s.env, CONTINUE_GLOBAL_DIR: custom } })).code, 0);
    assert.ok(existsSync(join(custom, 'mcpServers', 'tripcanvas.yaml')));
    r = await run(s, 'continue', 'write', { global: true, env: { ...s.env, CONTINUE_GLOBAL_DIR: join('rel', 'dir') } });
    assert.equal(r.code, 1);
    assert.match(r.out, /relative path/);
    assert.match(r.out, /Nothing changed/);
    // The project's file does not depend on it.
    assert.equal((await run(s, 'continue', 'write', { env: { ...s.env, CONTINUE_GLOBAL_DIR: join('rel', 'dir') } })).code, 0);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('continue: the user\'s connectionTimeout stays and the same file is "nothing to change"; a file of that name that is not ours is refused and left alone; a blank one is filled', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'continue');
    const entry = entryFor('continue', s.input);
    put(file, continueYaml(entry, '\n', '90'));
    assert.match((await run(s, 'continue', 'write')).out, /nothing to change/);
    put(file, 'name: TripCanvas\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: tripcanvas\n    connectionTimeout: 90\n    command: node\n    args:\n      - /old/index.js\n');
    assert.equal((await run(s, 'continue', 'write')).code, 0);
    assert.equal(readFileSync(file, 'utf8'), continueYaml(entry, '\n', '90'));
    // Not ours: Continue's own docs example under our file name.
    const theirs = 'name: Playwright mcpServer\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: Browser search\n    command: npx\n    args:\n      - "@playwright/mcp@latest"\n';
    put(file, theirs);
    const r = await run(s, 'continue', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /not the file TripCanvas writes/);
    assert.match(r.out, /Nothing changed/);
    assert.equal(readFileSync(file, 'utf8'), theirs);
    assert.match((await run(s, 'continue', 'remove')).out, /has no tripcanvas entry: nothing to remove/);
    assert.equal(readFileSync(file, 'utf8'), theirs);
    put(file, '\n');
    assert.equal((await run(s, 'continue', 'write')).code, 0);
    assert.equal(readFileSync(file, 'utf8'), continueYaml(entry));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('continue: a path with ${{ is refused (Continue reads it as a template) and nothing is written; no terminal and no --yes writes nothing; "no" changes nothing', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'continue');
    let r = await run(s, 'continue', 'write', { input: { ...s.input, script: join(s.root, '${{ x }}', 'index.js') } });
    assert.equal(r.code, 1);
    assert.match(r.out, /template/);
    assert.match(r.out, /Nothing changed/);
    assert.ok(!existsSync(file));
    r = await run(s, 'continue', 'write', { yes: false, confirm: null });
    assert.equal(r.code, 1);
    assert.match(r.out, /Nothing written: this is not a terminal/);
    assert.ok(!existsSync(file));
    r = await run(s, 'continue', 'write', { yes: false, confirm: async () => false });
    assert.match(r.out, /Nothing changed/);
    assert.ok(!existsSync(file));
    assert.equal((await run(s, 'continue', 'write', { yes: false, confirm: async () => true })).code, 0);
    assert.ok(existsSync(file));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// Goose: an entry under `extensions:` in Goose's config.yaml, which must already exist (setup-yaml.ts is tested in
// setup-yaml.test.ts). Ported from Vibe Atlas 737b60b.
const GOOSE_FILE = 'GOOSE_PROVIDER: anthropic\nGOOSE_MODEL: claude-sonnet-4\nextensions:\n  developer:\n    bundled: true\n    enabled: true\n    name: developer\n    timeout: 300\n    type: builtin\nGOOSE_MODE: auto\n';

test('goose: config.yaml in ~/.config/goose (macOS and Linux, $XDG_CONFIG_HOME first), %APPDATA%\\Block\\goose\\config, or under an absolute GOOSE_PATH_ROOT; --global and --editor are not for goose', () => {
  const linux = { platform: 'linux' as const, project: '/p' };
  const win = { platform: 'win32' as const, project: 'C:\\p' };
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: {} }), '/home/ana/.config/goose/config.yaml');
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/srv/xdg' } }), '/srv/xdg/goose/config.yaml');
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: { XDG_CONFIG_HOME: 'rel' } }), '/home/ana/.config/goose/config.yaml', 'a relative XDG_CONFIG_HOME is ignored');
  assert.equal(configFile('goose', { ...linux, platform: 'darwin' }, { home: '/home/ana', env: {} }), '/home/ana/.config/goose/config.yaml');
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: { GOOSE_PATH_ROOT: '/g', XDG_CONFIG_HOME: '/srv/xdg' } }), '/g/config/config.yaml');
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: { GOOSE_PATH_ROOT: 'g' } }), '/home/ana/.config/goose/config.yaml', 'a relative GOOSE_PATH_ROOT is ignored');
  assert.equal(configFile('goose', win, { home: 'C:\\Users\\Ana Li', env: { APPDATA: 'D:\\Roaming' } }), 'D:\\Roaming\\Block\\goose\\config\\config.yaml');
  assert.equal(configFile('goose', win, { home: 'C:\\Users\\Ana Li', env: {} }), 'C:\\Users\\Ana Li\\AppData\\Roaming\\Block\\goose\\config\\config.yaml');
  assert.equal(configFile('goose', linux, { home: '/home/ana', env: {}, global: true }), '/home/ana/.config/goose/config.yaml', 'one file either way');
  assert.deepEqual(parseSetupArgs(['--write', 'goose']), { action: 'write', host: 'goose', yes: false, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'goose', '-y']), { action: 'remove', host: 'goose', yes: true, global: false });
  assert.deepEqual(parseSetupArgs(['--write', 'continue', '--global']), { action: 'write', host: 'continue', yes: false, global: true });
  assert.throws(() => parseSetupArgs(['--write', 'goose', '--global']), /--global is for --write \/ --remove cursor, opencode, roo, kilo, zed or continue only/);
  assert.throws(() => parseSetupArgs(['--write', 'goose', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
});

test('goose: the entry is Zed\'s (absolute Node, the PATH through npx); setup prints both YAML snippets, where they go, and where the globe draws', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('goose', s.input), { command: s.input.nodeAbsolute, args: [s.input.script] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#abc1234', commit: 'abc1234', npx: 'npx', npxAbsolute: '/opt/node/bin/npx' } };
    assert.deepEqual(entryFor('goose', viaNpx), entryFor('zed', viaNpx));
    const text = setupText(s.input, { home: s.home, env: s.env });
    assert.ok(text.includes(`Continue, for this folder: save this as ${fileOf(s, 'continue')} (every project: ${continueShownFile(s.input.platform)}, --write continue --global)`), 'the Continue file');
    assert.ok(text.includes(`    name: TripCanvas\n    version: 0.0.1\n    schema: v1\n    mcpServers:\n      - name: tripcanvas\n        type: stdio\n        command: ${JSON.stringify(s.input.nodeAbsolute)}\n`), 'the Continue block, indented');
    assert.ok(text.includes(`Goose, for every project: add this under "extensions:" in ${gooseShownFile(s.input.platform)}`), 'the Goose file');
    assert.ok(text.includes(`    tripcanvas:\n      name: tripcanvas\n      type: stdio\n      enabled: true\n`), 'the Goose entry, indented');
    assert.ok(text.includes(`      cmd: ${JSON.stringify(s.input.nodeAbsolute)}\n      args: [${JSON.stringify(s.input.script)}]\n      timeout: 300\n`));
    assert.match(text, /Goose Desktop renders MCP Apps views, so the globe should draw there; the goose CLI is a terminal/);
    assert.match(text, /goose configure/);
    assert.equal(gooseShownFile('win32'), '%APPDATA%\\Block\\goose\\config\\config.yaml');
    assert.equal(continueShownFile('win32'), '%USERPROFILE%\\.continue\\mcpServers\\tripcanvas.yaml');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('goose: no config.yaml: nothing is created, and it says why; --remove has nothing to remove', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'goose');
    assert.ok(file.startsWith(s.root));
    let r = await run(s, 'goose', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /does not exist/);
    assert.match(r.out, /goose configure/);
    assert.match(r.out, /Nothing changed/);
    assert.ok(!existsSync(dirname(file)), 'no folder was made');
    r = await run(s, 'goose', 'remove');
    assert.equal(r.code, 0);
    assert.match(r.out, /does not exist: nothing to remove/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('goose: an existing file: the diff, a backup, the entry added, a re-run changes nothing, a moved clone updates, --remove gives the file back', async () => {
  const s = sandbox();
  try {
    const root = join(s.root, 'goose-root');
    const env = { ...s.env, GOOSE_PATH_ROOT: root };
    const file = join(root, 'config', 'config.yaml');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, GOOSE_FILE, { mode: 0o600 });
    let r = await run(s, 'goose', 'write', { env });
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.includes(`+++ ${file}`));
    assert.match(r.out, /^\+  tripcanvas:$/m);
    const [copy, ...more] = backups(file);
    assert.equal(more.length, 0);
    assert.match(copy!, /\.tripcanvas-20261221-030405\.bak$/);
    assert.equal(readFileSync(join(dirname(file), copy!), 'utf8'), GOOSE_FILE);
    const written = readFileSync(file, 'utf8');
    assert.ok(written.startsWith('GOOSE_PROVIDER: anthropic\nGOOSE_MODEL: claude-sonnet-4\nextensions:\n  developer:\n'));
    assert.ok(written.endsWith(`    cmd: ${JSON.stringify(s.input.nodeAbsolute)}\n    args: [${JSON.stringify(s.input.script)}]\n    timeout: 300\nGOOSE_MODE: auto\n`), written);
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600, "the file's permissions are kept");
    r = await run(s, 'goose', 'write', { env });
    assert.match(r.out, /nothing to change/);
    assert.equal(readFileSync(file, 'utf8'), written);
    const moved = { ...s.input, script: join(s.root, 'moved', 'backend', 'dist', 'index.js') };
    r = await run(s, 'goose', 'write', { env, input: moved });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Update the tripcanvas entry/m);
    assert.ok(readFileSync(file, 'utf8').includes(JSON.stringify(moved.script)));
    assert.ok(!readFileSync(file, 'utf8').includes(JSON.stringify(s.input.script)));
    r = await run(s, 'goose', 'remove', { env });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Removed TripCanvas from Goose/);
    assert.equal(readFileSync(file, 'utf8'), GOOSE_FILE, '--remove gives back the file byte for byte');
    assert.match((await run(s, 'goose', 'remove', { env })).out, /has no tripcanvas entry: nothing to remove/);
    assert.deepEqual(readdirSync(root), ['config'], 'nothing else was written');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('goose: the reply says to start a new session, how to check, that Goose Desktop should draw the globe and the CLI answers in text', async () => {
  const s = sandbox();
  try {
    put(fileOf(s, 'goose'), GOOSE_FILE);
    const r = await run(s, 'goose', 'write');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /start a new session/);
    assert.match(r.out, /goose info -v/);
    assert.match(r.out, /Goose Desktop renders MCP Apps views/);
    assert.match(r.out, /the goose CLI is a terminal and does not: the tools answer in text there/);
    assert.match(r.out, /applies to every project/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('goose: a file it does not edit is refused, with the line, and left alone; without --yes nothing is written unless a terminal says yes', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'goose');
    const odd = 'extensions: {a: {type: builtin, enabled: true}}\n';
    put(file, odd);
    let r = await run(s, 'goose', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /not as a block of entries/);
    assert.match(r.out, /Nothing changed/);
    assert.equal(readFileSync(file, 'utf8'), odd);
    assert.deepEqual(backups(file), []);
    assert.equal((await run(s, 'goose', 'remove')).code, 1);
    put(file, 'extensions:\n\ttripcanvas: x\n');
    r = await run(s, 'goose', 'write');
    assert.equal(r.code, 1);
    assert.match(r.out, /line 2 is indented with a tab/);
    put(file, GOOSE_FILE);
    r = await run(s, 'goose', 'write', { yes: false, confirm: null });
    assert.equal(r.code, 1);
    assert.match(r.out, /Nothing written/);
    assert.equal(readFileSync(file, 'utf8'), GOOSE_FILE);
    const asked: string[] = [];
    assert.equal((await run(s, 'goose', 'write', { yes: false, confirm: async (q) => (asked.push(q), false) })).code, 0);
    assert.deepEqual(asked, [`Write this change to ${file}? [y/N] `]);
    assert.equal(readFileSync(file, 'utf8'), GOOSE_FILE);
    assert.equal((await run(s, 'goose', 'write', { yes: false, confirm: async () => true })).code, 0);
    assert.ok(readFileSync(file, 'utf8').includes('  tripcanvas:\n'));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('continue and goose through setupMain: write with --yes, write again, remove; goose with no config.yaml exits 1; --global goose exits 2', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    const block = fileOf(s, 'continue');
    assert.equal(await setupMain(['--write', 'continue', '--yes'], s.input.script, io), 0, out + err);
    assert.equal(readFileSync(block, 'utf8'), continueYaml(entryFor('continue', s.input)));
    assert.equal(await setupMain(['--write', 'continue', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to change/);
    assert.equal(await setupMain(['--remove', 'continue', '--yes'], s.input.script, io), 0);
    assert.ok(!existsSync(block));
    assert.equal(await setupMain(['--write', 'continue', '--global', '--yes'], s.input.script, io), 0);
    assert.ok(existsSync(fileOf(s, 'continue', true)));
    assert.equal(await setupMain(['--write', 'goose', '--yes'], s.input.script, io), 1);
    assert.ok(!existsSync(fileOf(s, 'goose')));
    put(fileOf(s, 'goose'), GOOSE_FILE);
    assert.equal(await setupMain(['--write', 'goose', '--yes'], s.input.script, io), 0, out + err);
    assert.equal(await setupMain(['--remove', 'goose', '--yes'], s.input.script, io), 0);
    assert.equal(readFileSync(fileOf(s, 'goose'), 'utf8'), GOOSE_FILE);
    assert.equal(await setupMain(['--write', 'goose', '--global'], s.input.script, io), 2);
    assert.match(err, /--global is for/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('edits are one splice: add then remove gives every file back byte for byte, comments in place', () => {
  const entry = { type: 'stdio' as const, command: '/n/bin/node', args: ['/c/backend/dist/index.js'] };
  const jsonc = [
    '{\n  "servers": {\n    // add servers here\n  }\n}\n',
    '{\r\n  "servers": {\r\n    "a": { "command": "x" } // a\r\n  }\r\n}\r\n',
    '\ufeff{\n\t"servers": {\n\t\t"a": {\n\t\t\t"command": "x"\n\t\t}\n\t}\n}\n',
    '{"servers":{"a":{"command":"x"}}}',
    '{ "servers": { /* none yet */ } }\n',
    '{\n  // no servers yet\n  "inputs": []\n}\n',
  ];
  for (const text of jsonc) {
    const added = planJson(text, entry, { comments: true, key: 'servers' });
    assert.equal(added.status, 'add');
    assert.deepEqual((JSON.parse(blankJsonComments(added.text.replace(/^\ufeff/, ''))) as { servers: Record<string, unknown> }).servers.tripcanvas, entry);
    for (const comment of text.match(/\/\/[^\r\n]*|\/\*.*?\*\//g) ?? []) assert.ok(added.text.includes(comment), `${JSON.stringify(text)} keeps ${comment}`);
    if (text.includes('\r\n')) assert.ok(!/[^\r]\n/.test(added.text), 'CRLF stays CRLF');
    assert.equal(planJson(added.text, entry, { comments: true, key: 'servers' }).status, 'same');
    const removed = removeJson(added.text, { comments: true, key: 'servers' });
    if (text.includes('"servers"')) assert.equal(removed.text, text, `round trip of ${JSON.stringify(text)}`);
    else assert.deepEqual(JSON.parse(blankJsonComments(removed.text)), { inputs: [], servers: {} });
  }
  assert.throws(() => planJson('{"servers": []}', entry, { key: 'servers' }), /"servers" is not an object/);
  assert.throws(() => planJson('{"mcpServers": {"tripcanvas": {}, "tripcanvas": {}}}', entry), /names "tripcanvas" 2 times/);
});

// Qwen Code (QwenLM/qwen-code v0.30.9, read in its source, never run): Gemini CLI's { command, args } entry under
// "mcpServers" in ~/.qwen/settings.json, or $QWEN_HOME/settings.json. Hand-written files only, in the sandbox.
const QWEN_FILE = '{\n  // Qwen Code user settings\n  "$version": 3,\n  "general": { "vimMode": false },\n  "mcpServers": {\n    "github": { "command": "gh-mcp", "trust": false }\n  }\n}\n';

test('qwen: settings.json in ~/.qwen, or in $QWEN_HOME (absolute, ~, or relative to the folder); --global and --editor are not for qwen', () => {
  const linux = { platform: 'linux' as const, project: '/home/ana/work/shop' };
  const mac = { platform: 'darwin' as const, project: '/home/ana/shop' };
  const win = { platform: 'win32' as const, project: 'C:\\work\\shop' };
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: {} }), path.posix.join('/home/ana', '.qwen', 'settings.json'));
  assert.equal(configFile('qwen', mac, { home: '/home/ana', env: { GEMINI_CLI_HOME: '/g', XDG_CONFIG_HOME: '/x' } }), path.posix.join('/home/ana', '.qwen', 'settings.json'), 'Gemini CLI and XDG folders are not Qwen Code\'s');
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: { QWEN_HOME: '/srv/qwen' } }), path.posix.join('/srv/qwen', 'settings.json'), 'QWEN_HOME replaces ~/.qwen itself');
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: { QWEN_HOME: '~/qwen-config' } }), path.posix.join('/home/ana', 'qwen-config', 'settings.json'));
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: { QWEN_HOME: '~' } }), path.posix.join('/home/ana', 'settings.json'));
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: { QWEN_HOME: 'cfg/qwen' } }), path.posix.join('/home/ana/work/shop', 'cfg', 'qwen', 'settings.json'));
  assert.equal(configFile('qwen', win, { home: 'C:\\Users\\Ana Li', env: {} }), path.win32.join('C:\\Users\\Ana Li', '.qwen', 'settings.json'));
  assert.equal(configFile('qwen', win, { home: 'C:\\Users\\Ana Li', env: { QWEN_HOME: 'D:\\qwen' } }), path.win32.join('D:\\qwen', 'settings.json'));
  assert.equal(configFile('qwen', win, { home: 'C:\\Users\\Ana Li', env: { QWEN_HOME: '~\\qwen-config' } }), path.win32.join('C:\\Users\\Ana Li', 'qwen-config', 'settings.json'));
  assert.equal(configFile('qwen', win, { home: 'C:\\Users\\Ana Li', env: { QWEN_HOME: 'cfg\\qwen' } }), path.win32.join('C:\\work\\shop', 'cfg', 'qwen', 'settings.json'));
  assert.equal(configFile('qwen', linux, { home: '/home/ana', env: {}, global: true }), configFile('qwen', linux, { home: '/home/ana', env: {} }), 'one file either way');
  assert.deepEqual(parseSetupArgs(['--write', 'qwen']), { action: 'write', host: 'qwen', yes: false, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'qwen', '-y']), { action: 'remove', host: 'qwen', yes: true, global: false });
  assert.throws(() => parseSetupArgs(['--write', 'qwen', '--global']), /--global is for --write \/ --remove cursor, opencode, roo, kilo, zed or continue only/);
  assert.throws(() => parseSetupArgs(['--write', 'qwen', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
});

test('qwen: the entry is Gemini CLI\'s; setup prints the qwen mcp add line, the snippet, the trusted-folder note and where the globe draws', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('qwen', s.input), { command: s.input.node, args: [s.input.script] });
    assert.deepEqual(entryFor('qwen', s.input), entryFor('gemini', s.input));
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#5acad2e', commit: '5acad2e', npx: 'npx', npxAbsolute: '/n/bin/npx' } };
    assert.deepEqual(entryFor('qwen', viaNpx), { command: 'npx', args: ['-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve'] }, 'no PATH env: the qwen terminal has the shell\'s');
    const text = setupText(s.input, { home: s.home, env: s.env });
    const script = shellQuote(s.input.script, s.input.platform);
    const line = text.split('\n').find((l) => l.trim().startsWith('qwen mcp add'))!.trim();
    assert.equal(line, `qwen mcp add --scope user tripcanvas node -- ${script}`);
    assert.ok(text.includes(`Qwen Code, for every project (written to ${fileOf(s, 'qwen')}; $QWEN_HOME/settings.json when set):`), 'the Qwen Code file');
    assert.ok(text.includes(`"mcpServers": {\n        "tripcanvas": { "command": ${JSON.stringify(s.input.node)}, "args": [${JSON.stringify(s.input.script)}] }`), 'the Qwen Code snippet');
    assert.match(text, /Start qwen in a trusted folder:\nin an untrusted one Qwen Code connects no MCP server/);
    assert.match(text, /Its Web Shell \(qwen serve, also the Qwen Code\ndesktop app\) renders MCP Apps views, so the globe should draw there; the qwen terminal answers in text/);
    assert.match(text, /Continue's chat, Goose Desktop and Qwen Code's Web Shell render MCP Apps views/);
    assert.ok(text.includes(', goose, qwen, kimi, crush.'), 'qwen is in the hosts --write takes');
    const npxText = setupText(viaNpx, { home: '/h', env: {} });
    assert.ok(npxText.includes('qwen mcp add --scope user tripcanvas npx -- -y github:baytechgenai-max/tripcanvas#5acad2e serve'));
    assert.ok(npxText.includes(`written to ${path.posix.join('/h', '.qwen', 'settings.json')};`));
    const winText = setupText({ ...viaNpx, platform: 'win32' }, { home: 'C:\\Users\\Ana Li', env: { QWEN_HOME: 'D:\\qwen' } });
    assert.ok(winText.includes('qwen mcp add --scope user tripcanvas cmd -- /c npx -y github:baytechgenai-max/tripcanvas#5acad2e serve'));
    assert.ok(winText.includes(`written to ${path.win32.join('D:\\qwen', 'settings.json')};`));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('qwen: a Qwen Code settings file keeps its comments and other settings; QWEN_HOME is followed on disk; --remove gives the file back', async () => {
  const s = sandbox();
  try {
    const env = { ...s.env, QWEN_HOME: join(s.root, 'qwen-home') };
    const file = join(s.root, 'qwen-home', 'settings.json');
    put(file, QWEN_FILE);
    let r = await run(s, 'qwen', 'write', { env });
    assert.equal(r.code, 0, r.out);
    assert.ok(!existsSync(join(s.home, '.qwen')), 'nothing in ~/.qwen when QWEN_HOME is set');
    const written = readFileSync(file, 'utf8');
    assert.ok(written.includes('// Qwen Code user settings'), 'the comment stays');
    const parsed = JSON.parse(blankJsonComments(written)) as { $version: number; general: unknown; mcpServers: Record<string, unknown> };
    assert.equal(parsed.$version, 3);
    assert.deepEqual(parsed.general, { vimMode: false });
    assert.deepEqual(parsed.mcpServers.github, { command: 'gh-mcp', trust: false });
    assert.deepEqual(parsed.mcpServers.tripcanvas, entryFor('qwen', s.input));
    assert.equal(backups(file).length, 1);
    assert.match((await run(s, 'qwen', 'write', { env })).out, /nothing to change/);
    r = await run(s, 'qwen', 'remove', { env });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Removed TripCanvas from Qwen Code/);
    assert.equal(readFileSync(file, 'utf8'), QWEN_FILE, '--remove gives back the file byte for byte');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('qwen: the reply says it is the user settings, to start qwen in a trusted folder, how to check, and that the Web Shell should draw the globe', async () => {
  const s = sandbox();
  try {
    const r = await run(s, 'qwen', 'write');
    assert.equal(r.code, 0, r.out);
    assert.ok(existsSync(join(s.home, '.qwen', 'settings.json')), 'the file in the sandbox HOME');
    assert.match(r.out, /Qwen Code's user settings: it applies to every project/);
    assert.match(r.out, /Start qwen in a trusted folder \(Qwen Code connects no MCP server in an untrusted one\)/);
    assert.match(r.out, /\/mcp or qwen mcp list shows tripcanvas/);
    assert.match(r.out, /Qwen Code's Web Shell \(the browser UI of qwen serve, also in the Qwen Code desktop app\) renders MCP Apps views/);
    assert.match(r.out, /the qwen terminal does not: the tools answer in text there/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('qwen through setupMain: write with --yes, write again, remove; --global qwen exits 2', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    const file = fileOf(s, 'qwen');
    assert.equal(await setupMain(['--write', 'qwen', '--yes'], s.input.script, io), 0, out + err);
    assert.deepEqual(servers('qwen', readFileSync(file, 'utf8')).tripcanvas, entryFor('qwen', s.input));
    assert.equal(await setupMain(['--write', 'qwen', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to change/);
    assert.equal(await setupMain(['--remove', 'qwen', '--yes'], s.input.script, io), 0);
    assert.equal(servers('qwen', readFileSync(file, 'utf8')).tripcanvas, undefined);
    assert.equal(await setupMain(['--write', 'qwen', '--global'], s.input.script, io), 2);
    assert.match(err, /--global is for/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// Kimi CLI (MoonshotAI/kimi-cli tag 1.52.0, read in its source, never run): { command, args } under "mcpServers" in
// ~/.kimi/mcp.json, or $KIMI_SHARE_DIR/mcp.json; plain JSON (json.loads). Hand-written files only, in the sandbox.
const KIMI_FILE = '{\n  "mcpServers": {\n    "context7": {\n      "url": "https://mcp.context7.com/mcp",\n      "transport": "http",\n      "headers": {\n        "CONTEXT7_API_KEY": "ctx7sk-test"\n      }\n    },\n    "chrome-devtools": {\n      "command": "npx",\n      "args": [\n        "chrome-devtools-mcp@latest"\n      ],\n      "env": {}\n    }\n  }\n}';

test('kimi: mcp.json in ~/.kimi, or in $KIMI_SHARE_DIR (as given, a relative one from the folder); --global and --editor are not for kimi', () => {
  const linux = { platform: 'linux' as const, project: '/home/ana/work/shop' };
  const mac = { platform: 'darwin' as const, project: '/home/ana/shop' };
  const win = { platform: 'win32' as const, project: 'C:\\work\\shop' };
  assert.equal(configFile('kimi', linux, { home: '/home/ana', env: {} }), path.posix.join('/home/ana', '.kimi', 'mcp.json'));
  assert.equal(configFile('kimi', mac, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/x', QWEN_HOME: '/q' } }), path.posix.join('/home/ana', '.kimi', 'mcp.json'), 'XDG and Qwen Code folders are not Kimi CLI\'s');
  assert.equal(configFile('kimi', linux, { home: '/home/ana', env: { KIMI_SHARE_DIR: '/srv/kimi' } }), path.posix.join('/srv/kimi', 'mcp.json'), 'KIMI_SHARE_DIR replaces ~/.kimi itself');
  assert.equal(configFile('kimi', linux, { home: '/home/ana', env: { KIMI_SHARE_DIR: 'cfg/kimi' } }), path.posix.join('/home/ana/work/shop', 'cfg', 'kimi', 'mcp.json'), 'a relative one is from the folder');
  assert.equal(configFile('kimi', linux, { home: '/home/ana', env: { KIMI_SHARE_DIR: '' } }), path.posix.join('/home/ana', '.kimi', 'mcp.json'), 'an empty one is not set');
  assert.equal(configFile('kimi', win, { home: 'C:\\Users\\Ana Li', env: {} }), path.win32.join('C:\\Users\\Ana Li', '.kimi', 'mcp.json'));
  assert.equal(configFile('kimi', win, { home: 'C:\\Users\\Ana Li', env: { KIMI_SHARE_DIR: 'D:\\kimi' } }), path.win32.join('D:\\kimi', 'mcp.json'));
  assert.equal(configFile('kimi', win, { home: 'C:\\Users\\Ana Li', env: { KIMI_SHARE_DIR: 'cfg\\kimi' } }), path.win32.join('C:\\work\\shop', 'cfg', 'kimi', 'mcp.json'));
  assert.equal(configFile('kimi', linux, { home: '/home/ana', env: {}, global: true }), configFile('kimi', linux, { home: '/home/ana', env: {} }), 'one file either way');
  assert.deepEqual(parseSetupArgs(['--write', 'kimi']), { action: 'write', host: 'kimi', yes: false, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'kimi', '-y']), { action: 'remove', host: 'kimi', yes: true, global: false });
  assert.throws(() => parseSetupArgs(['--write', 'kimi', '--global']), /--global is for --write \/ --remove cursor, opencode, roo, kilo, zed or continue only/);
  assert.throws(() => parseSetupArgs(['--write', 'kimi', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
});

test('kimi: the entry is { command, args }; setup prints the kimi mcp add line, the snippet and that the globe does not draw there', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('kimi', s.input), { command: s.input.node, args: [s.input.script] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#5acad2e', commit: '5acad2e', npx: 'npx', npxAbsolute: '/n/bin/npx' } };
    assert.deepEqual(entryFor('kimi', viaNpx), { command: 'npx', args: ['-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve'] }, 'no PATH env: kimi is a terminal with the shell\'s');
    const text = setupText(s.input, { home: s.home, env: s.env });
    const script = shellQuote(s.input.script, s.input.platform);
    const line = text.split('\n').find((l) => l.trim().startsWith('kimi mcp add'))!.trim();
    assert.equal(line, `kimi mcp add --transport stdio tripcanvas -- node ${script}`);
    assert.ok(text.includes(`Kimi CLI, for every project (written to ${fileOf(s, 'kimi')}; $KIMI_SHARE_DIR/mcp.json when set):`), 'the Kimi CLI file');
    assert.ok(text.includes(`Kimi CLI, for every project (written to ${fileOf(s, 'kimi')}; $KIMI_SHARE_DIR/mcp.json when set):\n    kimi mcp add`));
    const snippet = text.slice(text.indexOf('Kimi CLI, for every project'));
    assert.ok(snippet.includes(`"mcpServers": {\n        "tripcanvas": { "command": ${JSON.stringify(s.input.node)}, "args": [${JSON.stringify(s.input.script)}] }`), 'the Kimi CLI snippet');
    assert.match(text, /Or merge this into "mcpServers" there \(plain JSON: Kimi CLI reads no comments\)/);
    assert.match(text, /No Kimi CLI front end\n\(the terminal, kimi web, an editor over ACP\) draws MCP Apps views: the tools answer in text there/);
    assert.ok(text.includes(', qwen, kimi, crush.'), 'kimi is in the hosts --write takes');
    assert.ok(!/Kimi CLI[^\n]*render MCP Apps/.test(text), 'Kimi CLI is not named as an MCP Apps host');
    const npxText = setupText(viaNpx, { home: '/h', env: {} });
    assert.ok(npxText.includes('kimi mcp add --transport stdio tripcanvas -- npx -y github:baytechgenai-max/tripcanvas#5acad2e serve'));
    assert.ok(npxText.includes(`written to ${path.posix.join('/h', '.kimi', 'mcp.json')};`));
    const winText = setupText({ ...viaNpx, platform: 'win32' }, { home: 'C:\\Users\\Ana Li', env: { KIMI_SHARE_DIR: 'D:\\kimi' } });
    assert.ok(winText.includes('kimi mcp add --transport stdio tripcanvas -- cmd /c npx -y github:baytechgenai-max/tripcanvas#5acad2e serve'));
    assert.ok(winText.includes(`written to ${path.win32.join('D:\\kimi', 'mcp.json')};`));
    assert.ok(SETUP_USAGE.includes('kimi (Kimi CLI) adds an entry under "mcpServers" in ~/.kimi/mcp.json'));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kimi: a Kimi CLI mcp.json keeps its other servers (an HTTP one too) and stays plain JSON; KIMI_SHARE_DIR is followed on disk; --remove gives the file back', async () => {
  const s = sandbox();
  try {
    const env = { ...s.env, KIMI_SHARE_DIR: join(s.root, 'kimi-share') };
    const file = join(s.root, 'kimi-share', 'mcp.json');
    put(file, KIMI_FILE);
    let r = await run(s, 'kimi', 'write', { env });
    assert.equal(r.code, 0, r.out);
    assert.ok(!existsSync(join(s.home, '.kimi')), 'nothing in ~/.kimi when KIMI_SHARE_DIR is set');
    const written = readFileSync(file, 'utf8');
    const parsed = JSON.parse(written) as { mcpServers: Record<string, unknown> };
    assert.deepEqual(Object.keys(parsed.mcpServers), ['context7', 'chrome-devtools', 'tripcanvas']);
    assert.deepEqual(parsed.mcpServers.context7, { url: 'https://mcp.context7.com/mcp', transport: 'http', headers: { CONTEXT7_API_KEY: 'ctx7sk-test' } });
    assert.deepEqual(parsed.mcpServers['chrome-devtools'], { command: 'npx', args: ['chrome-devtools-mcp@latest'], env: {} });
    assert.deepEqual(parsed.mcpServers.tripcanvas, entryFor('kimi', s.input));
    assert.ok(!/\/\/|\/\*/.test(written.replace(/"[^"]*"/g, '""')), 'no comment written');
    assert.equal(backups(file).length, 1);
    assert.match((await run(s, 'kimi', 'write', { env })).out, /nothing to change/);
    r = await run(s, 'kimi', 'remove', { env });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Removed TripCanvas from Kimi CLI/);
    assert.equal(readFileSync(file, 'utf8'), KIMI_FILE, '--remove gives back the file byte for byte');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kimi: a file with comments or a trailing comma is refused (Kimi CLI reads plain JSON) and left as it was', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'kimi');
    for (const broken of ['{\n  // my servers\n  "mcpServers": {}\n}\n', '{\n  "mcpServers": {\n    "other": { "command": "x", "args": [] },\n  }\n}\n']) {
      put(file, broken);
      for (const action of ['write', 'remove'] as const) {
        const { code, out } = await run(s, 'kimi', action);
        assert.equal(code, 1, out);
        assert.match(out, /Nothing changed/);
      }
      assert.equal(readFileSync(file, 'utf8'), broken);
      assert.deepEqual(backups(file), []);
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kimi: the reply says it is the user MCP file, how to check, and that the globe and the itinerary do not draw there', async () => {
  const s = sandbox();
  try {
    const r = await run(s, 'kimi', 'write');
    assert.equal(r.code, 0, r.out);
    assert.ok(existsSync(join(s.home, '.kimi', 'mcp.json')), 'the file in the sandbox HOME');
    assert.match(r.out, /Kimi CLI's MCP file: it applies to every project/);
    assert.match(r.out, /kimi mcp list shows tripcanvas \(kimi mcp test tripcanvas tries it\)/);
    assert.match(r.out, /No Kimi CLI front end \(the terminal, kimi web, an editor over ACP\) draws MCP Apps views, so the globe and the itinerary do not draw there:\nthe tools answer in text/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('kimi through setupMain: write with --yes, write again, remove; --global kimi exits 2', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    const file = fileOf(s, 'kimi');
    assert.equal(await setupMain(['--write', 'kimi', '--yes'], s.input.script, io), 0, out + err);
    assert.deepEqual(servers('kimi', readFileSync(file, 'utf8')).tripcanvas, entryFor('kimi', s.input));
    assert.equal(await setupMain(['--write', 'kimi', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to change/);
    assert.equal(await setupMain(['--remove', 'kimi', '--yes'], s.input.script, io), 0);
    assert.equal(servers('kimi', readFileSync(file, 'utf8')).tripcanvas, undefined);
    assert.equal(await setupMain(['--write', 'kimi', '--global'], s.input.script, io), 2);
    assert.match(err, /--global is for/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

// Crush (charmbracelet/crush tag v1.1.0, commit fab3133, read in its source, never run): { type: "stdio", command, args }
// under "mcp" in its global crush.json ($CRUSH_GLOBAL_CONFIG, else crush/ in $XDG_CONFIG_HOME or ~/.config, Windows too);
// plain JSON (json.Valid). Hand-written files only, in the sandbox.
const CRUSH_FILE = '{\n  "$schema": "https://charm.land/crush.json",\n  "options": { "debug": false },\n  "mcp": {\n    "github": {\n      "type": "stdio",\n      "command": "gh-mcp",\n      "args": [],\n      "env": { "GITHUB_TOKEN": "$(cat ~/.gh-token)" },\n      "disabled_tools": ["delete_repo"]\n    },\n    "context7": {\n      "type": "http",\n      "url": "https://mcp.context7.com/mcp"\n    }\n  }\n}\n';

test('crush: crush.json in $CRUSH_GLOBAL_CONFIG, else crush/ in $XDG_CONFIG_HOME or ~/.config (Windows too); --global and --editor are not for crush', () => {
  const linux = { platform: 'linux' as const, project: '/home/ana/work/shop' };
  const mac = { platform: 'darwin' as const, project: '/home/ana/shop' };
  const win = { platform: 'win32' as const, project: 'C:\\work\\shop' };
  assert.equal(configFile('crush', linux, { home: '/home/ana', env: {} }), path.posix.join('/home/ana', '.config', 'crush', 'crush.json'));
  assert.equal(configFile('crush', mac, { home: '/home/ana', env: {} }), path.posix.join('/home/ana', '.config', 'crush', 'crush.json'), 'not Library/Application Support on macOS');
  assert.equal(configFile('crush', linux, { home: '/home/ana', env: { XDG_CONFIG_HOME: '/x/cfg' } }), path.posix.join('/x/cfg', 'crush', 'crush.json'));
  assert.equal(configFile('crush', linux, { home: '/home/ana', env: { CRUSH_GLOBAL_CONFIG: '/srv/crush', XDG_CONFIG_HOME: '/x/cfg' } }), path.posix.join('/srv/crush', 'crush.json'), 'CRUSH_GLOBAL_CONFIG is the folder itself');
  assert.equal(configFile('crush', linux, { home: '/home/ana', env: { CRUSH_GLOBAL_CONFIG: '' } }), path.posix.join('/home/ana', '.config', 'crush', 'crush.json'), 'an empty one is not set');
  assert.equal(configFile('crush', win, { home: 'C:\\Users\\Ana Li', env: { APPDATA: 'C:\\Users\\Ana Li\\AppData\\Roaming' } }), path.win32.join('C:\\Users\\Ana Li', '.config', 'crush', 'crush.json'), 'no Windows branch: ~/.config there too');
  assert.equal(configFile('crush', win, { home: 'C:\\Users\\Ana Li', env: { CRUSH_GLOBAL_CONFIG: 'D:\\crush' } }), path.win32.join('D:\\crush', 'crush.json'));
  assert.equal(configFile('crush', linux, { home: '/home/ana', env: {}, global: true }), configFile('crush', linux, { home: '/home/ana', env: {} }), 'one file either way');
  assert.deepEqual(parseSetupArgs(['--write', 'crush']), { action: 'write', host: 'crush', yes: false, global: false });
  assert.deepEqual(parseSetupArgs(['--remove', 'crush', '-y']), { action: 'remove', host: 'crush', yes: true, global: false });
  assert.throws(() => parseSetupArgs(['--write', 'crush', '--global']), /--global is for --write \/ --remove cursor, opencode, roo, kilo, zed or continue only/);
  assert.throws(() => parseSetupArgs(['--write', 'crush', '--editor', 'code']), /--editor is for --write \/ --remove cline or roo only/);
});

test('crush: $, backquotes and the backslashes before them are escaped for Crush\'s shell expansion; other values are left as they are', () => {
  assert.equal(crushLiteral('/home/ana/clone/backend/dist/index.js'), '/home/ana/clone/backend/dist/index.js');
  assert.equal(crushLiteral('C:\\Users\\Ana Li\\clone\\backend\\dist\\index.js'), 'C:\\Users\\Ana Li\\clone\\backend\\dist\\index.js', 'a Windows path stays readable');
  assert.equal(crushLiteral('/srv/$work/index.js'), '/srv/\\$work/index.js');
  assert.equal(crushLiteral('/srv/`pwd`/x'), '/srv/\\`pwd\\`/x');
  assert.equal(crushLiteral('C:\\$cash\\x'), 'C:\\\\\\$cash\\\\x', 'every backslash doubled once any escaping is needed');
  assert.equal(crushLiteral('a\\\\b'), 'a\\\\\\\\b', 'a backslash before a backslash, no $ or backquote: a here-document gives two back as one, so both are escaped');
});

test('crush: the entry is { type: "stdio", command, args }; setup prints the crushrc line, the snippet and that the globe does not draw there', () => {
  const s = sandbox();
  try {
    assert.deepEqual(entryFor('crush', s.input), { type: 'stdio', command: s.input.node, args: [crushLiteral(s.input.script)] });
    const viaNpx: SetupInput = { ...s.input, platform: 'linux', npx: { spec: 'github:baytechgenai-max/tripcanvas#5acad2e', commit: '5acad2e', npx: 'npx', npxAbsolute: '/n/bin/npx' } };
    assert.deepEqual(entryFor('crush', viaNpx), { type: 'stdio', command: 'npx', args: ['-y', 'github:baytechgenai-max/tripcanvas#5acad2e', 'serve'] }, 'no PATH env: crush is a terminal with the shell\'s');
    const dollar: SetupInput = { ...s.input, platform: 'linux', script: '/srv/$work/`x`/index.js' };
    assert.deepEqual(entryFor('crush', dollar), { type: 'stdio', command: 'node', args: ['/srv/\\$work/\\`x\\`/index.js'] });
    const text = setupText(s.input, { home: s.home, env: s.env });
    const line = text.split('\n').find((l) => l.trim().startsWith('mcp add tripcanvas'))!.trim();
    assert.equal(line, `mcp add tripcanvas --command node --args ${bashWord(s.input.script)}`);
    assert.ok(text.includes(`or merge the entry into "mcp" in ${fileOf(s, 'crush')}, the crush.json beside it (plain JSON;`), 'the Crush file');
    const snippet = text.slice(text.indexOf('Crush, for every project'));
    assert.ok(snippet.includes(`"mcp": {\n        "tripcanvas": { "type": "stdio", "command": "node", "args": [${JSON.stringify(crushLiteral(s.input.script))}] }`), 'the Crush snippet');
    assert.match(text, /Crush is a terminal and draws no\nMCP Apps views, so the globe and the itinerary do not draw there: the tools answer in text/);
    assert.match(text, /Crush starts the server in its workspace folder/);
    assert.ok(text.includes(', kimi, crush.'), 'crush is in the hosts --write takes');
    assert.ok(!/Crush[^\n]*render MCP Apps/.test(text), 'Crush is not named as an MCP Apps host');
    const npxText = setupText(viaNpx, { home: '/h', env: {} });
    assert.ok(npxText.includes(`    mcp add tripcanvas --command npx --args -y --args 'github:baytechgenai-max/tripcanvas#5acad2e' --args serve\n`), 'a # is quoted, to be safe in Bash');
    assert.ok(npxText.includes(`"mcp" in ${path.posix.join('/h', '.config', 'crush', 'crush.json')}, the crush.json`));
    const winText = setupText({ ...s.input, platform: 'win32', script: 'C:\\Users\\Ana Li\\tripcanvas\\backend\\dist\\index.js' }, { home: 'C:\\Users\\Ana Li', env: { CRUSH_GLOBAL_CONFIG: 'D:\\crush' } });
    assert.ok(winText.includes("    mcp add tripcanvas --command node --args 'C:\\Users\\Ana Li\\tripcanvas\\backend\\dist\\index.js'\n"), 'single quotes keep a Windows path whole in the Bash crushrc');
    assert.ok(winText.includes(`"mcp" in ${path.win32.join('D:\\crush', 'crush.json')}, the crush.json`));
    assert.equal(bashWord("it's"), "'it'\\''s'");
    assert.ok(SETUP_USAGE.includes('crush (Crush) adds an entry under "mcp" in ~/.config/crush/crush.json'));
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('crush: a Crush crush.json keeps its other servers and options and stays plain JSON; CRUSH_GLOBAL_CONFIG is followed on disk; --remove gives the file back', async () => {
  const s = sandbox();
  try {
    const env = { ...s.env, CRUSH_GLOBAL_CONFIG: join(s.root, 'crush-cfg') };
    const file = join(s.root, 'crush-cfg', 'crush.json');
    put(file, CRUSH_FILE);
    let r = await run(s, 'crush', 'write', { env });
    assert.equal(r.code, 0, r.out);
    assert.ok(!existsSync(join(s.home, '.config', 'crush')), 'nothing in ~/.config/crush when CRUSH_GLOBAL_CONFIG is set');
    const written = readFileSync(file, 'utf8');
    const parsed = JSON.parse(written) as { options: unknown; mcp: Record<string, unknown> };
    assert.deepEqual(parsed.options, { debug: false });
    assert.deepEqual(Object.keys(parsed.mcp), ['github', 'context7', 'tripcanvas']);
    assert.deepEqual(parsed.mcp.github, { type: 'stdio', command: 'gh-mcp', args: [], env: { GITHUB_TOKEN: '$(cat ~/.gh-token)' }, disabled_tools: ['delete_repo'] });
    assert.deepEqual(parsed.mcp.context7, { type: 'http', url: 'https://mcp.context7.com/mcp' });
    assert.deepEqual(parsed.mcp.tripcanvas, entryFor('crush', s.input));
    assert.ok(!/\/\/|\/\*/.test(written.replace(/"[^"]*"/g, '""')), 'no comment written');
    assert.equal(backups(file).length, 1);
    assert.match((await run(s, 'crush', 'write', { env })).out, /nothing to change/);
    r = await run(s, 'crush', 'remove', { env });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Removed TripCanvas from Crush/);
    assert.equal(readFileSync(file, 'utf8'), CRUSH_FILE, '--remove gives back the file byte for byte');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('crush: the user\'s disabled, disabled_tools, enabled_tools and timeout on the entry are kept when it is updated, and do not make it stale', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'crush');
    const mine = { disabled: true, disabled_tools: ['plan_trip'], enabled_tools: ['search_places'], timeout: 90 };
    put(file, JSON.stringify({ mcp: { tripcanvas: { type: 'stdio', command: 'node', args: ['/old/place/backend/dist/index.js'], ...mine } } }, null, 2) + '\n');
    const r = await run(s, 'crush', 'write');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^Update the tripcanvas entry/m);
    const entry = servers('crush', readFileSync(file, 'utf8')).tripcanvas as Record<string, unknown>;
    assert.deepEqual(entry, { ...entryFor('crush', s.input), ...mine });
    assert.match((await run(s, 'crush', 'write')).out, /nothing to change/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('crush: a file with comments or a trailing comma is refused (Crush checks it with json.Valid) and left as it was', async () => {
  const s = sandbox();
  try {
    const file = fileOf(s, 'crush');
    for (const broken of ['{\n  // my servers\n  "mcp": {}\n}\n', '{\n  "mcp": {\n    "other": { "type": "stdio", "command": "x", "args": [] },\n  }\n}\n']) {
      put(file, broken);
      for (const action of ['write', 'remove'] as const) {
        const { code, out } = await run(s, 'crush', action);
        assert.equal(code, 1, out);
        assert.match(out, /Nothing changed/);
      }
      assert.equal(readFileSync(file, 'utf8'), broken);
      assert.deepEqual(backups(file), []);
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('crush: the reply says it is the global file, a crushrc still wins, how to check, and that the globe and the itinerary do not draw there', async () => {
  const s = sandbox();
  try {
    const r = await run(s, 'crush', 'write');
    assert.equal(r.code, 0, r.out);
    assert.ok(existsSync(join(s.home, '.config', 'crush', 'crush.json')), 'the file in the sandbox XDG_CONFIG_HOME');
    assert.match(r.out, /Crush's global JSON config: it applies to every project/);
    assert.match(r.out, /A crushrc of yours beside it still wins on any key it sets/);
    assert.match(r.out, /its sidebar lists tripcanvas under MCPs/);
    assert.match(r.out, /Crush is a terminal and draws no MCP Apps views, so the globe and the itinerary do not draw there:\nthe tools answer in text/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('crush through setupMain: write with --yes, write again, remove; --global crush exits 2', async () => {
  const s = sandbox();
  try {
    let out = '';
    let err = '';
    const io = { env: s.env, cwd: s.project, out: (t: string) => void (out += t), err: (t: string) => void (err += t), confirm: null, claude: noClaude, input: s.input };
    const file = fileOf(s, 'crush');
    assert.equal(await setupMain(['--write', 'crush', '--yes'], s.input.script, io), 0, out + err);
    assert.deepEqual(servers('crush', readFileSync(file, 'utf8')).tripcanvas, entryFor('crush', s.input));
    assert.equal(await setupMain(['--write', 'crush', '--yes'], s.input.script, io), 0);
    assert.match(out, /nothing to change/);
    assert.equal(await setupMain(['--remove', 'crush', '--yes'], s.input.script, io), 0);
    assert.equal(servers('crush', readFileSync(file, 'utf8')).tripcanvas, undefined);
    assert.equal(await setupMain(['--write', 'crush', '--global'], s.input.script, io), 2);
    assert.match(err, /--global is for/);
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});


test('a symbolic link planted at the temporary file name is not written through or renamed over the config', async () => {
  // writeAtomic wrote its `<file>.tripcanvas-<pid>.tmp` with writeFileSync and renamed it over the
  // config: a link planted at that exact name sent the config text to its target and then put the
  // link itself in the config's place. The temp file is now created new (O_EXCL) with a counter.
  const { symlinkSync } = await import('node:fs');
  const s = sandbox();
  try {
    const file = fileOf(s, 'cursor');
    put(file, '{\n  "mcpServers": {}\n}\n');
    const victim = join(s.root, 'victim.txt');
    writeFileSync(victim, 'keep me\n');
    const planted = `${file}.tripcanvas-${process.pid}.tmp`;
    let linked = true;
    try {
      symlinkSync(victim, planted, 'file');
    } catch (e) {
      linked = false; // Windows without developer mode cannot make symlinks.
      const code = (e as NodeJS.ErrnoException | undefined)?.code;
      assert.ok(['EPERM', 'EACCES', 'ENOTSUP', 'ENOSYS', 'UNKNOWN'].includes(String(code)), String(code));
    }
    const r = await run(s, 'cursor', 'write');
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(victim, 'utf8'), 'keep me\n', 'the planted link target is untouched');
    const text = readFileSync(file, 'utf8');
    assert.match(text, /"tripcanvas"/, 'the config is a real file with the entry');
    if (linked) {
      assert.ok(!statSync(file).isSymbolicLink(), 'the config is a regular file');
      assert.match(text, /"mcpServers"/);
      assert.ok(lstatSync(planted).isSymbolicLink(), 'the planted link is left where it was and never renamed over the config');
      assert.deepEqual(readdirSync(dirname(file)).filter((f) => f.endsWith('.tmp')), [basename(planted)], 'the report went to the counter-named temp file, which was renamed away');
    }
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});
