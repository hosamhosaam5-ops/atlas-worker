// ATLAS Token & Wallet Safety Check (cycle 122 product #2, founder
// batch order 2026-12-31): pre-trade heuristic verdict for one Base
// token contract and/or wallet address, from public data only.
//
// Sources (all public, no API key):
// - Base public JSON-RPC (mainnet.base.org, base.drpc.org fallback):
//   eth_getCode, eth_call (name/symbol/decimals/totalSupply/owner/
//   paused/implementation/admin/balanceOf), EIP-1967 proxy storage
//   slots, eth_getBalance, eth_getTransactionCount.
// - Sourcify API v2 (source verification match) and Blockscout Base
//   API v2 (verification + holder list) when it answers; a blocked or
//   failed explorer read is reported unknown, never invented.
// - Own bytecode selector scan for risky functions (mint, pause,
//   blacklist, fee/limit setters, proxy upgrade, withdraw/rescue).
//   Selector presence in bytecode does not prove the function is
//   reachable or who may call it; evidence says so.
//
// Honesty contract:
// - Verdict SAFE/CAUTION/AVOID is a heuristic over the checks below,
//   with per-check evidence and reasons. It is NOT financial advice
//   and never a safety guarantee: liquidity, market, holder intent,
//   and off-chain issuer behaviour are not measured here. A centrally
//   controlled token (upgradeable proxy, live owner, mint/pause/
//   blacklist) scores CAUTION even when it is a well-known asset,
//   because those controls are real pre-trade facts.
// - Holder/liquidity concentration is reported only when a public
//   API returns it without a key; otherwise unknown.
// - Invalid addresses, non-contract token addresses, and upstream
//   RPC failure return ok:false and are run BEFORE settlement by the
//   paid handler, so they are never charged. Inputs are not stored.

import { BASE_USDC_CONTRACT } from '../core/money.js';

export const TOKEN_SAFETY_LIMITS = Object.freeze({
  preview_checks: 5,
  rpc_timeout_ms: 8_000,
  explorer_timeout_ms: 6_000,
});

export const BASE_RPC_ENDPOINTS = Object.freeze([
  // PublicNode first: mainnet.base.org answers 403 (Cloudflare bot
  // rule) to Worker egress and to throttled IPs; it stays as fallback
  // together with drpc. All are public, no-key endpoints.
  'https://base-rpc.publicnode.com',
  'https://mainnet.base.org',
  'https://base.drpc.org',
]);
export const BASE_CHAIN_ID = 8453;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

// EIP-1967 slots: keccak256("eip1967.proxy.implementation") - 1, etc.
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const ADMIN_SLOT = '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335f9a72aeaee59ff6cb3582b35133d50';

// Function selectors (first 4 bytes of keccak256(signature)), grouped
// by the control they imply. Verified against known ERC-20 selectors.
export const RISKY_SELECTORS = Object.freeze([
  // minting
  { selector: '40c10f19', signature: 'mint(address,uint256)', group: 'mint' },
  { selector: 'a0712d68', signature: 'mint(uint256)', group: 'mint' },
  { selector: '1249c58b', signature: 'mint()', group: 'mint' },
  // pause / blacklist / trading switches
  { selector: '8456cb59', signature: 'pause()', group: 'pause_blacklist' },
  { selector: '3f4ba83a', signature: 'unpause()', group: 'pause_blacklist' },
  { selector: 'f9f92be4', signature: 'blacklist(address)', group: 'pause_blacklist' },
  { selector: '9cfe42da', signature: 'addBlacklist(address)', group: 'pause_blacklist' },
  { selector: '44337ea1', signature: 'addToBlacklist(address)', group: 'pause_blacklist' },
  { selector: '153b0d1e', signature: 'setBlacklist(address,bool)', group: 'pause_blacklist' },
  { selector: 'fe575a87', signature: 'isBlacklisted(address)', group: 'pause_blacklist' },
  { selector: 'c2e5ec04', signature: 'setTradingEnabled(bool)', group: 'pause_blacklist' },
  { selector: '8a8c523c', signature: 'enableTrading()', group: 'pause_blacklist' },
  { selector: 'e01af92c', signature: 'setSwapEnabled(bool)', group: 'pause_blacklist' },
  // fee / limit setters
  { selector: '69fe0e2d', signature: 'setFee(uint256)', group: 'fee_limits' },
  { selector: '0b78f9c0', signature: 'setFees(uint256,uint256)', group: 'fee_limits' },
  { selector: '061c82d0', signature: 'setTaxFeePercent(uint256)', group: 'fee_limits' },
  { selector: '8ee88c53', signature: 'setLiquidityFeePercent(uint256)', group: 'fee_limits' },
  { selector: '437823ec', signature: 'excludeFromFee(address)', group: 'fee_limits' },
  { selector: 'ec28438a', signature: 'setMaxTxAmount(uint256)', group: 'fee_limits' },
  { selector: '27a14fc2', signature: 'setMaxWalletAmount(uint256)', group: 'fee_limits' },
  // proxy upgrade / admin
  { selector: '3659cfe6', signature: 'upgradeTo(address)', group: 'proxy_upgrade' },
  { selector: '4f1ef286', signature: 'upgradeToAndCall(address,bytes)', group: 'proxy_upgrade' },
  { selector: 'd784d426', signature: 'setImplementation(address)', group: 'proxy_upgrade' },
  { selector: '8f283970', signature: 'changeAdmin(address)', group: 'proxy_upgrade' },
  // withdraw / rescue
  { selector: '3ccfd60b', signature: 'withdraw()', group: 'withdraw' },
  { selector: '51cff8d9', signature: 'withdraw(address)', group: 'withdraw' },
  { selector: '57376198', signature: 'rescueTokens(address,uint256)', group: 'withdraw' },
  { selector: 'db2e21bc', signature: 'emergencyWithdraw()', group: 'withdraw' },
  // ownership transfer (informational; owner() state decides scoring)
  { selector: 'f2fde38b', signature: 'transferOwnership(address)', group: 'ownership' },
  { selector: '715018a6', signature: 'renounceOwnership()', group: 'ownership' },
]);

const SELECTORS = {
  name: '0x06fdde03', symbol: '0x95d89b41', decimals: '0x313ce567',
  totalSupply: '0x18160ddd', owner: '0x8da5cb5b', paused: '0x5c975abb',
  implementation: '0x5c60da1b', admin: '0xf851a440', balanceOf: '0x70a08231',
};

export function normalizeAddress(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(text)) return null;
  if (text === ZERO_ADDRESS) return null;
  return text;
}

export function validateTokenSafetyInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const allowed = ['token_address', 'wallet_address', 'address', 'kind'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) {
    return fail('UNKNOWN_FIELDS', {
      fields: extra,
      message: 'Send {"token_address":"0x..."} and/or {"wallet_address":"0x..."} on Base. Not charged.',
    });
  }
  let token = body.token_address;
  let wallet = body.wallet_address;
  if (body.address !== undefined) {
    if (token !== undefined || wallet !== undefined) {
      return fail('AMBIGUOUS_ADDRESS', { message: 'Send either address+kind or token_address/wallet_address, not both. Not charged.' });
    }
    if (body.kind !== undefined && !['token', 'wallet'].includes(body.kind)) {
      return fail('INVALID_KIND', { message: 'kind must be "token" or "wallet". Not charged.' });
    }
    if (body.kind === 'wallet') wallet = body.address; else token = body.address;
  } else if (body.kind !== undefined) {
    return fail('KIND_WITHOUT_ADDRESS', { message: 'kind only applies with address; use token_address/wallet_address. Not charged.' });
  }
  if (token === undefined && wallet === undefined) {
    return fail('ADDRESS_REQUIRED', {
      message: 'Send {"token_address":"0x..."} and/or {"wallet_address":"0x..."} (Base, eip155:8453). Not charged.',
    });
  }
  const input = {};
  if (token !== undefined) {
    input.token_address = normalizeAddress(token);
    if (!input.token_address) {
      return fail('INVALID_TOKEN_ADDRESS', { message: 'token_address must be a 0x-prefixed 40-hex-character non-zero address. Not charged.' });
    }
  }
  if (wallet !== undefined) {
    input.wallet_address = normalizeAddress(wallet);
    if (!input.wallet_address) {
      return fail('INVALID_WALLET_ADDRESS', { message: 'wallet_address must be a 0x-prefixed 40-hex-character non-zero address. Not charged.' });
    }
  }
  return { ok: true, input };
}

// ---- ABI decoding helpers ---------------------------------------------------

export function decodeAbiString(hex) {
  if (typeof hex !== 'string' || !hex.startsWith('0x') || hex.length <= 2) return null;
  const body = hex.slice(2);
  // Dynamic string: offset word, length word, utf8 bytes.
  if (body.length >= 128) {
    try {
      const offset = Number(BigInt('0x' + body.slice(0, 64)));
      const lenAt = offset * 2;
      if (offset >= 32 && body.length >= lenAt + 64) {
        const len = Number(BigInt('0x' + body.slice(lenAt, lenAt + 64)));
        if (len >= 0 && len <= 512 && body.length >= lenAt + 64 + len * 2) {
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) bytes[i] = parseInt(body.slice(lenAt + 64 + i * 2, lenAt + 66 + i * 2), 16);
          const text = new TextDecoder().decode(bytes).replace(/\0+$/g, '').trim();
          if (text) return text.slice(0, 128);
        }
      }
    } catch { /* fall through to bytes32 */ }
  }
  // Legacy bytes32 symbol/name.
  if (body.length === 64) {
    try {
      const bytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) bytes[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
      const text = new TextDecoder().decode(bytes).replace(/\0+$/g, '').trim();
      if (text && /^[\x20-\x7e]+$/.test(text)) return text.slice(0, 128);
    } catch { return null; }
  }
  return null;
}

function decodeUint(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]+$/.test(hex) || hex === '0x') return null;
  try { return BigInt(hex); } catch { return null; }
}

function decodeAddressWord(hex) {
  if (typeof hex !== 'string' || hex.length < 42) return null;
  const addr = '0x' + hex.slice(-40).toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(addr) ? addr : null;
}

export function formatUnits(value, decimals) {
  const units = BigInt(value);
  const d = Number(decimals);
  if (!Number.isInteger(d) || d < 0 || d > 36) return units.toString();
  const scale = 10n ** BigInt(d);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(d, '0').replace(/0+$/, '');
  return fraction ? whole.toString() + '.' + fraction : whole.toString();
}

export function scanBytecodeSelectors(codeHex) {
  const body = String(codeHex || '').toLowerCase().replace(/^0x/, '');
  if (!body || body === '0') return [];
  return RISKY_SELECTORS
    .filter((entry) => body.includes(entry.selector))
    .map((entry) => ({ ...entry }));
}

// EIP-1167 minimal proxy: 363d3d373d3d3d363d73<impl>5af43d82803e903d91602b57fd5bf3
export function minimalProxyImplementation(codeHex) {
  const body = String(codeHex || '').toLowerCase().replace(/^0x/, '');
  const match = /^363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/.exec(body);
  return match ? '0x' + match[1] : null;
}

// ---- network helpers ----------------------------------------------------------

function timeoutSignal(ms) {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      return AbortSignal.timeout(ms);
    }
  } catch { /* no timeout support in this runtime */ }
  return undefined;
}

// Parallel single JSON-RPC calls per endpoint (the public Base RPC
// rejects batch arrays from some egress networks; single calls are
// the production-proven shape in src/orders/payment.js). Missing or
// transport-failed calls are retried on the next public endpoint.
// Returns { endpoint, byId: Map(id -> {result}|{error}) } or null when
// every endpoint failed at transport level for every call.
export async function rpcBatch(fetchFn, calls) {
  const byId = new Map();
  let usedEndpoint = null;
  for (const endpoint of BASE_RPC_ENDPOINTS) {
    const pending = calls
      .map((call, i) => ({ call, id: i + 1 }))
      .filter(({ id }) => !byId.has(id));
    if (pending.length === 0) break;
    const settled = [];
    for (let i = 0; i < pending.length; i += 4) {
      settled.push(...await Promise.all(pending.slice(i, i + 4).map(async ({ call, id }) => {
      try {
        const res = await fetchFn(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method: call.method, params: call.params }),
          signal: timeoutSignal(TOKEN_SAFETY_LIMITS.rpc_timeout_ms),
        });
        if (!res || !res.ok) return null;
        const data = await res.json();
        if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
        if (!('result' in data) && !('error' in data)) return null;
        return { id, item: data };
      } catch {
        return null;
      }
      })));
    }
    let filled = 0;
    for (const entry of settled) {
      if (entry) { byId.set(entry.id, entry.item); filled++; }
    }
    if (filled > 0 && !usedEndpoint) usedEndpoint = endpoint;
    if (byId.size === calls.length) break;
  }
  if (byId.size === 0) return null;
  return { endpoint: usedEndpoint, byId };
}

async function fetchJson(fetchFn, url) {
  try {
    const res = await fetchFn(url, {
      headers: { accept: 'application/json', 'user-agent': 'ATLAS-TokenSafety/1.0 (+https://atlas-worker.hosamhosaam5.workers.dev/offer)' },
      signal: timeoutSignal(TOKEN_SAFETY_LIMITS.explorer_timeout_ms),
    });
    if (!res) return { status: 0, data: null };
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

// Source verification: Sourcify v2 (no key) + Blockscout Base (no key).
// verified: true | false | null(unknown). Never invent a verdict.
export async function sourceVerification(fetchFn, address) {
  const [sourcify, blockscout] = await Promise.all([
    fetchJson(fetchFn, 'https://sourcify.dev/server/v2/contract/' + BASE_CHAIN_ID + '/' + address),
    fetchJson(fetchFn, 'https://base.blockscout.com/api/v2/smart-contracts/' + address),
  ]);
  const evidence = {
    sourcify: { status: sourcify.status, match: sourcify.data?.match ?? null, verified_at: sourcify.data?.verifiedAt ?? null },
    blockscout: { status: blockscout.status, is_verified: typeof blockscout.data?.is_verified === 'boolean' ? blockscout.data.is_verified : null },
  };
  if (sourcify.data?.match || blockscout.data?.is_verified === true) {
    return { verified: true, evidence };
  }
  const sourcifyNo = sourcify.status === 404 && sourcify.data && sourcify.data.match === null;
  const blockscoutNo = blockscout.status === 200 && blockscout.data?.is_verified === false;
  if (sourcifyNo || blockscoutNo) return { verified: false, evidence };
  return { verified: null, evidence };
}

// Holder concentration from Blockscout's public holder list, when it
// answers without a key. Otherwise honest unknown (liquidity is not
// measured by any source used here).
export async function holderConcentration(fetchFn, address, totalSupply) {
  const { status, data } = await fetchJson(
    fetchFn, 'https://base.blockscout.com/api/v2/tokens/' + address + '/holders');
  const items = Array.isArray(data?.items) ? data.items : null;
  if (status !== 200 || !items || totalSupply === null || totalSupply === 0n) {
    return { known: false, evidence: { source: 'blockscout_holders', status } };
  }
  const values = items
    .map((item) => { try { return BigInt(item.value); } catch { return null; } })
    .filter((v) => v !== null)
    .sort((a, b) => (b > a ? 1 : b < a ? -1 : 0));
  if (values.length === 0) return { known: false, evidence: { source: 'blockscout_holders', status } };
  const share = (list) => {
    const sum = list.reduce((s, v) => s + v, 0n);
    return Number((sum * 10000n) / totalSupply) / 100;
  };
  return {
    known: true,
    top1_share_pct: share(values.slice(0, 1)),
    top10_share_pct: share(values.slice(0, 10)),
    holders_sampled: values.length,
    evidence: { source: 'blockscout_holders', status, note: 'Share of totalSupply held by the largest holders in the public holder list; contract/pool addresses are not distinguished.' },
  };
}

// ---- verdict ------------------------------------------------------------------

export function verdictFromScore(score) {
  if (score === null) return 'CAUTION';
  return score >= 75 ? 'SAFE' : score >= 45 ? 'CAUTION' : 'AVOID';
}

const DISCLAIMER = 'Heuristic pre-trade check from public on-chain data only. Not financial advice and not a safety guarantee: liquidity, price, market manipulation, holder intent, and off-chain issuer behaviour are not measured. Verify independently before trading.';

export async function tokenSafety(fetchFn, input, { now = Date.now() } = {}) {
  const tokenAddress = input.token_address || null;
  const walletAddress = input.wallet_address || null;

  const calls = [{ method: 'eth_chainId', params: [] }];
  const index = {};
  const add = (key, method, params) => { index[key] = calls.length + 1; calls.push({ method, params }); };
  if (tokenAddress) {
    add('token_code', 'eth_getCode', [tokenAddress, 'latest']);
    add('name', 'eth_call', [{ to: tokenAddress, data: SELECTORS.name }, 'latest']);
    add('symbol', 'eth_call', [{ to: tokenAddress, data: SELECTORS.symbol }, 'latest']);
    add('decimals', 'eth_call', [{ to: tokenAddress, data: SELECTORS.decimals }, 'latest']);
    add('total_supply', 'eth_call', [{ to: tokenAddress, data: SELECTORS.totalSupply }, 'latest']);
    add('owner', 'eth_call', [{ to: tokenAddress, data: SELECTORS.owner }, 'latest']);
    add('paused', 'eth_call', [{ to: tokenAddress, data: SELECTORS.paused }, 'latest']);
    add('implementation_call', 'eth_call', [{ to: tokenAddress, data: SELECTORS.implementation }, 'latest']);
    add('admin_call', 'eth_call', [{ to: tokenAddress, data: SELECTORS.admin }, 'latest']);
    add('impl_slot', 'eth_getStorageAt', [tokenAddress, IMPL_SLOT, 'latest']);
    add('admin_slot', 'eth_getStorageAt', [tokenAddress, ADMIN_SLOT, 'latest']);
    add('beacon_slot', 'eth_getStorageAt', [tokenAddress, BEACON_SLOT, 'latest']);
  }
  if (walletAddress) {
    add('wallet_code', 'eth_getCode', [walletAddress, 'latest']);
    add('wallet_tx_count', 'eth_getTransactionCount', [walletAddress, 'latest']);
    add('wallet_eth', 'eth_getBalance', [walletAddress, 'latest']);
    add('wallet_usdc', 'eth_call', [{
      to: BASE_USDC_CONTRACT,
      data: SELECTORS.balanceOf + walletAddress.slice(2).padStart(64, '0'),
    }, 'latest']);
    if (tokenAddress) {
      add('wallet_token', 'eth_call', [{
        to: tokenAddress,
        data: SELECTORS.balanceOf + walletAddress.slice(2).padStart(64, '0'),
      }, 'latest']);
    }
  }

  const rpc = await rpcBatch(fetchFn, calls);
  if (!rpc) {
    return {
      ok: false, error: 'UPSTREAM_UNAVAILABLE', charged: false,
      message: 'Base public RPC did not answer; no verdict was produced and the call is not charged. Retry shortly.',
    };
  }
  const get = (key) => {
    const item = rpc.byId.get(index[key]);
    if (!item || item.error) return null;
    return item.result ?? null;
  };
  const chainId = decodeUint(rpc.byId.get(1)?.result);
  if (chainId !== null && chainId !== BigInt(BASE_CHAIN_ID)) {
    return {
      ok: false, error: 'UPSTREAM_UNAVAILABLE', charged: false,
      message: 'RPC endpoint answered for a different chain; no verdict was produced and the call is not charged.',
    };
  }

  const checks = [];
  const reasons = [];
  let score = 100;
  const check = (id, status, evidence, reason, deduction = 0) => {
    checks.push({ id, status, evidence });
    if (reason) reasons.push(reason);
    score -= deduction;
  };

  let token = null;
  if (tokenAddress) {
    const code = get('token_code');
    if (typeof code !== 'string') {
      return {
        ok: false, error: 'UPSTREAM_UNAVAILABLE', charged: false,
        message: 'Base public RPC could not read the token contract code; no verdict was produced and the call is not charged.',
      };
    }
    if (code === '0x' || code === '0x0') {
      return {
        ok: false, error: 'NOT_A_CONTRACT', charged: false,
        message: 'No contract code at token_address on Base (EOA or unused address); not charged. Use wallet_address for a wallet check.',
        token_address: tokenAddress,
      };
    }
    const codeSize = (code.length - 2) / 2;
    const name = decodeAbiString(get('name'));
    const symbol = decodeAbiString(get('symbol'));
    const decimalsRaw = decodeUint(get('decimals'));
    const decimals = decimalsRaw !== null && decimalsRaw <= 36n ? Number(decimalsRaw) : null;
    const totalSupply = decodeUint(get('total_supply'));
    const owner = decodeAddressWord(get('owner'));
    const pausedRaw = decodeUint(get('paused'));
    const paused = pausedRaw === null ? null : pausedRaw !== 0n;

    // Proxy detection: EIP-1967 slots, implementation()/admin() calls
    // (custom proxies such as FiatTokenProxy), EIP-1167 minimal proxy.
    const implFromSlot = decodeAddressWord(get('impl_slot'));
    const adminFromSlot = decodeAddressWord(get('admin_slot'));
    const beaconFromSlot = decodeAddressWord(get('beacon_slot'));
    const implFromCall = decodeAddressWord(get('implementation_call'));
    const adminFromCall = decodeAddressWord(get('admin_call'));
    const implFromClone = minimalProxyImplementation(code);
    const nonzero = (a) => (a && a !== ZERO_ADDRESS ? a : null);
    const implementation = nonzero(implFromSlot) || nonzero(implFromCall) || implFromClone;
    const proxyAdmin = nonzero(adminFromSlot) || nonzero(adminFromCall);
    const isProxy = Boolean(implementation || nonzero(beaconFromSlot));

    // Implementation bytecode (selector scan must cover the logic
    // contract, not only the proxy shell) + owner code presence.
    let implCode = null;
    let ownerIsContract = null;
    const followUps = [];
    const followIndex = {};
    const addFollow = (key, method, params) => {
      followIndex[key] = followUps.length + 1;
      followUps.push({ method, params });
    };
    if (implementation && implementation !== tokenAddress) {
      addFollow('impl_code', 'eth_getCode', [implementation, 'latest']);
    }
    if (owner && owner !== ZERO_ADDRESS) {
      addFollow('owner_code', 'eth_getCode', [owner, 'latest']);
    }
    if (followUps.length) {
      const second = await rpcBatch(fetchFn, followUps);
      if (second) {
        const getFollow = (key) => {
          const item = second.byId.get(followIndex[key]);
          return item && !item.error ? (item.result ?? null) : null;
        };
        implCode = getFollow('impl_code');
        const ownerCode = getFollow('owner_code');
        if (typeof ownerCode === 'string') ownerIsContract = ownerCode !== '0x' && ownerCode !== '0x0';
      }
    }

    const ownSelectors = scanBytecodeSelectors(code);
    const implSelectors = implCode ? scanBytecodeSelectors(implCode) : [];
    const byGroup = {};
    for (const entry of [...ownSelectors, ...implSelectors]) {
      if (!byGroup[entry.group]) byGroup[entry.group] = new Map();
      byGroup[entry.group].set(entry.signature, entry.selector);
    }
    const groupList = (group) => [...(byGroup[group]?.entries() || [])]
      .map(([signature, selector]) => ({ signature, selector: '0x' + selector }));

    const [verification, implVerification, holders] = await Promise.all([
      sourceVerification(fetchFn, tokenAddress),
      implementation && implementation !== tokenAddress
        ? sourceVerification(fetchFn, implementation)
        : Promise.resolve(null),
      holderConcentration(fetchFn, tokenAddress, totalSupply),
    ]);
    const verified = verification.verified === true
      || (implVerification && implVerification.verified === true)
      ? true
      : verification.verified === false && (!implVerification || implVerification.verified === false)
        ? false
        : null;

    token = {
      address: tokenAddress,
      chain: 'base', chain_id: BASE_CHAIN_ID,
      name, symbol, decimals,
      total_supply: totalSupply === null ? null : totalSupply.toString(),
      total_supply_formatted: totalSupply !== null && decimals !== null
        ? formatUnits(totalSupply, decimals) : null,
      owner: owner === ZERO_ADDRESS ? null : owner,
      owner_renounced: owner === ZERO_ADDRESS,
      owner_is_contract: ownerIsContract,
      paused,
      code_size_bytes: codeSize,
      is_proxy: isProxy,
      implementation,
      proxy_admin: proxyAdmin,
      beacon: nonzero(beaconFromSlot),
      source_verified: verified,
      risky_selectors: Object.fromEntries(
        ['mint', 'pause_blacklist', 'fee_limits', 'proxy_upgrade', 'withdraw', 'ownership']
          .map((group) => [group, groupList(group)])),
      holder_concentration: holders.known
        ? { known: true, top1_share_pct: holders.top1_share_pct, top10_share_pct: holders.top10_share_pct, holders_sampled: holders.holders_sampled }
        : { known: false, note: 'No public no-key holder API answered; concentration unknown, liquidity not measured.' },
    };

    check('contract_code', 'pass', { code_size_bytes: codeSize, source: rpc.endpoint },
      null);
    const erc20Fields = [name, symbol, decimals, totalSupply].filter((v) => v !== null).length;
    if (erc20Fields === 4) {
      check('erc20_interface', 'pass', { name, symbol, decimals, total_supply: token.total_supply_formatted }, null);
    } else if (erc20Fields === 0) {
      check('erc20_interface', 'fail', { name, symbol, decimals, total_supply: null },
        'Contract does not answer ERC-20 name/symbol/decimals/totalSupply; it may not be a token at all.', 50);
    } else {
      check('erc20_interface', 'warn', { name, symbol, decimals, total_supply: token.total_supply_formatted },
        'Only part of the ERC-20 interface answers (' + erc20Fields + '/4 fields); non-standard token behaviour is possible.', 15);
    }
    if (totalSupply === 0n) {
      check('total_supply', 'fail', { total_supply: '0' },
        'totalSupply is zero; there is nothing to trade or liquidity is not seeded through this contract.', 30);
    } else if (totalSupply !== null) {
      check('total_supply', 'pass', { total_supply: token.total_supply, formatted: token.total_supply_formatted }, null);
    } else {
      check('total_supply', 'unknown', {}, 'totalSupply could not be read.', 5);
    }
    if (verified === true) {
      check('source_verified', 'pass', {
        token: verification.evidence,
        ...(implVerification ? { implementation: implVerification.evidence } : {}),
      }, null);
    } else if (verified === false) {
      check('source_verified', 'fail', {
        token: verification.evidence,
        ...(implVerification ? { implementation: implVerification.evidence } : {}),
      }, 'Source code is not verified on Sourcify or Blockscout; contract behaviour cannot be audited from public source.', 30);
    } else {
      check('source_verified', 'unknown', {
        token: verification.evidence,
        ...(implVerification ? { implementation: implVerification.evidence } : {}),
      }, 'Source verification status could not be confirmed from public explorers.', 10);
    }
    const upgradeSelectors = groupList('proxy_upgrade');
    if (isProxy) {
      check('proxy_upgradeable', 'warn', {
        implementation, proxy_admin: proxyAdmin, beacon: token.beacon,
        upgrade_selectors: upgradeSelectors,
        note: 'Proxy logic can be replaced by its admin/owner; token rules can change after purchase.',
      }, 'Upgradeable proxy: implementation ' + (implementation || 'via beacon') + ' can be replaced, so token rules can change after purchase.', 10);
    } else if (upgradeSelectors.length) {
      check('proxy_upgradeable', 'warn', { upgrade_selectors: upgradeSelectors },
        'Upgrade/admin selectors are present in bytecode although no EIP-1967 proxy slot is set.', 10);
    } else {
      check('proxy_upgradeable', 'pass', { is_proxy: false }, null);
    }
    if (owner === ZERO_ADDRESS) {
      check('owner_control', 'pass', { owner: null, renounced: true }, null);
    } else if (owner) {
      check('owner_control', 'warn', { owner, owner_is_contract: ownerIsContract },
        'A live owner (' + owner + ') controls privileged functions; ownership is not renounced.', 10);
    } else {
      check('owner_control', 'unknown', { owner: null },
        'owner() did not answer; privileged control could not be confirmed either way.', 0);
    }
    const mintSelectors = groupList('mint');
    if (mintSelectors.length) {
      check('mint_capability', 'warn', { selectors: mintSelectors, note: 'Selector presence does not prove who may call it.' },
        'Mint function present (' + mintSelectors.map((s) => s.signature).join(', ') + '); supply can potentially be increased.', 20);
    } else {
      check('mint_capability', 'pass', { selectors: [] }, null);
    }
    const pauseSelectors = groupList('pause_blacklist');
    if (paused === true) {
      check('paused_now', 'fail', { paused: true, selectors: pauseSelectors },
        'Contract reports paused() = true; transfers may currently be halted.', 40);
    } else if (pauseSelectors.length) {
      check('pause_blacklist', 'warn', { selectors: pauseSelectors, paused },
        'Pause/blacklist/trading-switch functions present (' + pauseSelectors.map((s) => s.signature).join(', ') + '); transfers or specific wallets can potentially be frozen.', 10);
    } else {
      check('pause_blacklist', 'pass', { selectors: [], paused }, null);
    }
    const feeSelectors = groupList('fee_limits');
    if (feeSelectors.length) {
      check('fee_limits', 'warn', { selectors: feeSelectors },
        'Fee/limit setter functions present (' + feeSelectors.map((s) => s.signature).join(', ') + '); trading fees or max-transaction limits can potentially be changed.', 10);
    } else {
      check('fee_limits', 'pass', { selectors: [] }, null);
    }
    const withdrawSelectors = groupList('withdraw');
    if (withdrawSelectors.length) {
      check('withdraw_rescue', 'warn', { selectors: withdrawSelectors },
        'Withdraw/rescue functions present (' + withdrawSelectors.map((s) => s.signature).join(', ') + '); contract-held assets can potentially be moved by a privileged caller.', 10);
    } else {
      check('withdraw_rescue', 'pass', { selectors: [] }, null);
    }
    if (holders.known) {
      const top10 = holders.top10_share_pct;
      if (top10 > 80) {
        check('holder_concentration', 'fail', { ...holders.evidence, top1_share_pct: holders.top1_share_pct, top10_share_pct: top10 },
          'Top 10 holders control ' + top10 + '% of supply; exit liquidity and price can be dominated by few wallets.', 25);
      } else if (top10 > 50) {
        check('holder_concentration', 'warn', { ...holders.evidence, top1_share_pct: holders.top1_share_pct, top10_share_pct: top10 },
          'Top 10 holders control ' + top10 + '% of supply.', 15);
      } else {
        check('holder_concentration', 'pass', { ...holders.evidence, top1_share_pct: holders.top1_share_pct, top10_share_pct: top10 }, null);
      }
    } else {
      check('holder_concentration', 'unknown', holders.evidence,
        'Holder concentration unknown: no public no-key holder API answered. Liquidity was not measured.', 0);
    }
  }

  let wallet = null;
  if (walletAddress) {
    const code = get('wallet_code');
    const txCount = decodeUint(get('wallet_tx_count'));
    const ethBalance = decodeUint(get('wallet_eth'));
    const usdcBalance = decodeUint(get('wallet_usdc'));
    const tokenBalance = tokenAddress ? decodeUint(get('wallet_token')) : null;
    const isContract = typeof code === 'string' && code !== '0x' && code !== '0x0';
    wallet = {
      address: walletAddress,
      chain: 'base', chain_id: BASE_CHAIN_ID,
      kind: isContract ? 'contract' : 'eoa',
      code_size_bytes: isContract ? (code.length - 2) / 2 : 0,
      tx_count: txCount === null ? null : Number(txCount),
      eth_balance: ethBalance === null ? null : formatUnits(ethBalance, 18),
      usdc_balance: usdcBalance === null ? null : formatUnits(usdcBalance, 6),
      ...(tokenAddress ? {
        token_balance: tokenBalance === null ? null
          : token && token.decimals !== null ? formatUnits(tokenBalance, token.decimals) : tokenBalance.toString(),
      } : {}),
      note: 'Public chain state only; no identity, reputation, or sanctions screening is performed.',
    };
    if (!tokenAddress) {
      if (isContract) {
        check('wallet_kind', 'warn', { kind: 'contract', code_size_bytes: wallet.code_size_bytes },
          'Address is a contract, not an externally owned wallet; confirm it is the intended counterparty contract.', 20);
      } else {
        check('wallet_kind', 'pass', { kind: 'eoa' }, null);
      }
      if (txCount === 0n) {
        check('wallet_activity', 'warn', { tx_count: 0 },
          'Wallet has never sent a transaction on Base; new or unused address.', 20);
      } else if (txCount !== null) {
        check('wallet_activity', 'pass', { tx_count: wallet.tx_count }, null);
      } else {
        check('wallet_activity', 'unknown', {}, 'Transaction count could not be read.', 5);
      }
      check('wallet_balances', 'pass', { eth_balance: wallet.eth_balance, usdc_balance: wallet.usdc_balance }, null);
    }
  }

  score = Math.max(0, Math.min(100, score));
  const verdict = verdictFromScore(score);
  if (reasons.length === 0) {
    reasons.push('No high-risk signals found in the checked public surface; this is not a guarantee of safety.');
  }
  return {
    ok: true,
    chain: 'base', chain_id: BASE_CHAIN_ID,
    fetched_at: new Date(now).toISOString(),
    rpc_endpoint: rpc.endpoint,
    verdict,
    score,
    verdict_meaning: 'SAFE = no high-risk signals in checked surface (score >= 75); CAUTION = material controls or unknowns (45-74); AVOID = severe or stacked risk signals (< 45). Heuristic only.',
    reasons,
    checks,
    ...(token ? { token } : {}),
    ...(wallet ? { wallet } : {}),
    disclaimer: DISCLAIMER,
    note: 'Public Base RPC + Sourcify/Blockscout + own bytecode selector scan. Inputs are not stored.',
  };
}

export function truncateTokenSafetyResult(result) {
  if (!result.ok) return result;
  return {
    ok: true,
    chain: result.chain,
    chain_id: result.chain_id,
    fetched_at: result.fetched_at,
    verdict: result.verdict,
    score: result.score,
    reasons: result.reasons.slice(0, 3),
    checks: result.checks.slice(0, TOKEN_SAFETY_LIMITS.preview_checks)
      .map((c) => ({ id: c.id, status: c.status })),
    ...(result.token ? {
      token: {
        address: result.token.address, name: result.token.name, symbol: result.token.symbol,
        decimals: result.token.decimals, is_proxy: result.token.is_proxy,
        source_verified: result.token.source_verified,
      },
    } : {}),
    ...(result.wallet ? { wallet: result.wallet } : {}),
    note: 'Free preview: verdict, score, top reasons, and first ' + TOKEN_SAFETY_LIMITS.preview_checks
      + ' check statuses. The paid token_safety operation (0.008 USDC/check) returns every check with evidence. '
      + 'Heuristic only, not financial advice, never a safety guarantee. Failed or invalid reads are never charged.',
  };
}
