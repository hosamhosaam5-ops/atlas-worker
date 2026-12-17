import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// CEO cycle 18 (2026-12-17): Gemini CLI extension gallery discovery.
// The gallery crawls public repos carrying the `gemini-cli-extension`
// topic and a root gemini-extension.json; this guards the manifest shape
// (name rules, remote Streamable HTTP endpoint, no trust bypass) so a
// future edit cannot silently break the listing or overstate the offer.
const manifest = JSON.parse(readFileSync(new URL('../gemini-extension.json', import.meta.url), 'utf8'));

test('gemini extension manifest is gallery-shaped', () => {
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length > 40);
  const server = manifest.mcpServers.atlas;
  assert.equal(server.httpUrl, 'https://atlas-worker.hosamhosaam5.workers.dev/mcp/public');
  assert.equal(server.trust, undefined, 'extensions must not request trust bypass');
  assert.equal(server.command, undefined, 'remote server only, no local command');
});

test('gemini extension context file exists and states honest limits', () => {
  assert.equal(manifest.contextFileName, 'GEMINI.md');
  const contextPath = new URL('../GEMINI.md', import.meta.url);
  assert.ok(existsSync(contextPath));
  const context = readFileSync(contextPath, 'utf8');
  assert.match(context, /No SMTP probe/);
  assert.match(context, /Never pay without the user's explicit approval/);
  assert.match(context, /0\.008/);
});
