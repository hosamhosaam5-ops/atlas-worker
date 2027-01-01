// Human customer path: landing/offer page, support/refund page, and the
// human checkout endpoint. Arabic + English, served by the Worker.
//
// Truthfulness rules (CEO launch 2026-12-16): wording is dynamic. While
// the offer is PAUSED every page says so and tells visitors not to pay.
// While live, pages state the fixed x402 tiers and the real delivery
// channel — immediate API/A2A response (audit report + cleaned file +
// change log) plus order-status lookup. Email is MOCK and is NEVER
// promised as delivery, in either state.
import { OFFICIAL_OFFER, OFFER_TIERS, publicOfferSummary, tierById, tierForRows } from '../core/offer.js';
import { VERIFY_OPERATIONS, VERIFY_PREVIEW } from '../verify/catalog.js';

// Founder-approved public support contact (2026-12-29): dedicated ATLAS support mailbox.
export const SUPPORT_EMAIL = 'atlas.data.support@gmail.com';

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
          <td>${escapeHtml(t.max_rows.toLocaleString('en-US'))}${t.id === 'preview' ? ' QA / 10 out' : ''}</td>
          <td>${escapeHtml(t.note)}</td>
        </tr>`).join('');
}

function verifyRows() {
  const preview = `<tr><td>Free preview / معاينة مجانية</td><td>Free / مجاناً</td><td dir="ltr">POST ${escapeHtml(VERIFY_PREVIEW.path)}</td><td>${escapeHtml(VERIFY_PREVIEW.summary)}</td></tr>`;
  const paid = VERIFY_OPERATIONS.map((op) => `
        <tr>
          <td dir="ltr">${escapeHtml(op.id)}</td>
          <td>${escapeHtml(op.price_usdc)} USDC</td>
          <td dir="ltr">POST ${escapeHtml(op.path)}</td>
          <td>${escapeHtml(op.summary)}</td>
        </tr>`).join('');
  return preview + paid;
}

// Discovery/social metadata for the offer page (CEO cycle 36,
// 2026-12-21): search engines, link unfurlers and agent crawlers were
// getting a bare <title> with no description, canonical, Open Graph or
// structured data. Prices are read from the same catalogs the page
// tables render, so the metadata cannot drift from the live prices.
// Availability mirrors each product's real state (CEO cycle 39,
// 2026-12-21): QA tiers follow the QA gate, Verify offers follow
// Verify's own gate; PAUSED means OutOfStock. Prices carry a
// structured priceCurrency, the free preview is described as audit
// + first 10 cleaned rows, and batch is per call for up to 100.
function landingHead({ active = false, verifyActive = active, origin = '' } = {}) {
  const emailPrice = VERIFY_OPERATIONS.find((op) => op.id === 'verify_email')?.price_usdc;
  const batchPrice = VERIFY_OPERATIONS.find((op) => op.id === 'verify_emails_batch')?.price_usdc;
  const description =
    'Deterministic pre-import QA for CSV/XLSX (free preview: audit report for up to 100 rows plus the first 10 cleaned rows; ' +
    'paid tiers return the full cleaned file and change log) ' +
    `plus email/domain verification (${emailPrice} USDC per email, ${batchPrice} USDC per call for up to 100 emails) and company enrichment. ` +
    'Pay per call in USDC on Base via x402, no signup. No SMTP probe; accept means low observed risk, not guaranteed delivery.';
  const canonical = `${origin || ''}/offer`;
  const offers = [
    ...OFFER_TIERS.map((t) => ({
      '@type': 'Offer',
      name: `${OFFICIAL_OFFER.name} — ${t.name} (up to ${t.max_rows} rows)`,
      price: t.price_usdc,
      priceCurrency: 'USDC',
      availability: active || t.price_usdc === 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      priceSpecification: {
        '@type': 'PriceSpecification',
        price: t.price_usdc,
        priceCurrency: 'USDC',
        description: 'USDC on Base (eip155:8453) via x402; free preview needs no payment',
      },
    })),
    ...VERIFY_OPERATIONS.map((op) => ({
      '@type': 'Offer',
      name: `ATLAS Verify — ${op.id}`,
      price: op.price_usdc,
      priceCurrency: 'USDC',
      availability: verifyActive
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      priceSpecification: {
        '@type': 'PriceSpecification',
        price: op.price_usdc,
        priceCurrency: 'USDC',
        description: 'USDC on Base (eip155:8453) via x402, per call',
      },
    })),
  ];
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'ATLAS',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: canonical,
    description,
    offers,
  }).replaceAll('<', '\\u003c');
  return `
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:type" content="website">
<meta property="og:title" content="ATLAS — Lead Qualification, Email Verification &amp; Data QA (x402/MCP)">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="ATLAS — Lead Qualification, Email Verification &amp; Data QA (x402/MCP)">
<meta name="twitter:description" content="${escapeHtml(description)}">
<script type="application/ld+json">${jsonLd}</script>`;
}

function pageShell(title, body, headExtra = '', analyticsToken = '') {
  const beacon = analyticsToken ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${JSON.stringify({token: analyticsToken})}'></script>` : '';
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${headExtra}
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;margin:0;padding:2rem 1rem;line-height:1.7;color:#1a1a1a;background:#fafafa}
  main{max-width:760px;margin:0 auto;background:#fff;border:1px solid #e2e2e2;border-radius:12px;padding:2rem}
  .paused{background:#fff4e5;border:1px solid #e8a33d;border-radius:8px;padding:1rem}
  .active{background:#e9f7ee;border:1px solid #3da35d;border-radius:8px;padding:1rem}
  table{width:100%;border-collapse:collapse;margin:1rem 0}
  th,td{border:1px solid #ddd;padding:.5rem;text-align:start}
  [dir="ltr"]{text-align:left}
  a{color:#0b5cad}
</style>${beacon}
</head>
<body><main>
${body}
<footer><p><a href="https://glama.ai/mcp/connectors/io.github.hosamhosaam5-ops/atlas">ATLAS on Glama</a> · <a href="https://serverdex.io/server/io-github-hosamhosaam5-ops-atlas?utm_source=badge">ATLAS on Serverdex</a> · <a href="https://github.com/Sagargupta16/awesome-mcp-servers">ATLAS on Awesome MCP Servers</a></p></footer></main></body>
</html>`;
}

export function renderLandingPage({ active = false, verifyActive = active, origin = '', analyticsToken = '', turnstileSitekey = '' } = {}) {
  const statusBlock = active
    ? `<div class="active"><strong>العرض متاح الآن.</strong> ادفع بـ USDC عبر x402 واستلم تقرير التدقيق والملف النظيف وسجل التغييرات فوراً في رد الـ API.
       <div dir="ltr"><strong>The offer is live.</strong> Pay in USDC via x402 and receive the audit report, cleaned file, and change log immediately in the API response. Email delivery is not promised.</div></div>`
    : `<div class="paused"><strong>العرض متوقف حالياً (PAUSED).</strong> لا ترسل أي دفعة — لن يُقبل أي طلب مدفوع الآن.
       <div dir="ltr"><strong>The offer is currently PAUSED.</strong> Do not submit payment — no paid order will be accepted right now.</div></div>`;
  const body = `
<h1>ATLAS — فحص جودة البيانات قبل الاستيراد</h1>
<div dir="ltr"><h2>ATLAS — Lead Qualification, Email Verification &amp; Data QA (x402/MCP)</h2></div>
${statusBlock}
<p>فحص حتمي (deterministic) قبل استيراد ملفات CSV وXLSX: تقرير تدقيق (audit)،
ملف نظيف (إزالة المسافات الزائدة، تحويل الخلايا الفارغة إلى قيم فارغة صريحة، حذف الصفوف المكررة تماماً)،
وسجل تغييرات — يُسلَّم فوراً في رد الـ API/A2A، للبشر والوكلاء. لا نعد بالتسليم بالبريد الإلكتروني.</p>
<div dir="ltr"><p>Deterministic pre-import QA for CSV/XLSX, for humans and AI agents:
an audit report, the cleaned file (trim fields, empty-to-null, exact-duplicate removal),
and a change log — delivered immediately in the API/A2A response. Email delivery is not promised.</p></div>

<h2>الأسعار / Pricing (USDC on Base)</h2>
<table>
  <thead><tr><th>الباقة / Tier</th><th>السعر / Price</th><th>الحد الأقصى للصفوف / Max rows</th><th>ملاحظة / Note</th></tr></thead>
  <tbody>${tierRows()}</tbody>
</table>
<p>محرك حتمي واحد لكل الباقات. التجربة مرة واحدة لكل عميل (البريد + محفظة الدافع) وتُرفض التكرارات قبل الدفع.</p>
<div dir="ltr"><p>One deterministic engine for every tier. Trial is one order per customer (email and payer wallet); repeat trial purchases are refused before payment.</p></div>


<h2>ATLAS Verify — التحقق من البريد والنطاق وإثراء الشركات / Email, domain &amp; company verification</h2>
<p>تحقق من البريد الإلكتروني والنطاقات وإثراء ملف الشركة من مصادر عامة، بالدفع لكل استدعاء بـ USDC عبر x402 — للبشر والوكلاء، بدون تسجيل. حدود صريحة: لا فحص SMTP، وحالة catch-all تُبلَّغ كغير معروفة، وقبول البريد يعني مخاطر منخفضة ملحوظة لا ضمان تسليم، وبيانات Wikidata غير موثّقة ومُسندة لمصدرها.</p>
<div dir="ltr"><p>Per-call email/domain verification and public-source company enrichment, paid in USDC via x402 — for humans and agents, no signup. Honest limits: no SMTP probe; catch-all is reported unknown; accept means low observed risk, not guaranteed delivery; the Wikidata block is source-attributed and unverified.</p></div>
<table>
  <thead><tr><th>العملية / Operation</th><th>السعر / Price</th><th>نقطة الوصول / Endpoint</th><th>الوصف / What it does</th></tr></thead>
  <tbody>${verifyRows()}</tbody>
</table>


<h2>باقة تأهيل قائمة العملاء — نتيجة جاهزة / Lead-list qualification package — ready-made outcome</h2>
<p>بدل شراء أدوات منفصلة: أرسل قائمة حتى 100 عميل محتمل (البريد فقط مطلوب، والاسم واسم الشركة اختياريان)
واستلم النتيجة الجاهزة فوراً في الرد — كل عميل مُتحقق منه، المكررات مكشوفة، القائمة مصنّفة
<strong>ready / review / suppress</strong> (جاهز / مراجعة / استبعاد)، ملف الشركة العام مرفق لكل نطاق (حتى 20 نطاقاً)،
وملف <strong>CSV جاهز للاستيراد</strong>. السعر <strong>0.99 USDC</strong> للقائمة كاملة عبر x402 على Base، بدون تسجيل.
حدود صريحة: لا فحص SMTP، وقبول البريد يعني مخاطر منخفضة ملحوظة لا ضمان تسليم، وبيانات الشركة من مصادر عامة
بإسناد مصدرها أو فارغة بصدق، وبيانات Wikidata غير موثّقة. لا تُحفظ قائمتك.</p>
<div dir="ltr"><p>Instead of buying separate tools: send a list of up to 100 leads (only email required;
name and company name optional) and receive the finished outcome immediately in the response — every lead
verified, duplicates flagged, the list segmented <strong>ready / review / suppress</strong>, the public company
profile attached per domain (up to 20 domains), and a <strong>ready-to-import CSV</strong>.
<strong>0.99 USDC</strong> per list via x402 on Base, no signup. Honest limits: no SMTP probe; accept means low
observed risk, not guaranteed delivery; company fields are public-source with provenance or honest nulls;
the Wikidata block is unverified. Your list is not stored.
Endpoint: <code>POST /v1/leads/qualify</code> with <code>{"leads":[{"email":"jane@acme.com","name":"Jane","company_name":"Acme"}]}</code>.</p></div>
<p>جرّب مجاناً أولاً: الصق حتى 10 عناوين بريد (واحد في كل سطر) لترى تصنيف كل عميل قبل الدفع. المعاينة مجانية ولا تُحفظ العناوين، وبدون إثراء شركات أو ملف CSV.</p>
<div dir="ltr"><p>Try it free first: paste up to 10 email addresses (one per line) to see each lead's segment before paying. Free, addresses are not stored, no company enrichment or CSV in the preview.</p></div>
<label for="leads-emails">Leads</label>
<textarea id="leads-emails" dir="ltr" rows="5" style="width:100%;box-sizing:border-box;font-family:monospace" placeholder="jane@acme.com&#10;info@acme.com"></textarea>
<p><button id="leads-run" type="button">معاينة تأهيل مجانية / Run free lead preview</button></p>
<pre id="leads-result" dir="ltr" style="white-space:pre-wrap;word-break:break-word;background:#f4f4f4;border:1px solid #ddd;border-radius:8px;padding:1rem;display:none"></pre>
<script>
(function () {
  var btn = document.getElementById('leads-run');
  var box = document.getElementById('leads-emails');
  var out = document.getElementById('leads-result');
  btn.addEventListener('click', function () {
    var leads = box.value.split(/\\s+/).filter(Boolean).slice(0, 10).map(function (email) { return { email: email }; });
    out.style.display = 'block';
    if (!leads.length) { out.textContent = 'Enter at least one email address.'; return; }
    out.textContent = '...';
    fetch('/v1/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ leads: leads })
    }).then(function (r) { return r.json(); }).then(function (data) {
      out.textContent = JSON.stringify(data, null, 2);
    }).catch(function () { out.textContent = 'Lead preview request failed. Please retry.'; });
  });
})();
</script>

<h2>كيف يعمل / How it works</h2>
<ol>
  <li>اختر الباقة المناسبة لعدد صفوف ملفك. <span dir="ltr">Pick the tier that covers your row count.</span></li>
  <li>ادفع مبلغ الباقة بالضبط بـ USDC على شبكة Base عبر بروتوكول x402. <span dir="ltr">Pay the exact tier amount in USDC on Base via x402.</span></li>
  <li>ارفع ملف CSV أو XLSX (البريد مطلوب لباقة التجربة فقط). <span dir="ltr">Upload your CSV/XLSX file (email required only for the trial tier).</span></li>
  <li>استلم فوراً في الرد: تقرير التدقيق + الملف النظيف + سجل التغييرات، مع رقم طلب للمتابعة. <span dir="ltr">Receive immediately in the response: audit report + cleaned file + change log, plus an order id for status lookup. No email delivery is promised.</span></li>
</ol>
<h2>معاينة مجانية / Free preview</h2>
<p>الصق CSV هنا لترى تقرير تدقيق حتى 100 صف وأول 10 صفوف منظّفة. المعاينة مجانية،
ولا تُحفظ بياناتك — تُعالج في الذاكرة وتُحذف فوراً.</p>
<div dir="ltr"><p>Paste CSV to see a QA audit report for up to 100 rows plus the first 10 cleaned rows.
The preview is free and your data is not stored — it is processed in memory and discarded.</p></div>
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
      var lines = [data.message, '', data.audit_report || '', '', data.change_log || '', '', data.preview_csv];
      out.textContent = lines.join('\\n');
    }).catch(function () { out.textContent = 'Preview request failed. Please retry.'; });
  });
})();
</script>

<h2>معاينة Verify مجانية / Free Verify preview</h2>
<p>الصق حتى 10 عناوين بريد (واحد في كل سطر) لترى حكماً مختصراً لكل عنوان. مجانية، ولا تُحفظ العناوين. لا فحص SMTP، وقبول البريد يعني مخاطر منخفضة ملحوظة لا ضمان تسليم.</p>
<div dir="ltr"><p>Paste up to 10 email addresses (one per line) for a truncated verdict on each. Free, addresses are not stored. No SMTP probe; accept means low observed risk, not guaranteed delivery.</p></div>
<label for="verify-emails">Emails</label>
<textarea id="verify-emails" dir="ltr" rows="5" style="width:100%;box-sizing:border-box;font-family:monospace" placeholder="jane@acme.com&#10;info@acme.com"></textarea>
<p><button id="verify-run" type="button">تشغيل معاينة Verify / Run free Verify preview</button></p>
<pre id="verify-result" dir="ltr" style="white-space:pre-wrap;word-break:break-word;background:#f4f4f4;border:1px solid #ddd;border-radius:8px;padding:1rem;display:none"></pre>
<script>
(function () {
  var btn = document.getElementById('verify-run');
  var box = document.getElementById('verify-emails');
  var out = document.getElementById('verify-result');
  btn.addEventListener('click', function () {
    var emails = box.value.split(/\\s+/).filter(Boolean).slice(0, 10);
    out.style.display = 'block';
    if (!emails.length) { out.textContent = 'Enter at least one email address.'; return; }
    out.textContent = '...';
    fetch('/v1/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ emails: emails })
    }).then(function (r) { return r.json(); }).then(function (data) {
      out.textContent = JSON.stringify(data, null, 2);
    }).catch(function () { out.textContent = 'Verify preview request failed. Please retry.'; });
  });
})();
</script>


<h2>مثال قبل / بعد — بيانات توضيحية / Before / after — illustrative example</h2>
<p>مثال توضيحي بأسماء وهمية يبيّن شكل النتيجة، مو بيانات عميل حقيقي ولا وعد بنتيجة مماثلة لقائمتك.</p>
<div dir="ltr"><p>Illustrative example with fictional names showing the output shape — not real customer data and not a promise for your list.</p>
<table><thead><tr><th>Before (raw list)</th><th>After (ATLAS outcome)</th></tr></thead><tbody>
<tr><td>jane@acme.com<br>JANE@acme.com (duplicate)<br>info@dead-domain-xyz.example<br>not-an-email<br>omar@globex.example</td>
<td>jane@acme.com — <strong>ready</strong> (low observed risk)<br>duplicate flagged — <strong>suppress</strong><br>domain does not resolve — <strong>suppress</strong><br>invalid syntax — <strong>suppress</strong><br>omar@globex.example — <strong>review</strong> (catch-all unknown)</td></tr>
</tbody></table>
<p>Result: a ready-to-import CSV with only the <strong>ready</strong> segment, plus the full segmented list. 0.99 USDC per list up to 100 leads; free 10-lead preview above.</p></div>

<h2>حالة الخدمة المباشرة / Live service status</h2>
<p id="live-status">جارٍ فحص الحالة… <span dir="ltr">Checking live status…</span></p>
<script>
fetch('/health').then(function(r){return r.json();}).then(function(d){
  document.getElementById('live-status').textContent = d.ok ? 'الخدمة شغالة الآن (فحص مباشر). Live: service is up (checked just now).' : 'الخدمة غير متاحة حالياً. Service is currently unavailable.';
}).catch(function(){ document.getElementById('live-status').textContent = 'تعذر فحص الحالة. Could not check status.'; });
</script>
<div dir="ltr"><p>Settlement verified on-chain: 3 x402 payments have settled to our Base payout wallet (tester/scout payments, publicly visible on BaseScan) — the pay-per-call flow works end to end before you spend anything. Free previews need no wallet. <a href="https://basescan.org/address/0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb#tokentxns">View on BaseScan</a></p></div>

<h2>اطلب أو اسأل — بلا محفظة / Request or ask — no wallet needed</h2>
<p>ما عندك محفظة USDC أو بدك نتيجة جاهزة بتسليم بشري؟ ابعت طلبك وبنرد من بريد دعم أطلس. ما في دفع عبر هالنموذج.</p>
<div dir="ltr"><p>No USDC wallet, or want the outcome delivered by a human? Send a request and we reply from the ATLAS support address. No payment is taken through this form.</p></div>
<form id="order-form">
<p><label>الاسم / Name <input name="name" maxlength="120" style="width:100%;box-sizing:border-box"></label></p>
<p><label>البريد / Email * <input name="email" type="email" required maxlength="254" style="width:100%;box-sizing:border-box"></label></p>
<p><label>الخدمة / Service <select name="service" style="width:100%;box-sizing:border-box">
<option value="lead_qualification">Lead-list qualification (0.99 USDC / up to 100)</option>
<option value="data_qa">Pre-import data QA</option>
<option value="verify">Email/domain verification</option>
<option value="enrichment">Company enrichment</option>
<option value="other">Other</option></select></label></p>
<p><label>رسالتك / Message <textarea name="message" rows="4" maxlength="2000" style="width:100%;box-sizing:border-box"></textarea></label></p>
<p style="display:none"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
${turnstileSitekey ? `<div class="cf-turnstile" data-sitekey="${escapeHtml(turnstileSitekey)}"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : ''}
<p><button type="submit">إرسال الطلب / Send request</button></p>
<p id="order-result"></p>
</form>
<script>
document.getElementById('order-form').addEventListener('submit', function (ev) {
  ev.preventDefault();
  var f = ev.target, out = document.getElementById('order-result');
  var tokenEl = f.querySelector('[name="cf-turnstile-response"]');
  out.textContent = '...';
  fetch('/v1/order-request', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: f.name.value, email: f.email.value, service: f.service.value,
      message: f.message.value, website: f.website.value,
      turnstile_token: tokenEl ? tokenEl.value : '' }) })
    .then(function (r) { return r.json(); }).then(function (d) {
      out.textContent = d.ok ? ('تم الاستلام. رقم الطلب: ' + d.request_id + ' — Received, request id: ' + d.request_id)
        : ('تعذر الإرسال: ' + (d.error || 'ERROR'));
    }).catch(function () { out.textContent = 'تعذر الإرسال، حاول مجدداً. Send failed, please retry.'; });
});
</script>
<p>الدعم / Support: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> · <a href="/privacy">الخصوصية / Privacy</a> · <a href="/terms">الشروط / Terms</a></p>

<h2>للوكلاء / For AI agents (MCP)</h2>
<p>خادم MCP عام للقراءة فقط (30 أداة: الكتالوج، معاينات مجانية، وتعليمات دفع x402) — بدون تسجيل أو مفاتيح. التثبيت في Claude Code:</p>
<div dir="ltr"><p>Public read-only MCP server (30 tools: catalog, free previews, x402 payment instructions) — no signup, no keys. Install in Claude Code:</p>
<pre style="white-space:pre-wrap;word-break:break-word;background:#f4f4f4;border:1px solid #ddd;border-radius:8px;padding:1rem">claude mcp add --transport http atlas '${escapeHtml(origin || '')}/mcp/public'</pre></div>
<p><a href="/support">الدعم وسياسة الاسترداد / Support &amp; refund policy</a></p>
<p dir="ltr">Machine-readable surfaces: <a href="/catalog.json">catalog.json</a> ·
<a href="/.well-known/agent-card.json">agent-card.json</a> · <a href="/llms.txt">llms.txt</a> ·
<a href="/demand/status">demand status</a></p>`;
  return pageShell('ATLAS — Lead Qualification, Email Verification & Data QA (x402/MCP)', body, landingHead({ active, verifyActive, origin }), analyticsToken);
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
<p>للدعم راسلنا على <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> مع رقم الطلب، أو افتح قضية في مستودع المشروع (بدون إرفاق ملفك أو بيانات حساسة):
<a href="https://github.com/hosamhosaam5-ops/atlas-worker/issues">github.com/hosamhosaam5-ops/atlas-worker/issues</a></p>
<div dir="ltr"><p>For support, email <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> with your order id, or open an issue in the project repository (never attach your file or sensitive data).</p></div>
<p><a href="/offer">عودة إلى صفحة العرض / Back to the offer</a></p>`;
  return pageShell('ATLAS — Support & refunds', body);
}


export function renderPrivacyPage({ analyticsToken = '' } = {}) {
  const body = `
<h1>سياسة الخصوصية</h1>
<div dir="ltr"><h2>Privacy policy</h2>
<p>ATLAS processes the data you submit only to deliver the result you requested.</p>
<ul>
<li><strong>Free previews</strong> (CSV QA, Verify, lead qualification): processed in memory, not stored.</li>
<li><strong>Paid orders</strong>: customer files are deleted 7 days after delivery; order/payment metadata is kept 12 months, then purged.</li>
<li><strong>Order-request form</strong>: your name, email, chosen service and message are stored so we can reply; we do not sell or share them with third parties, and no email is sent automatically.</li>
<li><strong>Analytics</strong>: privacy-first Cloudflare Web Analytics (no cookies, no fingerprinting) may measure page views on this site.</li>
<li><strong>Payments</strong>: USDC on Base via x402; we never see or store card numbers or private keys.</li>
<li><strong>Verification limits</strong>: no SMTP probe; accept means low observed risk, not guaranteed delivery.</li>
</ul>
<p>Contact: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> · <a href="/support">Support &amp; refunds</a> · <a href="/offer">Offer</a></p></div>`;
  return pageShell('ATLAS — Privacy policy', body, '', analyticsToken);
}

export function renderTermsPage({ analyticsToken = '' } = {}) {
  const body = `
<h1>شروط الخدمة</h1>
<div dir="ltr"><h2>Terms of service</h2>
<ul>
<li>ATLAS sells deterministic data QA, email/domain verification, company enrichment and lead-list qualification, priced per call/list in USDC on Base via x402 (see <a href="/offer">the offer page</a> for exact prices).</li>
<li>Delivery is immediate in the API response plus order-status lookup. Email delivery is not promised.</li>
<li>Honest limits: no SMTP probe; catch-all is reported unknown; accept means low observed risk, not guaranteed delivery; public-source company data is source-attributed or honest nulls, and the Wikidata block is unverified.</li>
<li>Refunds: if delivery fails after payment settlement, review starts within 72 hours and is resolved within 7 days (see <a href="/support">support</a>).</li>
<li>You must have the right to submit the data you send. Do not submit passwords, payment-card numbers, government IDs or other sensitive personal data.</li>
<li>The service is provided as-is without a guarantee of fitness for a particular campaign or import.</li>
</ul>
<p>Contact: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p></div>`;
  return pageShell('ATLAS — Terms of service', body, '', analyticsToken);
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Human checkout. While paused/not-ready it returns an honest 503 and
// accepts nothing. When live it hands the human/agent the canonical x402
// resource + exact tier terms; settlement happens only through that
// audited route and delivery is the immediate API/A2A response plus
// order-status lookup — email (MOCK) is never promised.
export function handleHumanCheckout({ active = false, readinessError = null, origin = '', tierId = null, emailProvider = 'MOCK', rows = null, trialEligible = null } = {}) {
  const recommended = rows !== null && rows !== undefined
    ? tierForRows(Number(rows), { trialAvailable: trialEligible !== false })
    : null;
  const tier = tierById(tierId) || recommended || OFFER_TIERS[OFFER_TIERS.length - 1];
  const summary = publicOfferSummary({ active, origin });
  if (!active) {
    return jsonResponse({
      ok: false,
      error: 'OFFER_PAUSED',
      offer_status: 'PAUSED',
      payment_mode: 'PAUSED',
      message: 'The ATLAS offer is paused. Do not submit payment; no paid order will be accepted.',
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
      payment_mode: 'PAUSED',
      email_delivery: 'NOT_PROMISED',
      message: 'Checkout is not live yet: payment/storage readiness gates are not satisfied. Do not submit payment.',
      offer: summary,
    }, 503);
  }
  return jsonResponse({
    ok: true,
    offer_status: 'ACTIVE',
    tier: { id: tier.id, price_usdc: tier.price_usdc, max_rows: tier.max_rows, per_customer_limit: tier.per_customer_limit },
    ...(recommended ? { recommended_tier: recommended.id } : {}),
    ...(trialEligible !== null ? { trial_eligible: !!trialEligible } : {}),
    payment_mode: 'X402_LIVE',
    payment: {
      protocol: 'x402',
      resource: origin + '/x402/' + OFFICIAL_OFFER.product_id,
      currency: 'USDC',
      network: 'eip155:8453',
      amount_usdc: tier.price_usdc,
      instructions: 'GET the x402 resource for the tiered 402 challenge, then POST one CSV/XLSX file with a PAYMENT-SIGNATURE header for the exact tier amount. client_email is required for the trial tier (one per customer: email + payer wallet) and optional otherwise. Delivery is immediate in the API response: audit report + cleaned file + change log, plus an order id for status lookup. Email delivery is not promised.',
    },
    delivery: 'IMMEDIATE_API_RESPONSE',
    email_delivery: 'NOT_PROMISED',
    offer: summary,
  }, 200);
}

export function htmlResponse(html) {
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}
