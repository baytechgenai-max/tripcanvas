# ADR 2026-12-11: UI isolation, narrow-host default, and a third layout

Status: **Accepted (2026-12-11, owner)**, all three decisions as written. Follows
`2026-12-04-pluggable-ui-themes.md`; the owner's other 12-11 decisions are in
`2026-12-11-owner-decisions.md`.
Evidence: `logs/2026-12-11-ui-stream.md`.

Three choices below were judgment calls, each listing the alternative that would also have been
reasonable. The owner accepted all three on 2026-12-11.

## 1. Strict style isolation: duplicate rules rather than share a "primitives" sheet

**Accepted (2026-12-11, owner).** Decision: strict per-layout isolation, accepting ~35 duplicated
rules; no shared primitives sheet.

**Decision.** `style.css` keeps only tokens, page chrome, focus rings, the two components every
theme gets from `ui/dom.ts` (`.seg`, `.themepick`), and the shell's placeholder. Classic's panel
rules moved to `themes/classic.css`. Timeline got its own copy of the defaults it had been
inheriting (a short `:where()` "foundation" block). Compact is fully self-contained.
A test (`frontend/test/css-scope.test.mjs`) enforces the split.

**Why.** The ADR follow-up asked that a third layout inherit "only tokens and chrome, not Classic's
look". A shared primitives sheet (chips, ghost buttons, cards) would re-couple the layouts: changing
a chip for one would change it for all. That is the leak the follow-up wanted gone. The 12-04 ADR
already accepted markup duplication between themes for the same reason.

**Cost.** About 35 rules are duplicated between `classic.css` and Timeline's foundation block
(+7 kB raw, +0.3 kB gzip in the bundle). A new theme must style its own buttons and chips.

**How it was kept safe.** The moved rules use `:where(.panel[data-theme-id='…'])`, which scopes
them without adding specificity, so the cascade is unchanged. `scripts/ui-snapshot.mjs` showed
Classic and Timeline render identically before and after: every element's computed style and
box, plus a pixel hash, in 24 cases.

**Alternative.** An opt-in `themes/primitives.css` that a theme can import. Cheap to add later if
theme count grows past three or four.

## 2. The narrow-host rule: Timeline at 480 px or less, below every explicit setting

**Accepted (2026-12-11, owner).** Decision: Timeline is the narrow default at 480 px or less;
Compact is not. Revisit with feedback from real hosts.

**Decision.** New step 5 in theme resolution: if nothing chose a layout, a frame 480 px wide or
less gets Timeline. Order: URL, saved choice, host meta tag, window hook, **narrow rule**,
built-in default. The rule is configurable (`<meta name="tripcanvas-ui-narrow">` /
`window.TRIPCANVAS_UI_NARROW`: `off`, a theme id, a width, or both). It is measured at the first
paint, then kept for the life of the view.

**Why these specifics.**

- *Below the host's meta/window default, not above it.* A host that sets a default made an explicit
  choice; the automatic rule should not override it. A host that wants the narrow rule simply does
  not set a default.
- *480 px.* The 12-04 review proposed "< 480 px" as the threshold. Phone chat frames are roughly
  340–430 px. Classic passes the layout check at 320 px but is dense there.
- *Settled once, at the first paint.* Re-evaluating on every resize would flip the layout when the
  visitor goes full screen or rotates a phone, and some hosts size the frame late. A width of 0
  never triggers it.
- *Not persisted.* Only an explicit picker choice is saved, so a visitor who later opens the view
  in a wide frame gets the default again.

**Question put to the owner (answered: Timeline).** Should the narrow default be **Compact** instead of Timeline? Compact
is far shorter (below), which suits small inline frames. Timeline is the better *reading* layout.
I kept Timeline because the 12-04 review named it and because Compact is new and has not been
through a release. Switching is a one-line change in `DEFAULT_NARROW_RULE`, and hosts can already
opt in with `content="compact"`.

## 3. Ship a third layout, Compact

**Accepted (2026-12-11, owner).** Decision: ship Compact as opt-in only; it is never a default
(neither the built-in nor the narrow one).

**Decision.** Added `compact`: a one-screen summary for small inline frames. Days are one line each
(heading plus a digest) and open on demand, the controls sit on one scrolling row, explore
interests fold into a disclosure, and explore cards fill a grid. It is registered through the
same contract and is not the default.

**Why it earns its place.** It solves a problem the other two layouts do not: height. Panel
heights measured at 390 px: 8-day trip 1,360 px (Classic 5,337, Timeline 5,577); 40-day trip
3,867 px (Classic 19,398, Timeline 20,506). It was also the real test of decision 1. It ships no
dependency on Classic's CSS and passes layout (320–1100 px, light and dark), a11y and e2e,
including a check that days opened before a re-plan stay open after it.

**Cost.** +16 kB raw / +1.8 kB gzip. Every future view feature must now be added to three layouts.
The DOM contract and the e2e switch step catch omissions, but only for what they assert.

**One contract clarification it forced.** A theme may read the panel's *current DOM* at the start
of `render` (Compact keeps open days across a re-plan this way). Module-level state is still
not allowed. `docs/UI.md` documents this.
