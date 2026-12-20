# 2026-12-20 round 6e: a server that never answers initialize

QA: a stdio server that starts but never answers `initialize` (one that prints "hello world" to
stdout and stays up, say) left the check silent for about 63 s before its error: the SDK's 60 s
request timeout, then up to 2 s waiting for an exit and 2 s for the end of stderr, neither of
which comes from a server that is still running.

## What changed

- After 5 s without an answer (half the timeout when that is shorter), one line on stderr:
  `Still waiting for the server to answer initialize (gives up after 30 s; --connect-timeout
  <seconds> to change).` followed by what it has seen on stdout, or the reminder that a stdio MCP
  server writes only JSON-RPC to stdout. Never on stdout: `--json` stays one object. `--url` gets
  the same line with the host.
- Lines on stdout that are not JSON-RPC are named, in the waiting line and in the final error
  (`It wrote 1 line to stdout that is not JSON-RPC ("hello world")`), also when the server then
  exits. The SDK (`@modelcontextprotocol/client` 2.4.0, `ReadBuffer.readMessage`) skips lines
  that are not JSON without a word and reports JSON that is not JSON-RPC only through `onerror`,
  so the check reads the child's stdout alongside it (a second `data` listener; the SDK still gets
  every chunk) and classifies each line: JSON with `jsonrpc: "2.0"` or not. A JSON-RPC message
  without its ending newline is named too.
- The default timeout is 30 s, not 60 s. A built Node server answers `initialize` in about 0.2 s
  (measured 3 times, 0.19-0.21 s); the slow real case is a first `npx -y` / `uvx` run that
  downloads the package, seconds to tens of seconds. `--connect-timeout <seconds>` (0 to 3600,
  in `--help` and the README) changes it; the timeout error suggests 120 for a slow start.
- On a timeout the explanation no longer waits for an exit or for the end of stderr, and the
  child is killed before the transport is closed (the SDK's close waits 2 s for a server to leave
  on a closed stdin). "hello world" with `--connect-timeout 2`: the error at 2.0 s, exit at 2.1 s
  (was: the same server, 63 s by QA's count).

## Tests

New tests run the CLI against a "hello world" server, JSON log lines plus an unended line under
`--json`, a silent server, a `--url` server that never responds, and a server that logs to stdout
and exits; plus unit tests for the stdout reader, the waiting line, `--connect-timeout` parsing
and `explainStdio` on a timeout. They use `--connect-timeout 1` or `2`, so none waits a minute.
Against the old `app-check.mjs` and `connect.mjs` the CLI cases fail (5 of them; the unit tests
fail to import the new exports).
