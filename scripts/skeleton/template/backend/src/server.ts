// __TITLE__: the MCP server. One tool with a UI (say_hello) and the ui:// resource that holds the
// view. The pattern, kept from TripCanvas:
//   - the tool's logic is a pure function (greet), tested without any transport;
//   - every input string has a size limit in the schema, so hosts and models see it and oversized
//     input is refused at validation, naming the field and the limit;
//   - the result has two halves: `content` text for the model (and for hosts without MCP Apps)
//     and `structuredContent` for the view;
//   - the view is one self-contained HTML file served as a `ui://` resource.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

export const VERSION = '0.1.0';
export const VIEW_URI = 'ui://__APP__/view.html';
/** The longest name the tool accepts, published in its schema. */
export const NAME_LIMIT = 100;

export interface Greeting {
  greeting: string;
  name: string;
  letters: number;
}

/** The tool's logic: pure, so tests need no server. */
export function greet(name: string): Greeting {
  const clean = name.replace(/\s+/g, ' ').trim();
  return { greeting: `Hello, ${clean}!`, name: clean, letters: [...clean.replace(/\s/g, '')].length };
}

const FALLBACK_HTML = '<!doctype html><meta charset=utf-8><p>The view is not built yet. Run npm run build.</p>';
const here = dirname(fileURLToPath(import.meta.url));
let viewHtml: string | undefined;

/** The built view (frontend/dist/index.html), read once; works from backend/src and backend/dist. */
function loadViewHtml(): string {
  if (viewHtml) return viewHtml;
  try {
    viewHtml = readFileSync(resolve(here, '../../frontend/dist/index.html'), 'utf8');
  } catch {
    return FALLBACK_HTML;
  }
  return viewHtml;
}

export function createServer(): McpServer {
  const server = new McpServer({ name: '__APP__', version: VERSION });

  registerAppTool(
    server,
    'say_hello',
    {
      title: 'Say hello',
      description: 'Greet someone by name, shown as a card in the chat.',
      inputSchema: z.object({
        name: z.string().min(1).max(NAME_LIMIT, { error: `at most ${NAME_LIMIT} characters` }).describe('Who to greet.'),
      }),
      // Read-only and closed-world: hosts can call it without asking the user first.
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    ({ name }) => {
      const g = greet(name);
      return {
        content: [{ type: 'text' as const, text: `${g.greeting} (${g.letters} letters)` }],
        structuredContent: { ...g },
      };
    },
  );

  registerAppResource(server, '__TITLE__ view', VIEW_URI, { description: 'The card that shows the greeting.' }, async () => ({
    contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: loadViewHtml() }],
  }));

  return server;
}
