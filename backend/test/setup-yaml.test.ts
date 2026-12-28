// Goose's config.yaml, edited as text (backend/src/setup-yaml.ts): only strings here, no file is read
// or written and Goose is never started. The samples are written the way Goose writes (serde_yaml:
// sequences at the key's indent, `envs: {}`) and the way its docs show (flow lists), from tag v1.64.0 of
// github.com/block/goose. (Ported from Vibe Atlas's setup-write-goose.test.ts.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOOSE_DESCRIPTION, gooseEntryLines, planGooseConfig, removeGooseConfig, YamlError } from '../src/setup-yaml.js';

const SERVER = { command: '/home/ana/.nvm/versions/node/v20.19.4/bin/node', args: ['/home/ana/code/trip canvas/backend/dist/index.js'] };

/** What Goose writes for a config with a provider and its default extension. */
const GOOSE_FILE = `GOOSE_PROVIDER: anthropic
GOOSE_MODEL: claude-sonnet-4
GOOSE_MODE: auto
extensions:
  developer:
    bundled: true
    enabled: true
    name: developer
    timeout: 300
    type: builtin
  filesystem:
    enabled: false
    type: stdio
    name: filesystem
    description: ''
    cmd: npx
    args:
    - -y
    - '@modelcontextprotocol/server-filesystem'
    - /tmp
    envs: {}
    env_keys: []
    timeout: 300
    bundled: null
GOOSE_CLI_MIN_PRIORITY: 0.2
`;

/** The same, by hand: comments, flow lists, quotes. */
const HAND_FILE = `# my goose settings
GOOSE_PROVIDER: "openai"   # not the default
extensions:
  # the built-in one
  developer: {type: builtin, name: developer, enabled: true}

  notes:
    type: stdio
    name: notes
    enabled: true
    cmd: uvx
    args: ["notes-mcp", "--port", "9"]   # keep
    envs:
      TOKEN: "x # y"
    timeout: 120
# trailing comment
GOOSE_MODE: smart_approve
`;

test('goose yaml: the entry lines are the stdio form of Goose\'s docs, every string JSON-quoted, enabled and timeout given', () => {
  assert.deepEqual(gooseEntryLines({ ...SERVER, env: { PATH: '/n:/usr/bin' } }), [
    'tripcanvas:',
    '  name: tripcanvas',
    '  type: stdio',
    '  enabled: true',
    `  description: ${JSON.stringify(GOOSE_DESCRIPTION)}`,
    `  cmd: ${JSON.stringify(SERVER.command)}`,
    `  args: [${JSON.stringify(SERVER.args[0])}]`,
    '  envs: {"PATH": "/n:/usr/bin"}',
    '  timeout: 300',
  ]);
  assert.ok(!gooseEntryLines(SERVER).some((line) => line.includes('envs')), 'no envs without an env');
  const win = gooseEntryLines({ command: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\Users\\Ana Li\\tripcanvas\\backend\\dist\\index.js'] });
  assert.ok(win.includes('  cmd: "C:\\\\Program Files\\\\nodejs\\\\node.exe"'), 'a Windows path, escaped as YAML reads it');
});

test('goose yaml: a Goose-written file: the entry goes in the extensions block; everything else keeps its bytes; remove gives the file back', () => {
  const added = planGooseConfig(GOOSE_FILE, SERVER);
  assert.equal(added.status, 'add');
  assert.ok(added.text.includes(`    envs: {}\n    env_keys: []\n    timeout: 300\n    bundled: null\n  tripcanvas:\n    name: tripcanvas\n    type: stdio\n    enabled: true\n`), added.text);
  assert.ok(added.text.includes(`    cmd: ${JSON.stringify(SERVER.command)}\n    args: [${JSON.stringify(SERVER.args[0])}]\n    timeout: 300\nGOOSE_CLI_MIN_PRIORITY: 0.2\n`), added.text);
  assert.ok(added.text.startsWith(GOOSE_FILE.slice(0, GOOSE_FILE.indexOf('GOOSE_CLI_MIN_PRIORITY'))));
  assert.equal(planGooseConfig(added.text, SERVER).status, 'same');
  const removed = removeGooseConfig(added.text);
  assert.equal(removed.status, 'remove');
  assert.equal(removed.text, GOOSE_FILE);
  assert.equal(removeGooseConfig(GOOSE_FILE).status, 'absent');
});

test('goose yaml: a hand-written file: comments, flow-style entries, quotes and blank lines stay', () => {
  const added = planGooseConfig(HAND_FILE, { ...SERVER, env: { PATH: '/x:/y' } });
  assert.equal(added.status, 'add');
  for (const kept of ['# my goose settings', 'GOOSE_PROVIDER: "openai"   # not the default', '  # the built-in one', '  developer: {type: builtin, name: developer, enabled: true}\n\n  notes:', '    args: ["notes-mcp", "--port", "9"]   # keep', '      TOKEN: "x # y"', '# trailing comment\nGOOSE_MODE: smart_approve\n']) {
    assert.ok(added.text.includes(kept), kept);
  }
  assert.ok(added.text.includes('    envs: {"PATH": "/x:/y"}\n'));
  assert.equal(removeGooseConfig(added.text).text, HAND_FILE);
});

test('goose yaml: a moved clone updates the entry; the user\'s enabled, timeout, description and display_name stay', () => {
  const edited = planGooseConfig(GOOSE_FILE, SERVER)
    .text.replace('    enabled: true\n    description', '    enabled: false\n    description')
    .replace(/description: ".*"/, "description: 'mine'")
    .replace('    timeout: 300\nGOOSE_CLI', '    timeout: 45\n    display_name: Trips\nGOOSE_CLI');
  assert.equal(planGooseConfig(edited, SERVER).status, 'same');
  const moved = planGooseConfig(edited, { command: 'node', args: ['/moved/index.js'] });
  assert.equal(moved.status, 'update');
  assert.ok(moved.text.includes('    cmd: "node"\n'));
  assert.ok(moved.text.includes("    enabled: false\n    description: 'mine'\n"));
  assert.ok(moved.text.includes('    timeout: 45\n    display_name: Trips\nGOOSE_CLI_MIN_PRIORITY'));
  assert.ok(!moved.text.includes(SERVER.args[0]!));
  // The rest of the file is as it was.
  assert.equal(moved.text.slice(0, moved.text.indexOf('  tripcanvas:')), GOOSE_FILE.slice(0, GOOSE_FILE.indexOf('GOOSE_CLI')));
});

test('goose yaml: an old entry in another shape (block list, env alias, a missing enabled) is compared by meaning', () => {
  const same = `extensions:\n  tripcanvas:\n    enabled: true\n    type: stdio\n    name: tripcanvas\n    cmd: ${SERVER.command}\n    args:\n    - ${SERVER.args[0]}\n    env: {}\n    env_keys: []\n    timeout: 300\n    bundled: null\n`;
  assert.equal(planGooseConfig(same, SERVER).status, 'same');
  // Goose skips an entry with no `enabled`: it is updated.
  assert.equal(planGooseConfig(same.replace('    enabled: true\n', ''), SERVER).status, 'update');
  // A cwd of the user's is not ours to keep: replaced, and the diff shows it.
  assert.ok(!planGooseConfig(`${same}    cwd: /elsewhere\n`, SERVER).text.includes('cwd'));
  assert.equal(planGooseConfig(same.replace('cmd: ', 'cmd: x'), SERVER).status, 'update');
  // The PATH the entry needs is part of what it starts.
  assert.equal(planGooseConfig(same, { ...SERVER, env: { PATH: '/n' } }).status, 'update');
});

test('goose yaml: extensions as {}, null or empty, a missing key, an empty file, and no final newline', () => {
  const cases: [string, string][] = [
    ['extensions: {}\nfoo: 1\n', 'foo: 1\n'],
    ['extensions:\n', ''],
    ['extensions: # none\n# c\nx: 1', '# c\nx: 1'],
    ['foo: 1', ''],
    ['', ''],
    ['foo: 1\nextensions:\n  a:\n    enabled: true', ''],
  ];
  for (const [before, tail] of cases) {
    const added = planGooseConfig(before, SERVER);
    assert.equal(added.status, 'add', before);
    assert.ok(added.text.includes('tripcanvas:'), before);
    assert.ok(added.text.endsWith(tail), before);
    const removed = removeGooseConfig(added.text);
    assert.equal(removed.status, 'remove');
    assert.equal(planGooseConfig(removed.text, SERVER).text.trimEnd(), added.text.trimEnd());
  }
  // The only entry out: Goose's own `extensions: {}`.
  assert.equal(removeGooseConfig(planGooseConfig('extensions: {}\nfoo: 1\n', SERVER).text).text, 'extensions: {}\nfoo: 1\n');
});

test('goose yaml: CRLF files keep their line ends; a BOM stays', () => {
  const crlf = GOOSE_FILE.replace(/\n/g, '\r\n');
  const added = planGooseConfig(crlf, SERVER);
  assert.ok(!added.text.replace(/\r\n/g, '').includes('\n'));
  assert.equal(removeGooseConfig(added.text).text, crlf);
  const bom = `\uFEFF${GOOSE_FILE}`;
  assert.ok(planGooseConfig(bom, SERVER).text.startsWith('\uFEFFGOOSE_PROVIDER'));
  assert.equal(removeGooseConfig(planGooseConfig(bom, SERVER).text).text, bom);
});

test('goose yaml: entries at another indent, and other entries named like ours, are left alone', () => {
  const four = `extensions:\n    developer:\n        enabled: true\n        type: builtin\n        name: developer\n    "tripcanvas-old":\n        enabled: true\n`;
  const added = planGooseConfig(four, SERVER);
  assert.ok(added.text.includes('    tripcanvas:\n      name: tripcanvas\n'));
  assert.equal(removeGooseConfig(added.text).text, four);
  const quoted = planGooseConfig(`extensions:\n  "tripcanvas":\n    enabled: true\n    type: stdio\n    cmd: old\n    args: []\n`, SERVER);
  assert.equal(quoted.status, 'update');
  assert.equal(quoted.text.match(/tripcanvas:/g)?.length, 1);
});

test('goose yaml: what it does not edit it refuses, with the line, and writes nothing', () => {
  const cases: [string, RegExp][] = [
    ['extensions:\n\tfoo: 1\n', /tab/],
    ['---\na: 1\n---\nb: 2\n', /several YAML documents/],
    ['a: 1\n...\n', /end marker/],
    ['%YAML 1.2\n---\na: 1\n', /directive/],
    ['{a: 1}\n', /not a plain "key: value"/],
    ['- a\n- b\n', /not a plain "key: value"/],
    ['  a: 1\n', /starts the file indented/],
    ['extensions: {}\nextensions: {}\n', /twice/],
    ['extensions: [a]\n', /not as a block of entries/],
    ['extensions: *x\n', /not as a block/],
    ['extensions: {a: 1}\n', /not as a block of entries/],
    ['extensions:\n  tripcanvas: {type: stdio}\n', /inline/],
    ['extensions:\n  tripcanvas:\n    type: stdio\n    args: |\n      x\n', /block scalar/],
    ['extensions:\n  tripcanvas: &a\n    type: stdio\n', /inline|anchor/],
    ['extensions:\n  tripcanvas:\n    cmd: *a\n', /anchor, alias or tag/],
    ['extensions:\n  tripcanvas:\n    cmd: node\n    args: [a,\n      b]\n', /several lines|does not end/],
    ['extensions:\n  tripcanvas:\n    cmd: node\n  tripcanvas:\n    cmd: x\n', /twice/],
    ['extensions:\n  a:\n    x: 1\n b: 2\n', /indented less/],
    ['extensions:\n  a:\n    x: 1\n  - b\n', /not an "entry:" line/],
  ];
  for (const [text, why] of cases) {
    assert.throws(() => planGooseConfig(text, SERVER), (error: unknown) => error instanceof YamlError && why.test(error.message), text);
    assert.throws(() => removeGooseConfig(text), YamlError, text);
  }
  // A missing file is only that: not there.
  assert.throws(() => planGooseConfig(null, SERVER), /does not exist/);
  assert.deepEqual(removeGooseConfig(null), { status: 'absent', text: '' });
});

test('a large config file is read in linear time: line numbers are kept from the scan, not counted again per line', () => {
  // Round 49: `lineNo` did `text.slice(0, at).split('\n').length` on every line, and each entry
  // searched the whole line list with `indexOf`: a 200 kB config took seconds (quadratic) before a
  // single error. CPU time, not wall-clock, so a busy machine does not fail the bound.
  const manyFields = `extensions:\n  other:\n${'    k: v\n'.repeat(20_000)}`;
  const manyEntries = `extensions:\n${Array.from({ length: 12_000 }, (_, i) => `  ext${i}:\n    enabled: true\n`).join('')}`;
  for (const [name, text] of [['20 000 fields', manyFields], ['12 000 entries', manyEntries]] as const) {
    assert.ok(text.length > 120_000, name);
    const t0 = process.cpuUsage();
    const edit = planGooseConfig(text, SERVER);
    const removed = removeGooseConfig(text);
    const d = process.cpuUsage(t0);
    const ms = (d.user + d.system) / 1000;
    assert.ok(ms < 1500, `${name}: ${ms.toFixed(0)} ms of CPU for ${text.length} characters`);
    // Still correct: the entry is added (or updated) and removing it is a no-op for a file without it.
    assert.ok(edit.text.includes('tripcanvas') && edit.text.length > text.length - 100, name);
    assert.equal(removed.status, 'absent', name);
  }
});
