// Diagnostic preload, used once to learn which header carries the real client address behind
// Render's proxy (so TRIPCANVAS_CLIENT_IP_HEADER / TRIPCANVAS_PROXY_HOPS can be set correctly).
// Logs the forwarding headers of the first 20 requests to /health, then stays silent.
// Not used in normal operation:  node --import ./infra/render/forwarded-probe.mjs backend/dist/index.js --http
import http from 'node:http';

let left = 20;
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === 'request' && left > 0 && req.url?.startsWith('/health')) {
    left -= 1;
    const pick = ['x-forwarded-for', 'true-client-ip', 'cf-connecting-ip', 'x-real-ip', 'x-forwarded-proto', 'host'];
    const seen = Object.fromEntries(pick.filter((h) => req.headers[h]).map((h) => [h, req.headers[h]]));
    console.error(`forwarded-probe ${JSON.stringify({ ...seen, socket: req.socket.remoteAddress })}`);
  }
  return emit.call(this, event, req, ...rest);
};
