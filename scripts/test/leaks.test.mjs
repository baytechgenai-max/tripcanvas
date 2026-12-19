// The web demo's leak scan (scripts/web-demo/leaks.mjs) must catch every kind of leak it claims to,
// and stay quiet on clean files and on the view's own `file:///${name}` download URIs.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GENERIC_ACCOUNTS, PUBLIC_IDENTITIES, localIdentifiers, scanForLeaks } from '../web-demo/leaks.mjs';

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'tc-leaks-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const clean = {
  'index.html': '<!doctype html><title>Demo</title><p>Plan 8 days in Tokyo.</p>',
  'host.js': 'const uri=`file:///${r.filename}`;fetch("view.html");/* @license MIT */',
};

test('a clean folder has no findings', () => {
  const dir = folder(clean);
  try {
    assert.deepEqual(scanForLeaks(dir, { identifiers: [] }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every kind of leak is found, each in its own file', () => {
  // Built from pieces so this test file does not itself look like a leak to other scanners.
  const planted = {
    'a.js': `const p = "/${'Users'}/someone/project/data";`,
    'b.js': `x = "/home/someone/app/";`,
    'c.js': `x = "C:\\\\Users\\\\someone";`,
    'd.js': `x = "/private/var/folders/ab/T/";`,
    'e.js': `x = "file:///${'Users'}/someone";`,
    'f.txt': `-----BEGIN ${'RSA'} PRIVATE KEY-----`,
    'g.js': `k = "sk-${'ant-'}${'a'.repeat(30)}";`,
    'h.js': `k = "${'sk_'}live_${'b'.repeat(20)}";`,
    'i.js': `k = "${'ghp'}_${'c'.repeat(36)}";`,
    'j.js': `k = "${'AKIA'}${'D'.repeat(16)}";`,
    'k.js': `k = "${'AIza'}${'e'.repeat(35)}";`,
    'l.js': `k = "${'xoxb'}-1234567890-abc";`,
    'm.sh': `${'CLOUDFLARE'}_API_TOKEN=abc`,
    'n.html': `<a href="mailto:someone${'@'}example.org">mail</a>`,
    'o.js': 'console.log("built by Jane Q Example");',
    'host.js.map': '{}',
    '.env': 'X=1',
  };
  const dir = folder(planted);
  try {
    const found = scanForLeaks(dir, { identifiers: ['Jane Q Example'] });
    const files = new Set(found.map((f) => f.file));
    for (const name of Object.keys(planted)) assert.ok(files.has(name), `${name} should be reported, got ${JSON.stringify(found)}`);
    const id = found.find((f) => f.file === 'o.js');
    assert.equal(id.sample, '(hidden)', 'a local identifier is not printed back');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the machine identifiers include the home directory and skip short values', () => {
  // On a CI runner (user "runner", home /home/runner) the defaults can be empty: both are generic.
  assert.ok(localIdentifiers().every((s) => s.length >= 4));
  const ids = localIdentifiers({ home: '/home/alexandra', username: 'bo' });
  assert.ok(ids.includes('/home/alexandra'));
  assert.ok(!ids.includes('bo'));
});

test('generic account names (root, node, user...) and their home folders are not identifiers', () => {
  for (const [home, username] of [['/root', 'root'], ['/home/node', 'node'], ['/home/runner', 'runner'], ['C:\\Users\\user', 'user']]) {
    const ids = localIdentifiers({ home, username });
    assert.ok(!ids.includes(home), `${home} skipped`);
    assert.ok(!ids.includes(username), `${username} skipped`);
  }
  assert.ok(GENERIC_ACCOUNTS.has('root'));
  const own = localIdentifiers({ home: '/home/alexandra', username: 'alexandra' });
  assert.ok(own.includes('/home/alexandra') && own.includes('alexandra'));
});

test('the project\'s public GitHub account is never treated as a local identifier', () => {
  assert.ok(PUBLIC_IDENTITIES.has('baytechgenai-max'));
  assert.ok(!localIdentifiers().includes('baytechgenai-max'));
});
