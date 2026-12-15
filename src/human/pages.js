// Human customer path (Wave 3): landing/offer page, support/refund page,
// and the human checkout endpoint. Arabic + English, served by the Worker.
//
// Truthfulness rules (STATUS.md): while the offer is PAUSED every page
// says so plainly and tells visitors not to pay; payment proof is MOCK
// only, so no page or endpoint ever claims live payment acceptance.
// Delivery for humans reuses the existing order pipeline: email delivery
// through src/orders/email.js (EMAIL_PROVIDER=MOCK by default, Resend is
// the free-tier-ready live adapter once the founder configures it).
import { OFFICIAL_OFFER, OFFER_TIERS, publicOfferSummary, tierById, tierForRows } from '../core/offer.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function tierRows() {
  return OFFER_TIERS.map((t) => `
        <tr>
          <td>${escapeHtml(t.name)}</td>
          <td>${t.price_usdc === 0 ? 'Free / مجاناً' : escapeHtml(t.price_usdc) + ' USDC'}</td>
          <td>${escapeHtml(t.max_rows.toLocaleString('en-US'))}</td>
          <td>${escapeHtml(t.note)}</td>
        </tr>`).join('');
}

function pageShell(title, body) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;margin:0;padding:2rem 1rem;line-height:1.7;color:#1a1a1a;background:#fafafa}
  main{max-width:760px;margin:0 auto;background:#fff;border:1px solid #e2e2e2;border-radius:12px;padding:2rem}
  .paused{background:#fff4e5;border:1px solid #e8a33d;border-radius:8px;padding:1rem}
  .active{background:#e9f7ee;border:1px solid #3da35d;border-radius:8px;padding:1rem}
  table{width:100%;border-collapse:collapse;margin:1rem 0}
  th,td{border:1px solid #ddd;padding:.5rem;text-align:start}
  [dir="ltr"]{text-align:left}
  a{color:#0b5cad}
</style>
</head>
<body><main>
${body}
</main></body>
</html>`;
}

export function renderLandingPage({ active = false, origin = '' } = {}) {
  const statusBlock = active
    ? `<div class="active"><strong>العرض متاح الآن.</strong> يمكن إرسال طلب مدفوع عبر نقطة الدفع الرسمية أدناه.
       <div dir="ltr"><strong>The offer is live.</strong> Paid orders are accepted through the official checkout below.</div></div>`
    : `<div class="paused"><strong>العرض متوقف حالياً (PAUSED).</strong> لا ترسل أي دفعة — لن يُقبل أي طلب مدفوع الآن، وإثبات الدفع ما زال تجريبياً (MOCK) فقط.
       <div dir="ltr"><strong>The offer is currently PAUSED.</strong> Do not submit payment — no paid order will be accepted right now, and payment proof is still MOCK only.</div></div>`;
  const body = `
<h1>ATLAS — تنظيف البيانات وفحص جودتها</h1>
<div dir="ltr"><h2>ATLAS Data Cleaning &amp; QA</h2></div>
${statusBlock}
<p>ننظّف ملفات CSV وXLSX: إزالة المسافات الزائدة، تحويل الخلايا الفارغة إلى قيم فارغة صريحة،
حذف الصفوف المكررة تماماً، وإرسال تقرير جودة (QA) مع الملف النظيف بالبريد الإلكتروني.</p>
<div dir="ltr"><p>We clean CSV/XLSX files: trim fields, empty-to-null, exact-duplicate removal,
and a QA report delivered with the cleaned file by email.</p></div>

<h2>الأسعار / Pricing (USDC on Base)</h2>
<table>
  <thead><tr><th>الباقة / Tier</th><th>السعر / Price</th><th>الحد الأقصى للصفوف / Max rows</th><th>ملاحظة / Note</th></tr></thead>
  <tbody>${tierRows()}</tbody>
</table>
<p>محرك تنظيف واحد لكل الباقات؛ السعر يرتفع مع عدد الصفوف. باقة التجربة مرة واحدة لكل عميل.</p>
<div dir="ltr"><p>One cleaning engine for every tier; price scales with the row cap. The trial tier is one order per customer.</p></div>

<h2>كيف يعمل / How it works</h2>
<ol>
  <li>اختر الباقة المناسبة لعدد صفوف ملفك. <span dir="ltr">Pick the tier that covers your row count.</span></li>
  <li>ادفع بـ USDC على شبكة Base عبر بروتوكول x402 من نقطة الدفع الرسمية. <span dir="ltr">Pay in USDC on Base via the x402 checkout.</span></li>
  <li>ارفع ملف CSV أو XLSX وبريدك الإلكتروني. <span dir="ltr">Upload your CSV/XLSX file and email address.</span></li>
  <li>يصلك الملف النظيف وتقرير الجودة بالبريد. <span dir="ltr">The cleaned file and QA report arrive by email.</span></li>
</ol>
<h2>معاينة مجانية / Free preview</h2>
<p>الصق CSV هنا لترى أول 10 صفوف منظّفة وملخص جودة (QA) عن الملف كله. المعاينة مجانية،
تعمل حتى أثناء توقف العرض المدفوع، ولا تُحفظ بياناتك — تُعالج في الذاكرة وتُحذف فوراً.</p>
<div dir="ltr"><p>Paste CSV to see the first 10 cleaned rows plus QA counts for the whole file.
The preview is free, works while paid checkout is paused, and your data is not stored —
it is processed in memory and discarded.</p></div>
<label for="preview-csv">CSV</label>
<textarea id="preview-csv" dir="ltr" rows="8" style="width:100%;box-sizing:border-box;font-family:monospace" placeholder="name,email&#10; alpha ,a@example.com&#10;beta,"></textarea>
<p><button id="preview-run" type="button">تشغيل المعاينة / Run free preview</button></p>
<pre id="preview-result" dir="ltr" style="white-space:pre-wrap;word-break:break-word;background:#f4f4f4;border:1px solid #ddd;border-radius:8px;padding:1rem;display:none"></pre>
<p>${active
    ? 'المعاينة مجانية؛ الطلبات المدفوعة عبر نقطة الدفع الرسمية أعلاه. <span dir="ltr">Preview is free; paid orders go through the official checkout above.</span>'
    : 'ملاحظة: الدفع متوقف حالياً (PAUSED) — المعاينة المجانية فقط متاحة، لا ترسل أي دفعة. <span dir="ltr">Note: paid checkout is PAUSED — only the free preview is available; do not submit payment.</span>'}</p>
<script>
(function () {
  var btn = document.getElementById('preview-run');
  var box = document.getElementById('preview-csv');
  var out = document.getElementById('preview-result');
  btn.addEventListener('click', function () {
    out.style.display = 'block';
    out.textContent = '...';
    fetch('/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ csv: box.value })
    }).then(function (r) { return r.json(); }).then(function (data) {
      if (!data.ok) { out.textContent = 'Error: ' + (data.error || 'PREVIEW_FAILED') + '\\n' + (data.message || ''); return; }
      var lines = [data.message, '', 'QA: ' + JSON.stringify(data.qa), '', data.preview_csv];
      out.textContent = lines.join('\\n');
    }).catch(function () { out.textContent = 'Preview request failed. Please retry.'; });
  });
})();
</script>
<p><a href="/support">الدعم وسياسة الاسترداد / Support &amp; refund policy</a></p>
<p dir="ltr">Machine-readable surfaces: <a href="/catalog.json">catalog.json</a> ·
<a href="/.well-known/agent-card.json">agent-card.json</a> · <a href="/llms.txt">llms.txt</a> ·
<a href="/demand/status">demand status</a></p>`;
  return pageShell(OFFICIAL_OFFER.name, body);
}

export function renderSupportPage({ active = false } = {}) {
  const body = `
<h1>الدعم وسياسة الاسترداد</h1>
<div dir="ltr"><h2>Support &amp; refund policy</h2></div>
${active ? '' : `<div class="paused"><strong>العرض متوقف حالياً (PAUSED)</strong> — لا ترسل أي دفعة.
<div dir="ltr"><strong>The offer is PAUSED</strong> — do not submit payment.</div></div>`}
<h2>الاسترداد / Refunds</h2>
<p>إذا فشل التسليم بعد تأكيد الدفع، تبدأ مراجعة الاسترداد خلال <strong>72 ساعة</strong> وتُحسم خلال <strong>7 أيام</strong>.</p>
<div dir="ltr"><p>If delivery fails after payment settlement, refund review starts within <strong>72 hours</strong> and is resolved within <strong>7 days</strong>.</p></div>
<h2>الاحتفاظ بالبيانات / Data retention</h2>
<p>تُحذف ملفات العميل بعد <strong>7 أيام</strong> من التسليم. تُحفظ بيانات الطلب والدفع الوصفية لمدة <strong>12 شهراً</strong> ثم تُحذف.</p>
<div dir="ltr"><p>Customer files are deleted <strong>7 days</strong> after delivery. Order/payment metadata is kept for <strong>12 months</strong>, then purged.</p></div>
<h2>التواصل / Contact</h2>
<p>للدعم، افتح قضية في مستودع المشروع مع رقم الطلب (بدون إرفاق ملفك أو بيانات حساسة):
<a href="https://github.com/hosamhosaam5-ops/atlas-worker/issues">github.com/hosamhosaam5-ops/atlas-worker/issues</a></p>
<div dir="ltr"><p>For support, open an issue in the project repository with your order id (never attach your file or sensitive data).</p></div>
<p><a href="/offer">عودة إلى صفحة العرض / Back to the offer</a></p>`;
  return pageShell('ATLAS — Support & refunds', body);
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Human checkout. Reuses the existing x402/mock flow rather than inventing
// a second payment path: while paused (or while payment proof is mock /
// delivery is not live) it returns an honest 503 and accepts nothing.
// When the offer is genuinely active and ready, it hands the human the
// canonical x402 resource + tier terms; settlement still happens only
// through that audited route, and delivery still goes through the email
// adapter (MOCK by default, Resend when the founder enables it).
export function handleHumanCheckout({ active = false, readinessError = null, origin = '', tierId = null, emailProvider = 'MOCK', rows = null, trialEligible = null } = {}) {
  const recommended = rows !== null && rows !== undefined
    ? tierForRows(Number(rows), { trialAvailable: trialEligible !== false })
    : null;
  const tier = tierById(tierId) || recommended || OFFER_TIERS[2];
  const summary = publicOfferSummary({ active, origin });
  if (!active) {
    return jsonResponse({
      ok: false,
      error: 'OFFER_PAUSED',
      offer_status: 'PAUSED',
      payment_mode: 'MOCK_ONLY',
      message: 'The ATLAS offer is paused. Do not submit payment; no paid order will be accepted. Payment proof is mock only.',
      ...(recommended ? { recommended_tier: recommended.id } : {}),
      ...(trialEligible !== null ? { trial_eligible: !!trialEligible } : {}),
      offer: summary,
    }, 503);
  }
  if (readinessError) {
    return jsonResponse({
      ok: false,
      error: 'CHECKOUT_NOT_READY',
      detail: readinessError,
      offer_status: 'PAUSED',
      payment_mode: 'MOCK_ONLY',
      email_provider: String(emailProvider || 'MOCK'),
      message: 'Checkout is not live yet: payment/delivery readiness gates are not satisfied. Do not submit payment.',
      offer: summary,
    }, 503);
  }
  return jsonResponse({
    ok: true,
    offer_status: 'ACTIVE',
    tier: { id: tier.id, price_usdc: tier.price_usdc, max_rows: tier.max_rows, per_customer_limit: tier.per_customer_limit },
    ...(recommended ? { recommended_tier: recommended.id } : {}),
    ...(trialEligible !== null ? { trial_eligible: !!trialEligible } : {}),
    payment: {
      protocol: 'x402',
      resource: origin + '/x402/' + OFFICIAL_OFFER.product_id,
      currency: 'USDC',
      network: 'eip155:8453',
      instructions: 'Submit client_email and one CSV/XLSX file to the x402 resource with a PAYMENT-SIGNATURE header. Delivery is by email through the configured email provider.',
    },
    email_provider: String(emailProvider || 'MOCK'),
    offer: summary,
  }, 200);
}

export function htmlResponse(html) {
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}
