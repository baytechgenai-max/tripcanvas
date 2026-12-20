#!/usr/bin/env node
// The repository's one command (the `bin` of package.json), for a run without a clone:
//
//   npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app             start a new MCP App
//   npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- node server.js  check an MCP App
//
// `create` writes the skeleton (scripts/create-app.mjs); anything else is the MCP App check
// (scripts/app-check.mjs, the same options). One bin, so that `npx` knows what to run.
if (process.argv[2] === 'create') {
  const { create } = await import('./create-app.mjs');
  process.exitCode = create(process.argv.slice(3));
} else {
  const { run } = await import('./app-check.mjs');
  await run();
}
