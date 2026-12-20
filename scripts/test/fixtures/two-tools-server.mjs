#!/usr/bin/env node
// A small MCP App over stdio with two UI tools sharing one view, for `npm run check:app:selftest`
// (scripts/app-check-selftest.mjs): show_word and count_words. The view is whatever HTML file
// APP_CHECK_VIEW names (the self-test builds one that draws only show_word's result, and one that
// draws both): the developer loop of adding a second tool the view does not know yet.
import { readFileSync } from 'node:fs';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

const URI = 'ui://two-tools/view.html';
const html = readFileSync(process.env.APP_CHECK_VIEW, 'utf8');

serveStdio(() => {
  const server = new McpServer({ name: 'two-tools', version: '1.0.0' });
  registerAppTool(
    server,
    'show_word',
    {
      description: 'Shows a word in a card.',
      inputSchema: z.object({ word: z.string().max(20).describe('The word.') }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: URI } },
    },
    async ({ word }) => ({ content: [{ type: 'text', text: `The word is ${word}.` }], structuredContent: { word } }),
  );
  registerAppTool(
    server,
    'count_words',
    {
      description: 'Counts the words in a text, shown in the same card.',
      inputSchema: z.object({ text: z.string().max(200).describe('The text.') }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: URI } },
    },
    async ({ text }) => {
      const count = text.split(/\s+/).filter(Boolean).length;
      return { content: [{ type: 'text', text: `${count} word(s).` }], structuredContent: { text, count } };
    },
  );
  registerAppResource(server, 'View', URI, {}, async () => ({ contents: [{ uri: URI, mimeType: RESOURCE_MIME_TYPE, text: html }] }));
  return server;
});
