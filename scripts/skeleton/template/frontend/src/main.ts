// __TITLE__: the view. One HTML file the host shows in an iframe. The pattern, kept from TripCanvas:
//   - text only through textContent (never innerHTML): tool results are input from outside;
//   - a result is checked before it is drawn (readGreeting), and a bad one is reported, not drawn;
//   - the host's theme, colours and fonts are applied, and followed when they change;
//   - the view calls the server through the host (callServerTool) and tells the model what the
//     user did (updateModelContext);
//   - no network requests: everything is inlined at build time.
import './style.css';
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';

interface Greeting {
  greeting: string;
  name: string;
  letters: number;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

const root = document.getElementById('app')!;
const heading = el('h1', 'Waiting for a name…');
const detail = el('p', '', { class: 'detail' });
const status = el('p', '', { class: 'status', role: 'status' });
const form = el('form');
const input = el('input', '', { 'aria-label': 'Name', maxlength: '100', autocomplete: 'off' });
const button = el('button', 'Greet again', { type: 'submit' });
form.append(input, button);
root.append(heading, detail, form, status);

/** Accept only the shape the server promises. */
function readGreeting(value: unknown): Greeting | undefined {
  const v = value as Partial<Greeting> | null;
  if (!v || typeof v !== 'object') return undefined;
  if (typeof v.greeting !== 'string' || typeof v.name !== 'string' || typeof v.letters !== 'number') return undefined;
  if (v.greeting.length > 200 || v.name.length > 200) return undefined;
  return { greeting: v.greeting, name: v.name, letters: v.letters };
}

const textOf = (result: { content?: unknown }): string =>
  (Array.isArray(result.content) ? (result.content as { type?: string; text?: string }[]) : []).find((b) => b.type === 'text')?.text ??
  'Something went wrong.';

function show(result: { isError?: boolean; content?: unknown; structuredContent?: unknown }): Greeting | undefined {
  if (result.isError) {
    status.textContent = textOf(result);
    return undefined;
  }
  const g = readGreeting(result.structuredContent);
  if (!g) {
    status.textContent = 'The result could not be read.';
    return undefined;
  }
  heading.textContent = g.greeting;
  detail.textContent = `${g.name} has ${g.letters} letter${g.letters === 1 ? '' : 's'}.`;
  input.value = g.name;
  status.textContent = '';
  return g;
}

const app = new App({ name: '__TITLE__', version: '0.1.0' });
// The SDK catches an exception thrown in a handler (ontoolresult, ...) and passes it here; without
// this line it disappears without a trace. `npm run check:app` reads the console for it.
app.onerror = (e) => console.error(e);

function applyContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.ontoolinput = () => {
  status.textContent = 'Saying hello…';
};
app.ontoolresult = (result) => {
  show(result);
};
app.onhostcontextchanged = (ctx) => applyContext(ctx);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = input.value.trim();
  if (!name) return;
  button.disabled = true;
  status.textContent = 'Saying hello…';
  try {
    const result = await app.callServerTool({ name: 'say_hello', arguments: { name } });
    const g = show(result);
    // The model did not see this call: tell it what the user did, so the chat stays in step.
    if (g) await app.updateModelContext({ content: [{ type: 'text', text: `The user greeted ${g.name} in the view.` }] });
  } catch (err) {
    status.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    button.disabled = false;
  }
});

if (window.parent !== window) {
  app
    .connect()
    .then(() => applyContext(app.getHostContext()))
    .catch((err: unknown) => {
      status.textContent = err instanceof Error ? err.message : String(err);
    });
}
