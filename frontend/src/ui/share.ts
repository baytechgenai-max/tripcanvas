// A share link carries a whole trip in its fragment: `view.html#t=<token>` (the CLI's `plan --share`
// writes one). The codec lives with the server (backend/src/share.ts) and is imported here rather
// than copied, so a link the terminal writes is read the same way by the view; the format, its
// version and its checksum are pinned by backend/test/share.test.ts and
// frontend/test/share.test.mjs.
//
// A link is untrusted: every function here returns nothing for a token that does not decode, and a
// bad link silently leaves the page as it was (the starter trip), with no error and no throw.
import { decodeShare, planInputFromShare } from '../../../backend/src/share';
import type { SharePlanInput, ShareRequest } from '../../../backend/src/share';

/** The token in a page fragment (`#t=...`), or undefined when the fragment has none. */
export function shareTokenInHash(hash: string): string | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return undefined;
  const token = new URLSearchParams(raw).get('t');
  return token ? token : undefined;
}

/** The trip a page fragment asks for, or undefined for no link or a link that does not decode. */
export function shareTripFromHash(hash: string): ShareRequest | undefined {
  const token = shareTokenInHash(hash);
  if (!token) return undefined;
  const decoded = decodeShare(token);
  return decoded.ok ? decoded.request : undefined;
}

/** The `plan_trip` arguments a shared trip stands for (resolved ids and days, nothing to look up). */
export function sharePlanArgs(request: ShareRequest): Record<string, unknown> {
  const input: SharePlanInput = planInputFromShare(request);
  // The tool arguments are this plain object; the interface is just its shape.
  return input as unknown as Record<string, unknown>;
}

/**
 * Where the demo page is, with the token in its own fragment, when a share link opened the view
 * file on its own: nothing in that page can plan, and the demo page (which hosts the view and the
 * server) is beside it.
 */
export function shareRedirectUrl(hash: string): string | undefined {
  const token = shareTokenInHash(hash);
  return token === undefined ? undefined : `index.html#t=${encodeURIComponent(token)}`;
}
