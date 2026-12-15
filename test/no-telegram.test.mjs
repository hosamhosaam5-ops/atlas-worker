import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL } from '../src/mcp/tools-registry.js';
import { founderGate, founderIdentityHash } from '../src/core/founder-gate.js';

// Founder order 2026-12-15: Telegram cancelled entirely, Muse appointed
// CEO/developer, founder channel = Muse chat. These tests pin the removal
// so Telegram cannot silently creep back. Route-level 410 + health checks
// live in test/m6a.routes.test.mjs (real Worker).
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('no Telegram config in wrangler.toml vars', () => {
  const wrangler = read('wrangler.toml');
  assert.doesNotMatch(wrangler, /^TELEGRAM_PROVIDER\s*=/m);
  assert.doesNotMatch(wrangler, /^FOUNDER_CHAT_ID\s*=/m);
  assert.match(wrangler, /^FOUNDER_OAUTH_SUB\s*=/m);
});

test('no bot API calls or Telegram provider in src', () => {
  for (const f of ['src/index.ts', 'src/core/outbox.js', 'src/core/critical-alerts.js',
    'src/ceo/pipeline.js', 'src/bridges/chatgpt.js', 'src/orders/x402-recovery-alert.js',
    'src/crons/dailyReport.js', 'src/crons/revenueWatch.js', 'src/crons/telegraphMonitor.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /api\.telegram\.org/, f);
    assert.doesNotMatch(src, /getTelegramProvider|TELEGRAM_BOT_TOKEN|TELEGRAM_WEBHOOK_SECRET|FOUNDER_CHAT_ID/, f);
  }
});

test('health is truthful: telegram REMOVED, founder channel muse_chat', () => {
  const index = read('src/index.ts');
  assert.match(index, /telegram: 'REMOVED'/);
  assert.match(index, /founder_channel: 'muse_chat'/);
  assert.match(index, /alerts: 'durable_log_only'/);
  assert.match(index, /TELEGRAM_REMOVED.*410|410.*TELEGRAM_REMOVED/s);
});

test('Telegram-only MCP tool removed; execute_ceo kept founder-gated', () => {
  assert.ok(!MCP_TOOLS.some(t => t.name === 'replay_pending_events'));
  assert.ok(!('replay_pending_events' in REQUIRED_SCOPE_BY_TOOL));
  assert.equal(REQUIRED_SCOPE_BY_TOOL.execute_ceo, 'mcp:execute');
});

test('founder gate rejects legacy telegram source, accepts muse_chat', async () => {
  const env = { FOUNDER_IDENTITY: 'founder-test' };
  const id = await founderIdentityHash(env);
  const update = source => ({ __source: source, message: { from: { id }, text: 'hi' } });
  assert.equal((await founderGate(env, update('telegram'))).allowed, false);
  assert.equal((await founderGate(env, update('muse_chat'))).allowed, true);
  assert.equal((await founderGate({}, update('muse_chat'))).allowed, false);
});
