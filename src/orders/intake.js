// M4 Order Intake Core — ported from backup atlas-order-intake.workflow.ts (561 lines,
// read in full). Each function names the n8n node it ports. Business rules, status
// taxonomy, error strings and comparison logic are preserved verbatim; only transport
// (n8n items -> function args, Data Table -> D1, SMTP -> EmailProvider) is adapted.
//
// Pipeline: parse form -> normalize/validate (Prepare Order Meta) -> extract file rows
// -> resolve price (quotes, FOUNDER_QUOTE only) -> payment gate (provider adapter)
// -> duplicate-tx guard -> Clean & QA -> build clean CSV + QA report -> store files
// -> outbox delivery (idempotent, SENT only on adapter ok) -> ledger + audit.

import { WALLET, USDC_CONTRACT, fetchReceipt, evaluatePaymentSafe } from './payment.js';
import { getFileStorage } from './storage.js';
import { getEmailProvider } from './email.js';
import { createOutbox } from '../core/outbox.js';
import { recordReputation } from '../autonomy/registry.js';
import { neutralizeCsvFormula } from '../core/csv-safety.js';
import { emitAgentEvent } from '../autonomy/p1.js';
import { claimQuote } from '../commercial/control.js';
import { applyOperation } from '../data-cleaning/engine.js';
import { STANDARD_TIER, tierById, paidTierByAmountUsdc } from '../core/offer.js';

// Row cap comes from the one official offer (src/core/offer.js).
const MAX_DATA_ROWS = STANDARD_TIER.max_rows;
// D1 stores file bytes as Base64 text. Keep the encoded value safely below D1's 2,000,000-byte row/value limit.
const MAX_FILE_BYTES = 1_300_000;

// Validate payment-provider configuration before inserting a transaction claim.
export function assertKnownPaymentProvider(env) {
  const provider = String(env?.PAYMENT_PROVIDER || '').trim().toUpperCase();
  if (!provider) throw new Error('PAYMENT_PROVIDER_REQUIRED');
  if (!['MOCK', 'BASE_RPC'].includes(provider)) throw new Error('unknown PAYMENT_PROVIDER: ' + provider);
}

// ---------- Prepare Order Meta (verbatim port) ----------
export function prepareOrderMeta(first, hasFile, env = {}) {
  const fileKeys = hasFile ? [hasFile] : [];
  // Public callers must provide real order credentials. Test mode is explicit and is
  // only intended for authenticated/internal callers; the public webhook never sets it.
  const testMode = first.__test_mode === true;
  const rawEmail = String(first.client_email || (testMode ? 'hosam_atlas@hotmail.com' : ''));
  // Normalize so case/whitespace variants of the same address resolve to the same founder quote row.
  const email = rawEmail.trim().toLowerCase();
  const txHash = String(first.tx_hash || (testMode ? '0x' + '1'.repeat(64) : '')).trim();
  // Price NEVER comes from the client. A form field named expected_amount is deliberately ignored.
  const missing = [];
  if (!email && !testMode && String(first.__delivery_mode || 'EMAIL').trim().toUpperCase() === 'EMAIL') missing.push('client_email');
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash) && !testMode) missing.push('tx_hash');
  if (fileKeys.length === 0) missing.push('file_upload');
  const fname = first.__file_name || '';
  const ext = fname.toLowerCase().endsWith('.xlsx') ? 'xlsx' : (fname.toLowerCase().endsWith('.csv') ? 'csv' : 'unknown');
  return {
    test_mode: testMode,
    order_id: 'ORD-' + Date.now() + '-' + crypto.randomUUID().slice(0, 8),
    client_email: email,
    tx_hash: txHash,
    expected_amount: 0,
    price_source: 'UNRESOLVED',
    quote_ref: '',
    product_id: '',
    file_name: fname,
    file_ext: ext,
    invalid_input: missing.length > 0,
    invalid_reason: missing.join(','),
    payment_status: 'NOT_CHECKED',
    amount_paid: 0,
    test_price_override: testMode ? 75 : 0,
    wallet: String(env.ATLAS_WALLET_ADDRESS || WALLET).trim(),
    payer_wallet: String(first.__payer_wallet || '').trim().toLowerCase(),
    usdc_contract: USDC_CONTRACT,
  };
}

// ---------- Apply Resolved Price (verbatim port) ----------
// rows = quote rows for this client_email (ALL ACTIVE rows, returnAll semantics).
export function applyResolvedPrice(meta, quoteRows) {
  if (meta.test_mode) throw new Error('Apply Resolved Price must only run on the production path');
  const rows = quoteRows.filter(r => r && Object.keys(r).length > 0);
  if (rows.length > 1) {
    return { ...meta, price_ok: false, invalid_reason: 'MULTIPLE_QUOTES: more than one quote row matches this client_email', price_source: 'AMBIGUOUS', expected_amount: 0, quote_ref: '', product_id: '' };
  }
  const quote = rows.length ? rows[0] : null;
  const amount = quote ? Number(quote.agreed_amount) : 0;
  if (!quote || !(amount > 0)) {
    return { ...meta, price_ok: false, invalid_reason: 'NO_QUOTE: no agreed price on record for this client_email', price_source: 'NONE', expected_amount: 0, quote_ref: '', product_id: '' };
  }
  const quoteRef = quote.quote_id !== undefined && quote.quote_id !== null ? String(quote.quote_id) : '';
  return { ...meta, expected_amount: amount, price_source: 'FOUNDER_QUOTE', price_ok: true, quote_ref: quoteRef, product_id: quote.product_id ? String(quote.product_id) : '' };
}

// ---------- Apply Test Prepay (verbatim port; founder test path only) ----------
export function applyTestPrepay(meta) {
  if (!meta.test_mode) throw new Error('Apply Test Prepay must only run on the test path');
  const testPrice = meta.test_price_override > 0 ? meta.test_price_override : 0;
  return { ...meta, expected_amount: testPrice, price_source: 'TEST_OVERRIDE', payment_status: 'PAID', amount_paid: testPrice, payment_detail: 'test-mode prepay' };
}

// ---------- Clean and QA ----------
// Wave 3: the official offer has ONE cleaning engine —
// src/data-cleaning/engine.js (see src/core/offer.js). This wrapper keeps
// the historical return shape and QA-report format, but the actual
// trim / empty-to-null / dedupe work is delegated to that engine instead
// of the old inline implementation. The deprecated clean-v1 engine is not
// used here.
export function cleanAndQA(meta, gateResult, rows) {
  // Payment decision comes from the gate that actually ran, rows come from extraction.
  meta = { ...meta, ...gateResult };
  const rowsIn = rows.length;
  if (rowsIn === 0) {
    return { qa_passed: false, qa_report: 'FAIL: no data rows parsed from file', audit_report: 'ATLAS pre-import QA audit | FAIL: no data rows parsed from file', change_log: 'no changes: no data rows parsed', rows_in: 0, rows_out: 0, clean_rows: [], ...meta };
  }
  // Normalize header names (trim) before handing rows to the engine; the
  // engine then owns field-level cleaning for every tier.
  const headerNormalized = rows.map(r => {
    const out = {};
    for (const k of Object.keys(r)) out[k.trim()] = r[k];
    return out;
  });
  const fields = [...new Set(headerNormalized.flatMap(r => Object.keys(r)))].filter(f => f.length > 0);
  let cellsTrimmed = 0;
  let cellsEmptiedToNull = 0;
  for (const r of headerNormalized) {
    for (const f of fields) {
      const v = r[f];
      if (typeof v !== 'string') continue;
      if (v !== v.trim()) cellsTrimmed++;
      if (v.trim() === '') cellsEmptiedToNull++;
    }
  }
  let cleaned = headerNormalized;
  if (fields.length) {
    cleaned = applyOperation(cleaned, { type: 'trim_fields', fields }).rows;
    cleaned = applyOperation(cleaned, { type: 'empty_to_null', fields }).rows;
  }
  // Non-string empties (XLSX) still normalize to null, as before.
  cleaned = cleaned.map(r => {
    const out = {};
    for (const k of Object.keys(r)) {
      const v = r[k];
      out[k] = (v === '' || v === undefined) ? null : v;
    }
    return out;
  });
  // drop fully-empty rows
  const beforeDrop = cleaned.length;
  cleaned = cleaned.filter(r => Object.values(r).some(v => v !== null));
  const droppedEmpty = beforeDrop - cleaned.length;
  // dedupe via the official engine
  const deduped = applyOperation(cleaned, { type: 'dedupe_exact' }).rows;
  const dupes = cleaned.length - deduped.length;
  const rowsOut = deduped.length;
  // per-column empty stats
  const cols = {};
  for (const r of deduped) for (const k of Object.keys(r)) cols[k] = cols[k] || { empty: 0, total: 0 };
  for (const r of deduped) for (const k of Object.keys(cols)) {
    cols[k].total++;
    if (r[k] === null || r[k] === undefined) cols[k].empty++;
  }
  const colReport = Object.keys(cols).map(k => k + ': ' + cols[k].empty + '/' + cols[k].total + ' empty').join('; ');
  const qaPassed = rowsOut > 0;
  const qaReport = (qaPassed ? 'PASS' : 'FAIL')
    + ' | rows_in=' + rowsIn
    + ' | dropped_empty=' + droppedEmpty
    + ' | duplicates_removed=' + dupes
    + ' | rows_out=' + rowsOut
    + ' | columns: ' + colReport;
  const auditReport = 'ATLAS pre-import QA audit | ' + qaReport
    + ' | cells_trimmed=' + cellsTrimmed
    + ' | cells_emptied_to_null=' + cellsEmptiedToNull;
  const changeLog = [
    'trim_fields: ' + cellsTrimmed + ' cell(s) trimmed',
    'empty_to_null: ' + cellsEmptiedToNull + ' empty cell(s) set to null',
    'drop_empty_rows: ' + droppedEmpty + ' fully-empty row(s) dropped',
    'dedupe_exact: ' + dupes + ' exact duplicate row(s) removed',
    'rows: ' + rowsIn + ' in -> ' + rowsOut + ' out',
  ].join('\n');
  return { qa_passed: qaPassed, qa_report: qaReport, audit_report: auditReport, change_log: changeLog,
    change_counts: { cells_trimmed: cellsTrimmed, cells_emptied_to_null: cellsEmptiedToNull, dropped_empty_rows: droppedEmpty, duplicates_removed: dupes },
    rows_in: rowsIn, rows_out: rowsOut, clean_rows: deduped, ...meta };
}

// ---------- CSV / XLSX extraction (ports Extract CSV / Extract XLSX nodes) ----------
// headerRow: true; relaxQuotes: true for CSV (same options as the n8n nodes).
export function extractCSV(bytes) {
  const text = new TextDecoder('utf-8').decode(bytes);
  const rows = [];
  let field = '', row = [], inQuotes = false, header = null;
  const pushRow = () => {
    row.push(field); field = '';
    if (header === null) { header = row; }
    else if (row.length > 1 || row[0] !== '') {
      const obj = {};
      header.forEach((h, i) => { obj[h] = i < row.length ? row[i] : ''; });
      rows.push(obj);
    }
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') pushRow();
    else if (c === '\r') { /* skip */ }
    else field += c;
  }
  if (field !== '' || row.length) pushRow();
  return rows;
}

// XLSX via the pinned npm alias xlsx -> @stackline/xlsx@1.0.9 (hardened SheetJS-compatible fork).
// This keeps the existing XLSX API while avoiding the stale vulnerable 0.18.5 package.
// NOTE: tests cover parser compatibility locally; production XLSX performance under Worker limits
// still requires separate measurement and is NOT claimed by this port.
export async function extractXLSX(bytes) {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(bytes, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

// ---------- Build Clean CSV (ports Build Clean CSV convertToFile) ----------
export function buildCleanCSV(cleanRows) {
  if (!cleanRows.length) return new TextEncoder().encode('');
  const headers = Object.keys(cleanRows[0]);
  const esc = v => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'string' ? neutralizeCsvFormula(v) : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const r of cleanRows) lines.push(headers.map(h => esc(r[h])).join(','));
  return new TextEncoder().encode(lines.join('\n'));
}

// ---------- Ledger + audit ----------
async function insertLedger(db, row) {
  await db.prepare(
    `INSERT INTO order_ledger (order_id, client_email, tx_hash, quote_ref, status, qa_status, qa_report,
      payment_status, amount_paid, price_source, expected_amount, file_name, file_ext, rows_in, rows_out, product_id, delivery_channel, delivery_status, error, settlement_mode, chain_id, payer_wallet, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`
  ).bind(
    row.order_id ?? null, row.client_email ?? null, row.tx_hash ?? null, row.quote_ref ?? null,
    row.status, row.qa_status ?? null, row.qa_report ?? null, row.payment_status ?? null,
    row.amount_paid ?? null, row.price_source ?? null, row.expected_amount ?? null,
    row.file_name ?? null, row.file_ext ?? null, row.rows_in ?? null, row.rows_out ?? null, row.product_id ?? null,
    row.delivery_channel ?? null, row.delivery_status ?? null, row.last_error ?? null,
    row.settlement_mode ?? ((row.payment_status === 'PAID' && row.tx_hash) ? 'REAL' : 'MOCK'),
    row.chain_id ?? ((row.payment_status === 'PAID' && row.tx_hash) ? 'eip155:8453' : null),
    row.payer_wallet || null
  ).run();
}


// Finalize the PENDING payment-claim row (created before the gate) with the terminal state.
// The tx_hash stays claimed regardless of outcome: a paid-then-failed order can never be
// re-submitted with the same tx (no free redelivery).
async function finalizeLedger(db, orderId, row) {
  // A confirmed payment is monotonic: later QA/delivery/validation failures may change
  // the order state, but must never erase payment proof or downgrade PAID.
  await db.prepare(
    `UPDATE order_ledger SET status=?, qa_status=?, qa_report=?,
       payment_status=CASE WHEN payment_status='PAID' THEN 'PAID' ELSE COALESCE(?, payment_status, 'NOT_CHECKED') END,
       amount_paid=CASE WHEN payment_status='PAID' THEN COALESCE(amount_paid, ?) ELSE COALESCE(?, amount_paid) END,
       price_source=COALESCE(?, price_source), expected_amount=COALESCE(?, expected_amount),
       quote_ref=COALESCE(?, quote_ref), file_name=COALESCE(?, file_name), file_ext=COALESCE(?, file_ext),
       rows_in=COALESCE(?, rows_in), rows_out=COALESCE(?, rows_out), product_id=COALESCE(?, product_id),
       delivery_channel=COALESCE(?, delivery_channel), delivery_status=COALESCE(?, delivery_status),
       error=COALESCE(?, error), settlement_mode=COALESCE(?, settlement_mode),
       chain_id=COALESCE(?, chain_id), payer_wallet=COALESCE(?, payer_wallet), updated_at=datetime('now') WHERE order_id=?`
  ).bind(
    row.status, row.qa_status ?? null, row.qa_report ?? null, row.payment_status ?? null,
    row.amount_paid ?? null, row.amount_paid ?? null, row.price_source ?? null, row.expected_amount ?? null,
    row.quote_ref ?? null, row.file_name ?? null, row.file_ext ?? null, row.rows_in ?? null,
    row.rows_out ?? null, row.product_id ?? null, row.delivery_channel ?? null,
    row.delivery_status ?? null, row.last_error ?? null,
    row.settlement_mode ?? null, row.chain_id ?? null, row.payer_wallet || null, orderId
  ).run();
}

// Migration 0011 adds payer_wallet; runtime DDL is the safety net so the
// tier/trial code works before the migration is applied to production.
export async function ensurePayerWalletColumn(db) {
  try { await db.prepare('ALTER TABLE order_ledger ADD COLUMN payer_wallet TEXT').run(); }
  catch { /* column already present, or ledger not created yet */ }
}

// Confirmation-depth handling: after facilitator settlement the receipt
// may lag (NOT_FOUND) or sit in the latest block (PENDING_CONFIRMATION).
// Retry/wait a bounded number of times instead of failing a paying
// customer; callers route a still-pending gate to 202 + async recovery.
export async function verifyPaymentWithConfirmations(env, meta, priceMeta) {
  const retriesRaw = Number(env?.X402_CONFIRMATION_RETRIES ?? 5);
  const retries = Number.isFinite(retriesRaw) ? Math.min(10, Math.max(0, Math.floor(retriesRaw))) : 5;
  const delayRaw = Number(env?.X402_CONFIRMATION_DELAY_MS ?? 2000);
  const delayMs = Number.isFinite(delayRaw) ? Math.min(5000, Math.max(0, delayRaw)) : 2000;
  let gate = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0 && delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const receipt = await fetchReceipt(env, meta.tx_hash);
    gate = evaluatePaymentSafe(receipt, priceMeta, meta.tx_hash, '0x2105');
    if (gate.payment_status !== 'PENDING_CONFIRMATION' && gate.payment_status !== 'NOT_FOUND') break;
  }
  return gate;
}

// Reconcile a facilitator-confirmed settlement when downstream processing throws.
 // Existing claims are updated in place; INSERT OR IGNORE alone is unsafe because it
 // can silently leave an existing PENDING/NOT_CHECKED row unchanged.
export async function markSettlementReview(db, { order_id, client_email, tx_hash, product_id, error, price_source = null, expected_amount = null, payer_wallet = null }) {
  const existing = await db.prepare("SELECT order_id,tx_hash FROM order_ledger WHERE order_id=?").bind(String(order_id)).first();
  const message = "X402_POST_SETTLEMENT_PROCESS_ERROR: " + String(error || "unknown downstream error");
  if (existing) {
    await ensurePayerWalletColumn(db);
    await db.prepare("UPDATE order_ledger SET status='REVIEW_REQUIRED',payment_status='PAID',tx_hash=CASE WHEN tx_hash IS NULL OR tx_hash='' THEN ? ELSE tx_hash END,product_id=COALESCE(product_id,?),price_source=COALESCE(?,price_source),expected_amount=COALESCE(?,expected_amount),payer_wallet=COALESCE(?,payer_wallet),settlement_mode='REAL',chain_id='eip155:8453',error=?,updated_at=datetime('now') WHERE order_id=?")
      .bind(String(tx_hash),String(product_id),price_source,expected_amount,payer_wallet||null,message,String(order_id)).run();
  } else {
    await ensurePayerWalletColumn(db);
    await db.prepare("INSERT INTO order_ledger (order_id,client_email,tx_hash,product_id,status,payment_status,price_source,expected_amount,payer_wallet,settlement_mode,chain_id,error,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))")
      .bind(String(order_id),String(client_email||'').trim().toLowerCase(),String(tx_hash),String(product_id),"REVIEW_REQUIRED","PAID",price_source,expected_amount,payer_wallet||null,"REAL","eip155:8453",message).run();
  }
  return { order_id:String(order_id), status:"REVIEW_REQUIRED", payment_status:"PAID", settlement_mode:"REAL", chain_id:"eip155:8453" };
}

async function audit(db, source, externalId, payload, status, error) {
  try {
    await db.prepare(
      "INSERT INTO event_log (source, external_id, payload_json, status, error) VALUES (?, ?, ?, ?, ?)"
    ).bind(source, String(externalId), JSON.stringify(payload), status, error ?? null).run();
  } catch (e) {
    // UNIQUE(source, external_id) — a retried order id collides; that is the idempotency proof.
    return 'DUPLICATE';
  }
  return 'RECORDED';
}

// ---------- Delivery (M5 unified outbox) ----------
// Exactly-once per order via dedupe_key 'order|<orderId>|email'. SENT only on adapter
// ok:true — the unified outbox owns claim/settle; this wrapper keeps the M4 signature.
export async function deliverOrder(db, env, orderId, recipient, subject, text, attachmentKinds) {
  const outbox = createOutbox(db);
  const res = await outbox.deliver({
    dedupeKey: 'order|' + orderId + '|email',
    orderId,
    channel: 'email',
    recipient,
    subject,
    text,
    attachments: (attachmentKinds || []).map(k => ({ order_id: orderId, file_kind: k })),
    provider: getEmailProvider(env),
    timeoutMs: Number(env.EMAIL_TIMEOUT_MS || 15000),
    env,
  });
  return {
    delivery_status: res.delivery_status,
    delivery_error: res.error,
    duplicate: res.duplicate,
    attempts: res.attempts,
  };
}

// ---------- Full order pipeline ----------
// input: { client_email?, tx_hash?, __file_name, __file_bytes } (form fields + uploaded file)
export async function processOrder(db, env, input) {
  const t0 = Date.now();
  const hasFile = input.__file_bytes ? 'data' : '';
  const meta = prepareOrderMeta({
    client_email: input.client_email,
    tx_hash: input.tx_hash,
    __file_name: input.__file_name,
    __test_mode: input.__test_mode === true,
    __delivery_mode: input.__delivery_mode,
    __payer_wallet: input.__payer_wallet,
  }, hasFile, env);
  await ensurePayerWalletColumn(db);
  if (input.__order_id) meta.order_id = String(input.__order_id); // stable id for idempotency tests
  const requestedSettlementMode = String(input.__settlement_mode || '').trim().toUpperCase();
  const settlementMode = requestedSettlementMode || (meta.test_mode ? 'MOCK' : (String(env.SETTLEMENT_MODE || '').trim().toUpperCase() || (String(env.PAYMENT_PROVIDER || '').toUpperCase() === 'BASE_RPC' ? 'REAL' : 'MOCK')));
  const chainId = settlementMode === 'REAL' ? String(input.__chain_id || env.CHAIN_ID || 'eip155:8453') : (settlementMode === 'TESTNET' ? String(input.__chain_id || env.CHAIN_ID || 'eip155:84532') : null);

  // --- Input Valid gate (ports Reject Invalid Input branch) ---
  if (meta.invalid_input) {
    await insertLedger(db, {
      order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash, product_id: meta.product_id,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', last_error: meta.invalid_reason,
    });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', meta.invalid_reason);
    return { order_id: meta.order_id, order_status: 'REJECTED', reason: 'Invalid or missing fields: ' + meta.invalid_reason, audit: a, latency_ms: Date.now() - t0 };
  }

  // Validate the uploaded dataset before any payment verification/settlement path.
  // Unsupported extensions and empty/unusable datasets must never consume a payment.
  if (!['csv', 'xlsx'].includes(meta.file_ext)) {
    const reason = 'UNSUPPORTED_FILE_TYPE: only .csv and .xlsx are supported';
    await insertLedger(db, { order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', file_name: meta.file_name, file_ext: meta.file_ext, last_error: reason });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', reason);
    return { order_id: meta.order_id, order_status: 'REJECTED', reason, audit: a, latency_ms: Date.now() - t0 };
  }
  // D1-only storage encodes the original file as Base64 (~4/3 expansion). Reject oversized
  // uploads before quote/payment verification so a valid payment cannot be accepted and then
  // stranded by a storage-size failure.
  if (!input.__file_bytes || input.__file_bytes.byteLength > MAX_FILE_BYTES) {
    const actualBytes = input.__file_bytes?.byteLength ?? 0;
    const reason = 'FILE_SIZE_LIMIT_EXCEEDED: maximum ' + MAX_FILE_BYTES + ' bytes for D1-only storage';
    await insertLedger(db, {
      order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', file_name: meta.file_name, file_ext: meta.file_ext,
      last_error: reason + ' (received ' + actualBytes + ' bytes)',
    });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', reason);
    return { order_id: meta.order_id, order_status: 'REJECTED', reason, max_file_bytes: MAX_FILE_BYTES, actual_file_bytes: actualBytes, audit: a, latency_ms: Date.now() - t0 };
  }

  // --- Extract rows (ports Extract CSV / Extract XLSX + Repack File Binary) ---
  let rows = [];
  let extractError = null;
  try {
    if (meta.file_ext === 'xlsx') rows = await extractXLSX(input.__file_bytes);
    else rows = extractCSV(input.__file_bytes);
  } catch (e) {
    extractError = String(e?.message || e);
  }
  if (extractError) {
    await insertLedger(db, {
      order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash, product_id: meta.product_id,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', file_name: meta.file_name, file_ext: meta.file_ext,
      last_error: 'file_parse_error: ' + extractError,
    });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', 'file_parse_error');
    return { order_id: meta.order_id, order_status: 'REJECTED', reason: 'Could not parse uploaded file: ' + extractError, audit: a, latency_ms: Date.now() - t0 };
  }

  const usableRows = rows.filter(r => r && Object.values(r).some(v => v !== null && v !== undefined && String(v).trim() !== ''));
  if (usableRows.length === 0) {
    const reason = 'EMPTY_DATASET: no usable data rows were parsed';
    await insertLedger(db, { order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', file_name: meta.file_name, file_ext: meta.file_ext, rows_in: rows.length, rows_out: 0, last_error: reason });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', reason);
    return { order_id: meta.order_id, order_status: 'REJECTED', reason, audit: a, latency_ms: Date.now() - t0 };
  }
  // Per-tier row cap (trial 200 / agent 1,000 / standard 5,000). Reject
  // before quote/payment processing so an oversized upload never
  // consumes a payment transaction. The x402 route enforces the same cap
  // before settlement; this is the defense-in-depth check.
  const x402Tier = input.__x402_expected_amount !== undefined
    ? (tierById(input.__x402_tier_id) || paidTierByAmountUsdc(input.__x402_expected_amount))
    : null;
  const maxRows = x402Tier ? x402Tier.max_rows : MAX_DATA_ROWS;
  if (rows.length > maxRows) {
    const reason = 'ROW_LIMIT_EXCEEDED: maximum ' + maxRows + ' data rows' + (x402Tier ? ' for tier ' + x402Tier.id : '');
    await insertLedger(db, {
      order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash, product_id: meta.product_id,
      status: 'REJECTED', payment_status: 'NOT_CHECKED', file_name: meta.file_name, file_ext: meta.file_ext,
      rows_in: rows.length, rows_out: 0, last_error: reason,
    });
    const a = await audit(db, 'order', meta.order_id, meta, 'REJECTED', reason);
    return { order_id: meta.order_id, order_status: 'REJECTED', reason, max_rows: maxRows, tier: x402Tier?.id || null, audit: a, latency_ms: Date.now() - t0 };
  }

  let gate;   // the node-that-actually-ran payment result (Evaluate Payment or Apply Test Prepay)
  let priceMeta = meta;

  if (meta.test_mode) {
    gate = applyTestPrepay(meta);
  } else if (input.__x402_expected_amount !== undefined) {
    const x402Amount = Number(input.__x402_expected_amount);
    const x402ProductId = String(input.__x402_product_id || '').trim();
    const tier = x402Tier;
    const product = await db.prepare("SELECT product_id,status,price_usdc FROM products WHERE product_id=?").bind(x402ProductId).first();
    // Product row carries the canonical standard price; the settled amount
    // must match a paid tier exactly. Any race here preserves the payment.
    if (!tier || !product || String(product.status) !== 'ACTIVE' || Number(product.price_usdc) !== STANDARD_TIER.price_usdc) {
      await markSettlementReview(db, {
        order_id: meta.order_id, client_email: meta.client_email, tx_hash: meta.tx_hash,
        product_id: x402ProductId, error: 'X402_PRODUCT_PRICE_MISMATCH_AFTER_SETTLEMENT',
        price_source: tier?.price_source || 'X402', expected_amount: x402Amount, payer_wallet: meta.payer_wallet,
      });
      const a = await audit(db, 'order', meta.order_id, meta, 'REVIEW_REQUIRED', 'X402_PRODUCT_PRICE_MISMATCH_AFTER_SETTLEMENT');
      return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', tier: tier?.id || null, price_source: tier?.price_source || null, message: 'Settlement was confirmed, but product state/price changed. Payment preserved for reconciliation; do not pay again.', audit: a, latency_ms: Date.now() - t0 };
    }
    priceMeta = { ...meta, expected_amount: tier.price_usdc, price_source: tier.price_source, tier_id: tier.id, price_ok: true, quote_ref: 'x402:' + tier.id, product_id: x402ProductId };
    assertKnownPaymentProvider(env);
    await db.prepare(
      "INSERT OR IGNORE INTO order_ledger (order_id, client_email, tx_hash, product_id, status, payment_status, price_source, expected_amount, payer_wallet, settlement_mode, chain_id) VALUES (?, ?, ?, ?, 'PENDING', 'NOT_CHECKED', ?, ?, ?, ?, ?)"
    ).bind(meta.order_id, meta.client_email, meta.tx_hash, x402ProductId, tier.price_source, tier.price_usdc, meta.payer_wallet || null, settlementMode, chainId).run();
    const claimed = await db.prepare("SELECT order_id FROM order_ledger WHERE tx_hash=? LIMIT 1").bind(meta.tx_hash).first();
    if (!claimed || String(claimed.order_id) !== String(meta.order_id)) {
      const a = await audit(db, 'order', meta.order_id, meta, 'DUPLICATE_TX', 'tx_hash already claimed');
      return { order_id: meta.order_id, order_status: 'DUPLICATE_TX', tier: tier.id, price_source: tier.price_source, message: 'This x402 settlement transaction was already used.', audit: a, latency_ms: Date.now() - t0 };
    }
    // Confirmation depth: retry/wait for the receipt to be buried instead
    // of failing a customer whose payment the facilitator already settled.
    gate = await verifyPaymentWithConfirmations(env, meta, priceMeta);
    if (gate.payment_status === 'PENDING_CONFIRMATION' || gate.payment_status === 'NOT_FOUND') {
      // Still pending after bounded retries: persist the paid input and
      // return PENDING_CONFIRMATION (route maps to 202). The recovery
      // sweep re-verifies and delivers; never a 500, never pay again.
      const storage = getFileStorage(env);
      await putFileIfAbsent(storage, db, meta.order_id, 'original', meta.file_name || 'input.' + meta.file_ext, input.__file_bytes);
      const deliveryMode = String(input.__delivery_mode || 'API').trim().toUpperCase();
      await finalizeLedger(db, meta.order_id, {
        status: 'PENDING_CONFIRMATION', payment_status: 'PENDING_CONFIRMATION',
        amount_paid: tier.price_usdc, price_source: tier.price_source, expected_amount: tier.price_usdc,
        quote_ref: priceMeta.quote_ref, product_id: x402ProductId, payer_wallet: meta.payer_wallet,
        file_name: meta.file_name, file_ext: meta.file_ext, rows_in: rows.length,
        delivery_channel: deliveryMode.toLowerCase(), delivery_status: 'PENDING',
        settlement_mode: settlementMode, chain_id: chainId,
        last_error: 'X402_CONFIRMATION_PENDING: ' + String(gate.payment_detail || gate.payment_status),
      });
      const a = await audit(db, 'order', meta.order_id, meta, 'PENDING_CONFIRMATION', gate.payment_status);
      return { order_id: meta.order_id, order_status: 'PENDING_CONFIRMATION', payment_status: 'PENDING_CONFIRMATION',
        tier: tier.id, price_source: tier.price_source, amount_paid: tier.price_usdc,
        message: 'Payment settled; awaiting on-chain confirmations. Do not pay again — poll the order-status endpoint; delivery completes automatically once confirmed.',
        audit: a, latency_ms: Date.now() - t0 };
    }
    if (gate.payment_status !== 'PAID') {
      // Facilitator settlement is already confirmed. A mismatched independent
      // receipt check must trigger reconciliation, never erase the payment.
      await db.prepare("UPDATE order_ledger SET status='REVIEW_REQUIRED',payment_status='PAID',amount_paid=COALESCE(amount_paid,?),expected_amount=?,price_source=?,product_id=?,payer_wallet=COALESCE(?,payer_wallet),settlement_mode=?,chain_id=?,error=?,updated_at=datetime('now') WHERE order_id=?")
        .bind(tier.price_usdc,tier.price_usdc,tier.price_source,x402ProductId,meta.payer_wallet||null,settlementMode,chainId,'X402_RECEIPT_RECONCILIATION_REQUIRED: '+String(gate.payment_detail||gate.payment_status),meta.order_id).run();
      const a = await audit(db, 'order', meta.order_id, meta, 'REVIEW_REQUIRED', gate.payment_detail || gate.payment_status);
      return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', tier: tier.id, price_source: tier.price_source, message: 'Facilitator confirmed settlement but independent receipt verification needs reconciliation. Payment remains recorded as PAID; do not pay again.', audit: a, latency_ms: Date.now() - t0 };
    }
  } else {
    // A tx_hash already claimed by another order is a duplicate regardless of
    // quote state (the quote may already be consumed by the first order).
    // Read-only: a no-quote request still never consumes a fresh tx_hash.
    const priorTxClaim = await db.prepare(
      "SELECT order_id FROM order_ledger WHERE tx_hash = ? LIMIT 1"
    ).bind(meta.tx_hash).first();
    if (priorTxClaim && String(priorTxClaim.order_id) !== String(meta.order_id)) {
      const a = await audit(db, 'order', meta.order_id, meta, 'DUPLICATE_TX', 'tx_hash already claimed by ' + String(priorTxClaim.order_id));
      return { order_id: meta.order_id, order_status: 'DUPLICATE_TX', message: 'This payment transaction was already used or is being processed. Order rejected.', audit: a, latency_ms: Date.now() - t0 };
    }
    // --- Resolve Agreed Price (production only) ---
    const { results: quoteRows } = await db.prepare(
      "SELECT quote_id, client_email, agreed_amount, product_id FROM order_quotes WHERE client_email = ? AND status = 'ACTIVE' AND consumed_at IS NULL AND (expires_at IS NULL OR expires_at > datetime('now'))"
    ).bind(meta.client_email).all();
    priceMeta = applyResolvedPrice(meta, quoteRows);
    if (!priceMeta.price_ok) {
      const status = priceMeta.price_source === 'AMBIGUOUS' ? 'MULTIPLE_QUOTES' : 'NO_QUOTE';
      await finalizeLedger(db, meta.order_id, {
        status, payment_status: 'NOT_CHECKED', price_source: priceMeta.price_source,
        last_error: priceMeta.invalid_reason,
      });
      const a = await audit(db, 'order', meta.order_id, meta, status, priceMeta.invalid_reason);
      return { order_id: meta.order_id, order_status: status, message: priceMeta.invalid_reason, audit: a, latency_ms: Date.now() - t0 };
    }

    // --- Race-safe payment claim (production only): reserve tx_hash only AFTER a valid
    // founder quote exists. A no-quote request must not consume a customer's payment hash.
    // D1 is single-threaded and the UNIQUE(tx_hash) index is the concurrency authority.
    // Use INSERT OR IGNORE so a concurrent duplicate becomes a normal business result
    // rather than an uncaught UNIQUE exception; the follow-up read identifies the winner.
    assertKnownPaymentProvider(env);
    await db.prepare("INSERT OR IGNORE INTO order_ledger (order_id, client_email, tx_hash, product_id, status, payment_status, settlement_mode, chain_id) VALUES (?, ?, ?, ?, 'PENDING', 'NOT_CHECKED', ?, ?)")
      .bind(meta.order_id, meta.client_email, meta.tx_hash, priceMeta.product_id || null, settlementMode, chainId).run();

    const claimed = await db.prepare(
      "SELECT order_id, status FROM order_ledger WHERE tx_hash = ? LIMIT 1"
    ).bind(meta.tx_hash).first();
    if (!claimed) {
      throw new Error('PAYMENT_CLAIM_FAILED: tx_hash was not persisted');
    }
    if (String(claimed.order_id) !== String(meta.order_id)) {
      const a = await audit(db, 'order', meta.order_id, meta, 'DUPLICATE_TX', 'tx_hash already claimed by ' + String(claimed.order_id));
      return { order_id: meta.order_id, order_status: 'DUPLICATE_TX', message: 'This payment transaction was already used or is being processed. Order rejected.', audit: a, latency_ms: Date.now() - t0 };
    }

    // --- Check Tx Already Used (DB-level + code-level duplicate protection) ---
    const used = await db.prepare(
      "SELECT order_id FROM order_ledger WHERE tx_hash = ? AND status = 'DELIVERED' LIMIT 1"
    ).bind(meta.tx_hash).first();
    if (used) {
      await finalizeLedger(db, meta.order_id, {
        status: 'DUPLICATE_TX', payment_status: 'REUSED_TX', product_id: priceMeta.product_id, file_name: meta.file_name,
        price_source: priceMeta.price_source, expected_amount: priceMeta.expected_amount, quote_ref: priceMeta.quote_ref,
        last_error: 'same tx_hash already DELIVERED in ledger (used by ' + used.order_id + ')',
      });
      const a = await audit(db, 'order', meta.order_id, meta, 'DUPLICATE_TX', 'tx reused');
      return { order_id: meta.order_id, order_status: 'DUPLICATE_TX', message: 'This payment transaction was already used for a delivered order. Order rejected.', audit: a, latency_ms: Date.now() - t0 };
    }

    // --- Payment gate (Evaluate Payment via provider adapter; fixtures are SYNTHETIC) ---
    gate = await verifyPaymentWithConfirmations(env, meta, priceMeta);
    if (gate.payment_status === 'PENDING_CONFIRMATION') {
      // Paid but not yet buried: preserve the tx claim and route to review.
      // Never PAYMENT_FAILED (that would invite a duplicate payment) and
      // never deliver on an unconfirmed receipt.
      await finalizeLedger(db, meta.order_id, {
        status: 'REVIEW_REQUIRED', payment_status: 'PENDING_CONFIRMATION', amount_paid: gate.amount_paid, product_id: priceMeta.product_id,
        price_source: priceMeta.price_source, expected_amount: priceMeta.expected_amount,
        quote_ref: priceMeta.quote_ref, file_name: meta.file_name, file_ext: meta.file_ext,
        last_error: gate.payment_detail,
      });
      const a = await audit(db, 'order', meta.order_id, meta, 'REVIEW_REQUIRED', gate.payment_status);
      return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', message: 'Payment received but awaiting on-chain confirmations. Do not pay again; the order is queued for reconciliation.', audit: a, latency_ms: Date.now() - t0 };
    }
    if (gate.payment_status !== 'PAID') {
      await finalizeLedger(db, meta.order_id, {
        status: 'PAYMENT_FAILED', payment_status: gate.payment_status, amount_paid: gate.amount_paid, product_id: priceMeta.product_id,
        price_source: priceMeta.price_source, expected_amount: priceMeta.expected_amount,
        quote_ref: priceMeta.quote_ref, file_name: meta.file_name, file_ext: meta.file_ext,
        last_error: gate.payment_detail,
      });
      const a = await audit(db, 'order', meta.order_id, meta, 'PAYMENT_FAILED', gate.payment_status);
      return { order_id: meta.order_id, order_status: 'PAYMENT_FAILED', message: 'Payment not confirmed: ' + gate.payment_status + ' (' + gate.payment_detail + '). Order recorded for founder review.', audit: a, latency_ms: Date.now() - t0 };
    }
    // Single-use quote: claim atomically only now that payment is PAID, so a
    // failed/pending payment never burns the quote. Losing the claim means
    // the quote was already consumed (or expired mid-flight): the customer
    // has paid, so preserve as PAID + REVIEW_REQUIRED, never deliver free
    // and never reject as unpaid.
    if (priceMeta.quote_ref) {
      const claimedQuote = await claimQuote(db, priceMeta.quote_ref, meta.order_id);
      if (!claimedQuote) {
        await finalizeLedger(db, meta.order_id, {
          status: 'REVIEW_REQUIRED', payment_status: 'PAID', amount_paid: gate.amount_paid, product_id: priceMeta.product_id,
          price_source: priceMeta.price_source, expected_amount: priceMeta.expected_amount,
          quote_ref: priceMeta.quote_ref, file_name: meta.file_name, file_ext: meta.file_ext,
          last_error: 'QUOTE_ALREADY_CONSUMED_OR_EXPIRED',
        });
        const a = await audit(db, 'order', meta.order_id, meta, 'REVIEW_REQUIRED', 'QUOTE_ALREADY_CONSUMED_OR_EXPIRED');
        return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', message: 'Payment confirmed but the quote was already used or expired. Payment preserved for founder reconciliation; do not pay again.', audit: a, latency_ms: Date.now() - t0 };
      }
    }
  }

  return finalizePaidOrder(db, env, {
    meta, gate, priceMeta, rows, fileBytes: input.__file_bytes,
    deliveryMode: input.__delivery_mode, settlementMode, chainId, t0,
  });
}

async function putFileIfAbsent(storage, db, orderId, kind, fileName, bytes) {
  try {
    return await storage.put(db, orderId, kind, fileName, bytes);
  } catch (error) {
    if (!/UNIQUE constraint/i.test(String(error?.message || error))) throw error;
    const existing = await storage.get(db, orderId, kind);
    if (!existing) throw error;
    return { stored: true, duplicate: true, file_kind: kind };
  }
}

// Shared completion for a payment-confirmed order: preserve input, clean,
// store audit/cleaned/change-log artifacts, deliver (immediate API/A2A
// response, or legacy email outbox), finalize ledger. Used by the live
// pipeline and by pending-confirmation recovery.
export async function finalizePaidOrder(db, env, { meta, gate, priceMeta, rows, fileBytes, deliveryMode, settlementMode, chainId, t0 = Date.now(), originalAlreadyStored = false }) {
  // --- Preserve the paid input before transformation/delivery ---
  // Original bytes are retained under a unique file kind; no overwrite is allowed.
  const storage = getFileStorage(env);
  if (!originalAlreadyStored) {
    await putFileIfAbsent(storage, db, meta.order_id, 'original', meta.file_name || 'input.' + meta.file_ext, fileBytes);
  }

  // --- Clean and QA ---
  const qa = cleanAndQA(meta, gate, rows);
  if (!qa.qa_passed) {
    if (meta.test_mode) {
      await insertLedger(db, {
        order_id: meta.order_id, client_email: meta.client_email, tx_hash: null,
        status: 'QA_FAILED', qa_status: 'FAIL', qa_report: qa.qa_report,
        payment_status: qa.payment_status, amount_paid: qa.amount_paid,
        price_source: qa.price_source, expected_amount: qa.expected_amount, quote_ref: qa.quote_ref, product_id: priceMeta.product_id,
        file_name: meta.file_name, file_ext: meta.file_ext, rows_in: qa.rows_in, rows_out: qa.rows_out,
        last_error: qa.qa_report,
      });
    } else {
      await finalizeLedger(db, meta.order_id, {
        status: 'QA_FAILED', qa_status: 'FAIL', qa_report: qa.qa_report,
        payment_status: qa.payment_status, amount_paid: qa.amount_paid,
        price_source: qa.price_source, expected_amount: qa.expected_amount, quote_ref: qa.quote_ref,
        settlement_mode: settlementMode, chain_id: chainId,
        file_name: meta.file_name, file_ext: meta.file_ext, rows_in: qa.rows_in, rows_out: qa.rows_out,
        last_error: qa.qa_report,
      });
    }
    const a = await audit(db, 'order', meta.order_id, meta, 'QA_FAILED', qa.qa_report);
    return { order_id: meta.order_id, order_status: 'QA_FAILED', message: 'QA failed — founder review required. Order recorded.', qa_report: qa.qa_report, audit: a, latency_ms: Date.now() - t0 };
  }

  // --- Build delivery files + store (ports Build Clean CSV / QA report / convertToFile) ---
  const cleanCsv = buildCleanCSV(qa.clean_rows);
  const qaText = new TextEncoder().encode(qa.audit_report);
  const changeLogText = new TextEncoder().encode(qa.change_log);
  await putFileIfAbsent(storage, db, meta.order_id, 'clean_csv', `clean_${meta.order_id}.csv`, cleanCsv);
  await putFileIfAbsent(storage, db, meta.order_id, 'qa_report', `qa_${meta.order_id}.txt`, qaText);
  await putFileIfAbsent(storage, db, meta.order_id, 'change_log', `change_log_${meta.order_id}.txt`, changeLogText);

  // --- Delivery (outbox, idempotent) ---
  const subject = `ATLAS order ${meta.order_id} — pre-import QA: audit report + cleaned data + change log`;
  const text = `Order ${meta.order_id} complete.\n\n${qa.audit_report}\n\nChange log:\n${qa.change_log}\n\nAttached: cleaned CSV, QA audit report, change log.`;
  const mode = String(deliveryMode || 'EMAIL').trim().toUpperCase();
  const a2aDelivery = mode === 'A2A';
  const apiDelivery = mode === 'API';
  const immediateDelivery = a2aDelivery || apiDelivery;
  const dlv = immediateDelivery
    ? { delivery_status: 'AVAILABLE', delivery_error: null, duplicate: false, attempts: 0 }
    : await deliverOrder(db, env, meta.order_id, meta.client_email, subject, text, ['clean_csv', 'qa_report', 'change_log']);

  // --- Final ledger (ports Log Delivered / Respond Final) ---
  const finalStatus = dlv.delivery_status === 'SENT' || (immediateDelivery && dlv.delivery_status === 'AVAILABLE') ? 'DELIVERED' : 'DELIVERY_FAILED';
  const finalRow = {
    status: finalStatus, qa_status: 'PASS', qa_report: qa.qa_report,
    payment_status: qa.payment_status, amount_paid: qa.amount_paid,
    price_source: qa.price_source, expected_amount: qa.expected_amount, quote_ref: qa.quote_ref, product_id: priceMeta.product_id,
    file_name: meta.file_name, file_ext: meta.file_ext, rows_in: qa.rows_in, rows_out: qa.rows_out,
    delivery_channel: a2aDelivery ? 'a2a' : (apiDelivery ? 'api' : 'email'), delivery_status: dlv.delivery_status, payer_wallet: meta.payer_wallet,
    settlement_mode: settlementMode, chain_id: chainId,
    last_error: dlv.delivery_error || null,
  };
  if (meta.test_mode) {
    await insertLedger(db, { order_id: meta.order_id, client_email: meta.client_email, tx_hash: null, ...finalRow });
  } else {
    await finalizeLedger(db, meta.order_id, finalRow);
  }

  const a = await audit(db, 'order', meta.order_id, meta, finalStatus, dlv.delivery_error || null);
  const reputation = (meta.test_mode || env.PAYMENT_PROVIDER === 'MOCK') ? {skipped:true,reason:'SYNTHETIC_ORDER_OR_PAYMENT'} : await recordReputation(db, {
    event_type: finalStatus === 'DELIVERED' ? 'ORDER_SUCCESS' : 'ORDER_DELIVERY_FAILED',
    order_id: meta.order_id,
    score_delta: finalStatus === 'DELIVERED' ? 1 : -0.25,
    evidence: {status: finalStatus, delivery_status: dlv.delivery_status, qa_status: 'PASS'}
  });
  if (!meta.test_mode) { try { await emitAgentEvent(db,{type:finalStatus === 'DELIVERED' ? 'order.completed' : 'order.failed',data:{order_id:meta.order_id,status:finalStatus,product_id:meta.product_id}}); } catch {} }
  const tierId = priceMeta.tier_id || null;
  return {
    order_id: meta.order_id,
    order_status: finalStatus, delivery: dlv, qa_report: qa.qa_report, audit_report: qa.audit_report,
    change_log: qa.change_log, change_counts: qa.change_counts,
    product_id: priceMeta.product_id, quote_ref: qa.quote_ref, tier: tierId, price_source: qa.price_source,
    rows_in: qa.rows_in, rows_out: qa.rows_out,
    payment_status: qa.payment_status, amount_paid: qa.amount_paid,
    ...(immediateDelivery ? { artifacts: {
      cleaned_csv: new TextDecoder().decode(cleanCsv),
      qa_report: qa.audit_report,
      change_log: qa.change_log,
    } } : {}),
    reputation,
    message: a2aDelivery
      ? 'Pre-import QA complete. Audit report, cleaned file, and change log are in the A2A artifacts.'
      : apiDelivery
        ? 'Pre-import QA complete. Audit report, cleaned file, and change log are in this response; poll order status with your order id + tx hash if needed. Email delivery is not promised.'
        : 'Order processed. Delivery by email.',
    audit: a, latency_ms: Date.now() - t0,
  };
}

// Async recovery for PENDING_CONFIRMATION orders: re-verify the settled
// tx and, once buried, complete delivery from the persisted original
// file. Idempotent: only PENDING_CONFIRMATION rows are touched, file
// puts are if-absent, and a still-pending receipt changes nothing.
export async function completePendingX402Order(db, env, orderId) {
  await ensurePayerWalletColumn(db);
  const row = await db.prepare('SELECT * FROM order_ledger WHERE order_id = ?').bind(String(orderId)).first();
  if (!row || String(row.status) !== 'PENDING_CONFIRMATION') {
    return { order_id: String(orderId), order_status: row ? String(row.status) : 'NOT_FOUND', recovered: false };
  }
  const tier = tierById(String(row.quote_ref || '').replace(/^x402:/, '')) || paidTierByAmountUsdc(row.expected_amount);
  const meta = prepareOrderMeta({
    client_email: row.client_email, tx_hash: row.tx_hash, __file_name: row.file_name,
    __delivery_mode: String(row.delivery_channel || 'api').toUpperCase(),
    __payer_wallet: row.payer_wallet,
  }, 'data', env);
  meta.order_id = String(row.order_id);
  const priceMeta = { ...meta, expected_amount: Number(row.expected_amount), price_source: row.price_source,
    tier_id: tier?.id || null, quote_ref: row.quote_ref, product_id: row.product_id };
  const gate = await verifyPaymentWithConfirmations(
    { ...env, X402_CONFIRMATION_RETRIES: env?.X402_CONFIRMATION_RETRIES ?? 2 }, meta, priceMeta);
  if (gate.payment_status === 'PENDING_CONFIRMATION' || gate.payment_status === 'NOT_FOUND') {
    return { order_id: meta.order_id, order_status: 'PENDING_CONFIRMATION', recovered: false };
  }
  if (gate.payment_status !== 'PAID') {
    await finalizeLedger(db, meta.order_id, {
      status: 'REVIEW_REQUIRED', payment_status: 'PAID', amount_paid: Number(row.expected_amount),
      price_source: row.price_source, expected_amount: Number(row.expected_amount),
      last_error: 'X402_RECEIPT_RECONCILIATION_REQUIRED: ' + String(gate.payment_detail || gate.payment_status),
    });
    return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', recovered: false };
  }
  const storage = getFileStorage(env);
  const original = await storage.get(db, meta.order_id, 'original');
  if (!original?.bytes) {
    await finalizeLedger(db, meta.order_id, {
      status: 'REVIEW_REQUIRED', payment_status: 'PAID', amount_paid: Number(row.expected_amount),
      last_error: 'X402_PENDING_ORIGINAL_FILE_MISSING',
    });
    return { order_id: meta.order_id, order_status: 'REVIEW_REQUIRED', recovered: false };
  }
  const rows = meta.file_ext === 'xlsx' ? await extractXLSX(original.bytes) : extractCSV(original.bytes);
  const result = await finalizePaidOrder(db, env, {
    meta, gate, priceMeta, rows, fileBytes: original.bytes,
    deliveryMode: String(row.delivery_channel || 'api').toUpperCase(),
    settlementMode: row.settlement_mode || 'REAL', chainId: row.chain_id || 'eip155:8453',
    originalAlreadyStored: true,
  });
  return { ...result, recovered: result.order_status === 'DELIVERED' };
}

export async function recoverPendingX402Orders(db, env, { limit = 20 } = {}) {
  const n = Math.min(50, Math.max(1, Number(limit) || 20));
  let rows = [];
  try {
    const q = await db.prepare("SELECT order_id FROM order_ledger WHERE status = 'PENDING_CONFIRMATION' ORDER BY created_at ASC LIMIT ?").bind(n).all();
    rows = q?.results || [];
  } catch { return { checked: 0, delivered: 0, still_pending: 0, review_required: 0 }; }
  const counts = { checked: rows.length, delivered: 0, still_pending: 0, review_required: 0 };
  for (const r of rows) {
    try {
      const res = await completePendingX402Order(db, env, r.order_id);
      if (res.order_status === 'DELIVERED') counts.delivered++;
      else if (res.order_status === 'PENDING_CONFIRMATION') counts.still_pending++;
      else counts.review_required++;
    } catch { counts.review_required++; }
  }
  return counts;
}

