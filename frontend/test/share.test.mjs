// The view's side of a share link (frontend/src/ui/share.ts): the page reads `#t=<token>` and asks
// plan_trip for that trip. The codec is the server's (backend/src/share.ts), so these tests pin the
// view's reading of the fragment — a golden token, a link that does not decode (silently, no
// throw), and the tool arguments a link becomes.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { sharePlanArgs, shareRedirectUrl, shareTokenInHash, shareTripFromHash } = await import('../src/ui/share.ts');
const { decodeShare, encodeShare } = await import('../../backend/src/share.ts');

const GOLDEN = 'AXsiYyI6W1sia3lvdG8iLCJLeW90byIsMl0sWyJvc2FrYSIsIk9zYWthIiwzXV0sInMiOiIyMDI3LTA0LTEyIiwiaSI6WyJmb29kIl0sInIiOjB9i86iug';
const TRIP = {
  cities: [
    { id: 'kyoto', name: 'Kyoto', days: 2 },
    { id: 'osaka', name: 'Osaka', days: 3 },
  ],
  startDate: '2027-04-12',
  interests: ['food'],
  optimizeRoute: false,
};

test('the fragment carries the token, alone or beside other parameters', () => {
  assert.equal(shareTokenInHash(`#t=${GOLDEN}`), GOLDEN);
  assert.equal(shareTokenInHash(`t=${GOLDEN}`), GOLDEN);
  assert.equal(shareTokenInHash(`#theme=dark&t=${GOLDEN}`), GOLDEN);
  assert.equal(shareTokenInHash('#theme=dark'), undefined);
  assert.equal(shareTokenInHash(''), undefined);
  assert.equal(shareTokenInHash('#'), undefined);
});

test('a golden token plans exactly the shared trip', () => {
  assert.deepEqual(shareTripFromHash(`#t=${GOLDEN}`), TRIP);
  assert.equal(shareTripFromHash('#'), undefined);
  assert.equal(shareTripFromHash(''), undefined);
});

test('a bad link is ignored, with no throw: the page stays on the starter trip', () => {
  for (const hash of [
    '#t=abc',
    '#t=AAAA',
    `#t=${GOLDEN.slice(0, -10)}`,
    `#t=${GOLDEN.slice(0, 6)}${GOLDEN[6] === 'A' ? 'B' : 'A'}${GOLDEN.slice(7)}`,
    `#t=${'A'.repeat(3000)}`,
    '#t=%E0%A4%A',
    '#t=not+a+token',
    '#t=',
  ]) {
    assert.doesNotThrow(() => shareTripFromHash(hash));
    assert.equal(shareTripFromHash(hash), undefined, hash.slice(0, 24));
  }
});

test('a link becomes the plan_trip arguments the server takes: resolved ids and days', () => {
  const args = sharePlanArgs(TRIP);
  assert.deepEqual(args.destinations, [
    { query: 'kyoto', days: 2 },
    { query: 'osaka', days: 3 },
  ]);
  assert.equal(args.startDate, '2027-04-12');
  assert.deepEqual(args.interests, ['food']);
  assert.equal(args.optimizeRoute, false);
  assert.equal(args.travelers, undefined, 'a default is left to the planner');
  // A JSON round trip keeps the arguments a plain object the bridge can send.
  assert.deepEqual(JSON.parse(JSON.stringify(args)), args);
});

test('the view and the server read the same bytes', () => {
  const trip = { cities: [{ id: 'lisbon', name: 'Lisbon', days: 4 }], travelers: 3, style: 'luxury', travelMode: 'train' };
  const token = encodeShare(trip);
  assert.deepEqual(shareTripFromHash(`#t=${token}`), decodeShare(token).request);
});

test('a share link opened as the view file on its own hands the token to the demo page', () => {
  assert.equal(shareRedirectUrl(`#t=${GOLDEN}`), `index.html#t=${GOLDEN}`);
  assert.equal(shareRedirectUrl('#theme=dark'), undefined);
  assert.equal(shareRedirectUrl(''), undefined);
});
