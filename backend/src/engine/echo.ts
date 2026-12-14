// User text quoted back in warnings and errors. A caller can send anything (megabytes over stdio,
// NUL, bidi overrides), and every echo of it lands in the model's context and the host's UI, so
// quoted text is cleaned and capped here rather than at each message.

/** Control characters and the invisible marks that reorder text (U+202E 'RTL override' and kin). */
const UNSAFE = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** `s` with control and reordering characters turned into spaces, whitespace collapsed. */
export const plain = (s: string): string => s.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();

/** The first `max` code points of `s`, without splitting a surrogate pair; reads only the head of `s`. */
export function head(s: string, max: number): string {
  const cps = Array.from(s.slice(0, max * 2));
  return cps.length > max ? cps.slice(0, max).join('') : cps.join('');
}

/** One piece of user text, safe to quote: unsafe characters become spaces, at most `max` characters. */
export function clip(s: string, max = 40): string {
  // Only a window of the head is read, so a megabyte string costs the same as a short one.
  const window = max * 4;
  const raw = Array.from(head(s, window + 1));
  const cut = raw.length > window;
  const flat = Array.from(plain(raw.slice(0, window).join('')));
  return flat.length > max || cut ? `${flat.slice(0, max - 1).join('')}\u2026` : flat.join('');
}

/** `"a", "b", "c" and 7 more`: at most `max` items, each clipped; `quote` false leaves off the quotes. */
export function echoList(items: readonly string[], { max = 5, quote = true }: { max?: number; quote?: boolean } = {}): string {
  const shown = items.slice(0, max).map((t) => (quote ? `"${clip(t)}"` : clip(t)));
  return items.length > max ? `${shown.join(', ')} and ${items.length - max} more` : shown.join(', ');
}
