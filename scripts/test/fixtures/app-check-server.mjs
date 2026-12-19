#!/usr/bin/env node
// A tiny MCP App over stdio for the command-line tests of `npm run check:app`
// (scripts/test/app-check-output.test.mjs). APP_CHECK_FIXTURE picks what it gets wrong:
//   clean   nothing: every protocol check passes
//   warn    the tool has no readOnlyHint / destructiveHint (a warning)
//   fail    the view is served with the wrong MIME type (a failure)
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';

const defect = process.env.APP_CHECK_FIXTURE ?? 'clean';
const URI = 'ui://fixture/view.html';

serveStdio(() => {
  const server = new McpServer({ name: 'fixture-app', version: '1.2.3' });
  registerAppTool(
    server,
    'show_word',
    {
      description: 'Shows a word in a card.',
      inputSchema: z.object({ word: z.string().max(20) }),
      ...(defect === 'warn' ? {} : { annotations: { readOnlyHint: true } }),
      _meta: { ui: { resourceUri: URI } },
    },
    async ({ word }) => ({ content: [{ type: 'text', text: `The word is ${word}.` }], structuredContent: { word } }),
  );
  registerAppResource(server, 'View', URI, {}, async () => ({
    contents: [{ uri: URI, mimeType: defect === 'fail' ? 'text/html' : RESOURCE_MIME_TYPE, text: '<!doctype html><p>view</p>' }],
  }));
  return server;
});
