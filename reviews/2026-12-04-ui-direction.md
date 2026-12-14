# Review — UI direction, 2026-12-04

Question put to us: *better UI and interaction; a UI layer that is switchable,
pluggable, configurable; other parts as isolated as practical.*

## What "better" means here

The view is seen inside an MCP host (Claude, ChatGPT-style chat panels) next to a
globe. Two constraints shape every choice:

- **Width is hostile.** The panel is often 380–520 px wide, sometimes shorter than a
  phone. Side-by-side layouts collapse; density beats decoration.
- **The model is the input.** Users mostly arrive from a chat message ("two weeks in
  Italy by train"), so the view's job is to make the plan *legible and adjustable*,
  not to be a form.

Concrete improvements worth making (some already in `classic`, some in `timeline`):

1. **Scannable day cards** — day number, city, title on one line; cost and walking
   distance as quiet metadata instead of a paragraph.
2. **Sticky controls** — tier/pace/mode stay reachable while scrolling a 14-day trip.
3. **Legibility of trade-offs** — the train alternative ("or Flight 3.8 h · $134")
   stays visible on arrival days; this is the feature people screenshot.
4. **A reading mode** — the timeline layout treats the trip as a journal: one column,
   large day markers, generous type. Same data, different intent.
5. **Theme choice where the user already is** — a "Layout" select inside both themes,
   not a settings page.

## Options considered

| # | Option | Effort | Risk | Payoff |
| - | ------ | ------ | ---- | ------ |
| A | Redesign the single existing layout | M | Low | Better default, no new architecture; cannot satisfy "switchable/pluggable" |
| B | Theme via CSS variables only (light/dark/palette) | S | Low | Cheap variety; cannot change structure; not what was asked |
| C | **Theme contract + registry, ship `classic` + `timeline`** | M–L | Medium (refactor under tests) | Switchable, pluggable, configurable; tests become the contract; third theme is cheap |
| D | Server-driven layout config in `structuredContent` | L | High | "Configurable" in the strongest sense, but couples backend to presentation and breaks plain-text hosts |
| E | Per-theme web components (Shadow DOM) | L | High | Strong style isolation; breaks focus restoration, print styles and globe scroll targets |

## Recommendation: C

Reasons:

- It is the only option that delivers all three words the request used
  (*switchable*, *pluggable*, *configurable*) without moving presentation into the
  protocol.
- It preserves the parts that are expensive and already correct: MCP wiring, globe,
  focus restoration, e2e suite. The DOM contract is defined as today's markup, so the
  existing tests police the refactor for free.
- A second real theme (`timeline`) is the proof. One theme plus a registry is
  speculation; two themes force the seam to be honest (actions, no shared globals,
  CSS scoping).
- Cost is bounded: one contract module, one registry, one file move (`classic`), one
  new file pair (`timeline`), and small test/doc additions.

## Interaction decisions inside the themes

- **Theme picker placement:** a compact `Layout` select in the controls row (trip) and
  filters row (explore), rendered by a shared `themePicker(actions)` helper so both
  themes expose switching identically — otherwise switching to a theme that hides the
  picker would trap the user.
- **No animated theme transition.** Host panels animate poorly and `prefers-reduced-motion`
  users would need a bypass; an instant swap is honest and testable.
- **Classic is byte-faithful.** Its markup, classes and aria-labels are unchanged from
  before the refactor. Visual polish for classic (spacing, sticky header) is a
  follow-up, not part of this change, so a regression is unambiguous.
- **Timeline is structural, not decorative.** Different hierarchy (rail, big day
  numbers, single column) so choosing it changes how the trip reads, which is the
  point of having layouts at all.

## Deliberately not done

- No React/Vue/Svelte. The view is a dependency-light single file by design; a
  framework would add ~40 KB and a build step for a screen with two states.
- No runtime theme loading (`import()`, fetch, remote CSS). The artifact must render
  with zero network requests.
- No user-authored themes. "Pluggable" here means *for developers adding a module*,
  not a theme marketplace; that would need sandboxing and is a different product.
- No per-user theme sync to the server. A layout choice is a UI convenience, not
  account data.

## Open questions (for when you review)

1. Should `timeline` become the default for narrow hosts (< 480 px) automatically?
   Current answer: no, predictable default `classic`; could be a `matchMedia` rule later.
2. Third theme candidate — "Atlas" (map-first, day list collapsible) or "Postcard"
   (photo-led)? Atlas exercises the contract harder; Postcard needs imagery we do not
   bundle.
3. Do we want the layout choice echoed to the model ("user switched to timeline")?
   Current answer: no — it is presentation, and it would pollute the model context.
