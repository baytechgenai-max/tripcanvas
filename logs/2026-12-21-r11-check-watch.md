# Round 11: `--watch` for the MCP App check (2026-12-21)

The developer loop: `create my-app`, edit a tool or the view, rebuild, run the check again by hand.
Now `npm run check:app:watch` (in every `create`d App and here) leaves the check running.

What it does (`scripts/app-check/watch.mjs`, wired in `scripts/app-check.mjs`; the same file as the
standalone mcp-app-check's `src/check/watch.mjs`):

- Watches the folder of the server entry (the first word of the command that is a file), or the
  comma-separated paths after `--watch`. node_modules and .git are left out. A folder that a build
  deletes and makes again (`rm -rf backend/dist`) is followed; a run waits while the entry file is
  missing. An event counts only if the file's size or time moved (late or doubled events, writes
  from before watching began).
- 300 ms without another write, then one run; a change during a run queues one more.
- Each run starts the server afresh and stops it before the diff is printed: stdin closed (an MCP
  stdio server leaves), after 2 s the whole tree (SIGTERM, SIGKILL; on Windows `taskkill /T /F`,
  since killing an `npm` / cmd.exe wrapper alone leaves the server running), and the processes it
  started that outlived it (listed before it stopped: `ps`, PowerShell on Windows). The SDK's
  protocol-probe sibling gets the same.
- `--render`: one headless Chrome for every run (the title says `browser kept from run N`).
- After each run: `Since run N: x new, y fixed, z unchanged`, then `+ WARN/FAIL` and `- fixed`
  lines. Numbers in titles (timings, counts) do not make a finding new.
- Ctrl+C (or SIGTERM, or the IPC message `mcp-app-check:stop`, which the tests use on Windows):
  the server, the browser, the watchers and anything else this process started; exit 0. A second
  Ctrl+C leaves at once.

Measured on a fresh skeleton: run 1 18/0/0; the tool's annotations deleted and `npm run build`
(vite, then `rm -rf backend/dist` and esbuild): exactly one re-run, `browser kept from run 1`,
`Since run 1: 1 new, 0 fixed, 0 unchanged` with the annotations warning; Ctrl+C exit 0, about 10 s
in all.

Tests: `scripts/test/app-check-watch.test.mjs` (options, default paths, the diff, and the loop end to
end: a fixture server in a temp folder that starts a helper process of its own; two writes in a
row make one run with the new warning, the fix one more with it fixed, no server or helper alive
after any run or after Ctrl+C; 1.1 s, waits on output only). Self-test case: the two-tools App
under `--watch --render`, its view rebuilt to draw both results: browser kept, the warning fixed,
no browser process left after Ctrl+C. In the standalone copy, removing either the tree reaping or
the probe-sibling reaping makes the end-to-end test fail.

Gates (copy under the cache folder, Node 24.22, `nice -n 19`, load ~20-30): `npm test` 123 + 114 +
121 + 5 pass, typecheck clean, `check:app` 22/22, `skeleton:check` OK, `check:app:selftest` 25/25
(94.9 s).

Not run: Linux and Windows themselves (the Linux per-folder watcher was exercised on macOS with the
platform faked; Windows paths are taskkill and PowerShell, untested here).
