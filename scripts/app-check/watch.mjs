// --watch: run the check again whenever the server's files or the view build change, for the loop
// of editing a tool or the view, rebuilding, and looking. Each run starts the server afresh and
// stops it, with whatever it started, before the next one; the headless browser of --render is
// kept between runs; each run ends with what changed since the one before (new problems, fixed
// ones, how many stayed). Ctrl+C stops the server, the browser and the watchers.
// The command line wires it in; this module knows nothing about MCP.
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync, watch as fsWatch } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

/** Quiet time after the last change before a run starts: a build writes many files in a burst. */
export const WATCH_DEBOUNCE_MS = 300;
/** Folders never watched or reported: dependencies and version control. */
const IGNORED_NAME = /^(node_modules|\.git)$/;
const IGNORED_PATH = /(^|[\\/])(node_modules|\.git)([\\/]|$)/;
/** On Linux each folder is a watcher of its own: stop adding them past this many. */
const MAX_LINUX_DIRS = 4000;
/** The IPC message that stops a watching run when no Ctrl+C can be sent (tests, on Windows). */
export const STOP_MESSAGE = 'mcp-app-check:stop';

/**
 * `--watch` reads the next word as a comma-separated list of paths unless it is another option.
 * Returns [paths, how many words it used].
 */
export function readWatchOption(next) {
  if (next === undefined || next.startsWith('-')) return [[], 0];
  const paths = next.split(',').map((p) => p.trim()).filter(Boolean);
  if (!paths.length) throw new Error('--watch wants paths separated by commas, or nothing (the folder of the server entry)');
  return [paths, 1];
}

/**
 * The server entry: the first word of the command (or the command itself) that is a file, e.g.
 * backend/dist/index.js in `node backend/dist/index.js`. Undefined for `uvx some-server`.
 */
export function serverEntry({ command, args = [] }, cwd = process.cwd()) {
  for (const word of [command, ...args]) {
    if (!word || word.startsWith('-')) continue;
    const p = resolve(cwd, word);
    try {
      if (statSync(p).isFile() && p !== resolve(process.execPath)) return p;
    } catch {
      // not a path
    }
  }
  return undefined;
}

/** What to watch with no paths given: the folder of the server entry, else the current folder. */
export function defaultWatchPaths(target, cwd = process.cwd()) {
  const entry = serverEntry(target, cwd);
  return entry ? [dirname(entry)] : [cwd];
}

/** A function that runs `fn` once `ms` have passed without another call. */
export function debounce(fn, ms) {
  let timer;
  const d = () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
  d.cancel = () => clearTimeout(timer);
  return d;
}

/** One folder, watched with everything under it; it may be deleted and made again (`rm -rf dist`). */
function watchFolder(dir, emit) {
  let inner;
  let ino;
  const close = () => {
    inner?.close();
    inner = undefined;
  };
  const arm = () => {
    close();
    try {
      ino = statSync(dir).ino;
      inner = process.platform === 'linux' ? linuxTree(dir, emit) : nativeTree(dir, emit);
    } catch {
      inner = undefined; // gone for now: the parent's watcher re-arms it when it comes back
    }
  };
  arm();
  // The parent, one level only, to see the folder itself go and come back.
  let parent;
  if (dirname(dir) !== dir) {
    try {
      parent = fsWatch(dirname(dir), (_event, name) => {
        if (name !== null && String(name) !== basename(dir)) return;
        let now;
        try {
          now = statSync(dir).ino;
        } catch {
          return close();
        }
        // Made again (a new folder under the same name): watch the new one.
        if (!inner || now !== ino) {
          arm();
          emit(dir);
        }
      });
      parent.on('error', () => {});
    } catch {
      parent = undefined;
    }
  }
  return { close: () => (close(), parent?.close()) };
}

/** macOS and Windows: one recursive watcher per folder. */
function nativeTree(dir, emit) {
  const w = fsWatch(dir, { recursive: true }, (_event, name) => {
    if (name !== null && IGNORED_PATH.test(String(name))) return;
    const p = name === null ? dir : join(dir, String(name));
    // macOS names the watched folder itself by its own name when it is deleted or made again.
    emit(name !== null && String(name) === basename(dir) && !existsSync(p) ? dir : p);
  });
  w.on('error', () => w.close());
  return w;
}

/** Linux: a watcher per folder (node_modules and .git left out), new folders added as they appear. */
function linuxTree(root, emit) {
  const watchers = new Map();
  const add = (dir) => {
    if (watchers.has(dir) || watchers.size >= MAX_LINUX_DIRS) return;
    let w;
    try {
      w = fsWatch(dir, (_event, name) => {
        if (name === null) return emit(dir);
        if (IGNORED_NAME.test(String(name))) return;
        const p = join(dir, String(name));
        if (String(name) === basename(dir) && !existsSync(p)) return emit(dir); // the folder itself
        try {
          if (statSync(p).isDirectory()) addTree(p);
        } catch {
          for (const [d, dw] of watchers) if (d === p || d.startsWith(p + sep)) (dw.close(), watchers.delete(d));
        }
        emit(p);
      });
    } catch {
      return;
    }
    w.on('error', () => (w.close(), watchers.delete(dir)));
    watchers.set(dir, w);
  };
  const addTree = (dir) => {
    add(dir);
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory() && !IGNORED_NAME.test(e.name)) addTree(join(dir, e.name));
  };
  if (!statSync(root).isDirectory()) throw new Error(`${root} is not a folder`);
  addTree(root);
  return { close: () => [...watchers.values()].forEach((w) => w.close()) };
}

/** One file: its folder, one level, filtered to its name (an editor may replace the file). */
function watchFile(file, emit) {
  const w = fsWatch(dirname(file), (_event, name) => {
    if (name === null || String(name) === basename(file)) emit(file);
  });
  w.on('error', () => {});
  return w;
}

/**
 * Watches files and folders; `onChange(path)` for every change, except under node_modules or
 * .git and except the paths in `ignore` (the check's own --output file). Throws for a path that
 * does not exist.
 */
export function watchPaths(paths, onChange, { ignore = [] } = {}) {
  const skip = new Set(ignore.map((p) => resolve(p)));
  const emit = (p) => {
    if (!skip.has(resolve(p))) onChange(p);
  };
  const handles = paths.map((p) => {
    const abs = resolve(p);
    let st;
    try {
      st = statSync(abs);
    } catch {
      throw new Error(`--watch ${p}: no such file or folder (build it first, or give --watch the paths to watch)`);
    }
    return st.isDirectory() ? watchFolder(abs, emit) : watchFile(abs, emit);
  });
  return { close: () => handles.forEach((h) => h.close()) };
}

const MARK = { warn: 'WARN', fail: 'FAIL' };
/** Numbers in a title (timings, counts) do not make it another finding. */
const keyOf = (f) => `${f.id}\u0000${String(f.title).replace(/\d+(?:[.,]\d+)*/g, '#')}`;

/**
 * The problems (warnings and failures) of `cur` against `prev`: `added` (new), `changed` (the same
 * finding at another level, with `was`), `fixed` (gone, or now passing) and how many stayed.
 */
export function diffFindings(prev, cur) {
  const problems = (list) => new Map(list.filter((f) => f.level === 'warn' || f.level === 'fail').map((f) => [keyOf(f), f]));
  const before = problems(prev);
  const after = problems(cur);
  const added = [];
  const changed = [];
  let unchanged = 0;
  for (const [k, f] of after) {
    const was = before.get(k);
    if (!was) added.push(f);
    else if (was.level !== f.level) changed.push({ ...f, was: was.level });
    else unchanged++;
  }
  const fixed = [...before].filter(([k]) => !after.has(k)).map(([, f]) => f);
  return { added, changed, fixed, unchanged };
}

/** The diff in a few lines: a count line, then `+` for each new problem and `-` for each fixed one. */
export function formatDiff({ added, changed, fixed, unchanged }, since) {
  const lines = [`Since run ${since}: ${added.length + changed.length} new, ${fixed.length} fixed, ${unchanged} unchanged`];
  for (const f of added) lines.push(`  + ${MARK[f.level]}  ${f.title}`);
  for (const f of changed) lines.push(`  + ${MARK[f.level]}  ${f.title} (was ${f.was === 'warn' ? 'a warning' : 'a failure'})`);
  for (const f of fixed) lines.push(`  - fixed  ${f.title}`);
  return lines.join('\n');
}

/** The real path (a deleted file: its folder's, plus its name), so /tmp and /private/tmp agree. */
function real(p) {
  try {
    return realpathSync.native(p);
  } catch {
    return dirname(p) === p ? p : join(real(dirname(p)), basename(p));
  }
}

/** A path as the user would type it: relative to the current folder when under it. */
function shown(p, cwd = process.cwd()) {
  const rel = relative(real(cwd), real(p));
  return rel === '' ? '.' : rel.startsWith('..') ? p : rel;
}

function shortList(paths) {
  const names = [...new Set(paths.map((p) => shown(p)))];
  return names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
}

// ---- Processes: the server and everything it started -----------------------------------------

/** True while a process with this id is running (EPERM: it is, but not ours to signal). */
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/** Every process under `pid` (children, their children...), from one listing of all processes. */
export async function descendants(pid) {
  if (!pid) return [];
  let rows;
  try {
    rows =
      process.platform === 'win32'
        ? await new Promise((res, rej) =>
            execFile(
              'powershell.exe',
              ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'],
              { windowsHide: true, timeout: 15_000 },
              (e, out) => (e ? rej(e) : res(out)),
            ),
          )
        : spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 5000 }).stdout ?? '';
  } catch {
    return [];
  }
  const children = new Map();
  for (const line of rows.split(/\r?\n/)) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (!child || !Number.isFinite(parent) || child === parent) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(child);
  }
  const out = [];
  const queue = [pid];
  while (queue.length) {
    for (const c of children.get(queue.shift()) ?? []) {
      if (out.includes(c) || c === pid) continue;
      out.push(c);
      queue.push(c);
    }
  }
  return out;
}

const until = (promise, ms) => Promise.race([promise.then(() => true), new Promise((r) => setTimeout(() => r(false), ms).unref())]);

async function allGone(pids, ms) {
  const t0 = Date.now();
  while (pids.some(isAlive)) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
}

/** Ends these processes: SIGTERM then SIGKILL (on Windows, taskkill /F). */
export async function killPids(pids) {
  const alive = pids.filter(isAlive);
  if (!alive.length) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/F', ...alive.flatMap((p) => ['/PID', String(p)])], { windowsHide: true, stdio: 'ignore', timeout: 15_000 });
    await allGone(alive, 2000);
    return;
  }
  for (const p of alive) {
    try {
      process.kill(p, 'SIGTERM');
    } catch {
      // already gone
    }
  }
  if (await allGone(alive, 1500)) return;
  for (const p of alive.filter(isAlive)) {
    try {
      process.kill(p, 'SIGKILL');
    } catch {
      // already gone
    }
  }
  await allGone(alive, 1500);
}

/**
 * Stops a child process and everything it started. First the polite way, its stdin closed (an
 * MCP stdio server leaves then); after `graceMs` the whole tree is ended (on Windows with
 * taskkill /T, since killing a cmd.exe wrapper, as `npm` starts, would leave the real server
 * running). Processes it started that outlived it are ended too. `close` is the client's close,
 * run alongside so the SDK lets go of its pipes.
 */
export async function stopProcessTree(child, { close = async () => {}, graceMs = 2000 } = {}) {
  const pid = child?.pid;
  const running = child && child.exitCode === null && child.signalCode === null;
  const tree = running ? await descendants(pid) : [];
  const exited = running ? new Promise((r) => child.once('exit', r)) : Promise.resolve();
  const closing = close().catch(() => {});
  try {
    child?.stdin?.end();
  } catch {
    // already closed
  }
  if (running && !(await until(exited, graceMs))) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore', timeout: 15_000 });
    else await killPids([pid, ...tree]);
    await until(exited, 2000);
  }
  // A helper that outlived the server would also hold its pipes open: end it before waiting on them.
  await killPids(tree);
  await until(closing, 5000);
}

/**
 * The SDK's stdio client may probe a server's protocol revision on a short-lived sibling process
 * and end it with a signal, which reaches that process only. While watching, end its tree as well:
 * otherwise every run would leave behind whatever the sibling started (the real server, under an
 * `npm` or cmd.exe wrapper on Windows). `Transport` is the SDK's StdioClientTransport class.
 */
export function reapProbeSiblings(Transport) {
  const proto = Transport?.prototype;
  if (!proto || typeof proto._dispose !== 'function' || proto._dispose.reapsTree) return;
  const dispose = proto._dispose;
  const patched = async function () {
    const tree = await descendants(this._process?.pid);
    try {
      return await dispose.call(this);
    } finally {
      await killPids(tree);
    }
  };
  patched.reapsTree = true;
  proto._dispose = patched;
}

// ---- The loop ------------------------------------------------------------------------------

/**
 * Runs `runOnce({ run, changed })` now and again after every change under `paths` (debounced; a
 * change during a run queues one more run). `runOnce` prints its report and resolves to the
 * findings, or to undefined when the check could not run (that run is then not compared).
 * `entry` (the server's file), when given, must exist for a run to start: a build that deletes
 * and rewrites it is waited out. Ctrl+C (SIGINT), SIGTERM or the IPC message STOP_MESSAGE call
 * `stop()` (end the server and the browser), wait for the run in flight, and resolve the promise
 * returned; a second Ctrl+C leaves at once.
 */
export function watchLoop({ paths, runOnce, stop = async () => {}, entry, ignore = [], debounceMs = WATCH_DEBOUNCE_MS, print = (s) => console.log(s), note = (s) => console.error(s) }) {
  let run = 0;
  let prev;
  let prevRun = 0;
  let running;
  let stopping = false;
  const pending = new Set();
  let finish;
  const done = new Promise((r) => (finish = r));

  const kick = async () => {
    if (running || stopping || !pending.size) return;
    if (entry && !existsSync(entry)) return; // being rebuilt: its coming back is a change too
    const changed = [...pending];
    pending.clear();
    running = once(changed);
    await running;
    running = undefined;
    if (pending.size && !stopping) trigger();
  };
  const trigger = debounce(kick, debounceMs);

  const once = async (changed) => {
    run++;
    if (run > 1) print(`\n--- Run ${run}: ${shortList(changed)} changed ---`);
    let findings;
    try {
      findings = await runOnce({ run, changed });
    } catch (e) {
      if (!stopping) print(`The check stopped: ${e?.message ?? e}`);
    }
    if (stopping) return;
    if (findings && prev) print(formatDiff(diffFindings(prev, findings), prevRun));
    if (findings) [prev, prevRun] = [findings, run];
    print(`Watching ${shortList(paths.map((p) => resolve(p)))} for changes (Ctrl+C to stop).`);
  };

  // An event is a change only if the path's size or time moved since the last event for it, and,
  // for the first, since watching began: file systems report late, twice, or for older writes.
  const startedAt = Date.now();
  const seen = new Map();
  const watcher = watchPaths(paths, (p) => {
    if (stopping) return;
    let sig = 'gone';
    let old = false;
    try {
      const st = statSync(p);
      sig = `${st.mtimeMs}:${st.size}`;
      old = st.mtimeMs < startedAt;
    } catch {
      // deleted
    }
    const before = seen.get(p);
    seen.set(p, sig);
    if (before === sig || (before === undefined && old)) return;
    pending.add(p);
    trigger();
  }, { ignore });

  const onStop = async () => {
    if (stopping) process.exit(130); // a second Ctrl+C: Playwright still ends the browser on exit
    stopping = true;
    trigger.cancel();
    watcher.close();
    note('Stopping: the server, the browser and the watchers.');
    // Everything this process started, listed before it is stopped: a browser helper or a server's
    // child that is still on its way out when its parent has gone is waited for (or ended) too.
    const tree = await descendants(process.pid);
    await stop().catch(() => {});
    if (running) await until(running, 10_000);
    await killPids(tree);
    process.off('SIGINT', onStop);
    process.off('SIGTERM', onStop);
    process.off('message', onMessage);
    finish();
  };
  const onMessage = (m) => m === STOP_MESSAGE && onStop();
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);
  if (process.channel) process.on('message', onMessage);

  // The first run at once; changes during it queue the next.
  if (entry && !existsSync(entry)) note(`Waiting for ${shown(entry)} (build it, or give --watch the right paths).`);
  pending.add(entry ?? resolve(paths[0]));
  kick();
  return done;
}
