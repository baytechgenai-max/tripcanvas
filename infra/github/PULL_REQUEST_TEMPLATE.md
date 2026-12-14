<!-- Copy to .github/PULL_REQUEST_TEMPLATE.md at the repository root to enable it. -->

## What changed

## Checklist

- [ ] `npm run validate:data` prints OK (for data changes)
- [ ] Changed coordinates or facts have an entry in `data/verification/` with a source
- [ ] `npm run typecheck` and `npm test` pass
- [ ] `npm run build && npm run smoke` pass (for server or view changes)
- [ ] `npm run e2e`, `npm run layout` and `npm run a11y` pass (for view changes)
- [ ] The view still makes no network requests and uses no `innerHTML`
