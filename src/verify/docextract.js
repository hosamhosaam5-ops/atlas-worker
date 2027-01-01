// ATLAS doc_extract (0.002 USDC): deterministic document-text -> structured
// JSON. Regex/heuristic parsing only -- NO OCR, no LLM. Send text (or a
// public text/html URL), not scanned images. Inputs are not stored.
// Competitors: LLM docsmith ~0.001, deterministic invoice parser 0.004;
// priced between them for bilingual (English + Arabic) labelled fields,
// IBAN mod-97 validation, line items and a totals cross-check.

import { fetchPublic } from './engine.js';
import { htmlToMarkdown } from './extract.js';

const KINDS = ['invoice', 'receipt', 'statement', 'contract', 'auto'];
const MAX_CHARS = 20_000;
const NOTE = 'Deterministic text parsing only: NO OCR (send text, not scanned images), no LLM. ' +
  'Fields are heuristic extractions with confidence + evidence; verify amounts, dates and IBAN before paying. Inputs are not stored.';

const fail = (error, message) => ({ ok: false, error, charged: false, message });

export function validateDocExtractInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return fail('INVALID_JSON_BODY', 'Send {text:"..."} or {url:"https://..."}, optional kind. Not charged.');
  }
  const extra = Object.keys(body).filter((k) => !['text', 'url', 'kind'].includes(k));
  if (extra.length) return { ...fail('UNKNOWN_FIELDS', 'Only text, url and kind are accepted. Not charged.'), fields: extra };
  const hasText = body.text !== undefined, hasUrl = body.url !== undefined;
  if (hasText === hasUrl) return fail(hasText ? 'TEXT_AND_URL' : 'TEXT_OR_URL_REQUIRED', 'Send exactly one of text or url. Not charged.');
  const kind = body.kind === undefined ? 'auto' : body.kind;
  if (!KINDS.includes(kind)) return fail('INVALID_KIND', `kind must be one of ${KINDS.join('|')}. Not charged.`);
  if (hasText) {
    if (typeof body.text !== 'string' || !body.text.trim()) return fail('TEXT_REQUIRED', 'text must be a non-empty string. Not charged.');
    if (body.text.length > MAX_CHARS) return fail('TEXT_TOO_LONG', `text exceeds ${MAX_CHARS} characters. Not charged.`);
    return { ok: true, input: { text: body.text, kind } };
  }
  if (typeof body.url !== 'string' || !body.url.trim()) return fail('URL_REQUIRED', 'url must be a non-empty string. Not charged.');
  const raw = body.url.trim();
  if (raw.length > 2048) return fail('URL_TOO_LONG', 'URL exceeds 2048 characters. Not charged.');
  let u;
  try { u = new URL(raw); } catch { return fail('INVALID_URL', 'url is not a valid URL. Not charged.'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) {
    return fail('INVALID_URL', 'Only public http/https URLs without credentials are accepted. Not charged.');
  }
  u.hash = '';
  return { ok: true, input: { url: u.toString(), kind } };
}

// ---- normalisation helpers -------------------------------------------------
// Arabic-Indic (٠-٩) and Eastern Arabic (۰-۹) digits -> ASCII; Arabic decimal
// separator ٫ -> '.', thousands ٬ and NBSP-like spaces removed/normalised.
const normDigits = (s) => String(s)
  .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
  .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
  .replace(/٫/g, '.').replace(/٬/g, ',').replace(/[  ]/g, ' ');
const clean = (s) => normDigits(s).replace(/[*_`#>]/g, ' ').replace(/\s+/g, ' ').trim();
const field = (value, confidence, evidence, extra = {}) =>
  ({ value, confidence: Math.round(confidence * 100) / 100, evidence: String(evidence).trim().slice(0, 200), ...extra });

// Amount token: 1,234.56 / 1234.56 / 1234 / (123.45) / -123.45
const AMOUNT_RE = /\(?-?\d{1,3}(?:,\d{3})+(?:\.\d{1,3})?\)?|\(?-?\d+(?:\.\d{1,3})?\)?/g;
function parseAmount(tok) {
  if (tok == null) return null;
  let t = String(tok).trim();
  const neg = /^\(.*\)$/.test(t);
  t = t.replace(/[(),]/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : null;
}
// Last plausible amount on a line (labels come first, amount last), skipping
// percentages and bare years / counts when a decimal amount exists.
function amountOnLine(line) {
  const noPct = line.replace(/-?\d+(?:\.\d+)?\s*%/g, ' ');
  const toks = [...noPct.matchAll(AMOUNT_RE)].map((m) => m[0]);
  if (!toks.length) return null;
  const withDec = toks.filter((t) => t.includes('.') || t.includes(','));
  return parseAmount((withDec.length ? withDec : toks).at(-1));
}

// ---- dates -----------------------------------------------------------------
const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'مايو': 5, 'يونيو': 6,
  'يوليو': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12,
  'كانون الثاني': 1, 'شباط': 2, 'آذار': 3, 'نيسان': 4, 'أيار': 5, 'حزيران': 6,
  'تموز': 7, 'آب': 8, 'أيلول': 9, 'تشرين الأول': 10, 'تشرين الثاني': 11, 'كانون الأول': 12,
};
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
function isoDate(y, m, d) {
  y = +y; m = +m; d = +d;
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function datesIn(line) {
  const out = [];
  for (const m of line.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) { const v = isoDate(m[1], m[2], m[3]); if (v) out.push(v); }
  // dd/mm/yyyy (also dd-mm-yyyy, dd.mm.yyyy); swap only if first part > 12 is impossible for month slot check below
  for (const m of line.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/g)) {
    let [, a, b, y] = m; let v = isoDate(y, b, a);           // dd/mm/yyyy
    if (!v && +a <= 12 && +b > 12) v = isoDate(y, a, b);     // mm/dd/yyyy fallback
    if (v) out.push(v);
  }
  for (const m of line.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_ALT})\\s+(\\d{4})\\b`, 'gi'))) {
    const v = isoDate(m[3], MONTHS[m[2].toLowerCase()], m[1]); if (v) out.push(v);
  }
  for (const m of line.matchAll(new RegExp(`\\b(${MONTH_ALT})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'))) {
    const v = isoDate(m[3], MONTHS[m[1].toLowerCase()], m[2]); if (v) out.push(v);
  }
  return [...new Set(out)];
}

// ---- IBAN (ISO 13616 mod-97) ----------------------------------------------
function ibanValid(iban) {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || s.length < 15 || s.length > 34) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of rearranged) {
    const digits = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

// ---- kind detection ---------------------------------------------------------
function detectKind(text) {
  const t = text.toLowerCase();
  const score = {
    invoice: (t.match(/invoice|فاتورة|الفاتورة/g) || []).length,
    receipt: (t.match(/receipt|إيصال|ايصال|سند قبض/g) || []).length,
    statement: (t.match(/statement|كشف حساب|كشف الحساب/g) || []).length,
    contract: (t.match(/contract|agreement|عقد|اتفاقية/g) || []).length,
  };
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : 'invoice'; // amounts present but unlabelled: invoice is the safest default shape
}

// Labelled-amount scan: returns [{amount, line, priority}] for lines whose
// label matches; priority lets "Amount due" beat a plain "Total".
function labelledAmounts(lines, patterns, exclude) {
  const hits = [];
  lines.forEach((line, i) => {
    if (exclude && exclude.test(line)) return;
    for (let p = 0; p < patterns.length; p++) {
      if (patterns[p].test(line)) {
        const amount = amountOnLine(line.replace(patterns[p], ' '));
        if (amount !== null) hits.push({ amount, line, priority: patterns.length - p, index: i });
        break;
      }
    }
  });
  return hits;
}
const pickAmount = (hits) => hits.length
  ? [...hits].sort((a, b) => b.priority - a.priority || b.index - a.index)[0] : null;

const RE = {
  vendor: /^(?:vendor|seller|supplier|from|company|الشركة|المورّ?د|البائع|من)\s*[:：-]\s*(.+)$/i,
  docNo: [
    /(?:invoice|statement|receipt|document|bill)\s*(?:no\.?|number|#|num\.?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/i,
    /(?:رقم\s*(?:الفاتورة|الكشف|الإيصال|الايصال|المستند)|الفاتورة\s*رقم)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/,
    /(?:invoice|فاتورة)\s*[:#]\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/i,
    /^\s*رقم\s*[:#]\s*([A-Za-z0-9][A-Za-z0-9\-/]*)/,
  ],
  issueDate: /issue\s*date|invoice\s*date|date\s*of\s*issue|تاريخ\s*الإصدار|تاريخ\s*الفاتورة|^\s*(?:date|التاريخ)\s*[:：]/i,
  dueDate: /due\s*date|payment\s*due|pay\s*by|تاريخ\s*الاستحقاق|الاستحقاق|يستحق/i,
  subtotal: [/sub[\s-]?total/i, /المجموع\s*الفرعي/, /المبلغ\s*قبل\s*الضريبة/, /قبل\s*الضريبة/, /net\s*(?:amount|total)/i],
  tax: [/(?:vat|tax)\b/i, /ضريبة\s*القيمة\s*المضافة/, /القيمة\s*المضافة/, /الضريبة/, /ضريبة/],
  taxId: /(?:vat|tax)\s*(?:no\.?|number|id|reg)|الرقم\s*الضريبي|رقم\s*التسجيل\s*الضريبي/i,
  discount: [/discount/i, /الخصم/, /خصم/, /الحسم/],
  total: [
    /amount\s*due|balance\s*due|total\s*due|grand\s*total/i,
    /المبلغ\s*المستحق|الإجمالي\s*المستحق|اجمالي\s*المستحق/,
    /^\s*(?:total|الإجمالي|الاجمالي|المجموع\s*الكلي)\b/i,
    /\btotal\b|الإجمالي|الاجمالي/,
  ],
};

function extract(text, requestedKind) {
  const warnings = [];
  const rawLines = text.split(/\r?\n/);
  const lines = rawLines.map(clean).filter(Boolean);
  const whole = lines.join('\n');
  const kind = requestedKind && requestedKind !== 'auto' ? requestedKind : detectKind(whole);

  // Vendor: labelled line wins; else first prominent line that is not a
  // document title / label / date / amount row.
  let vendor = null;
  for (const line of lines) {
    const m = line.match(RE.vendor);
    if (m && m[1].trim().length >= 2) { vendor = field(m[1].trim().slice(0, 120), 0.9, line); break; }
  }
  if (!vendor) {
    const skip = /^(invoice|receipt|statement|contract|agreement|فاتورة|إيصال|كشف|عقد|tax invoice)\b/i;
    for (const line of lines.slice(0, 6)) {
      if (line.length < 2 || line.length > 80 || skip.test(line)) continue;
      if (/[:：]/.test(line) || datesIn(line).length || /@|https?:|www\./i.test(line)) continue;
      if ((line.match(/\d/g) || []).length > line.length / 3) continue;
      vendor = field(line, 0.55, line); break;
    }
  }

  // Document number
  let invoiceNumber = null;
  outer: for (let p = 0; p < RE.docNo.length; p++) {
    for (const line of lines) {
      const m = line.match(RE.docNo[p]);
      if (m && !/^\d{4}$/.test(m[1])) { invoiceNumber = field(m[1], p < 2 ? 0.92 : 0.7, line); break outer; }
    }
  }

  // Dates
  let issueDate = null, dueDate = null; const allDates = [];
  for (const line of lines) {
    const ds = datesIn(line);
    ds.forEach((d) => allDates.push({ d, line }));
    if (!dueDate && ds.length && RE.dueDate.test(line)) dueDate = field(ds[0], 0.9, line);
    else if (!issueDate && ds.length && RE.issueDate.test(line)) issueDate = field(ds[0], 0.9, line);
  }
  if (!issueDate && allDates.length) {
    const first = allDates.find((x) => !dueDate || x.d !== dueDate.value) || allDates[0];
    issueDate = field(first.d, 0.6, first.line);
  }
  if (new Set(allDates.map((x) => x.d)).size > 2) warnings.push('multiple_dates_found: issue/due dates are best-effort');

  // Money fields
  const subHits = labelledAmounts(lines, RE.subtotal);
  const taxHits = labelledAmounts(lines, RE.tax, RE.taxId);
  const discHits = labelledAmounts(lines, RE.discount);
  const totalHits = labelledAmounts(lines, RE.total, /sub[\s-]?total|المجموع\s*الفرعي/i);
  const sub = pickAmount(subHits), tax = pickAmount(taxHits),
    disc = pickAmount(discHits), tot = pickAmount(totalHits);
  const distinct = (hits) => [...new Set(hits.map((h) => h.amount))];
  if (distinct(totalHits).length > 1) warnings.push(`multiple_totals_found: ${distinct(totalHits).join(', ')}; chose the highest-priority/last`);
  if (distinct(subHits).length > 1) warnings.push('multiple_subtotals_found');
  if (distinct(taxHits).length > 1) warnings.push('multiple_tax_amounts_found');
  if (!tot && kind !== 'contract') warnings.push('missing_total: no labelled total/amount-due line found');

  let taxRate = null;
  for (const line of lines) {
    if (RE.tax.some((r) => r.test(line)) && !RE.taxId.test(line)) {
      const m = line.match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) { taxRate = field(Number(m[1]), 0.9, line); break; }
    }
  }
  if (!taxRate && tax && sub && sub.amount > 0) {
    taxRate = field(Math.round((tax.amount / sub.amount) * 10000) / 100, 0.5, 'derived: tax / subtotal');
  }

  // Currency: prefer the total line, then any explicit code/symbol.
  const CUR = [
    [/\bUSDC\b/i, 'USDC'], [/\bUSD\b|\$/, 'USD'], [/\bSAR\b|ر\.س|ريال/, 'SAR'],
    [/€|\bEUR\b/, 'EUR'], [/£|\bGBP\b/, 'GBP'], [/\bAED\b|درهم/, 'AED'], [/\bKWD\b|دينار/, 'KWD'],
  ];
  let currency = null; const foundCur = new Set();
  for (const line of lines) for (const [re, code] of CUR) if (re.test(line)) foundCur.add(code);
  const searchOrder = [tot?.line, sub?.line, ...lines].filter(Boolean);
  for (const line of searchOrder) {
    const hit = CUR.find(([re]) => re.test(line));
    if (hit) { currency = field(hit[1], line === tot?.line ? 0.9 : 0.7, line); break; }
  }
  if (foundCur.size > 1) warnings.push(`multiple_currencies_found: ${[...foundCur].join(', ')}`);

  // IBAN
  let iban = null;
  const ibanCandidates = whole.toUpperCase().match(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g) || [];
  for (const cand of ibanCandidates) {
    const compact = cand.replace(/\s/g, '');
    if (compact.length < 15 || compact.length > 34) continue;
    const valid = ibanValid(compact);
    const line = lines.find((l) => l.toUpperCase().replace(/\s/g, '').includes(compact.slice(0, 12))) || cand;
    iban = field(compact, valid ? 0.97 : 0.4, line, { valid });
    if (!valid) warnings.push('iban_invalid: candidate IBAN failed mod-97 validation; do not pay to it without checking');
    break;
  }
  if (!iban && /iban|آيبان|ايبان/i.test(whole)) warnings.push('iban_mentioned_but_not_parseable');

  // Email / phone (labelled phone first; avoid dates and doc numbers)
  const emailM = whole.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const email = emailM ? field(emailM[0].toLowerCase(), 0.95, lines.find((l) => l.includes(emailM[0])) || emailM[0]) : null;
  let phone = null;
  for (const line of lines) {
    const labelled = /phone|tel|mobile|هاتف|جوال|تلفون/i.test(line);
    const m = line.match(/\+\d[\d\s-]{6,}\d/) || (labelled && line.match(/\b0\d[\d\s-]{7,}\d\b/));
    if (m) { phone = field(m[0].replace(/[\s-]/g, ''), labelled ? 0.9 : 0.7, line); break; }
  }

  // Line items: "desc qty x/@ unit = amount", "desc qty unit amount",
  // "desc qty x unit amount". Labelled summary lines are excluded.
  const summaryRe = /sub[\s-]?total|grand\s*total|amount\s*due|balance\s*due|discount|\bvat\b|\btax\b|iban|آيبان|ايبان|phone|tel|mobile|هاتف|جوال|@|المجموع|الإجمالي|الاجمالي|الضريبة|القيمة\s*المضافة|الخصم|المستحق|invoice|فاتورة|description|الوصف|qty|quantity|الكمية/i;
  const num = String.raw`\(?-?\d+(?:,\d{3})*(?:\.\d+)?\)?`;
  const itemRes = [
    new RegExp(`^(.+?)\\s+(${num})\\s*(?:x|×|\\*|@)\\s*(${num})\\s*(?:=|:)?\\s*(${num})\\s*(?:USD|USDC|SAR|EUR|GBP|ر\\.?\\s?س|ريال|\\$|€|£)?$`, 'i'),
    new RegExp(`^(.+?)\\s+(${num})\\s+(${num})\\s+(${num})\\s*(?:USD|USDC|SAR|EUR|GBP|ر\\.?\\s?س|ريال|\\$|€|£)?$`, 'i'),
  ];
  const lineItems = []; let itemOverflow = false;
  for (const line of lines) {
    if (summaryRe.test(line) || datesIn(line).length) continue;
    for (let r = 0; r < itemRes.length; r++) {
      const m = line.match(itemRes[r]);
      if (!m) continue;
      const description = m[1].replace(/[:：\-–—|]+$/, '').trim();
      const quantity = parseAmount(m[2]), unitPrice = parseAmount(m[3]), amount = parseAmount(m[4]);
      if (!description || /^\d+$/.test(description) || quantity === null || unitPrice === null || amount === null) continue;
      if (quantity <= 0 || quantity > 1e6) continue;
      const mathOk = Math.abs(quantity * unitPrice - amount) <= Math.max(0.02, Math.abs(amount) * 0.01);
      // Bare numeric rows (no x/@ marker) are only items if the maths checks
      // out -- otherwise phone numbers, IBANs and dates become false items.
      if (r === 1 && !mathOk) continue;
      if (lineItems.length >= 50) { itemOverflow = true; break; }
      lineItems.push({
        description: description.slice(0, 200), quantity, unit_price: unitPrice, amount,
        confidence: r === 0 ? (mathOk ? 0.92 : 0.65) : (mathOk ? 0.75 : 0.5),
        evidence: line.slice(0, 200),
      });
      break;
    }
  }
  if (itemOverflow) warnings.push('line_items_truncated_at_50');

  // Totals cross-check
  let totalsCheck = null;
  if (sub && tot) {
    const expected = sub.amount + (tax?.amount || 0) - Math.abs(disc?.amount || 0);
    totalsCheck = Math.abs(expected - tot.amount) <= 0.02;
    if (!totalsCheck) warnings.push(`totals_mismatch: subtotal+tax-discount=${Math.round(expected * 100) / 100} vs total=${tot.amount}`);
  }

  return {
    ok: true, kind,
    fields: {
      vendor, invoice_number: invoiceNumber, issue_date: issueDate, due_date: dueDate,
      currency,
      subtotal: sub ? field(sub.amount, 0.9, sub.line) : null,
      tax_amount: tax ? field(tax.amount, 0.88, tax.line) : null,
      tax_rate_percent: taxRate,
      discount: disc ? field(Math.abs(disc.amount), 0.88, disc.line) : null,
      total: tot ? field(tot.amount, tot.priority >= 3 ? 0.94 : 0.88, tot.line) : null,
      iban, email, phone,
    },
    line_items: lineItems,
    totals_check: totalsCheck,
    warnings,
    chars_processed: text.length,
    note: NOTE,
  };
}

export async function docExtract(fetchFn, input) {
  const v = validateDocExtractInput(input);
  if (!v.ok) return v;
  const { kind } = v.input;
  if (v.input.text !== undefined) return extract(v.input.text, kind);

  let page;
  try {
    page = await fetchPublic(fetchFn, v.input.url, { accept: 'text/html,text/plain' });
  } catch (e) {
    return fail('FETCH_FAILED', `Could not fetch URL (${String(e?.message || e)}). Not charged.`);
  }
  const raw = page?.text ?? page?.body ?? page?.html ?? page?.content ?? null;
  if (!page?.ok || typeof raw !== 'string' || !raw.trim()) {
    return { ...fail(page?.error || 'FETCH_FAILED', 'URL fetch failed or returned no text. Not charged.'),
      ...(page?.status ? { status: page.status } : {}) };
  }
  const contentType = String(page.content_type || page.contentType || '');
  const looksHtml = /html/i.test(contentType) || /^\s*(<!doctype|<html|<body|<div|<p[\s>])/i.test(raw);
  let text = looksHtml ? htmlToMarkdown(raw, page.final_url || v.input.url) : raw;
  text = String(text || '').trim();
  if (!text) return fail('EMPTY_DOCUMENT', 'URL returned no extractable text. Not charged.');
  const truncated = text.length > MAX_CHARS;
  const result = extract(text.slice(0, MAX_CHARS), kind);
  if (truncated) result.warnings.push(`document_truncated_at_${MAX_CHARS}_chars`);
  return { ...result, source_url: page.final_url || v.input.url };
}

// Free-preview shape: enough to judge value, full fields behind the paid call.
export function truncateDocExtractResult(result) {
  if (!result || result.ok !== true) return result;
  const f = result.fields || {};
  return {
    ok: true, preview: true, kind: result.kind,
    total: f.total?.value ?? null,
    currency: f.currency?.value ?? null,
    invoice_number: f.invoice_number?.value ?? null,
    line_item_count: (result.line_items || []).length,
    warnings_count: (result.warnings || []).length,
    note: 'Preview only. Full structured extraction (all fields, line items, IBAN validation, totals check) is the paid call: 0.002 USDC. ' + NOTE,
  };
}
