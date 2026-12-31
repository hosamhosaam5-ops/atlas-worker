// ATLAS Website Tech-Stack Detection (cycle 122 product #6, founder
// approved 2026-12-31): detect the technologies a PUBLIC site visibly
// uses, from its public HTML, response headers, cookie names, and
// public DNS (NS/MX/TXT via DNS-over-HTTPS). Own signature rules only -
// no copied fingerprint database.
//
// Honesty contract:
// - Every detection carries at least one evidence item: the source
//   (html/header/cookie/dns), the signature that matched, and a short
//   redacted snippet. No evidence, no detection; never guessed.
// - Confidence is high/medium/low from signature specificity and the
//   number of independent evidences.
// - A successful read with zero detections is an honest empty result.
// - Failed/blocked/robots-disallowed reads return ok:false and are run
//   BEFORE settlement by the paid handler, so they are never charged.
// - Fetching reuses the extract fetcher: robots.txt honoured, SSRF
//   guard on input + every redirect hop, size/time/redirect caps, no
//   login/paywall bypass, no JavaScript rendering (scripts injected
//   only after JS runs can be missed - stated in every result).
// - Inputs and page content are not stored. Evidence snippets are
//   redacted: key-like tokens and long values are masked, cookie
//   values are never included (names only).

import { assertPublicHttpUrl, normalizeDomain, isReservedDomain } from './engine.js';
import { fetchPublicHtml } from './extract.js';

export const TECH_STACK_LIMITS = Object.freeze({
  max_url_length: 2048,
  preview_detections: 5,
  max_evidence_per_detection: 4,
  snippet_chars: 120,
});

const DOH_ENDPOINTS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];

export function validateTechStackInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const extra = Object.keys(body).filter((k) => !['url', 'domain'].includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {url:"https://acme.com"} or {domain:"acme.com"}. Not charged.' });
  const hasUrl = typeof body.url === 'string' && body.url.trim() !== '';
  const hasDomain = typeof body.domain === 'string' && body.domain.trim() !== '';
  if (hasUrl === hasDomain) {
    return fail('URL_OR_DOMAIN_REQUIRED', { message: 'Send exactly one of {url:"https://acme.com"} or {domain:"acme.com"}. Not charged.' });
  }
  if (hasDomain) {
    const domain = normalizeDomain(body.domain);
    if (!domain) return fail('INVALID_DOMAIN_SYNTAX', { message: 'Not charged: domain is not a syntactically valid public domain name.' });
    if (isReservedDomain(domain)) return fail('RESERVED_DOMAIN', { message: 'Not charged: reserved/local domains have no public site to inspect.' });
    return { ok: true, input: { url: 'https://' + domain + '/', domain } };
  }
  const raw = body.url.trim();
  if (raw.length > TECH_STACK_LIMITS.max_url_length) return fail('URL_TOO_LONG', { message: 'URL exceeds 2048 characters. Not charged.' });
  let url;
  try {
    url = assertPublicHttpUrl(raw);
  } catch (e) {
    return fail(String(e?.message || 'INVALID_URL'), {
      message: 'Only public http/https URLs on ports 80/443, without credentials, are accepted. Private, loopback, link-local, and metadata hosts are blocked. Not charged.',
    });
  }
  url.hash = '';
  if (isReservedDomain(url.hostname.replace(/^www\./, ''))) {
    return fail('RESERVED_DOMAIN', { message: 'Not charged: reserved/local domains have no public site to inspect.' });
  }
  return { ok: true, input: { url: url.toString(), domain: url.hostname.replace(/^www\./, '') } };
}

// ---- evidence helpers -----------------------------------------------------

function redact(snippet) {
  return String(snippet || '')
    .replace(/\s+/g, ' ')
    .trim()
    // Mask key-like / token-like values; keep the signature visible.
    .replace(/\b(pk|sk|rk)_(live|test)_[A-Za-z0-9]+/g, '$1_$2_***')
    .replace(/(verification=)[^\s"']+/gi, '$1***')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, (m) => m.slice(0, 8) + '***')
    .slice(0, TECH_STACK_LIMITS.snippet_chars);
}

function snippetAround(haystack, index, matchLength) {
  const start = Math.max(0, index - 40);
  const end = Math.min(haystack.length, index + matchLength + 40);
  return redact((start > 0 ? '...' : '') + haystack.slice(start, end) + (end < haystack.length ? '...' : ''));
}

// ---- signature rules ------------------------------------------------------
// Each rule: name, category, and matchers. A matcher is
// { source: 'html'|'header'|'cookie'|'dns', pattern: RegExp,
//   header?: name (for source header; pattern tests "name: value"),
//   strength: 'high'|'medium'|'low', label: signature description }.
// Patterns are ATLAS's own, written from publicly observable markers
// (asset hosts, generator meta, framework mount points, header names).

const H = (pattern, strength, label) => ({ source: 'html', pattern, strength, label });
const HD = (header, pattern, strength, label) => ({ source: 'header', header, pattern, strength, label });
const CK = (pattern, strength, label) => ({ source: 'cookie', pattern, strength, label });
const DNS = (pattern, strength, label) => ({ source: 'dns', pattern, strength, label });

export const TECH_SIGNATURES = Object.freeze([
  // CMS / ecommerce platforms
  { name: 'Shopify', category: 'ecommerce', matchers: [
    H(/cdn\.shopify\.com/i, 'high', 'Shopify CDN asset host'),
    H(/Shopify\.theme|Shopify\.shop\s*=/i, 'high', 'Shopify theme global'),
    H(/[a-z0-9-]+\.myshopify\.com/i, 'high', 'myshopify.com store host'),
    HD('x-shopify-stage', /./, 'high', 'x-shopify-stage header'),
    HD('x-sorting-hat-shopid', /./, 'high', 'Shopify sorting-hat header'),
    CK(/^_shopify/i, 'high', 'Shopify cookie name'),
    DNS(/shopify/i, 'medium', 'Shopify DNS record'),
  ] },
  { name: 'WordPress', category: 'cms', matchers: [
    H(/wp-content\/(themes|plugins|uploads)\//i, 'high', 'wp-content asset path'),
    H(/wp-includes\//i, 'high', 'wp-includes asset path'),
    H(/<meta[^>]+name=["']generator["'][^>]+WordPress/i, 'high', 'WordPress generator meta'),
    H(/\/wp-json\//i, 'medium', 'WordPress REST API path'),
    CK(/^wordpress_/i, 'high', 'WordPress cookie name'),
  ] },
  { name: 'WooCommerce', category: 'ecommerce', matchers: [
    H(/wp-content\/plugins\/woocommerce/i, 'high', 'WooCommerce plugin asset path'),
    H(/woocommerce(-page|-no-js|_params|\.js|\.css)/i, 'medium', 'WooCommerce asset/global marker'),
    H(/wc-ajax=/i, 'medium', 'WooCommerce AJAX endpoint marker'),
  ] },
  { name: 'Magento', category: 'ecommerce', matchers: [
    H(/Magento_/i, 'medium', 'Magento module marker'),
    H(/mage\/cookies|text\/x-magento-init/i, 'high', 'Magento init script marker'),
    H(/\/static\/version\d+\/frontend\//i, 'medium', 'Magento static asset path'),
  ] },
  { name: 'PrestaShop', category: 'ecommerce', matchers: [
    H(/prestashop/i, 'medium', 'PrestaShop marker'),
    H(/<meta[^>]+name=["']generator["'][^>]+PrestaShop/i, 'high', 'PrestaShop generator meta'),
  ] },
  { name: 'Webflow', category: 'cms', matchers: [
    H(/data-wf-site=/i, 'high', 'Webflow data-wf-site attribute'),
    H(/assets\.website-files\.com|cdn\.prod\.website-files\.com/i, 'high', 'Webflow asset host'),
  ] },
  { name: 'Wix', category: 'cms', matchers: [
    H(/static\.wixstatic\.com/i, 'high', 'Wix static asset host'),
    H(/wix-warmup-data|_wixCssStates/i, 'high', 'Wix runtime marker'),
  ] },
  { name: 'Squarespace', category: 'cms', matchers: [
    H(/static1\.squarespace\.com|images\.squarespace-cdn\.com/i, 'high', 'Squarespace asset host'),
    H(/squarespace\.com\/universal/i, 'medium', 'Squarespace universal script'),
  ] },
  { name: 'Drupal', category: 'cms', matchers: [
    H(/<meta[^>]+name=["']generator["'][^>]+Drupal/i, 'high', 'Drupal generator meta'),
    H(/\/sites\/default\/files\//i, 'medium', 'Drupal files path'),
    H(/drupalSettings|Drupal\.settings/i, 'high', 'Drupal settings global'),
  ] },
  { name: 'Joomla', category: 'cms', matchers: [
    H(/<meta[^>]+name=["']generator["'][^>]+Joomla/i, 'high', 'Joomla generator meta'),
    H(/\/media\/jui\/|\/media\/system\/js\//i, 'medium', 'Joomla media path'),
  ] },
  { name: 'Ghost', category: 'cms', matchers: [
    H(/<meta[^>]+name=["']generator["'][^>]+Ghost/i, 'high', 'Ghost generator meta'),
    H(/ghost\.io\/|content="Ghost/i, 'low', 'Ghost marker'),
  ] },
  // Payments
  { name: 'Stripe', category: 'payments', matchers: [
    H(/js\.stripe\.com/i, 'high', 'Stripe.js host'),
    H(/\bStripe\s*\(\s*['"]pk_(live|test)_/i, 'high', 'Stripe publishable-key init (key redacted)'),
    H(/checkout\.stripe\.com|buy\.stripe\.com/i, 'medium', 'Stripe checkout link'),
    DNS(/stripe-verification/i, 'medium', 'Stripe domain-verification TXT'),
  ] },
  { name: 'PayPal', category: 'payments', matchers: [
    H(/paypal\.com\/sdk\/js/i, 'high', 'PayPal JS SDK'),
    H(/paypalobjects\.com/i, 'high', 'PayPal objects host'),
    H(/paypal\.Buttons\s*\(/i, 'medium', 'PayPal Buttons init'),
  ] },
  { name: 'Shop Pay', category: 'payments', matchers: [
    H(/shop\.app\/pay|shopify-pay/i, 'medium', 'Shop Pay marker'),
  ] },
  { name: 'Klarna', category: 'payments', matchers: [
    H(/klarna\.com|klarnacdn\.net/i, 'medium', 'Klarna host'),
  ] },
  // Analytics / marketing
  { name: 'Google Analytics', category: 'analytics', matchers: [
    H(/googletagmanager\.com\/gtag\/js\?id=G-/i, 'high', 'gtag.js with GA4 measurement id'),
    H(/google-analytics\.com\/(analytics|ga)\.js/i, 'high', 'analytics.js host'),
    H(/gtag\s*\(\s*['"]config['"]\s*,\s*['"](G-|UA-)/i, 'high', 'gtag config call'),
  ] },
  { name: 'Google Tag Manager', category: 'analytics', matchers: [
    H(/googletagmanager\.com\/gtm\.js\?id=GTM-/i, 'high', 'GTM container script'),
    H(/googletagmanager\.com\/ns\.html\?id=GTM-/i, 'high', 'GTM noscript iframe'),
  ] },
  { name: 'Meta Pixel', category: 'analytics', matchers: [
    H(/connect\.facebook\.net\/[^"']*fbevents\.js/i, 'high', 'Meta Pixel fbevents.js'),
    H(/fbq\s*\(\s*['"]init['"]/i, 'high', 'fbq init call'),
    DNS(/facebook-domain-verification/i, 'medium', 'Meta domain-verification TXT'),
  ] },
  { name: 'TikTok Pixel', category: 'analytics', matchers: [
    H(/analytics\.tiktok\.com/i, 'high', 'TikTok analytics host'),
    H(/ttq\.load\s*\(/i, 'medium', 'TikTok ttq load call'),
  ] },
  { name: 'Hotjar', category: 'analytics', matchers: [
    H(/static\.hotjar\.com|script\.hotjar\.com/i, 'high', 'Hotjar script host'),
  ] },
  { name: 'Mixpanel', category: 'analytics', matchers: [
    H(/cdn\.mxpnl\.com|api\.mixpanel\.com/i, 'high', 'Mixpanel host'),
    H(/mixpanel\.init\s*\(/i, 'medium', 'Mixpanel init call'),
  ] },
  { name: 'Segment', category: 'analytics', matchers: [
    H(/cdn\.segment\.com/i, 'high', 'Segment CDN host'),
  ] },
  { name: 'Amplitude', category: 'analytics', matchers: [
    H(/cdn\.amplitude\.com|api\.amplitude\.com/i, 'high', 'Amplitude host'),
  ] },
  { name: 'Plausible Analytics', category: 'analytics', matchers: [
    H(/plausible\.io\/js/i, 'high', 'Plausible script host'),
  ] },
  { name: 'Klaviyo', category: 'marketing', matchers: [
    H(/static\.klaviyo\.com|a\.klaviyo\.com/i, 'high', 'Klaviyo host'),
  ] },
  { name: 'Mailchimp', category: 'marketing', matchers: [
    H(/chimpstatic\.com|list-manage\.com/i, 'high', 'Mailchimp host'),
    DNS(/mailchimp|servers\.mcsv\.net/i, 'medium', 'Mailchimp DNS record'),
  ] },
  { name: 'HubSpot', category: 'marketing', matchers: [
    H(/js\.hs-scripts\.com|js\.hubspot\.com|js\.hsforms\.net/i, 'high', 'HubSpot script host'),
    H(/_hsq\s*=/i, 'medium', 'HubSpot _hsq global'),
    DNS(/hubspot/i, 'medium', 'HubSpot DNS record'),
  ] },
  // Chat / support
  { name: 'Intercom', category: 'support', matchers: [
    H(/widget\.intercom\.io|api-iam\.intercom\.io/i, 'high', 'Intercom widget host'),
    H(/intercomSettings/i, 'medium', 'Intercom settings global'),
  ] },
  { name: 'Crisp', category: 'support', matchers: [
    H(/client\.crisp\.chat/i, 'high', 'Crisp client host'),
  ] },
  { name: 'Drift', category: 'support', matchers: [
    H(/js\.driftt\.com|drift\.com\/include/i, 'high', 'Drift script host'),
  ] },
  { name: 'Zendesk', category: 'support', matchers: [
    H(/static\.zdassets\.com|ekr\.zdassets\.com/i, 'high', 'Zendesk assets host'),
    H(/zE\s*\(\s*['"]webWidget/i, 'medium', 'Zendesk webWidget call'),
  ] },
  // Frameworks / libraries
  { name: 'Next.js', category: 'framework', matchers: [
    H(/\/_next\/static\//i, 'high', 'Next.js static asset path'),
    H(/__NEXT_DATA__/i, 'high', 'Next.js data global'),
    HD('x-nextjs-cache', /./, 'high', 'x-nextjs-cache header'),
    HD('x-powered-by', /Next\.js/i, 'high', 'x-powered-by Next.js'),
  ] },
  { name: 'Nuxt', category: 'framework', matchers: [
    H(/\/_nuxt\//i, 'high', 'Nuxt asset path'),
    H(/__NUXT__/i, 'high', 'Nuxt data global'),
  ] },
  { name: 'React', category: 'framework', matchers: [
    H(/data-reactroot/i, 'high', 'React root attribute'),
    H(/react(-dom)?(\.production|\.development)?(\.min)?\.js/i, 'medium', 'React script file name'),
    H(/__REACT_DEVTOOLS|reactRoot/i, 'low', 'React runtime marker'),
  ] },
  { name: 'Vue.js', category: 'framework', matchers: [
    H(/data-v-app/i, 'high', 'Vue app mount attribute'),
    H(/vue(\.runtime|\.global)?(\.prod)?(\.min)?\.js/i, 'medium', 'Vue script file name'),
    H(/__VUE__/i, 'high', 'Vue global marker'),
  ] },
  { name: 'Angular', category: 'framework', matchers: [
    H(/ng-version=["'][\d.]+["']/i, 'high', 'Angular ng-version attribute'),
    H(/<app-root[\s>]/i, 'medium', 'Angular app-root element'),
  ] },
  { name: 'Svelte', category: 'framework', matchers: [
    H(/data-svelte-h=/i, 'high', 'Svelte hydration attribute'),
    H(/\/_app\/immutable\//i, 'medium', 'SvelteKit asset path'),
  ] },
  { name: 'jQuery', category: 'library', matchers: [
    H(/jquery[.-][\d.]+\.min\.js|jquery\.min\.js|\/jquery\//i, 'high', 'jQuery script file name'),
    H(/jQuery JavaScript Library/i, 'high', 'jQuery banner comment'),
  ] },
  { name: 'Tailwind CSS', category: 'css', matchers: [
    H(/cdn\.tailwindcss\.com/i, 'high', 'Tailwind Play CDN'),
    H(/--tw-(ring|shadow|translate|rotate|scale)/i, 'medium', 'Tailwind CSS variables'),
    // Utility-class density is added as a heuristic matcher below.
  ] },
  { name: 'Bootstrap', category: 'css', matchers: [
    H(/bootstrap(\.min)?\.(css|js)/i, 'high', 'Bootstrap asset file name'),
    H(/data-bs-toggle=/i, 'medium', 'Bootstrap data-bs attribute'),
  ] },
  // Hosting / CDN / infrastructure
  { name: 'Cloudflare', category: 'cdn', matchers: [
    HD('cf-ray', /./, 'high', 'cf-ray header'),
    HD('server', /cloudflare/i, 'high', 'server: cloudflare header'),
    H(/\/cdn-cgi\//i, 'medium', 'Cloudflare cdn-cgi path'),
    CK(/^__cf_bm$/i, 'medium', 'Cloudflare bot-management cookie name'),
    DNS(/\.ns\.cloudflare\.com/i, 'high', 'Cloudflare nameservers'),
  ] },
  { name: 'Vercel', category: 'hosting', matchers: [
    HD('x-vercel-id', /./, 'high', 'x-vercel-id header'),
    HD('server', /vercel/i, 'high', 'server: Vercel header'),
  ] },
  { name: 'Netlify', category: 'hosting', matchers: [
    HD('x-nf-request-id', /./, 'high', 'x-nf-request-id header'),
    HD('server', /netlify/i, 'high', 'server: Netlify header'),
  ] },
  { name: 'Amazon CloudFront', category: 'cdn', matchers: [
    HD('x-amz-cf-id', /./, 'high', 'x-amz-cf-id header'),
    HD('via', /cloudfront/i, 'high', 'via CloudFront header'),
    DNS(/cloudfront\.net/i, 'medium', 'CloudFront DNS record'),
  ] },
  { name: 'Fastly', category: 'cdn', matchers: [
    HD('x-served-by', /cache-/i, 'medium', 'Fastly cache node header'),
    HD('x-fastly-request-id', /./, 'high', 'x-fastly-request-id header'),
  ] },
  { name: 'Nginx', category: 'server', matchers: [
    HD('server', /nginx/i, 'high', 'server: nginx header'),
  ] },
  { name: 'Apache', category: 'server', matchers: [
    HD('server', /apache/i, 'high', 'server: Apache header'),
  ] },
  { name: 'PHP', category: 'server', matchers: [
    HD('x-powered-by', /PHP\//i, 'high', 'x-powered-by PHP header'),
    CK(/^PHPSESSID$/i, 'medium', 'PHP session cookie name'),
  ] },
  { name: 'Laravel', category: 'framework', matchers: [
    CK(/^laravel_session$/i, 'high', 'Laravel session cookie name'),
  ] },
  // Email / DNS providers (from public DNS)
  { name: 'Google Workspace', category: 'email', matchers: [
    DNS(/aspmx\.l\.google\.com|googlemail\.com/i, 'high', 'Google Workspace MX'),
    DNS(/google-site-verification/i, 'low', 'Google site-verification TXT'),
  ] },
  { name: 'Microsoft 365', category: 'email', matchers: [
    DNS(/mail\.protection\.outlook\.com/i, 'high', 'Microsoft 365 MX'),
    DNS(/^MS=/i, 'low', 'Microsoft domain-verification TXT'),
  ] },
  { name: 'Zoho Mail', category: 'email', matchers: [
    DNS(/zoho\.(com|eu|in)/i, 'medium', 'Zoho DNS record'),
  ] },
  { name: 'Amazon Route 53', category: 'dns', matchers: [
    DNS(/awsdns-/i, 'high', 'Route 53 nameservers'),
  ] },
  // Security / misc widgets
  { name: 'reCAPTCHA', category: 'security', matchers: [
    H(/google\.com\/recaptcha|gstatic\.com\/recaptcha/i, 'high', 'reCAPTCHA host'),
  ] },
  { name: 'hCaptcha', category: 'security', matchers: [
    H(/hcaptcha\.com/i, 'high', 'hCaptcha host'),
  ] },
  { name: 'Cloudflare Turnstile', category: 'security', matchers: [
    H(/challenges\.cloudflare\.com\/turnstile/i, 'high', 'Turnstile host'),
  ] },
  { name: 'Sentry', category: 'monitoring', matchers: [
    H(/browser\.sentry-cdn\.com|ingest\.sentry\.io/i, 'high', 'Sentry host'),
  ] },
  { name: 'Google Fonts', category: 'fonts', matchers: [
    H(/fonts\.googleapis\.com/i, 'high', 'Google Fonts host'),
  ] },
  { name: 'Font Awesome', category: 'fonts', matchers: [
    H(/font-?awesome|use\.fontawesome\.com/i, 'medium', 'Font Awesome marker'),
  ] },
]);

// Tailwind utility-class density: many distinct utility tokens in class
// attributes is a real, observable signal - reported at medium
// confidence with sample classes as evidence, never on its own as high.
const TAILWIND_UTILITIES = new Set([
  'flex', 'grid', 'hidden', 'block', 'items-center', 'items-start', 'justify-center',
  'justify-between', 'text-center', 'text-sm', 'text-lg', 'text-xl', 'font-bold',
  'font-semibold', 'rounded', 'rounded-lg', 'rounded-full', 'shadow', 'shadow-lg',
  'w-full', 'h-full', 'max-w-7xl', 'mx-auto', 'px-4', 'py-2', 'py-4', 'mt-4', 'mb-4',
  'gap-4', 'space-x-4', 'bg-white', 'bg-black', 'text-white', 'text-black',
  'border', 'overflow-hidden', 'relative', 'absolute', 'inset-0', 'z-10',
  'transition', 'duration-300', 'hover:bg-gray-100', 'md:flex', 'lg:grid-cols-3',
  'sm:text-base', 'dark:bg-gray-900', 'bg-gray-100', 'text-gray-500', 'p-4', 'p-6',
]);

function tailwindClassEvidence(html) {
  const found = new Set();
  const classRe = /class\s*=\s*"([^"]*)"|class\s*=\s*'([^']*)'/gi;
  let m;
  while ((m = classRe.exec(html)) !== null && found.size < 40) {
    for (const token of String(m[1] ?? m[2] ?? '').split(/\s+/)) {
      if (TAILWIND_UTILITIES.has(token)) found.add(token);
    }
  }
  if (found.size < 8) return null;
  return {
    source: 'html', signature: 'Tailwind utility-class density (' + found.size + ' distinct utilities)',
    snippet: redact('class tokens: ' + [...found].slice(0, 12).join(' ')),
    strength: 'medium',
  };
}

const STRENGTH_SCORE = { high: 0.9, medium: 0.65, low: 0.4 };

export function detectTechnologies({ html = '', headers = {}, dnsRecords = [] } = {}) {
  const headerMap = {};
  for (const [k, v] of Object.entries(headers || {})) headerMap[String(k).toLowerCase()] = String(v);
  const cookieNames = String(headerMap['set-cookie'] || '')
    .split(/,(?=[^;,]+=)/)
    .map((part) => part.split('=')[0].trim())
    .filter(Boolean);
  const dnsText = (dnsRecords || []).map((r) => r.type + ' ' + r.data);

  const detections = [];
  for (const rule of TECH_SIGNATURES) {
    const evidence = [];
    for (const matcher of rule.matchers) {
      if (evidence.length >= TECH_STACK_LIMITS.max_evidence_per_detection) break;
      if (matcher.source === 'html') {
        const m = matcher.pattern.exec(html);
        if (m) {
          evidence.push({
            source: 'html', signature: matcher.label, strength: matcher.strength,
            snippet: snippetAround(html, m.index, m[0].length),
          });
        }
      } else if (matcher.source === 'header') {
        const value = headerMap[matcher.header];
        if (value !== undefined && matcher.pattern.test(value)) {
          evidence.push({
            source: 'header', signature: matcher.label, strength: matcher.strength,
            snippet: redact(matcher.header + ': ' + value),
          });
        }
      } else if (matcher.source === 'cookie') {
        const name = cookieNames.find((n) => matcher.pattern.test(n));
        if (name) {
          evidence.push({
            source: 'cookie', signature: matcher.label, strength: matcher.strength,
            snippet: 'Set-Cookie name: ' + name + ' (value not read)',
          });
        }
      } else if (matcher.source === 'dns') {
        const record = dnsText.find((r) => matcher.pattern.test(r));
        if (record) {
          evidence.push({
            source: 'dns', signature: matcher.label, strength: matcher.strength,
            snippet: redact(record),
          });
        }
      }
    }
    if (rule.name === 'Tailwind CSS' && evidence.length < TECH_STACK_LIMITS.max_evidence_per_detection) {
      const density = tailwindClassEvidence(html);
      if (density) evidence.push(density);
    }
    if (!evidence.length) continue;
    const best = Math.max(...evidence.map((e) => STRENGTH_SCORE[e.strength] ?? 0.4));
    const independentSources = new Set(evidence.map((e) => e.source)).size;
    const score = Math.min(0.99, best + 0.04 * (evidence.length - 1) + 0.03 * (independentSources - 1));
    detections.push({
      name: rule.name,
      category: rule.category,
      confidence: score >= 0.8 ? 'high' : score >= 0.55 ? 'medium' : 'low',
      confidence_score: Math.round(score * 100) / 100,
      evidence,
    });
  }
  detections.sort((a, b) => b.confidence_score - a.confidence_score || a.name.localeCompare(b.name));
  return detections;
}

// ---- public DNS (NS/MX/TXT) ----------------------------------------------

async function dohQuery(fetchFn, name, type) {
  const typeCode = { NS: 2, MX: 15, TXT: 16 }[type];
  for (const endpoint of DOH_ENDPOINTS) {
    try {
      const res = await fetchFn(endpoint + '?name=' + encodeURIComponent(name) + '&type=' + type, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const records = (Array.isArray(data.Answer) ? data.Answer : [])
        .filter((a) => Number(a.type) === typeCode)
        .map((a) => ({ type, data: String(a.data || '').replace(/^"|"$/g, '').replace(/"\s+"/g, '') }));
      return { ok: true, records, source: endpoint.includes('cloudflare') ? 'cloudflare_doh' : 'google_doh' };
    } catch { /* try next endpoint */ }
  }
  return { ok: false, records: [], source: null };
}

export async function lookupSiteDns(fetchFn, domain) {
  const [ns, mx, txt] = await Promise.all([
    dohQuery(fetchFn, domain, 'NS'),
    dohQuery(fetchFn, domain, 'MX'),
    dohQuery(fetchFn, domain, 'TXT'),
  ]);
  const parts = { NS: ns, MX: mx, TXT: txt };
  return {
    records: [...ns.records, ...mx.records, ...txt.records],
    status: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.ok ? 'ok' : 'unknown'])),
    source: ns.source || mx.source || txt.source,
  };
}

// ---- main entry ------------------------------------------------------------

export async function techStack(fetchFn, input, { now = Date.now() } = {}) {
  const page = await fetchPublicHtml(fetchFn, input.url);
  if (!page.ok) {
    return { ...page, domain: input.domain };
  }
  const finalHost = (() => {
    try { return new URL(page.final_url).hostname.replace(/^www\./, ''); }
    catch { return input.domain; }
  })();
  const dns = await lookupSiteDns(fetchFn, finalHost);
  const detections = detectTechnologies({
    html: page.html || '',
    headers: page.headers || {},
    dnsRecords: dns.records,
  });
  const byCategory = {};
  for (const d of detections) {
    if (!byCategory[d.category]) byCategory[d.category] = [];
    byCategory[d.category].push(d.name);
  }
  return {
    ok: true,
    url: input.url,
    final_url: page.final_url,
    domain: finalHost,
    status: page.status,
    fetched_at: new Date(now).toISOString(),
    detections,
    detected_names: detections.map((d) => d.name),
    by_category: byCategory,
    detection_count: detections.length,
    sources_checked: {
      html_bytes_read: page.bytes,
      html_truncated: page.truncated,
      headers: Object.keys(page.headers || {}).sort(),
      dns: dns.status,
      dns_source: dns.source,
      redirect_chain: page.chain,
      robots: page.robots,
    },
    note: detections.length
      ? 'Detections are signature matches on the public HTML, response headers, cookie names, and public DNS, each with evidence and confidence. No JavaScript rendering: tools injected only after JS runs can be missed, and absence here is not proof a technology is unused. Inputs and page content are not stored.'
      : 'Honest empty result: the site was read successfully but no known signature matched its public HTML, headers, cookie names, or DNS. That is not proof the site uses none of these technologies (JS-injected tools are invisible without rendering). Inputs and page content are not stored.',
  };
}

export function truncateTechStackResult(result) {
  if (!result.ok) return result;
  return {
    ok: true,
    url: result.url,
    final_url: result.final_url,
    domain: result.domain,
    fetched_at: result.fetched_at,
    detection_count: result.detection_count,
    detections: result.detections.slice(0, TECH_STACK_LIMITS.preview_detections)
      .map((d) => ({ name: d.name, category: d.category, confidence: d.confidence })),
    note: 'Free preview: first ' + TECH_STACK_LIMITS.preview_detections + ' detections (name/category/confidence) of '
      + result.detection_count + '. The paid tech_stack operation (0.0012 USDC/site) returns every detection with evidence snippets, confidence scores, and by-category grouping. Failed, blocked, or robots-disallowed reads are never charged.',
  };
}
