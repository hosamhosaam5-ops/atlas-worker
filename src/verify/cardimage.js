// ATLAS Programmatic Card Image (2025 top-10 gap #9): ATLAS cannot
// run image/video/voice generation models at $0. This generates
// deterministic template images only (OG/social card, bar chart,
// quote card) as SVG from caller parameters. No AI imagery, no
// stock photos, no fonts fetched. Invalid input never charged.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEX = /^#[0-9a-fA-F]{6}$/;

export function validateCardImageInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const allowed = ['template', 'title', 'subtitle', 'brand', 'background', 'foreground', 'accent', 'data'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {template:"og"|"chart"|"quote", title, subtitle, brand, background, foreground, accent, data}. Not charged.' });
  const template = body.template ?? 'og';
  if (!['og', 'chart', 'quote'].includes(template)) return fail('INVALID_TEMPLATE', { message: 'template must be og, chart, or quote. Not charged.' });
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 120) return fail('TITLE_REQUIRED', { message: 'title must be 1-120 characters. Not charged.' });
  for (const f of ['subtitle', 'brand']) {
    if (body[f] !== undefined && (typeof body[f] !== 'string' || body[f].length > 160)) return fail('INVALID_' + f.toUpperCase(), { message: f + ' must be a string up to 160 characters. Not charged.' });
  }
  const colors = { background: body.background ?? '#0f172a', foreground: body.foreground ?? '#f8fafc', accent: body.accent ?? '#38bdf8' };
  for (const [k, v] of Object.entries(colors)) {
    if (!HEX.test(v)) return fail('INVALID_COLOR', { message: k + ' must be a #rrggbb hex color. Not charged.' });
  }
  let data = null;
  if (template === 'chart') {
    if (!Array.isArray(body.data) || body.data.length < 2 || body.data.length > 12) return fail('DATA_REQUIRED', { message: 'chart template needs data: 2-12 {label, value} points. Not charged.' });
    data = [];
    for (const p of body.data) {
      if (!p || typeof p.label !== 'string' || !p.label.trim() || p.label.length > 24 || !Number.isFinite(p.value) || p.value < 0) {
        return fail('INVALID_DATA_POINT', { message: 'Each data point needs label (<=24 chars) and a non-negative numeric value. Not charged.' });
      }
      data.push({ label: p.label.trim(), value: p.value });
    }
    if (!data.some((p) => p.value > 0)) return fail('INVALID_DATA_POINT', { message: 'At least one value must be positive. Not charged.' });
  }
  return { ok: true, input: { template, title: body.title.trim(), subtitle: body.subtitle?.trim() || null, brand: body.brand?.trim() || null, ...colors, data } };
}

function wrap(text, perLine, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > perLine && line) { lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export function renderCardSvg(input, width = 1200, height = 630) {
  const { background: bg, foreground: fg, accent } = input;
  const scale = width / 1200;
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">',
    '<rect width="' + width + '" height="' + height + '" fill="' + bg + '"/>',
    '<rect x="0" y="' + (height - 14 * scale) + '" width="' + width + '" height="' + 14 * scale + '" fill="' + accent + '"/>',
  ];
  if (input.brand) {
    parts.push('<text x="' + 72 * scale + '" y="' + 92 * scale + '" font-family="Arial, Helvetica, sans-serif" font-size="' + 34 * scale + '" font-weight="bold" fill="' + accent + '">' + esc(input.brand) + '</text>');
  }
  if (input.template === 'chart') {
    const titleLines = wrap(input.title, 42, 2);
    titleLines.forEach((l, i) => parts.push('<text x="' + 72 * scale + '" y="' + (170 + i * 56) * scale + '" font-family="Arial, Helvetica, sans-serif" font-size="' + 48 * scale + '" font-weight="bold" fill="' + fg + '">' + esc(l) + '</text>'));
    const max = Math.max(...input.data.map((p) => p.value));
    const chartTop = 300 * scale, chartBottom = 540 * scale, chartH = chartBottom - chartTop;
    const slot = (width - 144 * scale) / input.data.length;
    input.data.forEach((p, i) => {
      const h = Math.max(4, chartH * p.value / max);
      const x = 72 * scale + i * slot + slot * 0.18;
      const w = slot * 0.64;
      parts.push('<rect x="' + x.toFixed(1) + '" y="' + (chartBottom - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + 6 * scale + '" fill="' + accent + '"/>');
      parts.push('<text x="' + (x + w / 2).toFixed(1) + '" y="' + (chartBottom - h - 12 * scale).toFixed(1) + '" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="' + 28 * scale + '" fill="' + fg + '">' + esc(p.value) + '</text>');
      parts.push('<text x="' + (x + w / 2).toFixed(1) + '" y="' + (chartBottom + 38 * scale) + '" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="' + 26 * scale + '" fill="' + fg + '">' + esc(p.label) + '</text>');
    });
  } else {
    const quote = input.template === 'quote';
    const titleLines = wrap((quote ? '“' : '') + input.title + (quote ? '”' : ''), 30, 4);
    const startY = quote ? 240 : 280;
    titleLines.forEach((l, i) => parts.push('<text x="' + 72 * scale + '" y="' + (startY + i * 78) * scale + '" font-family="Arial, Helvetica, sans-serif" font-size="' + 64 * scale + '" font-weight="bold" fill="' + fg + '">' + esc(l) + '</text>'));
    if (input.subtitle) {
      const subY = startY + titleLines.length * 78 + 30;
      wrap(input.subtitle, 58, 2).forEach((l, i) => parts.push('<text x="' + 72 * scale + '" y="' + (subY + i * 44) * scale + '" font-family="Arial, Helvetica, sans-serif" font-size="' + 34 * scale + '" fill="' + fg + '" opacity="0.85">' + esc(l) + '</text>'));
    }
  }
  parts.push('</svg>');
  return parts.join('\n');
}

export async function cardImage(_fetchFn, input) {
  const svg = renderCardSvg(input, 1200, 630);
  return {
    ok: true,
    template: input.template,
    format: 'svg',
    width: 1200,
    height: 630,
    svg,
    data_uri: 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))),
    note: 'Deterministic programmatic template image (SVG). ATLAS does not run AI image/video/voice generation models; no stock imagery is included. Text is XML-escaped; system font stack only.',
  };
}

export function truncateCardImageResult(result, input) {
  if (!result.ok) return result;
  const svg = renderCardSvg(input, 600, 315);
  return {
    ok: true, template: result.template, format: 'svg', width: 600, height: 315,
    svg,
    note: 'Free preview: 600x315 SVG. The paid card_image operation (0.002 USDC/image) returns 1200x630 SVG plus a base64 data URI. Template image only, not AI generation.',
  };
}
