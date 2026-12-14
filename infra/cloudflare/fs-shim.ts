// Stand-in for node:fs inside the Worker: server.ts reads the built view with readFileSync, and
// that is the only file the server reads once data.ts is swapped out (see data-inline.ts).
// @ts-expect-error virtual module from build.mjs
import viewHtml from 'virtual:tripcanvas-view';
import { VIEW_PATH } from './data-inline.js';

export function readFileSync(path: string): string {
  if (path === VIEW_PATH) return viewHtml as string;
  throw new Error(`no file system in the Worker: ${path}`);
}

export function existsSync(path: string): boolean {
  return path === VIEW_PATH;
}
