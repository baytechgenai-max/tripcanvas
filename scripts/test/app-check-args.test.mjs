// Arguments generated from an input schema (scripts/app-check/args.mjs): realistic enough that a
// tool which validates its input accepts them without `--call`. Offline rules first, then a real
// SDK server whose zod schema checks formats, lengths, patterns, ranges and nesting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { McpServer, InMemoryTransport } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { protocolChecks } from '../app-check/checks.mjs';
import { descriptionExamples, sampleArgs, stringFromPattern } from '../app-check/args.mjs';
import { report } from '../app-check.mjs';

const NOW = new Date('2026-12-19T12:00:00Z');

test('formats get values of that format; dates are 30 days ahead of the clock', () => {
  const schema = {
    type: 'object',
    required: ['day', 'at', 'clock', 'mail', 'site', 'id', 'host', 'ip', 'ip6', 'span'],
    properties: {
      day: { type: 'string', format: 'date' },
      at: { type: 'string', format: 'date-time' },
      clock: { type: 'string', format: 'time' },
      mail: { type: 'string', format: 'email' },
      site: { type: 'string', format: 'uri' },
      id: { type: 'string', format: 'uuid' },
      host: { type: 'string', format: 'hostname' },
      ip: { type: 'string', format: 'ipv4' },
      ip6: { type: 'string', format: 'ipv6' },
      span: { type: 'string', format: 'duration' },
    },
  };
  assert.deepEqual(sampleArgs(schema, { now: NOW }), {
    day: '2027-01-18',
    at: '2027-01-18T09:00:00Z',
    clock: '09:00:00',
    mail: 'test@example.com',
    site: 'https://example.com/',
    id: '123e4567-e89b-42d3-a456-426614174000',
    host: 'example.com',
    ip: '192.0.2.1',
    ip6: '2001:db8::1',
    span: 'P1D',
  });
});

test('strings respect length and pattern; numbers respect range, exclusive bounds and step', () => {
  const schema = {
    type: 'object',
    required: ['code', 'slug', 'short', 'long', 'count', 'price', 'pct', 'neg', 'step', 'tiny', 'old'],
    properties: {
      code: { type: 'string', pattern: '^[A-Z]{3}$' },
      slug: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', minLength: 8 },
      short: { type: 'string', maxLength: 3 },
      long: { type: 'string', minLength: 12, maxLength: 14 },
      count: { type: 'integer', minimum: 5, maximum: 100, multipleOf: 5 },
      price: { type: 'number', exclusiveMinimum: 0 },
      pct: { type: 'number', minimum: 10, maximum: 90, multipleOf: 7 },
      neg: { type: 'integer', minimum: -10, maximum: -2 },
      step: { type: 'number', multipleOf: 0.25, minimum: 1.1 },
      tiny: { type: 'number', minimum: 0.1, maximum: 0.4 },
      old: { type: 'integer', minimum: 3, exclusiveMinimum: true }, // draft-04 style
    },
  };
  const a = sampleArgs(schema, { now: NOW });
  assert.match(a.code, /^[A-Z]{3}$/);
  assert.match(a.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(a.slug.length >= 8, a.slug);
  assert.ok(a.short.length <= 3, a.short);
  assert.ok(a.long.length >= 12 && a.long.length <= 14, a.long);
  assert.equal(a.count, 5);
  assert.equal(a.price, 1);
  assert.equal(a.pct, 14);
  assert.equal(a.neg, -2);
  assert.equal(a.step, 1.25);
  assert.ok(a.tiny >= 0.1 && a.tiny <= 0.4, String(a.tiny));
  assert.equal(a.old, 4);
});

test('nested objects and lists are filled; uniqueItems lists hold distinct values', () => {
  const schema = {
    type: 'object',
    required: ['trip', 'tags', 'pair', 'stops'],
    properties: {
      trip: {
        type: 'object',
        required: ['from', 'legs'],
        properties: {
          from: { type: 'string', maxLength: 40 },
          legs: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'object', required: ['city', 'nights'], properties: { city: { type: 'string' }, nights: { type: 'integer', minimum: 1 } } } },
          note: { type: 'string' },
        },
      },
      tags: { type: 'array', items: { type: 'string', enum: ['food', 'art', 'sea'] }, minItems: 3, uniqueItems: true },
      pair: { type: 'array', prefixItems: [{ type: 'string', format: 'date' }, { type: 'integer', minimum: 2 }], minItems: 2 },
      stops: { type: 'array', items: { type: 'string' } },
    },
  };
  assert.deepEqual(sampleArgs(schema, { now: NOW }), {
    trip: { from: 'example', legs: [{ city: 'Lisbon', nights: 1 }, { city: 'Lisbon', nights: 1 }] },
    tags: ['food', 'art', 'sea'],
    pair: ['2027-01-18', 2],
    stops: ['example'],
  });
});

test("the schema author's own values come first: const, default, examples, example, enum, description", () => {
  const schema = {
    type: 'object',
    required: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    properties: {
      a: { type: 'string', const: 'fixed' },
      b: { type: 'integer', default: 7, minimum: 1 },
      c: { type: 'string', examples: ['Kyoto', 'Osaka'] },
      d: { type: 'string', example: 'from OpenAPI' },
      e: { type: ['string', 'null'], enum: [null, 'mid', 'high'] },
      f: { type: 'string', maxLength: 200, description: 'City name or id, for example Lisbon.' },
      g: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 50 }, description: 'Interests, such as food, history or art.' },
      h: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 30 }], description: 'Destinations, e.g. "Tokyo, Kyoto".' },
    },
  };
  assert.deepEqual(sampleArgs(schema, { now: NOW }), {
    a: 'fixed', b: 7, c: 'Kyoto', d: 'from OpenAPI', e: 'mid', f: 'Lisbon', g: ['food'], h: 'Tokyo, Kyoto',
  });
});

test('$ref into $defs and definitions, and allOf, are followed', () => {
  const schema = {
    type: 'object',
    required: ['who', 'where', 'both'],
    properties: {
      who: { $ref: '#/$defs/person' },
      where: { $ref: '#/definitions/place' },
      both: { allOf: [{ type: 'object', required: ['x'], properties: { x: { type: 'integer', minimum: 3 } } }, { required: ['y'], properties: { y: { type: 'string', format: 'email' } } }] },
    },
    $defs: { person: { type: 'object', required: ['email'], properties: { email: { type: 'string' }, age: { type: 'integer' } } } },
    definitions: { place: { type: 'string', minLength: 2, maxLength: 2, pattern: '^[A-Z]+$' } },
  };
  assert.deepEqual(sampleArgs(schema, { now: NOW }), { who: { email: 'test@example.com' }, where: 'AA', both: { x: 3, y: 'test@example.com' } });
  // A self-referencing schema stops instead of looping.
  const tree = { type: 'object', required: ['node'], properties: { node: { $ref: '#/$defs/n' } }, $defs: { n: { type: 'object', required: ['child'], properties: { child: { $ref: '#/$defs/n' } } } } };
  assert.ok(sampleArgs(tree, { now: NOW }).node);
});

test('required fields only by default; mode "full" fills every optional field too', () => {
  const schema = { type: 'object', required: ['q'], properties: { q: { type: 'string' }, id: { type: 'string', format: 'uuid' }, limit: { type: 'integer', minimum: 1, maximum: 50 } } };
  assert.deepEqual(sampleArgs(schema, { now: NOW }), { q: 'example' });
  assert.deepEqual(sampleArgs(schema, { mode: 'full', now: NOW }), { q: 'example', id: '123e4567-e89b-42d3-a456-426614174000', limit: 1 });
});

test('descriptionExamples reads "for example", "e.g.", "such as" and "Example:"', () => {
  assert.deepEqual(descriptionExamples('Cities: names such as Tokyo, or text like "Tokyo, Kyoto and Osaka".'), ['Tokyo', 'Tokyo, Kyoto and Osaka']);
  assert.deepEqual(descriptionExamples('City name or id, for example Lisbon.'), ['Lisbon']);
  assert.deepEqual(descriptionExamples('First day. Example: 2026-01-31'), ['2026-01-31']);
  assert.deepEqual(descriptionExamples('A tag (e.g. beach) or a list'), ['beach']);
  assert.deepEqual(descriptionExamples('Nothing to see here.'), []);
  assert.deepEqual(descriptionExamples(undefined), []);
});

test('stringFromPattern follows the patterns schemas use', () => {
  const patterns = [
    '^[A-Z]{2,3}$', '^\\d{4}-\\d{2}-\\d{2}$', '^[a-z0-9_-]{3,16}$', '^#[0-9a-fA-F]{6}$', '^(draft|ready|done)$',
    '^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$', '^(?:\\+\\d{1,3})?\\d{6,12}$', '^v\\d+\\.\\d+\\.\\d+(-[a-z]+)?$', '^[\\w.]+$', '^\\p{L}+$',
    '^(?:[01]\\d|2[0-3]):[0-5]\\d$', '^[A-Z][a-z]+(?: [A-Z][a-z]+)*$', '^.{5,}$', '^\\S+$', '^[^,]+(,[^,]+)*$',
  ];
  for (const p of patterns) {
    const s = stringFromPattern(p);
    assert.ok(s !== undefined && new RegExp(p, 'u').test(s), `${p} -> ${JSON.stringify(s)}`);
  }
  assert.equal(stringFromPattern('^(a)\\1$'), undefined, 'back-references are not followed');
  assert.equal(stringFromPattern('[unclosed'), undefined);
});

/** An App whose tools validate their input with zod, the way the SDK does before a handler runs. */
async function strictApp() {
  const server = new McpServer({ name: 'strict-app', version: '1.0.0' });
  const URI = 'ui://strict-app/view.html';
  const ui = { _meta: { ui: { resourceUri: URI } } };
  registerAppTool(
    server,
    'book',
    {
      description: 'Books a table.',
      annotations: { readOnlyHint: true },
      inputSchema: z.object({
        email: z.email(),
        site: z.url(),
        day: z.iso.date(),
        at: z.iso.datetime(),
        time: z.iso.time(),
        id: z.uuid(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        guests: z.number().int().min(2).max(12),
        tip: z.number().multipleOf(5).min(10).max(30),
        name: z.string().min(3).max(40),
        mode: z.enum(['indoor', 'terrace']),
        party: z.object({ lead: z.string().max(30), ages: z.array(z.number().int().min(0).max(120)).min(2).max(12) }),
        notes: z.array(z.string().min(4).max(80)).min(1).max(3),
      }),
      ...ui,
    },
    async (a) => ({ content: [{ type: 'text', text: `Booked for ${a.guests}.` }], structuredContent: a }),
  );
  // Neither field is required, but one of them is needed: the check tries every field next.
  registerAppTool(
    server,
    'find',
    {
      description: 'Finds a booking by id or name.',
      annotations: { readOnlyHint: true },
      inputSchema: z.object({ id: z.string().max(40).optional(), name: z.string().max(40).optional() }),
      ...ui,
    },
    async ({ id, name }) =>
      id || name ? { content: [{ type: 'text', text: 'Found.' }], structuredContent: { id, name } } : { isError: true, content: [{ type: 'text', text: 'Pass an id or a name.' }] },
  );
  // A destructive tool is not called a second time.
  let removed = 0;
  registerAppTool(
    server,
    'remove',
    {
      description: 'Removes a booking.',
      annotations: { destructiveHint: true },
      inputSchema: z.object({ id: z.string().max(40).optional() }),
      ...ui,
    },
    async ({ id }) => {
      removed++;
      return id ? { content: [{ type: 'text', text: 'Removed.' }], structuredContent: { id } } : { isError: true, content: [{ type: 'text', text: 'Pass an id.' }] };
    },
  );
  // The author's example in the schema, which models read too, is what the check sends.
  registerAppTool(
    server,
    'city',
    {
      description: 'Shows a city.',
      annotations: { readOnlyHint: true },
      inputSchema: z.object({ name: z.string().max(60).meta({ examples: ['Porto'] }) }),
      ...ui,
    },
    async ({ name }) => (name === 'Porto' ? { content: [{ type: 'text', text: 'Porto.' }], structuredContent: { name } } : { isError: true, content: [{ type: 'text', text: `Unknown city ${name}.` }] }),
  );
  registerAppResource(server, 'View', URI, {}, async () => ({
    contents: [{ uri: URI, mimeType: RESOURCE_MIME_TYPE, text: '<!doctype html><p>view</p>' }],
  }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, removed: () => removed };
}

test('a tool that validates formats, lengths, patterns, ranges and nesting accepts the generated arguments', async () => {
  const { client, removed } = await strictApp();
  try {
    const { findings, results } = await protocolChecks(client, { now: NOW });
    const calls = Object.fromEntries(findings.filter((f) => f.id === 'tool-call').map((f) => [f.title.split(' ')[0], f.level]));
    assert.deepEqual(calls, { book: 'pass', find: 'pass', remove: 'skip', city: 'pass' }, report(findings));
    assert.deepEqual(results.get('find').args, { id: 'example', name: 'Example' }, 'retried with every optional field');
    assert.match(findings.find((f) => f.id === 'tool-call' && f.title.startsWith('find')).detail, /every optional field/);
    assert.deepEqual(results.get('city').args, { name: 'Porto' });
    assert.equal(removed(), 0, 'the destructive tool is not called by default');
    // With --allow-destructive it is called with generated arguments, once: not retried.
    const allowed = await protocolChecks(client, { now: NOW, allowDestructive: true });
    assert.equal(allowed.findings.find((f) => f.id === 'tool-call' && f.title.startsWith('remove')).level, 'warn');
    assert.equal(removed(), 1, 'called once, not retried');
  } finally {
    await client.close();
  }
});
