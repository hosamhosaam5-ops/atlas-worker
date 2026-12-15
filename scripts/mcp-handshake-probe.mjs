#!/usr/bin/env node
// Opt-in authenticated MCP handshake probe (PR #104, implemented in the
// development wave 2026-12-15 as a script instead of a workflow-only bash
// block, so it runs identically locally and in CI).
//
// Behavior:
//   * Looks for a bearer token in ATLAS_MCP_ACCESS_TOKEN, then
//     MCP_ACCESS_TOKEN, then MCP_BEARER_TOKEN (first non-empty wins).
//   * No token: prints that an interactive OAuth flow / configured token is
//     still required and exits 0. No credential is created or changed.
//   * With a token: POSTs initialize, notifications/initialized, tools/list
//     to <ATLAS_MCP_BASE_URL|https://atlas-worker.hosamhosaam5.workers.dev>/mcp
//     and, if a `health` tool is advertised, calls that read-only tool only.
//   * The token value is NEVER printed, logged, or written to disk. Only the
//     env var NAME it came from is reported.
//   * Read-only: no writes, payments, deployment, or product activation.
//     This is a probe, not an OAuth client creation flow.
//
// Usage: npm run probe:mcp   (token supplied via environment / CI secret)

export const TOKEN_ENV_NAMES = ['ATLAS_MCP_ACCESS_TOKEN', 'MCP_ACCESS_TOKEN', 'MCP_BEARER_TOKEN'];
export const DEFAULT_BASE_URL = 'https://atlas-worker.hosamhosaam5.workers.dev';

export function pickToken(env = {}) {
  for (const name of TOKEN_ENV_NAMES) {
    const value = typeof env[name] === 'string' ? env[name].trim() : '';
    if (value) return { name, value };
  }
  return null;
}

function parseMcpBody(text) {
  const raw = String(text || '');
  if (/^event:|^data:/m.test(raw)) {
    const data = raw.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
    for (let i = data.length - 1; i >= 0; i--) {
      try { return JSON.parse(data[i]); } catch { /* keep looking */ }
    }
  }
  try { return JSON.parse(raw); } catch { return null; }
}

export async function runProbe({ env = {}, fetchFn = fetch, log = console.log } = {}) {
  const picked = pickToken(env);
  if (!picked) {
    log('BLOCKED: no test access token found under ATLAS_MCP_ACCESS_TOKEN, MCP_ACCESS_TOKEN, or MCP_BEARER_TOKEN.');
    log('An interactive OAuth flow or a configured token secret is still required; no credential was created or changed.');
    return { ok: true, skipped: true, reason: 'NO_TOKEN' };
  }
  const base = String(env.ATLAS_MCP_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  log(`Using configured test token from env name: ${picked.name} (value suppressed)`);
  const headers = {
    authorization: `Bearer ${picked.value}`,
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
  };
  const call = async (payload, extraHeaders = {}) => {
    const res = await fetchFn(`${base}/mcp`, {
      method: 'POST',
      headers: { ...headers, ...extraHeaders },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    return { status: res.status, sessionId: res.headers.get('mcp-session-id'), body: parseMcpBody(text) };
  };

  const init = await call({
    jsonrpc: '2.0', id: 'atlas-mcp-init-readonly', method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'atlas-authenticated-probe', version: '1.0.0' } },
  });
  log(`Authenticated MCP initialize HTTP=${init.status}`);
  if (init.status !== 200 || init.body?.jsonrpc !== '2.0' || typeof init.body?.result?.protocolVersion !== 'string') {
    log('FAIL: authenticated initialize did not return a valid JSON-RPC result; token may be expired, invalid, or lack required audience/scope.');
    return { ok: false, stage: 'initialize', http_status: init.status };
  }
  log('PASS: authenticated initialize returned a valid JSON-RPC result.');
  const sessionHeaders = init.sessionId ? { 'mcp-session-id': init.sessionId } : {};
  if (init.sessionId) log('MCP session identifier received (value suppressed).');

  const notif = await call({ jsonrpc: '2.0', method: 'notifications/initialized' }, sessionHeaders);
  log(`Initialized notification HTTP=${notif.status}`);
  if (notif.status !== 200 && notif.status !== 202) {
    log('FAIL: MCP initialized notification was not accepted.');
    return { ok: false, stage: 'notifications/initialized', http_status: notif.status };
  }

  const list = await call({ jsonrpc: '2.0', id: 'atlas-mcp-tools-list-readonly', method: 'tools/list', params: {} }, sessionHeaders);
  log(`MCP tools/list HTTP=${list.status}`);
  const tools = list.body?.result?.tools;
  if (list.status !== 200 || !Array.isArray(tools)) {
    log('FAIL: tools/list did not return a valid JSON-RPC result.');
    return { ok: false, stage: 'tools/list', http_status: list.status };
  }
  log(`PASS: authenticated MCP tools/list returned a valid JSON-RPC result; tool_count=${tools.length}.`);

  let health = null;
  if (tools.some((t) => t?.name === 'health')) {
    const res = await call(
      { jsonrpc: '2.0', id: 'atlas-mcp-health-readonly', method: 'tools/call', params: { name: 'health', arguments: {} } },
      sessionHeaders,
    );
    log(`MCP read-only health call HTTP=${res.status}`);
    health = res.status === 200 && res.body?.result?.isError !== true;
    log(health ? 'PASS: read-only health tool call succeeded.' : 'FAIL: read-only health tool call did not succeed.');
    if (!health) return { ok: false, stage: 'health', http_status: res.status, tool_count: tools.length };
  }
  return { ok: true, skipped: false, tool_count: tools.length, health_checked: health !== null };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  runProbe({ env: process.env })
    .then((result) => { process.exitCode = result.ok ? 0 : 1; })
    .catch((err) => {
      // Never echo request headers or the token; message only.
      console.log(`FAIL: probe error: ${String(err?.message || err).slice(0, 300)}`);
      process.exitCode = 1;
    });
}
