#!/usr/bin/env node
// The repository's one command (the `bin` of package.json), for a run without a clone:
//
//   npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app             start a new MCP App
//   npx -y github:baytechgenai-max/tripcanvas#<commit> --render -- node server.js  check an MCP App
//   npx -y github:baytechgenai-max/tripcanvas#<commit> setup                      connect TripCanvas to a chat app
//   npx -y github:baytechgenai-max/tripcanvas#<commit> serve                      the TripCanvas server (stdio; --http)
//
// `create` writes the skeleton (scripts/create-app.mjs); `setup` and `serve` run the TripCanvas
// server bundle (backend/dist/index.js: `setup ...` and the server's own flags; an install from git
// builds it in `prepare`, a clone with `npm run build`); anything else is the MCP App check
// (scripts/app-check.mjs, the same options). One bin, so that `npx` knows what to run.
const command = process.argv[2];
if (command === 'create') {
  const { create } = await import('./create-app.mjs');
  process.exitCode = create(process.argv.slice(3));
} else if (command === 'setup' || command === 'serve') {
  const { existsSync } = await import('node:fs');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const server = fileURLToPath(new URL('../backend/dist/index.js', import.meta.url));
  if (!existsSync(server)) {
    console.error(`TripCanvas is not built here (${server} is missing): run npm install and npm run build first.`);
    process.exitCode = 2;
  } else {
    // The bundle reads its arguments from process.argv, as when started as `node backend/dist/index.js ...`.
    process.argv = [process.argv[0], server, ...(command === 'setup' ? process.argv.slice(2) : process.argv.slice(3))];
    await import(pathToFileURL(server).href);
  }
} else {
  const { run } = await import('./app-check.mjs');
  await run();
}
