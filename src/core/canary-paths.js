// Canary paths (founder order 2027-01-01, after Trapman audit).
// Lightweight scanner tripwires for a Cloudflare Worker: common probe
// paths that are never real Atlas routes answer a plain generic 404
// (identical to any unknown path, no fake data, no credentials, no
// hints) and emit one bounded structured log line. Logging is capped
// per isolate per minute so a scan flood cannot turn into log cost;
// past the cap the 404 still answers, silently. No IP, no headers,
// no query string is recorded: path and method only.
import { logStructured } from './ops.js';

export const CANARY_PATHS = new Set([
  '/.env',
  '/.env.local',
  '/.env.production',
  '/.git/config',
  '/.git/head',
  '/.svn/entries',
  '/.aws/credentials',
  '/wp-admin',
  '/wp-admin/',
  '/wp-login.php',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/phpmyadmin/',
  '/config.php',
  '/backup.sql',
  '/actuator/env',
  '/server-status',
]);

const LOG_LIMIT_PER_MINUTE = 20;
let logWindowStart = 0;
let logCount = 0;

export function isCanaryPath(pathname) {
  if (typeof pathname !== 'string') return false;
  let decoded = pathname;
  try { decoded = decodeURIComponent(pathname); } catch { /* keep raw */ }
  return CANARY_PATHS.has(decoded.toLowerCase());
}

// Returns a generic 404 Response for canary paths, or null so real
// routing continues untouched. `log` is injectable for tests.
export function handleCanaryPath(request, pathname, log = logStructured) {
  if (!isCanaryPath(pathname)) return null;
  const now = Date.now();
  if (now - logWindowStart >= 60_000) { logWindowStart = now; logCount = 0; }
  if (logCount < LOG_LIMIT_PER_MINUTE) {
    logCount += 1;
    log('warn', 'atlas_canary_path_hit', { path: pathname.toLowerCase(), method: request.method });
  }
  return new Response(JSON.stringify({ ok: false, error: 'not found' }), {
    status: 404,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
