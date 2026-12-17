# User interviews: TripCanvas

The V3 user test from `decision_logs/2026-12-13-value-and-user-tests.md` in the portfolio repo:
show TripCanvas to 3 to 5 people from its target group, ask one question, write down what they
say. No code is needed. The owner runs these.

## Who to find

Developers building a ChatGPT app or an MCP App (or about to). TripCanvas is a reference
implementation for them, not a product for travellers. Good signs: they have shipped an MCP
server, opened an issue on `modelcontextprotocol/ext-apps`, or posted about the OpenAI Apps SDK.

## Where to find them

- The Model Context Protocol Discord, and GitHub Discussions on `modelcontextprotocol/ext-apps`
  and `modelcontextprotocol/typescript-sdk`.
- The OpenAI Developer Community forum, Apps SDK category.
- Reddit: r/mcp, r/ClaudeAI, r/ChatGPTCoding.
- People who have published MCP Apps examples on GitHub (search for `registerAppTool` or
  `ui://`), and recent "Show HN" posts about MCP servers.

## Outreach message (3 lines)

> Hi, I saw your work on <their MCP server / app>. I built TripCanvas, an open MCP App meant as a
> reference to start from (view/server split, host theming, a test host around AppBridge).
> Could I have 10 minutes of your honest reaction? Demo: https://tripcanvas-30u.pages.dev/

## The question

**"Would you start from this?"**

Follow-ups:

1. What would you copy first, and what would you throw away?
2. What did you build your last app from (a template, the SDK examples, nothing)? What was missing?
3. What would stop you from forking it today?
4. (If you ran the check on their App) Which finding was news to you? Would you run it in CI?

## 10-minute session

1. **Minute 0–1.** Ask what they are building, and which hosts they target.
2. **Minute 1–4.** They open https://tripcanvas-30u.pages.dev/ and plan any trip with the form.
   Ask them to switch the budget tier and the layout. Say nothing; note where they hesitate.
3. **Minute 4–7.** If they have an MCP App of their own, run the check on it together (from a
   TripCanvas clone: `node scripts/app-check.mjs --render -- <their server command>` or `--url`)
   and read the findings with them. Otherwise show the README table "The reference MCP App" and
   one file they pick (`backend/src/server.ts` or `frontend/src/main.ts`). Mention
   `npm run skeleton -- ../my-app`.
4. **Minute 7–9.** Ask the question, then the three follow-ups. Write their words down.
5. **Minute 9–10.** Ask: "Can I check in once in two weeks to see if you used any of it?"

Do not pitch. If they are polite but vague, write "vague", not "yes".

## "Real" if

At least 2 of 5 fork it or copy a pattern (checked later, not just said in the call). If none of
the five would miss it, stop investing and keep it as a portfolio piece (V3, kill or reshape).

## Results

| # | Date | Who (role, no names) | Builds for (host) | Would start from it? | What they'd copy | Forked / copied later? | Notes |
|---|---|---|---|---|---|---|---|
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
