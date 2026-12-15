// Wave 1 hardening (founder-approved batch, 2026-12-14) + founder gate
// rewired 2026-12-15 (Telegram cancelled): CSV formula-injection
// neutralization, exact BigInt payment
// amount comparison, and money-constant deduplication with unchanged values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { founderGate, founderIdentityHash, getFounderIdentity } from '../src/core/founder-gate.js';
import { neutralizeCsvFormula } from '../src/core/csv-safety.js';
import { ATLAS_PAY_TO_WALLET, BASE_USDC_CONTRACT, usdcToBaseUnits, baseUnitsToUsdc } from '../src/core/money.js';
import { buildCleanCSV } from '../src/orders/intake.js';
import { serializeCsv } from '../src/data-cleaning/engine.js';
import { evaluatePayment, WALLET, USDC_CONTRACT } from '../src/orders/payment.js';

const founderEnv = { FOUNDER_OAUTH_SUB: 'founder-sub-test' };
const founderUpdate = async (source, env = founderEnv) => ({
  __source: source,
  message: { message_id: 1, from: { id: await founderIdentityHash(env) }, chat: { id: 'founder' }, text: 'hi' },
});

test('founder gate allows only authenticated founder surfaces with matching identity hash', async () => {
  for (const source of ['bridge', 'mcp', 'muse_chat']) {
    assert.equal((await founderGate(founderEnv, await founderUpdate(source))).allowed, true, source);
  }
  // Legacy Telegram source is rejected even with the right identity.
  assert.equal((await founderGate(founderEnv, await founderUpdate('telegram'))).allowed, false);
  assert.equal((await founderGate(founderEnv, { message: { text: 'hi' } })).allowed, false);
  const wrong = await founderUpdate('bridge', { FOUNDER_OAUTH_SUB: 'someone-else' });
  assert.equal((await founderGate(founderEnv, wrong)).allowed, false);
});

test('founder gate fails closed when founder identity is missing; FOUNDER_IDENTITY overrides', async () => {
  assert.deepEqual(await founderGate({}, await founderUpdate('bridge')),
    { allowed: false, reason: 'FOUNDER_IDENTITY_NOT_CONFIGURED' });
  assert.equal(getFounderIdentity({ FOUNDER_IDENTITY: ' override ', FOUNDER_OAUTH_SUB: 'sub' }), 'override');
  assert.equal(getFounderIdentity({ FOUNDER_OAUTH_SUB: 'sub' }), 'sub');
  assert.equal(getFounderIdentity({}), '');
});

test('csv formula injection is neutralized in string cells only', () => {
  for (const evil of ['=2+5', '+2+5', '-2+5', '@SUM(A1:A9)', '  =HYPERLINK("x")', '\t=cmd']) {
    assert.equal(neutralizeCsvFormula(evil), "'" + evil);
  }
  assert.equal(neutralizeCsvFormula('normal text'), 'normal text');
  assert.equal(neutralizeCsvFormula('a=b'), 'a=b');
  assert.equal(neutralizeCsvFormula(-5), -5);
  assert.equal(neutralizeCsvFormula(null), null);

  const main = new TextDecoder().decode(buildCleanCSV([{ name: '=2+5', amount: -5, note: '@x' }]));
  assert.match(main, /'=2\+5/);
  assert.match(main, /,-5,/);
  assert.match(main, /,'@x/);

  const dc = new TextDecoder().decode(serializeCsv([{ name: '=2+5', amount: -5 }]));
  assert.match(dc, /'=2\+5/);
  assert.match(dc, /,-5/);
});

test('usdc amount conversion is exact BigInt, never float', () => {
  assert.equal(usdcToBaseUnits(15), 15000000n);
  assert.equal(usdcToBaseUnits('0.01'), 10000n);
  assert.equal(usdcToBaseUnits('0.1') + usdcToBaseUnits('0.2'), usdcToBaseUnits('0.3'));
  assert.equal(usdcToBaseUnits('1.000001'), 1000001n);
  assert.throws(() => usdcToBaseUnits('0.0000001'), /PRECISION/);
  assert.throws(() => usdcToBaseUnits('-1'), /INVALID_USDC_AMOUNT/);
  assert.equal(baseUnitsToUsdc(15000000n), '15');
  assert.equal(baseUnitsToUsdc(10000n), '0.01');
  assert.equal(baseUnitsToUsdc(1n), '0.000001');
});

function receiptWithTransfers(baseUnitsList) {
  const topic0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const walletTopic = '0x' + ATLAS_PAY_TO_WALLET.toLowerCase().replace('0x', '').padStart(64, '0');
  return {
    result: {
      status: '0x1',
      logs: baseUnitsList.map(units => ({
        address: BASE_USDC_CONTRACT,
        topics: [topic0, '0x' + '0'.repeat(64), walletTopic],
        data: '0x' + units.toString(16),
      })),
    },
  };
}
const meta = { wallet: ATLAS_PAY_TO_WALLET, usdc_contract: BASE_USDC_CONTRACT, expected_amount: 15 };

test('payment gate compares exact base units (one unit short fails)', () => {
  assert.equal(evaluatePayment(receiptWithTransfers([15000000n]), meta).payment_status, 'PAID');
  assert.equal(evaluatePayment(receiptWithTransfers([14999999n]), meta).payment_status, 'AMOUNT_MISMATCH');
  // Split transfers sum exactly in BigInt.
  assert.equal(evaluatePayment(receiptWithTransfers([10000000n, 5000000n]), meta).payment_status, 'PAID');
  assert.equal(evaluatePayment(receiptWithTransfers([15000001n]), meta).payment_detail, 'paid_usdc=15.000001');
});

test('money constants deduplicated with effective values unchanged', async () => {
  // Effective production values are exactly what shipped before Wave 1.
  assert.equal(ATLAS_PAY_TO_WALLET.toLowerCase(), '0x59ea688b36464133e71873d8bee8fcb3bc369383');
  assert.equal(BASE_USDC_CONTRACT.toLowerCase(), '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913');
  assert.equal(WALLET, ATLAS_PAY_TO_WALLET);
  assert.equal(USDC_CONTRACT, BASE_USDC_CONTRACT);
  // wrangler.toml production recipient still matches the code constant.
  const wrangler = await readFile(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const configured = wrangler.match(/ATLAS_WALLET_ADDRESS\s*=\s*"(0x[0-9a-fA-F]{40})"/)[1];
  assert.equal(configured.toLowerCase(), ATLAS_PAY_TO_WALLET.toLowerCase());
});
