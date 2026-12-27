// Minimal MCP Apps host for end-to-end tests: embeds the built view in an iframe and bridges
// it to the real server through the test runner's /call endpoint (see scripts/e2e-host.mjs).
// `npm run check:app` drives any App's view with it (scripts/app-check/render.mjs).
// The browser demos reuse it: `npm run demo` (same /call endpoint) and the static web demo
// (scripts/build-web-demo.mjs), which runs the MCP server inside the page through HOST_CALL.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
import { readShareRequest } from '../../backend/src/share.js';

type Json = Record<string, unknown>;

async function fetchCall(params: Json): Promise<any> {
  const res = await fetch('/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error(`call failed: ${res.status} ${await res.text()}`);
  return res.json();
}

/**
 * One tool call to the server. The static web demo hands in its in-page MCP client as HOST_CALL
 * (scripts/web-demo/in-page-server.ts); the tests and `npm run demo` use the runner's /call.
 * Each result is also announced as a `host:result` event, for the demo's "what the model sees".
 */
async function call(params: Json): Promise<any> {
  const inPage = (window as any).HOST_CALL as ((p: Json) => Promise<any>) | undefined;
  const result = await (inPage ?? fetchCall)(params);
  window.dispatchEvent(new CustomEvent('host:result', { detail: { name: params.name, arguments: params.arguments, result } }));
  return result;
}

const iframe = document.getElementById('view') as HTMLIFrameElement;
const calls: Json[] = [];
const contexts: Json[] = [];

// View state (ext-apps 2.2.0, ui/set-view-state) is offered only when the page sets HOST_VIEW_STATE
// = { maxBytes, saved, readOnly? } before this script runs (`npm run check:app` does); `saved` is
// what the view gets back as hostContext.viewState. Without it the host behaves as before.
const viewStateOffer = (window as any).HOST_VIEW_STATE as { maxBytes: number; saved?: Json | null; readOnly?: boolean } | undefined;
const viewStates: (Json | null)[] = [];
// More host context, when the page sets HOST_CONTEXT before this script runs (`npm run check:app`
// does for its phone-width pass: platform "mobile", touch, the container's width).
const contextExtra = ((window as any).HOST_CONTEXT ?? {}) as Record<string, Json>;

const bridge = new AppBridge(
  null,
  { name: 'tripcanvas-test-host', version: '0.0.0' },
  {
    serverTools: {},
    logging: {},
    downloadFile: {},
    updateModelContext: { text: {} },
    ...(viewStateOffer ? { viewState: { maxBytes: viewStateOffer.maxBytes, ...(viewStateOffer.readOnly ? { readOnly: true } : {}) } } : {}),
  } as any,
  // Tests force the dark theme to prove the host's theme is applied; the demo page sets its own.
  {
    hostContext: {
      theme: (window as any).HOST_THEME ?? 'dark',
      availableDisplayModes: ['inline', 'fullscreen'],
      ...(viewStateOffer ? { viewState: viewStateOffer.saved ?? null } : {}),
      ...contextExtra,
    },
  } as any,
);
if (viewStateOffer) {
  bridge.onsetviewstate = async ({ state }) => {
    viewStates.push(state as Json | null);
    return {};
  };
}

bridge.oncalltool = async (params) => {
  calls.push(params as Json);
  // Tests set this to see how the view recovers from a call that does not land.
  if ((window as any).HOST_FAIL_CALLS) return { isError: true, content: [{ type: 'text', text: 'The host refused the call (test).' }] };
  // Tests set this to hold a call in flight, so a second request arrives while the first is pending.
  const delay = Number((window as any).HOST_DELAY_MS) || 0;
  if (delay) await new Promise((r) => setTimeout(r, delay));
  // Tests set this to refuse the view's calls the way a chat app does by policy: a JSON-RPC error
  // with this message ("{name}" becomes the tool's name) and HOST_REFUSE_CODE (default -32603, as
  // dsh-mcp-apps answers; -32601 for a host that does not pass the call on). The server is not called.
  const refuse = (window as any).HOST_REFUSE_CALLS;
  if (refuse) {
    const code = Number((window as any).HOST_REFUSE_CODE) || -32603;
    throw Object.assign(new Error(String(refuse).replace('{name}', String((params as Json).name))), { code });
  }
  return call(params as Json);
};
bridge.onupdatemodelcontext = async (params) => {
  contexts.push(params as Json);
  window.dispatchEvent(new CustomEvent('host:context', { detail: params }));
  return {};
};

const downloads: Json[] = [];
const displayRequests: Json[] = [];
// The view's log messages to the host (notifications/message): `npm run check:app` reads the error ones.
const logs: Json[] = [];
bridge.addEventListener('loggingmessage', (params) => {
  logs.push(params as Json);
});
bridge.onrequestdisplaymode = async (params) => {
  displayRequests.push(params as Json);
  return { mode: (params as { mode: string }).mode };
};
bridge.ondownloadfile = async (params) => {
  downloads.push(params as Json);
  // A host may refuse a download, for example when the user cancels the save dialog.
  if ((window as any).HOST_DENY_DOWNLOAD) return { isError: true };
  // The demo page really saves the file; tests only record the request.
  if ((window as any).HOST_SAVE) {
    for (const c of ((params as any).contents ?? []) as any[]) {
      const r = c.resource;
      if (!r?.text) continue;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.text], { type: r.mimeType ?? 'text/plain' }));
      a.download = String(r.uri).split('/').pop() || 'trip.txt';
      a.click();
      URL.revokeObjectURL(a.href);
    }
  }
  return {};
};
bridge.onsizechange = ({ height }) => {
  if (height && (window as any).HOST_AUTOSIZE) iframe.style.height = `${Math.ceil(height)}px`;
};

const ready = new Promise<void>((resolve) => {
  bridge.oninitialized = () => resolve();
});

// Listen before the view loads, so its ui/initialize request is not missed.
await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
// Relative, so a static copy of the demo works from any folder (scripts/build-web-demo.mjs).
// The page's own `?reorder=` reaches the view, so `?reorder=on` on the web demo turns on reordering
// days and stops (off by default, see frontend/src/ui/config.ts); nothing else is passed through.
const reorderParam = new URLSearchParams(window.location.search).get('reorder');
// A share link puts a request in the page's fragment (`#t=...`, plan --share). The view reads its
// own fragment, so the token is passed on in the iframe's address; the page can ask `sharedTrip`
// below whether it decodes, and leave its starter result alone when it does (the view plans it).
const shareToken = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t') ?? undefined;
const sharedTrip = shareToken ? readShareRequest(shareToken) : undefined;
iframe.src = `view.html${reorderParam ? `?reorder=${encodeURIComponent(reorderParam)}` : ''}${shareToken ? `#t=${encodeURIComponent(shareToken)}` : ''}`;

(window as any).host = {
  ready,
  calls,
  contexts,
  downloads,
  displayRequests,
  viewStates,
  logs,
  /** The request a valid share link in this page's fragment names; undefined without one. */
  sharedTrip,
  /** What the view declared in ui/initialize (its appCapabilities), once it has connected. */
  appCapabilities: () => bridge.getAppCapabilities() ?? null,
  async showJson(name: string, args: Json) {
    await ready;
    return call({ name, arguments: args });
  },
  /** Only the first half of `show`: the model's arguments arrive, the result has not yet. */
  async input(args: Json): Promise<void> {
    await ready;
    await bridge.sendToolInput({ arguments: args });
  },
  /** A result the host passes on as is, without calling the server: for malformed results. */
  async result(structuredContent: Json): Promise<void> {
    await ready;
    await bridge.sendToolResult({ content: [{ type: 'text', text: 'hand-made result' }], structuredContent });
  },
  /** Any result exactly as given, for example an error result with no structuredContent. */
  async raw(result: Json): Promise<void> {
    await ready;
    await bridge.sendToolResult(result as any);
  },
  /** A change the host makes on its own (for example displayMode when it leaves full screen itself). */
  setContext(ctx: Json): void {
    bridge.setHostContext(ctx as any);
  },
  /** What a host does when the model calls a tool that has a UI. */
  async show(name: string, args: Json): Promise<boolean> {
    await ready;
    await bridge.sendToolInput({ arguments: args });
    const result = await call({ name, arguments: args });
    await bridge.sendToolResult(result);
    return result.isError === true;
  },
};
