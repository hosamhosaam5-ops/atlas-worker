// Token & wallet safety tests (cycle 122 product #2): public Base RPC
// + Sourcify/Blockscout + bytecode selector scan, heuristic verdict
// with evidence, failed/invalid reads never charged. Network mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateTokenSafetyInput, tokenSafety, truncateTokenSafetyResult,
  scanBytecodeSelectors, minimalProxyImplementation, decodeAbiString,
  formatUnits, verdictFromScore, normalizeAddress,
} from '../src/verify/tokensafety.js';

const TOKEN = '0x1111111111111111111111111111111111111111';
const IMPL = '0x2222222222222222222222222222222222222222';
const OWNER = '0x3333333333333333333333333333333333333333';
const WALLET = '0x4444444444444444444444444444444444444444';
const ZERO = '0x0000000000000000000000000000000000000000';

const word = (hex) => hex.padStart(64, '0');
const uintWord = (n) => '0x' + word(BigInt(n).toString(16));
const addrWord = (addr) => '0x' + word(addr.slice(2));
function stringResult(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return '0x' + word('20') + word(bytes.length.toString(16)) + hex.padEnd(Math.ceil(hex.length / 64) * 64, '0');
}

// Scenario-driven mock: RPC batch + Sourcify + Blockscout.
function mockFetch(scenario = {}) {
  const s = {
    code: '0x6080604052', implCode: '0x6080604052',
    name: 'Clean Token', symbol: 'CLN', decimals: 18,
    totalSupply: 1000000n * 10n ** 18n, owner: ZERO, paused: false,
    implementation: null, sourcify: 'exact_match', blockscoutVerified: null,
    holders: null, walletCode: '0x', walletTx: 7, rpcDown: false,
    ...scenario,
  };
  return async (url, init = {}) => {
    const u = String(url);
    if (u.includes('sourcify.dev')) {
      if (s.sourcify === 'exact_match') {
        return Response.json({ match: 'exact_match', verifiedAt: '2026-01-01T00:00:00Z' });
      }
      if (s.sourcify === 'none') {
        return Response.json({ match: null }, { status: 404 });
      }
      return new Response('blocked', { status: 403 });
    }
    if (u.includes('base.blockscout.com')) {
      if (u.includes('/holders')) {
        if (s.holders) return Response.json({ items: s.holders.map((v) => ({ value: String(v) })) });
        return new Response('forbidden', { status: 403 });
      }
      if (s.blockscoutVerified === null) return new Response('forbidden', { status: 403 });
      return Response.json({ is_verified: s.blockscoutVerified });
    }
    // JSON-RPC single calls (parallel), batch tolerated
    if (s.rpcDown) throw new Error('network down');
    const parsed = JSON.parse(init.body);
    const calls = Array.isArray(parsed) ? parsed : [parsed];
    const results = calls.map((call) => {
      const { method, params } = call;
      let result = '0x';
      let error = null;
      if (method === 'eth_chainId') result = '0x2105';
      else if (method === 'eth_getCode') {
        const addr = params[0].toLowerCase();
        result = addr === TOKEN ? s.code
          : addr === IMPL ? s.implCode
            : addr === WALLET ? s.walletCode : '0x';
      } else if (method === 'eth_getStorageAt') result = uintWord(0);
      else if (method === 'eth_getTransactionCount') result = '0x' + s.walletTx.toString(16);
      else if (method === 'eth_getBalance') result = uintWord(1500000000000000000n);
      else if (method === 'eth_call') {
        const data = params[0].data;
        const selector = data.slice(0, 10);
        if (selector === '0x06fdde03') result = s.name === null ? '0x' : stringResult(s.name);
        else if (selector === '0x95d89b41') result = s.symbol === null ? '0x' : stringResult(s.symbol);
        else if (selector === '0x313ce567') result = s.decimals === null ? '0x' : uintWord(s.decimals);
        else if (selector === '0x18160ddd') result = s.totalSupply === null ? '0x' : uintWord(s.totalSupply);
        else if (selector === '0x8da5cb5b') result = s.owner === null ? '0x' : addrWord(s.owner);
        else if (selector === '0x5c975abb') result = s.paused === null ? '0x' : uintWord(s.paused ? 1 : 0);
        else if (selector === '0x5c60da1b') {
          if (s.implementation) result = addrWord(s.implementation);
          else error = { code: -32000, message: 'execution reverted' };
        } else if (selector === '0xf851a440') error = { code: -32000, message: 'execution reverted' };
        else if (selector === '0x70a08231') result = uintWord(2500000n); // 2.5 USDC / token units
        else error = { code: -32000, message: 'execution reverted' };
      }
      return error
        ? { jsonrpc: '2.0', id: call.id, error }
        : { jsonrpc: '2.0', id: call.id, result };
    });
    return Response.json(Array.isArray(parsed) ? results : results[0]);
  };
}

test('validation: token and/or wallet, alias kind, invalid refused', () => {
  assert.deepEqual(validateTokenSafetyInput({ token_address: TOKEN.toUpperCase().replace('0X', '0x') }).input,
    { token_address: TOKEN });
  assert.equal(validateTokenSafetyInput({ wallet_address: WALLET }).ok, true);
  assert.equal(validateTokenSafetyInput({ token_address: TOKEN, wallet_address: WALLET }).ok, true);
  assert.deepEqual(validateTokenSafetyInput({ address: WALLET, kind: 'wallet' }).input, { wallet_address: WALLET });
  assert.deepEqual(validateTokenSafetyInput({ address: TOKEN }).input, { token_address: TOKEN });
  assert.equal(validateTokenSafetyInput({}).ok, false);
  assert.equal(validateTokenSafetyInput({ token_address: '0x123' }).ok, false);
  assert.equal(validateTokenSafetyInput({ token_address: ZERO }).ok, false);
  assert.equal(validateTokenSafetyInput({ token_address: 'not-an-address' }).ok, false);
  assert.equal(validateTokenSafetyInput({ token_address: TOKEN, extra: 1 }).ok, false);
  assert.equal(validateTokenSafetyInput({ address: TOKEN, token_address: TOKEN }).ok, false);
  assert.equal(normalizeAddress('0xZZZZ111111111111111111111111111111111111'), null);
});

test('helpers: abi string, units, selector scan, minimal proxy, verdict bands', () => {
  assert.equal(decodeAbiString(stringResult('USD Coin')), 'USD Coin');
  assert.equal(decodeAbiString('0x' + Buffer.from('USDC').toString('hex').padEnd(64, '0')), 'USDC');
  assert.equal(decodeAbiString('0x'), null);
  assert.equal(formatUnits(2500000n, 6), '2.5');
  assert.equal(formatUnits(1000000n, 6), '1');
  const found = scanBytecodeSelectors('0x600040c10f1960008456cb59');
  assert.deepEqual(found.map((f) => f.signature), ['mint(address,uint256)', 'pause()']);
  assert.equal(minimalProxyImplementation(
    '0x363d3d373d3d3d363d73' + IMPL.slice(2) + '5af43d82803e903d91602b57fd5bf3'), IMPL);
  assert.equal(verdictFromScore(100), 'SAFE');
  assert.equal(verdictFromScore(75), 'SAFE');
  assert.equal(verdictFromScore(74), 'CAUTION');
  assert.equal(verdictFromScore(45), 'CAUTION');
  assert.equal(verdictFromScore(44), 'AVOID');
});

test('clean verified renounced token scores SAFE with evidence', async () => {
  const result = await tokenSafety(mockFetch(), { token_address: TOKEN });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'SAFE');
  assert.equal(result.score, 100);
  assert.equal(result.token.name, 'Clean Token');
  assert.equal(result.token.symbol, 'CLN');
  assert.equal(result.token.owner_renounced, true);
  assert.equal(result.token.is_proxy, false);
  assert.equal(result.token.source_verified, true);
  assert.equal(result.token.holder_concentration.known, false); // honest unknown
  const holders = result.checks.find((c) => c.id === 'holder_concentration');
  assert.equal(holders.status, 'unknown');
  assert.match(result.disclaimer, /Not financial advice/);
  assert.match(result.disclaimer, /not a safety guarantee/);
  for (const c of result.checks) assert.ok(c.evidence && typeof c.evidence === 'object', c.id);
});

test('centrally controlled proxy token (USDC-like) scores CAUTION, not SAFE', async () => {
  const result = await tokenSafety(mockFetch({
    code: '0x60003659cfe660005c60da1b', // upgradeTo + implementation
    implCode: '0x600040c10f196000f9f92be460008456cb59', // mint + blacklist + pause
    implementation: IMPL, owner: OWNER, name: 'USD Coin', symbol: 'USDC', decimals: 6,
  }), { token_address: TOKEN });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'CAUTION');
  assert.equal(result.score, 50); // proxy 10 + owner 10 + mint 20 + pause/blacklist 10
  assert.equal(result.token.is_proxy, true);
  assert.equal(result.token.implementation, IMPL);
  assert.equal(result.token.owner, OWNER);
  assert.ok(result.token.risky_selectors.mint.some((s) => s.signature === 'mint(address,uint256)'));
  assert.ok(result.reasons.some((r) => /Upgradeable proxy/.test(r)));
  assert.ok(result.reasons.some((r) => /Mint function/.test(r)));
});

test('unverified mint/blacklist/fee/withdraw token scores AVOID', async () => {
  const result = await tokenSafety(mockFetch({
    code: '0x40c10f19f9f92be469fe0e2d3ccfd60b', // mint + blacklist + setFee + withdraw
    owner: OWNER, sourcify: 'none', blockscoutVerified: false,
  }), { token_address: TOKEN });
  assert.equal(result.verdict, 'AVOID');
  assert.ok(result.score < 45);
  assert.equal(result.token.source_verified, false);
  assert.ok(result.reasons.some((r) => /not verified/.test(r)));
});

test('paused token is a fail check with heavy deduction', async () => {
  const result = await tokenSafety(mockFetch({
    code: '0x8456cb59', paused: true, owner: OWNER,
  }), { token_address: TOKEN });
  const paused = result.checks.find((c) => c.id === 'paused_now');
  assert.equal(paused.status, 'fail');
  assert.ok(result.reasons.some((r) => /paused\(\) = true/.test(r)));
  assert.equal(result.token.paused, true);
});

test('non-ERC20 contract and zero supply are flagged', async () => {
  const result = await tokenSafety(mockFetch({
    name: null, symbol: null, decimals: null, totalSupply: null, owner: null, paused: null,
    sourcify: 'none', blockscoutVerified: false,
  }), { token_address: TOKEN });
  assert.equal(result.checks.find((c) => c.id === 'erc20_interface').status, 'fail');
  assert.equal(result.verdict, 'AVOID');
});

test('holder concentration from public API: top10 over 80% fails', async () => {
  const supply = 1000n;
  const result = await tokenSafety(mockFetch({
    totalSupply: supply, decimals: 0,
    holders: [500n, 400n, 10n, 10n],
  }), { token_address: TOKEN });
  assert.equal(result.token.holder_concentration.known, true);
  assert.equal(result.token.holder_concentration.top10_share_pct, 92);
  assert.equal(result.checks.find((c) => c.id === 'holder_concentration').status, 'fail');
});

test('not-a-contract and RPC-down reads are ok:false and free', async () => {
  const eoa = await tokenSafety(mockFetch({ code: '0x' }), { token_address: TOKEN });
  assert.equal(eoa.ok, false);
  assert.equal(eoa.error, 'NOT_A_CONTRACT');
  assert.equal(eoa.charged, false);
  const down = await tokenSafety(mockFetch({ rpcDown: true }), { token_address: TOKEN });
  assert.equal(down.ok, false);
  assert.equal(down.error, 'UPSTREAM_UNAVAILABLE');
  assert.equal(down.charged, false);
});

test('wallet mode: EOA with activity, balances; contract wallet caution', async () => {
  const eoa = await tokenSafety(mockFetch(), { wallet_address: WALLET });
  assert.equal(eoa.ok, true);
  assert.equal(eoa.wallet.kind, 'eoa');
  assert.equal(eoa.wallet.tx_count, 7);
  assert.equal(eoa.wallet.eth_balance, '1.5');
  assert.equal(eoa.wallet.usdc_balance, '2.5');
  assert.equal(eoa.verdict, 'SAFE');

  const contract = await tokenSafety(
    mockFetch({ walletCode: '0x60806040', walletTx: 0 }), { wallet_address: WALLET });
  assert.equal(contract.wallet.kind, 'contract');
  assert.equal(contract.verdict, 'CAUTION');
});

test('token + wallet together: verdict from token, wallet token balance included', async () => {
  const result = await tokenSafety(mockFetch(), { token_address: TOKEN, wallet_address: WALLET });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'SAFE');
  assert.equal(result.wallet.kind, 'eoa');
  assert.ok(result.wallet.token_balance !== null);
});

test('preview truncation keeps verdict/score/top reasons only', async () => {
  const full = await tokenSafety(mockFetch({
    code: '0x40c10f19', owner: OWNER, sourcify: 'none', blockscoutVerified: false,
  }), { token_address: TOKEN });
  const preview = truncateTokenSafetyResult(full);
  assert.equal(preview.verdict, full.verdict);
  assert.equal(preview.score, full.score);
  assert.ok(preview.checks.length <= 5);
  assert.ok(preview.reasons.length <= 3);
  assert.match(preview.note, /0\.008 USDC/);
  assert.match(preview.note, /not financial advice/);
});
