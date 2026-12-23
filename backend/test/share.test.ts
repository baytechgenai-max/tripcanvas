// The share link's token (backend/src/share.ts): a trip request as a versioned, checksummed
// base64url token. These tests pin the format (a golden token), the round trip through the
// planner, every rejection path (version, checksum, size, fields), and that a link someone typed
// or cut short never throws.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { planTrip } from '../src/engine/planner.js';
import {
  decodeShare,
  encodeShare,
  normalizeShareBase,
  planInputFromShare,
  SHARE_BASE,
  SHARE_MAX_TOKEN,
  SHARE_VERSION,
  shareRequestFromTrip,
  shareTokenFromText,
  shareUrl,
  type ShareRequest,
} from '../src/share.js';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'golden');

// ---------- the format, written out a second time so the tests do not trust the encoder ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function b64url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >>> 18) & 63]! + B64[(n >>> 12) & 63]!;
    if (b !== undefined) out += B64[(n >>> 6) & 63]!;
    if (c !== undefined) out += B64[n & 63]!;
  }
  return out;
}

function crc32(bytes: number[]): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Version byte + payload text + checksum, exactly as the format says. */
function forge(version: number, payload: string, options: { checksum?: number } = {}): string {
  const body = [version, ...new TextEncoder().encode(payload)];
  const crc = options.checksum ?? crc32(body);
  return b64url([...body, (crc >>> 24) & 255, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255]);
}

const FULL: ShareRequest = {
  cities: [
    { id: 'kyoto', name: 'Kyoto', days: 2 },
    { id: 'osaka', name: 'Osaka', days: 3 },
  ],
  startDate: '2027-04-12',
  travelers: 3,
  style: 'mid',
  pace: 'packed',
  budgetUSD: 3000,
  interests: ['food', 'history'],
  travelMode: 'train',
  optimizeRoute: false,
};

// ---------- round trip ----------

test('a request goes into a token and comes back the same, field for field', () => {
  const decoded = decodeShare(encodeShare(FULL));
  assert.ok(decoded.ok);
  assert.deepEqual(decoded.request, FULL);
});

test('the encoding is deterministic and carries no clock or randomness', () => {
  const a = encodeShare(FULL);
  const b = encodeShare(FULL);
  assert.equal(a, b);
  const decoded = decodeShare(a);
  assert.ok(decoded.ok);
  assert.equal(encodeShare(decoded.request), a, 'decode then encode gives the same bytes');
  // Defaults the planner would apply are left out: a 2-traveler, balanced, undated trip is short.
  const small = encodeShare({ cities: [{ id: 'lisbon', name: 'Lisbon' }] });
  assert.ok(small.length < 48, `the smallest link stays short, got ${small.length}`);
});

test('a golden token: the exact string for two cities and a date, and what it decodes to', () => {
  const token = 'AXsiYyI6W1sia3lvdG8iLCJLeW90byIsMl0sWyJvc2FrYSIsIk9zYWthIiwzXV0sInMiOiIyMDI3LTA0LTEyIiwiaSI6WyJmb29kIl0sInIiOjB9i86iug';
  assert.equal(
    encodeShare({ cities: [{ id: 'kyoto', name: 'Kyoto', days: 2 }, { id: 'osaka', name: 'Osaka', days: 3 }], startDate: '2027-04-12', interests: ['food'], optimizeRoute: false }),
    token,
  );
  assert.deepEqual(decodeShare(token), {
    ok: true,
    request: { cities: [{ id: 'kyoto', name: 'Kyoto', days: 2 }, { id: 'osaka', name: 'Osaka', days: 3 }], startDate: '2027-04-12', interests: ['food'], optimizeRoute: false },
  });
});

// ---------- through the planner ----------

test('a planned trip comes back from its link as the same trip (same days, order and cost)', () => {
  for (const input of [
    { destinations: 'Kyoto, Osaka', days: 5, startDate: '2027-04-12', travelers: 2, interests: ['food'] },
    { destinations: ['Madrid', 'Paris', 'Rome'], days: 10, travelMode: 'train' as const },
    { destinations: 'Lisbon', days: 4, travelers: 3, style: 'luxury' as const, budgetUSD: 2000, pace: 'packed' as const },
  ]) {
    const trip = planTrip(input);
    const decoded = decodeShare(encodeShare(shareRequestFromTrip(trip)));
    assert.ok(decoded.ok);
    // The id is a hash of the request, and a re-plan (the view's own) changes one default the
    // echo sets; everything a traveller sees is identical.
    const again = planTrip(planInputFromShare(decoded.request));
    assert.deepEqual({ ...again, id: 'x' }, { ...trip, id: 'x' });
  }
});

test('the token names the resolved ids, so a link never depends on name lookup', () => {
  const trip = planTrip({ destinations: 'Tokyo, Kyoto and Osaka', days: 8 });
  const request = shareRequestFromTrip(trip);
  assert.deepEqual(
    request.cities.map((c) => c.id),
    trip.cities.map((c) => c.id),
  );
  assert.deepEqual(
    request.cities.map((c) => c.days),
    trip.cities.map((c) => c.days),
  );
});

// ---------- rejections ----------

test('an unknown version is refused by number, and never read as a trip', () => {
  const token = forge(SHARE_VERSION + 1, '{"c":[["kyoto","Kyoto"]]}');
  const decoded = decodeShare(token);
  assert.ok(!decoded.ok);
  assert.equal(decoded.code, 'version');
  assert.match(decoded.error, /version 2; this TripCanvas reads version 1/);
});

test('a damaged token is refused at the checksum, not read as JSON', () => {
  const token = encodeShare(FULL);
  // Change one character in the payload: the bytes change, the stored checksum does not.
  const at = 8;
  const flipped = token.slice(0, at) + (token[at] === 'A' ? 'B' : 'A') + token.slice(at + 1);
  const decoded = decodeShare(flipped);
  assert.ok(!decoded.ok);
  assert.equal(decoded.code, 'checksum');
  assert.match(decoded.error, /checksum/);
  // A checksum that is wrong on purpose is refused the same way (not only a flipped body).
  const wrong = forge(SHARE_VERSION, '{"c":[["kyoto","Kyoto"]]}', { checksum: 0 });
  const zero = decodeShare(wrong);
  assert.ok(!zero.ok);
  assert.equal(zero.code, 'checksum');
});

test('empty, oversized, non-base64 and short tokens are each refused with a clear message', () => {
  const none = decodeShare(undefined);
  assert.ok(!none.ok);
  assert.equal(none.code, 'empty');

  const blank = decodeShare('   ');
  assert.ok(!blank.ok);
  assert.equal(blank.code, 'empty');

  const long = decodeShare('A'.repeat(SHARE_MAX_TOKEN + 1));
  assert.ok(!long.ok);
  assert.equal(long.code, 'too-long');
  assert.match(long.error, new RegExp(`at most ${SHARE_MAX_TOKEN}`));

  const url = decodeShare(shareUrl(encodeShare(FULL)));
  assert.ok(!url.ok);
  assert.equal(url.code, 'base64');
  assert.match(url.error, /whole link/);

  for (const bad of ['abc', 'AAAA', 'AAAAAA', 'A']) {
    const r = decodeShare(bad);
    assert.ok(!r.ok, `${bad} is not a trip`);
    assert.ok(r.code === 'short' || r.code === 'base64', `${bad}: ${r.code}`);
  }
});

test('a valid checksum over nonsense is refused as a payload or a field, not thrown', () => {
  const junk = decodeShare(forge(SHARE_VERSION, 'not json'));
  assert.ok(!junk.ok);
  assert.equal(junk.code, 'payload');

  const noCities = decodeShare(forge(SHARE_VERSION, '{}'));
  assert.ok(!noCities.ok);
  assert.equal(noCities.code, 'field');

  const cases: [string, RegExp][] = [
    ['{"c":[]}', /1 to 12 cities/],
    ['{"c":[["Kyoto","Kyoto"]]}', /letters, digits and dashes/],
    ['{"c":[["kyoto","Kyoto"]],"d":99}', /days must be from 1 to 60/],
    ['{"c":[["kyoto","Kyoto"]],"s":"2027-02-30"}', /start date/],
    ['{"c":[["kyoto","Kyoto"]],"n":13}', /travelers/],
    ['{"c":[["kyoto","Kyoto"]],"y":"cheap"}', /budget tier/],
    ['{"c":[["kyoto","Kyoto"]],"p":"fast"}', /pace/],
    ['{"c":[["kyoto","Kyoto"]],"b":-5}', /budget/],
    ['{"c":[["kyoto","Kyoto"]],"i":"food"}', /interests/],
    ['{"c":[["kyoto","Kyoto"]],"t":"plane"}', /travel mode/],
    ['{"c":[["kyoto","Kyoto"]],"m":13}', /month/],
    ['{"c":[["kyoto","Kyoto"]],"r":7}', /route flag/],
  ];
  for (const [payload, pattern] of cases) {
    const r = decodeShare(forge(SHARE_VERSION, payload));
    assert.ok(!r.ok, `${payload} should be refused`);
    assert.equal(r.code, 'field', payload);
    assert.match(r.error, pattern, payload);
  }
});

test('the decoder never throws, whatever it is handed', () => {
  const hostile: unknown[] = [
    undefined,
    null,
    42,
    {},
    ['token'],
    'é'.repeat(50),
    '\u0000',
    '#t=',
    'A'.repeat(SHARE_MAX_TOKEN + 100),
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AXsiYyI6',
    { toString: () => encodeShare(FULL) },
  ];
  for (const value of hostile) {
    assert.doesNotThrow(() => decodeShare(value));
    const r = decodeShare(value);
    if (!r.ok) assert.ok(r.error.length > 0);
  }
});

// ---------- encoding refuses what cannot be planned ----------

test('encoding refuses a request that could not be planned, with a plain message', () => {
  const bad: Array<[ShareRequest, RegExp]> = [
    [{ cities: [] }, /at least one city/],
    [{ cities: [{ id: 'Kyoto', name: 'Kyoto' }] }, /city id/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto' }, { id: 'kyoto', name: 'Kyoto' }] }, /twice/],
    [{ cities: [{ id: 'kyoto', name: '' }] }, /name/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto', days: 0 }] }, /days/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto' }], startDate: '2027-02-30' }, /real date/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto' }], travelers: 13 }, /travelers/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto' }], style: 'cheap' as never }, /style/],
    [{ cities: [{ id: 'kyoto', name: 'Kyoto' }], interests: 'food' as never }, /interests/],
  ];
  for (const [request, pattern] of bad) {
    assert.throws(() => encodeShare(request), pattern);
  }
});

test('a request too large for a link is refused instead of making a giant URL', () => {
  const big: ShareRequest = {
    cities: Array.from({ length: 12 }, (_, i) => ({ id: `city-${i}`, name: 'A very long city name that no dataset holds', days: 5 })),
    interests: Array.from({ length: 40 }, () => 'a very long interest tag typed by a caller who is not the planner'),
  };
  assert.throws(() => encodeShare(big), /share link holds 2048/);
});

// ---------- links ----------

test('the share link is view.html#t=<token> under the demo, or under a given base', () => {
  const token = encodeShare(FULL);
  assert.equal(shareUrl(token), `${SHARE_BASE}view.html#t=${token}`);
  assert.equal(shareUrl(token, 'http://localhost:4173'), `http://localhost:4173/view.html#t=${token}`);
  assert.equal(shareUrl(token, 'https://example.com/demo/'), `https://example.com/demo/view.html#t=${token}`);
  assert.equal(normalizeShareBase('https://example.com/demo'), 'https://example.com/demo/');
  assert.throws(() => normalizeShareBase('not a url'), /full address/);
  assert.throws(() => normalizeShareBase('ftp://example.com'), /http/);
  assert.throws(() => normalizeShareBase('https://example.com/?x=1'), /query/);
  assert.throws(() => normalizeShareBase('https://example.com/#x'), /fragment/);
});

test('a token is found in a whole link, in a #t= fragment or on its own', () => {
  const token = encodeShare(FULL);
  assert.equal(shareTokenFromText(shareUrl(token)), token);
  assert.equal(shareTokenFromText(`  ${shareUrl(token)}  `), token);
  assert.equal(shareTokenFromText(`#t=${token}`), token);
  assert.equal(shareTokenFromText(`#t=${token}&x=1`), token);
  assert.equal(shareTokenFromText(token), token);
  assert.equal(shareTokenFromText('https://tripcanvas-30u.pages.dev/view.html'), undefined);
  assert.equal(shareTokenFromText('https://example.com/#other=1'), undefined);
});

// ---------- the CLI's own link ----------

test('the CLI golden link for two days in Kyoto, byte for byte', () => {
  const trip = planTrip({ destinations: 'Kyoto', days: 2, startDate: '2027-04-12' });
  const line = `${shareUrl(encodeShare(shareRequestFromTrip(trip)))}\n`;
  const file = join(GOLDEN, 'cli-plan-kyoto.share');
  if (process.env.UPDATE_GOLDEN) writeFileSync(file, line.replace(/\r\n/g, '\n'));
  // The golden is stored with LF; a Windows checkout may hand it back with CRLF.
  assert.equal(line.replace(/\r\n/g, '\n'), readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
});
