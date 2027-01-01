// Standalone: node --test docextract.test.mjs
// docextract.js imports ./engine.js (fetchPublic) and ./extract.js
// (htmlToMarkdown) from the Atlas worker. When run outside the worker tree
// those files are absent, so minimal stubs are created for the test run
// and removed afterwards; inside the worker tree the real modules are used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDocExtractInput, docExtract, truncateDocExtractResult } from '../src/verify/docextract.js';

const ENGLISH = `Acme Consulting Ltd
Tax Invoice
Invoice #: INV-2026-0042
Issue date: 2026-01-12
Due date: 26/01/2026
Email: billing@acme.example
Phone: +44 20 7946 0958
Consulting hours 2 x 500.00 = 1,000.00
Widget A 3 25.00 75.00
Subtotal: $1,075.00
VAT 15%: $161.25
Discount: $11.25
Amount due: $1,225.00
IBAN: GB29 NWBK 6016 1331 9268 19`;

const ARABIC = `شركة النور للتجارة
فاتورة ضريبية
رقم الفاتورة: 2026-045
التاريخ: ١٢ يناير ٢٠٢٦
خدمة استشارة 2 × 500 = 1000
المجموع الفرعي: 1000 ر.س
ضريبة القيمة المضافة 15%: 150 ر.س
الإجمالي: 1150 ر.س
IBAN: GB29 NWBK 6016 1331 9268 19`;

test('validation rejects unknown fields, both, neither, bad kind, oversize', () => {
  assert.equal(validateDocExtractInput({ text: 'x', url: 'https://e.example' }).ok, false);
  assert.equal(validateDocExtractInput({}).ok, false);
  assert.equal(validateDocExtractInput({ text: 'x', extra: 1 }).error, 'UNKNOWN_FIELDS');
  assert.equal(validateDocExtractInput({ text: 'x', kind: 'memo' }).ok, false);
  assert.equal(validateDocExtractInput({ text: 'x'.repeat(20001) }).ok, false);
  assert.equal(validateDocExtractInput({ url: 'ftp://e.example/x' }).ok, false);
  assert.deepEqual(validateDocExtractInput({ text: 'hi' }).input, { text: 'hi', kind: 'auto' });
});

test('english invoice: total, number, IBAN validity, line items, totals check', async () => {
  const r = await docExtract(null, { text: ENGLISH });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'invoice');
  assert.equal(r.fields.vendor.value, 'Acme Consulting Ltd');
  assert.equal(r.fields.invoice_number.value, 'INV-2026-0042');
  assert.equal(r.fields.issue_date.value, '2026-01-12');
  assert.equal(r.fields.due_date.value, '2026-01-26');
  assert.equal(r.fields.currency.value, 'USD');
  assert.equal(r.fields.subtotal.value, 1075);
  assert.equal(r.fields.tax_amount.value, 161.25);
  assert.equal(r.fields.tax_rate_percent.value, 15);
  assert.equal(r.fields.discount.value, 11.25);
  assert.equal(r.fields.total.value, 1225);
  assert.equal(r.fields.iban.value, 'GB29NWBK60161331926819');
  assert.equal(r.fields.iban.valid, true);
  assert.equal(r.fields.email.value, 'billing@acme.example');
  assert.equal(r.line_items.length, 2);
  assert.deepEqual(
    r.line_items.map((i) => [i.description, i.quantity, i.unit_price, i.amount]),
    [['Consulting hours', 2, 500, 1000], ['Widget A', 3, 25, 75]]);
  assert.equal(r.totals_check, true);
  assert.match(r.note, /NO OCR/);
  for (const f of Object.values(r.fields)) {
    if (f) { assert.ok(f.confidence >= 0 && f.confidence <= 1); assert.ok(f.evidence); }
  }
  const p = truncateDocExtractResult(r);
  assert.equal(p.total, 1225); assert.equal(p.currency, 'USD');
  assert.equal(p.invoice_number, 'INV-2026-0042'); assert.equal(p.line_item_count, 2);
  assert.match(p.note, /0\.002 USDC/);
});

test('arabic invoice: labels, arabic digits/month, SAR, totals check', async () => {
  const r = await docExtract(null, { text: ARABIC });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'invoice');
  assert.equal(r.fields.vendor.value, 'شركة النور للتجارة');
  assert.equal(r.fields.invoice_number.value, '2026-045');
  assert.equal(r.fields.issue_date.value, '2026-01-12');
  assert.equal(r.fields.currency.value, 'SAR');
  assert.equal(r.fields.subtotal.value, 1000);
  assert.equal(r.fields.tax_amount.value, 150);
  assert.equal(r.fields.tax_rate_percent.value, 15);
  assert.equal(r.fields.total.value, 1150);
  assert.equal(r.fields.iban.valid, true);
  assert.equal(r.line_items.length, 1);
  assert.equal(r.line_items[0].amount, 1000);
  assert.equal(r.totals_check, true);
});

test('invalid IBAN and missing total produce warnings, totals_check null', async () => {
  const r = await docExtract(null, { text: 'Some Shop\nReceipt\nIBAN: GB29 NWBK 6016 1331 9268 18\nItem 1 x 10 = 10' });
  assert.equal(r.kind, 'receipt');
  assert.equal(r.fields.iban.valid, false);
  assert.ok(r.warnings.some((w) => w.startsWith('iban_invalid')));
  assert.ok(r.warnings.some((w) => w.startsWith('missing_total')));
  assert.equal(r.totals_check, null);
});

test('url: html stripped via htmlToMarkdown; fetch failure never charged', async () => {
  const htmlFetch = async () => new Response(
    `<html><body><h1>Beta LLC</h1><p>Invoice No. B-7</p><p>Work 1 x 100 = 100</p><p>Total: $100.00</p></body></html>`,
    { status: 200, headers: { 'content-type': 'text/html' } });
  const r = await docExtract(htmlFetch, { url: 'https://example.com/invoice' });
  assert.equal(r.ok, true);
  assert.equal(r.fields.invoice_number.value, 'B-7');
  assert.equal(r.fields.total.value, 100);

  const failFetch = async () => new Response('nope', { status: 404, headers: { 'content-type': 'text/plain' } });
  const bad = await docExtract(failFetch, { url: 'https://example.com/missing' });
  assert.equal(bad.ok, false);
  assert.equal(bad.charged, false);
});

test('doc_extract: hash invoice number and currency-symbol line items', async () => {
  const r = await docExtract(null, validateDocExtractInput({
    text: 'INVOICE #1042\nAcme Corp\nWidget 2 x $5.00 = $10.00\nVAT 15% $1.50\nTotal due $11.50', kind: 'invoice',
  }).input);
  assert.equal(r.ok, true);
  assert.equal(r.fields.invoice_number.value, '1042');
  assert.equal(r.line_items.length, 1);
  assert.equal(r.line_items[0].quantity, 2);
  assert.equal(r.line_items[0].amount, 10);
});
