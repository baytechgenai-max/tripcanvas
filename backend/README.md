# tripcanvas-mcp

Plan trips on a live globe inside your AI chat. A travel MCP App built on
[MCP Apps](https://github.com/modelcontextprotocol/ext-apps): four tools plan an itinerary,
explore destinations, look up a city and export to a calendar, plus an interactive globe view that renders in
Claude, ChatGPT and any other compliant host.

No API keys, no network calls: everything plans from the curated dataset bundled in this package.

## Run

```bash
npx tripcanvas-mcp            # stdio, for desktop clients
npx tripcanvas-mcp --http     # Streamable HTTP on 127.0.0.1:3001/mcp
```

Over HTTP the server is stateless: `POST /mcp` only (`GET` and `DELETE` answer 405, which MCP
clients take as "no server stream, no session").

Desktop client configuration:

```json
{
  "mcpServers": {
    "tripcanvas": { "command": "npx", "args": ["-y", "tripcanvas-mcp"] }
  }
}
```

Flags: `--http`, `--port <n>`, `--host <address>`, `--help`. Environment: `PORT`, `HOST`,
`TRIPCANVAS_ALLOWED_HOSTS` (comma-separated Host allow-list), `TRIPCANVAS_DATA_DIR`,
`TRIPCANVAS_VIEW_HTML`.

## Tools

| Tool | What it does |
|---|---|
| `plan_trip` | Day-by-day itinerary with route, timings, opening-day awareness and a three-tier budget |
| `explore_destinations` | Rank cities by month, interests, region and daily cost |
| `get_destination` | Details for one city: climate, costs, sights, tips |
| `export_trip` | Markdown or iCalendar output |

Costs and times are planning estimates from an offline dataset, not live prices. 798 of 888 sights
are checked against an outside source; the rest, and all train times, are unverified estimates.
Every result says so in its text and in `structuredContent.dataQuality`.

## License

MIT, copyright TripCanvas contributors. Source: https://github.com/ORG-TBD/tripcanvas
(`ORG-TBD` is a placeholder for the GitHub organization, not yet named).
