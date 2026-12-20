// `create`: starts a new MCP App from the skeleton (scripts/make-skeleton.mjs), with no clone:
//
//   npx -y github:baytechgenai-max/tripcanvas#<commit> create my-app [--name my-app] [--title "My App"]
//
// The folder is relative to where you run it and must not exist or must be empty. The package name
// defaults to the folder's name made lower-case (other characters become dashes), the title to
// that name in words. What is written: one tool with a UI, stdio and HTTP, tests through a real
// MCP client, the AppBridge e2e and the MCP App check (docs/FORK_AS_TEMPLATE.md); nothing of travel.
import { basename, relative, resolve } from 'node:path';
import { makeSkeleton } from './make-skeleton.mjs';

export const CREATE_USAGE = 'Usage: create <folder> [--name my-app] [--title "My App"]';

/** The package name for a folder: lower-case letters, digits and dashes, starting with a letter. */
export function nameFor(folder) {
  const name = basename(resolve(folder)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+$/, '').replace(/-{2,}/g, '-');
  return name || 'mcp-app';
}

/** "my-app" -> "My App". */
export function titleFor(name) {
  return name.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** Reads `create`'s arguments (after the word create). Throws on a usage error. */
export function parseCreateArgs(argv) {
  const opts = { folder: undefined, name: undefined, title: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--name' || a === '--title') {
      const v = argv[++i];
      if (!v) throw new Error(`${a} wants a value`);
      opts[a.slice(2)] = v;
    } else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else if (opts.folder) throw new Error(`one folder, got "${opts.folder}" and "${a}"`);
    else opts.folder = a;
  }
  if (!opts.folder && !opts.help) throw new Error('name the folder to create, for example: create my-app');
  return opts;
}

/** Runs `create` with the given arguments; prints the next steps. Returns the exit code. */
export function create(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  let opts;
  try {
    opts = parseCreateArgs(argv);
  } catch (e) {
    error(`${e.message}\n${CREATE_USAGE}`);
    return 2;
  }
  if (opts.help) {
    log(`${CREATE_USAGE}\n\nWrites a new MCP App (a tool whose result renders as a UI in the chat) into <folder>: one tool with a\nview, stdio and Streamable HTTP, tests through a real MCP client, an AppBridge e2e in headless Chrome\nand the MCP App check. The folder must not exist or must be empty.`);
    return 0;
  }
  const out = resolve(cwd, opts.folder);
  const name = opts.name ?? nameFor(out);
  const title = opts.title ?? titleFor(name);
  try {
    makeSkeleton(out, { name, title });
  } catch (e) {
    error(e.message);
    return 1;
  }
  const shown = relative(cwd, out) || '.';
  const where = /\s/.test(shown) ? `"${shown}"` : shown;
  log([
    `Created ${title} (${name}), an MCP App, in ${shown}. Next:`,
    '',
    `  cd ${where}`,
    '  npm install',
    '  npm run build',
    '  npm test             # the server through a real MCP client',
    '  npm run check:app    # the MCP App check, with the view in AppBridge (needs Google Chrome)',
    '',
    'Then replace the say_hello tool in backend/src/server.ts with yours; README.md lists every file.',
  ].join('\n'));
  return 0;
}
