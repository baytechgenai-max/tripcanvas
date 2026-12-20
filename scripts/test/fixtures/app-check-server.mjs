#!/usr/bin/env node
// A tiny MCP App over stdio for the command-line tests of `npm run check:app`
// (scripts/test/app-check-output.test.mjs). APP_CHECK_FIXTURE picks what it gets wrong:
//   clean   nothing: every protocol check passes
//   warn    the tool has no readOnlyHint / destructiveHint (a warning)
//   fail    the view is served with the wrong MIME type (a failure)
//   destructive  the UI tool is delete_all_trips with destructiveHint: true and only optional
//                input; each call appends a line to the file APP_CHECK_MARKER (if set)
//   inject  the tool refuses with an error text full of GitHub workflow commands
//   mixed   four tools: show_word (read-only, UI), delete_all_trips (destructive, UI), save_note
//           (app-only UI: visibility ["app"]) and server_time (no view); only show_word is
//           called by default
import { appendFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';

const defect = process.env.APP_CHECK_FIXTURE ?? 'clean';
const URI = 'ui://fixture/view.html';

serveStdio(() => {
  const server = new McpServer({ name: 'fixture-app', version: '1.2.3' });
  if (defect === 'destructive' || defect === 'mixed') {
    registerAppTool(
      server,
      'delete_all_trips',
      {
        description: 'Deletes every saved trip.',
        inputSchema: z.object({ reason: z.string().max(40).optional() }),
        annotations: { destructiveHint: true },
        _meta: { ui: { resourceUri: URI } },
      },
      async () => {
        if (process.env.APP_CHECK_MARKER) appendFileSync(process.env.APP_CHECK_MARKER, 'called\n');
        return { content: [{ type: 'text', text: 'Deleted 0 trips.' }], structuredContent: { deleted: 0 } };
      },
    );
  }
  if (defect === 'mixed') {
    registerAppTool(
      server,
      'save_note',
      {
        description: 'Saves a note from the view.',
        inputSchema: z.object({ note: z.string().max(200) }),
        annotations: { readOnlyHint: false },
        _meta: { ui: { resourceUri: URI, visibility: ['app'] } },
      },
      async () => ({ content: [{ type: 'text', text: 'Saved.' }] }),
    );
    server.registerTool(
      'server_time',
      { description: 'The server clock.', inputSchema: z.object({}), annotations: { readOnlyHint: true } },
      async () => ({ content: [{ type: 'text', text: new Date().toISOString() }] }),
    );
  }
  if (defect !== 'destructive') {
    registerAppTool(
      server,
      'show_word',
      {
        description: 'Shows a word in a card.',
        inputSchema: z.object({ word: z.string().max(20) }),
        ...(defect === 'warn' ? {} : { annotations: { readOnlyHint: true } }),
        _meta: { ui: { resourceUri: URI } },
      },
      async ({ word }) =>
        defect === 'inject'
          ? { isError: true, content: [{ type: 'text', text: 'no\n::error title=INJECTED::y\r::add-mask::secret\n  ::stop-commands::x\n##[error]old' }] }
          : { content: [{ type: 'text', text: `The word is ${word}.` }], structuredContent: { word } },
    );
  }
  registerAppResource(server, 'View', URI, {}, async () => ({
    contents: [{ uri: URI, mimeType: defect === 'fail' ? 'text/html' : RESOURCE_MIME_TYPE, text: '<!doctype html><p>view</p>' }],
  }));
  return server;
});
