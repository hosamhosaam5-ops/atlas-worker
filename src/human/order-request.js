// Human order/request form backend (founder order 2026-12-29).
// Stores the request in D1 and records a MOCK outbox entry — no email is
// sent (EMAIL_PROVIDER stays MOCK; founder rule 2). Turnstile is verified
// server-side when TURNSTILE_SECRET is configured; honeypot + rate limit
// always apply.
import { ensureOpsSchema, incrementCounter, logStructured } from '../core/ops.js';
import { createOutbox } from '../core/outbox.js';

const SERVICES = new Set(['lead_qualification', 'data_qa', 'verify', 'enrichment', 'other']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export async function verifyTurnstile(secret, token, ip, fetchImpl = fetch) {
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, reason: 'missing_token' };
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const data = await res.json();
    return { ok: data?.success === true, reason: data?.success ? null : (data?.['error-codes'] || []).join(',') };
  } catch {
    return { ok: false, reason: 'verify_unreachable' };
  }
}

export async function handleOrderRequest(request, env, { fetchImpl = fetch } = {}) {
  let payload;
  try { payload = await request.json(); } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400); }
  // Honeypot: bots fill the hidden field; humans never see it.
  if (payload?.website) return json({ ok: true, status: 'RECEIVED' }, 200);
  const email = String(payload?.email || '').trim().toLowerCase().slice(0, 254);
  const name = String(payload?.name || '').trim().slice(0, 120);
  const service = String(payload?.service || 'other').trim();
  const message = String(payload?.message || '').trim().slice(0, 2000);
  if (!EMAIL_RE.test(email)) return json({ ok: false, error: 'INVALID_EMAIL' }, 400);
  if (!SERVICES.has(service)) return json({ ok: false, error: 'INVALID_SERVICE' }, 400);

  const turnstile = await verifyTurnstile(env.TURNSTILE_SECRET, payload?.turnstile_token, request.headers.get('cf-connecting-ip'), fetchImpl);
  if (!turnstile.ok) {
    logStructured('warn', 'atlas_order_request_rejected', { reason: 'turnstile_' + turnstile.reason });
    return json({ ok: false, error: 'TURNSTILE_FAILED' }, 403);
  }

  await ensureOpsSchema(env.DB);
  // Per-email daily cap (quota counter table doubles as the limiter).
  const day = new Date().toISOString().slice(0, 10);
  const prior = await env.DB.prepare('SELECT COUNT(*) AS n FROM order_requests WHERE email = ? AND date(created_at) = ?').bind(email, day).first();
  if (Number(prior?.n || 0) >= 3) return json({ ok: false, error: 'DAILY_LIMIT' }, 429);

  const id = 'req_' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
  await env.DB.prepare('INSERT INTO order_requests (id, name, email, service, message, status, source) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, name || null, email, service, message || null, 'NEW', 'offer_form').run();
  await incrementCounter(env.DB, 'order_requests');
  // MOCK outbox record only — nothing is emailed.
  try {
    await createOutbox(env.DB).recordOnly({
      dedupeKey: 'order-request:' + id, orderId: id,
      text: `New ATLAS order request ${id} service=${service} (email stored in order_requests; MOCK, not sent)`,
    });
  } catch (e) {
    logStructured('warn', 'atlas_order_request_outbox_failed', { reason: String(e?.code || e?.name || 'ERROR') });
  }
  logStructured('info', 'atlas_order_request', { service, turnstile_skipped: !!turnstile.skipped });
  return json({ ok: true, status: 'RECEIVED', request_id: id, email_delivery: 'NOT_PROMISED',
    message: 'Request received. We reply from the ATLAS support address; no payment is taken through this form.' }, 201);
}
