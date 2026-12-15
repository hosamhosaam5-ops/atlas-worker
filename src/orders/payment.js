// M4 Payment Provider Adapter — ported from backup "Evaluate Payment" (atlas-order-intake).
// The gate logic below is the SAME evaluation the n8n workflow runs against a real
// eth_getTransactionReceipt JSON-RPC response. Only the SOURCE of the receipt is
// swappable: PAYMENT_PROVIDER=MOCK (fixtures, default) | BASE_RPC (production, M5+).
//
// IMPORTANT: fixtures here are SYNTHETIC receipts. They prove the gate logic only.
// They are NOT evidence of any real Base transaction.

// Money constants live in src/core/money.js (single source of truth).
// WALLET is the current production recipient, used only as a test fallback;
// production must use env.ATLAS_WALLET_ADDRESS. The legacy wallet that used
// to be pinned here is no longer a payment recipient anywhere.
import { ATLAS_PAY_TO_WALLET, BASE_USDC_CONTRACT, USDC_DECIMALS, BASE_NETWORK, usdcToBaseUnits, baseUnitsToUsdc } from '../core/money.js';
export const WALLET = ATLAS_PAY_TO_WALLET;
export const USDC_CONTRACT = BASE_USDC_CONTRACT;
export { USDC_DECIMALS, BASE_NETWORK };
export const BASE_RPC_URL_DEFAULT = 'https://mainnet.base.org';
export const REQUIRED_CONFIRMATIONS = 2;
const TRANSFER_TOPIC0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function walletTopic(wallet) {
  return '0x' + wallet.toLowerCase().replace('0x', '').padStart(64, '0');
}

// Build a synthetic USDC-transfer receipt for MOCK mode.
function mockReceipt({ to = WALLET, amountUsdc = 1, contract = USDC_CONTRACT, status = '0x1' } = {}) {
  return {
    status,
    blockNumber: '0x64',
    logs: [{
      address: contract,
      topics: [TRANSFER_TOPIC0, '0x' + '0'.repeat(64), walletTopic(to)],
      data: '0x' + BigInt(Math.round(amountUsdc * 1e6)).toString(16),
    }],
  };
}

const MOCK_SCENARIOS = {
  valid: (env) => ({ result: mockReceipt({ to: env.ATLAS_WALLET_ADDRESS || WALLET, amountUsdc: Number(env.PAYMENT_MOCK_AMOUNT_USDC || 1) }) }),
  valid_overpay: () => ({ result: mockReceipt({ amountUsdc: 1.5 }) }),
  not_found: () => ({ result: null }),
  tx_failed: () => ({ result: { status: '0x0', logs: [] } }),
  amount_mismatch: () => ({ result: mockReceipt({ amountUsdc: 0.5 }) }),
  wrong_contract: () => ({ result: mockReceipt({ contract: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359' }) }),
  wrong_recipient: () => ({ result: mockReceipt({ to: '0x000000000000000000000000000000000000dEaD' }) }),
  invalid_receipt: () => ({ result: 'this is not a receipt object' }),
  wrong_tx_hash: () => ({ result: { ...mockReceipt(), transactionHash: '0x' + 'cd'.repeat(32) } }),
  wrong_chain: () => ({ result: mockReceipt() }),
  rpc_error: () => ({ error: { message: 'rate limit exceeded' } }),
  pending_confirmation: (env) => ({ result: mockReceipt({ to: env.ATLAS_WALLET_ADDRESS || WALLET, amountUsdc: Number(env.PAYMENT_MOCK_AMOUNT_USDC || 1) }) }),
  uppercase: () => ({
    result: {
      status: '0x1',
      logs: [{
        address: USDC_CONTRACT.toUpperCase().replace('0X', '0x'),
        topics: [TRANSFER_TOPIC0, '0x' + '0'.repeat(64), walletTopic(WALLET).toUpperCase().replace('0X', '0x')],
        data: '0x' + BigInt(1e6).toString(16),
      }],
    },
  }),
};

// Fetch the raw JSON-RPC receipt response. MOCK never touches the network.
export async function fetchReceipt(env, txHash) {
  const provider = String(env.PAYMENT_PROVIDER || '').trim().toUpperCase();
  if (!provider) throw new Error('PAYMENT_PROVIDER_REQUIRED');
  if (provider === 'MOCK') {
    const scenario = env.PAYMENT_MOCK_SCENARIO || 'valid';
    const fn = MOCK_SCENARIOS[scenario];
    if (!fn) throw new Error('unknown PAYMENT_MOCK_SCENARIO: ' + scenario);
    const fixture = fn(env);
    if (fixture.result && typeof fixture.result === 'object' && !Array.isArray(fixture.result)) {
      fixture.result = { ...fixture.result, transactionHash: fixture.result.transactionHash || txHash };
    }
    // Mock chain head is well past the mock receipt block: confirmations pass.
    return { ...fixture, chainId: scenario === 'wrong_chain' ? '0x14a34' : '0x2105', currentBlock: scenario === 'pending_confirmation' ? '0x64' : '0x6e' };
  }
  if (provider === 'BASE_RPC') {
    // Production path (not used in M4; no real RPC calls locally).
    const rpcUrl = env.BASE_RPC_URL || BASE_RPC_URL_DEFAULT;
    const chainRes = await fetch(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal: AbortSignal.timeout(10000),
    });
    const chainJson = await chainRes.json();
    if (!chainRes.ok || chainJson.error || typeof chainJson.result !== 'string') {
      return { error: { message: 'CHAIN_ID_UNVERIFIED' } };
    }
    if (chainJson.result.toLowerCase() !== '0x2105') {
      return { error: { message: 'WRONG_CHAIN_ID' }, chainId: chainJson.result };
    }
    const res = await fetch(rpcUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_getTransactionReceipt', params: [txHash] }),
      signal: AbortSignal.timeout(10000),
    });
    const receiptJson = await res.json();
    // Confirmation depth: read the chain head so evaluatePaymentSafe can
    // require the receipt block to be buried, not just present.
    let currentBlock = null;
    try {
      const headRes = await fetch(rpcUrl, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'eth_blockNumber', params: [] }),
        signal: AbortSignal.timeout(10000),
      });
      const headJson = await headRes.json();
      if (headRes.ok && typeof headJson.result === 'string') currentBlock = headJson.result;
    } catch { currentBlock = null; }
    return { ...receiptJson, chainId: chainJson.result, currentBlock };
  }
  throw new Error('unknown PAYMENT_PROVIDER: ' + provider);
}

// Verbatim port of the backup "Evaluate Payment" Code node logic.
// Same statuses, same topics, same case-insensitive comparisons, same >= rule.
export function evaluatePayment(receiptResponse, meta) {
  const resp = receiptResponse;
  let status = 'NOT_FOUND';
  let amountPaid = 0;
  let amountPaidBaseUnits = 0n;
  let detail = '';
  const receipt = resp && resp.result ? resp.result : null;
  if (!receipt) {
    status = 'NOT_FOUND';
    detail = resp && resp.error ? String(resp.error.message || resp.error) : 'no receipt';
  } else if (receipt.status !== '0x1') {
    status = 'TX_FAILED';
    detail = 'transaction status ' + receipt.status;
  } else {
    const topic0 = TRANSFER_TOPIC0;
    const wt = meta.wallet.toLowerCase().replace('0x', '').padStart(64, '0');
    for (const log of (receipt.logs || [])) {
      if (log.address && log.address.toLowerCase() === meta.usdc_contract.toLowerCase()
          && log.topics && log.topics[0] === topic0
          && log.topics[2] && log.topics[2].toLowerCase() === '0x' + wt) {
        // Exact integer base units; floats never decide a payment gate.
        try { amountPaidBaseUnits += BigInt(log.data); } catch { /* malformed log data contributes nothing */ }
      }
    }
    amountPaid = Number(amountPaidBaseUnits) / 10 ** USDC_DECIMALS;
    let expectedBaseUnits = null;
    try { expectedBaseUnits = usdcToBaseUnits(meta.expected_amount); } catch { expectedBaseUnits = null; }
    if (expectedBaseUnits !== null && amountPaidBaseUnits >= expectedBaseUnits && amountPaidBaseUnits > 0n) {
      status = 'PAID';
    } else if (amountPaidBaseUnits > 0n) {
      status = 'AMOUNT_MISMATCH';
    } else {
      // M5 taxonomy refinement: distinguish the two root causes the n8n verdict merged.
      // A Transfer log from the approved contract to a DIFFERENT recipient = WRONG_RECIPIENT.
      // Any transfer to the wallet from a NON-approved contract (or no relevant log at
      // all) = WRONG_CONTRACT. No approved transfer at all keeps the legacy NOT_USDC_TO_WALLET
      // only when no ERC-20 transfer evidence exists to classify.
      let sawContractTransfer = false;
      let sawWalletTransfer = false;
      for (const log of (receipt.logs || [])) {
        if (!log.topics || log.topics[0] !== TRANSFER_TOPIC0) continue;
        const fromApproved = log.address && log.address.toLowerCase() === meta.usdc_contract.toLowerCase();
        const toWallet = log.topics[2] && log.topics[2].toLowerCase() === '0x' + wt;
        if (fromApproved && !toWallet) sawContractTransfer = true;
        if (!fromApproved && toWallet) sawWalletTransfer = true;
      }
      if (sawContractTransfer && !sawWalletTransfer) status = 'WRONG_RECIPIENT';
      else if (sawWalletTransfer && !sawContractTransfer) status = 'WRONG_CONTRACT';
      else status = 'NOT_USDC_TO_WALLET';
    }
    detail = 'paid_usdc=' + baseUnitsToUsdc(amountPaidBaseUnits);
  }
  return { ...meta, payment_status: status, amount_paid: amountPaid, payment_detail: detail };
}

// INVALID_RECEIPT taxonomy: receipt exists but is not an object with a hex status.
// The n8n code would throw inside the Code node; here we classify honestly.
export function evaluatePaymentSafe(receiptResponse, meta, expectedTxHash = null, expectedChainId = '0x2105') {
  const response = receiptResponse || {};
  const r = response.result;
  if (response.error && String(response.error.message || response.error).includes('WRONG_CHAIN_ID')) {
    return { ...meta, payment_status: 'WRONG_CHAIN', amount_paid: 0, payment_detail: 'RPC chain id is not Base Mainnet' };
  }
  if (expectedTxHash) {
    if (typeof response.chainId !== 'string' || response.chainId.toLowerCase() !== String(expectedChainId).toLowerCase()) {
      return { ...meta, payment_status: 'WRONG_CHAIN', amount_paid: 0, payment_detail: 'RPC chain id missing or does not match Base Mainnet' };
    }
    // A null receipt is a normal pending/not-found result, not a malformed receipt.
    // If a receipt exists, it must identify the exact requested transaction.
    if (r !== null && r !== undefined && (typeof r !== 'object' || typeof r.transactionHash !== 'string'
        || r.transactionHash.toLowerCase() !== String(expectedTxHash).toLowerCase())) {
      return { ...meta, payment_status: 'INVALID_RECEIPT', amount_paid: 0, payment_detail: 'receipt transactionHash missing or does not match requested transaction' };
    }
  }
  if (r && (typeof r !== 'object' || typeof r.status !== 'string' || !r.status.startsWith('0x'))) {
    return { ...meta, payment_status: 'INVALID_RECEIPT', amount_paid: 0, payment_detail: 'receipt shape invalid' };
  }
  // Confirmation depth (Wave 2): require >=2 confirmations counting the
  // receipt block itself (head >= receiptBlock + 1) before PAID. A receipt
  // in the latest block can still be reorged away on Base. Pending is NOT a
  // payment failure: callers route PENDING_CONFIRMATION to REVIEW_REQUIRED
  // so the paid tx is preserved for reconciliation, never rejected/burned.
  // Only enforced when both block numbers are present (mock fixtures and
  // legacy callers without a head read keep the old behavior).
  if (r && r.status === '0x1' && typeof r.blockNumber === 'string' && typeof response.currentBlock === 'string') {
    let receiptBlock = null, headBlock = null;
    try { receiptBlock = BigInt(r.blockNumber); headBlock = BigInt(response.currentBlock); } catch { /* malformed hex */ }
    if (receiptBlock === null || headBlock === null) {
      return { ...meta, payment_status: 'INVALID_RECEIPT', amount_paid: 0, payment_detail: 'receipt/head block number malformed' };
    }
    const confirmations = headBlock - receiptBlock + 1n;
    if (confirmations < BigInt(REQUIRED_CONFIRMATIONS)) {
      return { ...meta, payment_status: 'PENDING_CONFIRMATION', amount_paid: 0, confirmations: Number(confirmations), payment_detail: 'awaiting confirmations: ' + confirmations.toString() + '/' + REQUIRED_CONFIRMATIONS };
    }
  }
  return evaluatePayment(response, meta);
}
