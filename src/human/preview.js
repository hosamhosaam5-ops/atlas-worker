// Free preview endpoint: POST /preview on the main Worker. This is the
// free tier of the one official offer (src/core/offer.js PREVIEW_TIER,
// CEO launch 2026-12-16): a QA audit report + change log over up to 100
// submitted rows, cleaned output truncated to the first 10 rows, so a
// preview can never be stitched into a full cleaned file. Larger files
// use a paid tier (trial/agent/standard).
//
// Truthfulness / safety rules (STATUS.md):
//   * Works while the paid offer is PAUSED — it is free and takes no
//     payment. Wording is dynamic: paused responses say do-not-pay, live
//     responses point at the x402 tiers and never claim MOCK_ONLY.
//   * NO storage: preview bytes are cleaned in memory and discarded. This
//     module has no DB/R2 access at all, so it cannot write preview data.
//   * Same engine as every paid tier (src/data-cleaning/engine.js:
//     trim_fields, empty_to_null, dedupe_exact) and the same CSV formula
//     neutralization (src/core/csv-safety.js) on every returned cell, so a
//     previewed cell starting with =, +, - or @ is inert text.
//   * Body size is capped by the caller via BODY_LIMITS.preview +
//     readBodyLimited (src/core/http-limits.js); rate limiting likewise.
import { parseCsv, applyOperation, serializeCsv } from '../data-cleaning/engine.js';
import { neutralizeCsvFormula } from '../core/csv-safety.js';
import { PREVIEW_TIER, publicOfferSummary } from '../core/offer.js';

export const PREVIEW_MAX_ROWS_RETURNED = PREVIEW_TIER.max_output_rows; // 10
// QA audit covers up to 100 input rows (PREVIEW_TIER.max_rows). A larger
// file is refused with a truthful error pointing at the paid tiers
// instead of burning unbounded CPU for free.
export const PREVIEW_MAX_INPUT_ROWS = PREVIEW_TIER.max_rows; // 100

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Pure preview computation over CSV text. Throws engine faults ({code}) for
// malformed CSV; the HTTP handler maps them to 400s.
export function buildPreview(csvText) {
  let parsed;
  try {
    parsed = parseCsv(String(csvText ?? ''), { maxRows: PREVIEW_MAX_INPUT_ROWS });
  } catch (e) {
    // A single-column CSV has no delimiter to detect; treat it as comma CSV
    // instead of refusing a legitimate preview.
    if (e?.code !== 'CSV_DELIMITER_UNDETECTED') throw e;
    parsed = parseCsv(String(csvText ?? ''), { maxRows: PREVIEW_MAX_INPUT_ROWS, delimiter: ',' });
  }
  const headers = parsed.headers.map((h) => h.trim());
  // Normalize header names (trim) exactly like order intake does, then let
  // the official engine own field-level cleaning.
  let rows = parsed.rows.map((r) => {
    const out = {};
    parsed.headers.forEach((h, i) => { out[headers[i]] = r[h]; });
    return out;
  });
  const rowsIn = rows.length;
  let cellsTrimmed = 0;
  let cellsEmptiedToNull = 0;
  for (const row of rows) {
    for (const h of headers) {
      const v = row[h];
      if (typeof v !== 'string') continue;
      if (v !== v.trim()) cellsTrimmed++;
      if (v.trim() === '') cellsEmptiedToNull++;
    }
  }
  if (headers.length) {
    rows = applyOperation(rows, { type: 'trim_fields', fields: headers }).rows;
    rows = applyOperation(rows, { type: 'empty_to_null', fields: headers }).rows;
  }
  const beforeDrop = rows.length;
  rows = rows.filter((r) => Object.values(r).some((v) => v !== null));
  const droppedEmptyRows = beforeDrop - rows.length;
  const deduped = applyOperation(rows, { type: 'dedupe_exact' }).rows;
  const duplicatesRemoved = rows.length - deduped.length;

  const truncated = deduped.slice(0, PREVIEW_MAX_ROWS_RETURNED);
  // Neutralize formula cells in the JSON rows too, not only in the CSV text:
  // a customer pasting JSON values into a spreadsheet gets the same safety.
  let formulaCellsNeutralized = 0;
  const previewRows = truncated.map((row) => {
    const out = {};
    for (const h of headers) {
      const v = row[h] ?? null;
      const safe = neutralizeCsvFormula(v);
      if (safe !== v) formulaCellsNeutralized++;
      out[h] = safe;
    }
    return out;
  });
  // serializeCsv applies neutralizeCsvFormula itself; feed it the raw
  // truncated rows so neutralization happens exactly once in the CSV text.
  const previewCsv = new TextDecoder().decode(serializeCsv(truncated, headers, ','));

  const emptyByColumn = {};
  for (const h of headers) {
    emptyByColumn[h] = deduped.filter((r) => r[h] === null || r[h] === undefined).length;
  }

  const qa = {
      rows_in: rowsIn,
      rows_out: deduped.length,
      rows_returned: previewRows.length,
      truncated: deduped.length > previewRows.length,
      dropped_empty_rows: droppedEmptyRows,
      duplicates_removed: duplicatesRemoved,
      cells_trimmed: cellsTrimmed,
      cells_emptied_to_null: cellsEmptiedToNull,
      formula_cells_neutralized: formulaCellsNeutralized,
    empty_by_column: emptyByColumn,
  };
  const auditReport = 'ATLAS pre-import QA audit (free preview)'
    + ' | rows_in=' + qa.rows_in
    + ' | rows_out=' + qa.rows_out
    + ' | dropped_empty=' + qa.dropped_empty_rows
    + ' | duplicates_removed=' + qa.duplicates_removed
    + ' | cells_trimmed=' + qa.cells_trimmed
    + ' | cells_emptied_to_null=' + qa.cells_emptied_to_null
    + ' | columns: ' + headers.map((h) => h + ': ' + emptyByColumn[h] + '/' + deduped.length + ' empty').join('; ');
  const changeLog = [
    'trim_fields: ' + qa.cells_trimmed + ' cell(s) trimmed',
    'empty_to_null: ' + qa.cells_emptied_to_null + ' empty cell(s) set to null',
    'drop_empty_rows: ' + qa.dropped_empty_rows + ' fully-empty row(s) dropped',
    'dedupe_exact: ' + qa.duplicates_removed + ' exact duplicate row(s) removed',
    'preview_truncation: cleaned output truncated to ' + qa.rows_returned + ' of ' + qa.rows_out + ' row(s); full file requires a paid tier',
  ].join('\n');
  return {
    headers,
    preview_rows: previewRows,
    preview_csv: previewCsv,
    audit_report: auditReport,
    change_log: changeLog,
    qa,
  };
}

// HTTP handler for POST /preview. Accepts JSON {csv: "..."} or a raw
// text/csv body. `bytes` must already be size-capped by the caller
// (readBodyLimited); this handler never touches storage.
export async function handleFreePreview(request, bytes, { active = false, origin = '' } = {}) {
  const contentType = (request.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
  let csvText;
  if (contentType === 'application/json') {
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON', message: 'Body must be JSON like {"csv":"a,b\\n1,2"} or raw text/csv.' }, 400);
    }
    if (!body || typeof body.csv !== 'string' || body.csv.length === 0) {
      return jsonResponse({ ok: false, error: 'CSV_REQUIRED', message: 'JSON body must carry a non-empty "csv" string.' }, 400);
    }
    csvText = body.csv;
  } else if (contentType === 'text/csv' || contentType === 'application/csv' || contentType === 'text/plain' || contentType === '') {
    csvText = new TextDecoder().decode(bytes);
    if (!csvText.trim()) {
      return jsonResponse({ ok: false, error: 'CSV_REQUIRED', message: 'Request body is empty; send CSV text or JSON {"csv": "..."}.' }, 400);
    }
  } else {
    return jsonResponse({ ok: false, error: 'UNSUPPORTED_CONTENT_TYPE', message: 'Use application/json {"csv": "..."} or text/csv.' }, 415);
  }

  let preview;
  try {
    preview = buildPreview(csvText);
  } catch (e) {
    const code = String(e?.code || 'CSV_INVALID');
    const status = code === 'ROW_LIMIT_EXCEEDED' ? 413 : 400;
    return jsonResponse({
      ok: false,
      error: code,
      message: code === 'ROW_LIMIT_EXCEEDED'
        ? `Free preview QA accepts at most ${PREVIEW_MAX_INPUT_ROWS} data rows; larger files use a paid tier (trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows).`
        : 'The submitted CSV could not be parsed; check headers, quoting, and row widths.',
      ...(e?.details ? { details: e.details } : {}),
    }, status);
  }

  return jsonResponse({
    ok: true,
    tier: 'preview',
    price_usdc: 0,
    offer_status: active ? 'ACTIVE' : 'PAUSED',
    payment_mode: active ? 'X402_LIVE' : 'PAUSED',
    stored: false,
    message: active
      ? 'Free preview: QA audit up to 100 rows, first 10 cleaned rows only, nothing stored. Full cleaned file + audit report + change log via x402 tiers (trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows), delivered in the API/A2A response.'
      : 'Free preview: QA audit up to 100 rows, first 10 cleaned rows only, nothing stored. Paid checkout is PAUSED — do not submit payment.',
    ...preview,
    offer: publicOfferSummary({ active, origin }),
  }, 200);
}
