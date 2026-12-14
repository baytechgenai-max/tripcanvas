# Contributing to TripCanvas

The most valuable contribution is **data from people who know a place**.

## Fix or add a city

1. Read [data/SCHEMA.md](data/SCHEMA.md).
2. Edit the file for the region in `data/destinations/`, or add a new one.
3. Run `npm run validate:data` until it prints `OK`.
4. Run `npm test` and open a pull request. Say how you know the figures (lived there, visited in a
   given year, official site).

Guidelines:

- Prefer long-established places over trendy ones that may close.
- Coordinates are for the place itself, to 4 decimals, in WGS-84. For mainland China, do not copy
  values from Chinese map services (they use GCJ-02, about 500 m off); see `data/SCHEMA.md`.
- Costs are in US dollars and approximate. Use 0 for free sights.
- Blurbs say what the place is and give one practical hint, in 140 characters or fewer.

## Code

```bash
npm install
npm run build
npm test && npm run smoke
```

- `backend/src/engine/` is pure TypeScript with no I/O; add a test in `backend/test/` for any change.
- The view in `frontend/` must stay a single self-contained HTML file with no network requests.
- Keep dependencies few.
