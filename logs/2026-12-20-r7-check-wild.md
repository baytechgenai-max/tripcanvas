# Round 7 (2026-12-20): a false positive found in the wild, fixed in the copy of the check

The standalone mcp-app-check 0.3.0 was run, each in its own Docker container, on nine open-source
MCP App servers that other people built (the findings are in the mcp-app-check repository,
`docs/findings-in-the-wild-2026-12-20.md`). Three of its findings were false positives; one is in
code this copy shares:

- `viewReferences` (`scripts/app-check/rules.mjs`) read every `<script src=...>` in the view's
  HTML, including one inside a `//` comment in an inline script (open-mcp-apps 0.10.1: "the inline
  code after a `<script src=react>` expects React"), and failed `view-self-contained` with a
  relative path `react`. A browser does not parse tags in script text. It now skips the text of
  `<script>`, `<style>`, `<textarea>`, `<title>` and comments, and reads `@import` only from
  `<style>` text outside CSS comments. Test: `viewReferences counts only real tags, ...` in
  `scripts/test/app-check.test.mjs`.

The other two (`data:` in a CSP list, a local `--url` server's own origin) are in `_meta.ui`
shape rules that only the standalone 0.3.0 has.

Gates, from a copy under `~/.cache/vibe-r5/r7-check-wild/`, Node 24, load ~100-190: `npm test`
98 + 98 + 106 + 5 pass, `npm run typecheck` clean, `npm run check:app` 21 passed / 0 / 0,
`npm run check:app:selftest` 17/17 (249.6 s).
