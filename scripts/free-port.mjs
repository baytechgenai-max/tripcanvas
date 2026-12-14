// A TCP port that is free right now, for child servers that need a concrete --port.
// The OS picks it (listen on port 0), so parallel runs of the e2e or the demo cannot collide the
// way fixed ports did. There is a short gap between closing this probe and the child binding the
// port, so callers also restart the child on a new port if it exits early (see startServer).
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

export function freePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, host, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/**
 * Start the built MCP server over HTTP on a free port and wait for /health. If the server exits
 * before it is healthy (most likely another process took the port in the gap), try a new port.
 * Resolves to { child, port, url }.
 */
export async function startServer(serverPath, { env = process.env, attempts = 3, host = '127.0.0.1' } = {}) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    const port = await freePort(host);
    const url = `http://${host}:${port}`;
    const child = spawn(process.execPath, [serverPath, '--http', '--port', String(port), '--host', host], { stdio: 'ignore', env });
    let exited = false;
    child.once('exit', () => (exited = true));
    for (let t = 0; t < 100 && !exited; t++) {
      try {
        if ((await fetch(`${url}/health`)).ok && !exited) return { child, port, url };
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill();
    lastError = new Error(exited ? `the MCP server exited on port ${port}` : `the MCP server did not answer on port ${port}`);
  }
  throw lastError;
}
