// A call the chat app refuses (by policy, or because it does not pass the view's calls on) says
// so and what to do instead; the server's own failures keep their text (frontend/src/ui/refused.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { exploreAsk, isRefusedCall, moveAsk, refusedText, replanAsk } = await import('../src/ui/refused.ts');
const { planTrip } = await import('../../backend/src/engine/planner.ts');

/** A JSON-RPC error as the ext-apps App throws it (ProtocolError: the host's message and code). */
const rpc = (code, message) => Object.assign(new Error(message), { code });

// dsh-mcp-apps 0.3.1's refusals, as seen in DeepSeek Harness on 2026-12-21 (scripts/dsh-check.mjs).
// Its bridge throws them in the host's oncalltool, so they reach the view as -32603.
const DSH = [
  'Tool "plan_trip" is not permitted for this session',
  'Cannot request approval while agent "session-90ac0ad2" is idle',
  'Tool call "plan_trip" was rejected by approval policy (denied)',
  'Approval request for tool "plan_trip" was cancelled',
  'Approval service is unavailable for tool "plan_trip"',
];

test('dsh-mcp-apps refusals read as refusals, with or without their JSON-RPC code', () => {
  for (const message of DSH) {
    assert.equal(isRefusedCall(rpc(-32603, message)), true, message);
    assert.equal(isRefusedCall(new Error(message)), true, message);
    assert.equal(isRefusedCall(message), true, message);
  }
});

test('a host that does not route the call, or says it is not allowed, is a refusal', () => {
  for (const err of [
    rpc(-32601, 'Method not found'),
    rpc(-32601, 'tools/call is not available'),
    new Error('MCP error -32601: Method not found'),
    rpc(-32603, 'No oncalltool handler set'),
    rpc(-32000, 'Permission denied: app tool calls'),
    rpc(-32603, 'The tool call was denied by the user'),
    rpc(-32603, 'User declined the tool call'),
    new Error('App tool calls are disabled for this conversation'),
    new Error('Host does not support tools/call'),
  ]) {
    assert.equal(isRefusedCall(err), true, err.message);
  }
});

test('real server and transport failures are not refusals', () => {
  for (const err of [
    rpc(-32603, 'Internal error'),
    rpc(-32602, 'Invalid arguments for tool plan_trip: days must be at most 60'),
    rpc(-32602, 'Tool plan_trip not found'),
    // Even with refusal words: the server read the call and rejected its arguments.
    rpc(-32602, 'Value not permitted for field "style"'),
    rpc(-32001, 'Request timed out'),
    rpc(-32000, 'Method not allowed: this server is stateless, use POST.'),
    new Error('Connection closed'),
    new Error('fetch failed'),
    new Error('call failed: 500 upstream error'),
    new Error('Not connected'),
    new TypeError('Cannot read properties of undefined'),
    'Something went wrong.',
    undefined,
    null,
  ]) {
    assert.equal(isRefusedCall(err), false, String(err?.message ?? err));
  }
});

test('the message says the chat app refused, nothing changed, what to ask, and how to allow it', () => {
  const text = refusedText(rpc(-32603, DSH[0]), 're-plan with the Budget tier');
  assert.equal(
    text,
    'The chat app did not let this view call TripCanvas, so nothing changed (Tool "plan_trip" is not permitted for this session). Ask in the chat instead, for example "re-plan with the Budget tier", or allow this app\'s tool calls in the chat app\'s settings (DeepSeek Harness: allowAppToolCalls: allow).',
  );
  // The host's words are cut, and left out when there are none.
  const long = refusedText(new Error(`denied by user ${'x'.repeat(400)}`), 'x');
  assert.ok(/\(denied by user x+…\)/.test(long));
  assert.ok(long.length < 400);
  assert.ok(refusedText(new Error(''), 'x').startsWith('The chat app did not let this view call TripCanvas, so nothing changed. Ask'));
});

test('what to ask for instead, for every control that calls the server', () => {
  const t = planTrip({ destinations: ['Tokyo', 'Kyoto'], days: 6, startDate: '2027-04-12', interests: ['food'] });
  assert.equal(replanAsk({ style: 'budget' }, t), 're-plan with the Budget tier');
  assert.equal(replanAsk({ pace: 'relaxed' }, t), 're-plan at a Relaxed pace');
  assert.equal(replanAsk({ travelMode: 'train' }, t), 're-plan by train between cities');
  assert.equal(replanAsk({ travelMode: 'auto' }, t), 're-plan with the quickest way between cities');
  const stop = t.days[1].stops[0];
  assert.equal(replanAsk({ excludePois: [...t.request.excludePois, stop.poiId] }, t), `re-plan without ${stop.name}`);
  assert.equal(replanAsk({ excludePois: [] }, { ...t, request: { ...t.request, excludePois: [stop.poiId] } }), 'put back the stops I removed');
  const more = t.request.destinations.map((x, i) => (i === 1 ? { ...x, days: (x.days ?? t.cities[1].days) + 1 } : x));
  assert.equal(replanAsk({ destinations: more }, t), `add a day in ${t.cities[1].name}`);
  const fewer = t.request.destinations.map((x, i) => (i === 0 ? { ...x, days: (x.days ?? t.cities[0].days) - 1 } : x));
  assert.equal(replanAsk({ destinations: fewer }, t), `make the stay in ${t.cities[0].name} one day shorter`);
  // A must-see pin sends mustSee; the ask names the sight. Removing a pinned stop sends both,
  // and the ask is still "without <sight>" (the stop is what goes).
  assert.equal(replanAsk({ mustSee: [stop.poiId] }, t), `pin ${stop.name} as a must-see`);
  assert.equal(replanAsk({ excludePois: [stop.poiId], mustSee: [stop.poiId] }, t), `re-plan without ${stop.name}`);
  const pinned = { ...t, request: { ...t.request, mustSee: [stop.poiId] } };
  assert.equal(replanAsk({ mustSee: [] }, pinned), `unpin ${stop.name} as a must-see`);
  assert.equal(replanAsk({ excludePois: [stop.poiId], mustSee: [] }, pinned), `re-plan without ${stop.name}`);
  assert.equal(replanAsk({}, t), 're-plan the trip');
  assert.equal(moveAsk({ kind: 'stop', day: 2, from: 1, to: 0 }, t), `move ${t.days[1].stops[1].name} to stop 1 on day 2`);
  assert.equal(moveAsk({ kind: 'day', day: 2, to: 3 }, t), 'move day 2 to day 3');
  assert.equal(exploreAsk('plan_trip', { destinations: ['kyoto'], days: 4 }, 'Kyoto'), 'plan 4 days in Kyoto');
  assert.match(exploreAsk('explore_destinations', { month: 10, region: 'europe' }), /^show where to go in Europe in \S+$/);
  assert.equal(exploreAsk('explore_destinations', { interests: ['food'] }), 'show where to go');
});
