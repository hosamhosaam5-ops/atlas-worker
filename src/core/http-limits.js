// Shared request-body caps and best-effort per-IP rate limiting for the main
// Worker. Pattern copied from src/clean-v1/worker.js (streaming cap +
// per-isolate fixed-window limiter) and generalized for x402/A2A/order/MCP.
//
// Limits are deliberately generous for legitimate traffic (order files are
// capped at 1.4MB downstream) while still bounding memory/CPU an unauthenticated
// caller can force before any payment or auth check runs.

export const BODY_LIMITS = {
  // JSON-RPC tool calls; execute_ceo caps founder_message at 20k chars.
  mcp: 256_000,
  // A2A carries base64 file (<=1.9M chars) + payment signature.
  a2a: 2_200_000,
  // x402/order: multipart file <=1.4MB, or JSON base64 of the same (~1.87MB).
  order: 2_200_000,
  // Bridge calls are small JSON.
  smallJson: 256_000,
  // Free preview: CSV text for QA counts over at most 5,000 rows. 512KB is
  // generous for that while bounding unauthenticated parse work; the row cap
  // itself is enforced in src/human/preview.js.
  preview: 512_000,
  // ATLAS Verify JSON bodies: at most 100 emails x 254 chars + overhead.
  verify: 65_536,
};

export class BodyTooLargeError extends Error {
  constructor(maxBytes, receivedBytes = null) {
    super('REQUEST_BODY_TOO_LARGE');
    this.code = 'REQUEST_BODY_TOO_LARGE';
    this.status = 413;
    this.max_bytes = maxBytes;
    this.received_bytes = receivedBytes;
  }
}

// Cheap pre-reject from the declared length, before reading any body bytes.
// Returns a 413 Response or null. A missing/lying content-length is still
// caught by readBodyLimited's streaming cap.
export function contentLengthPreReject(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return new Response(
      JSON.stringify({ ok: false, error: 'REQUEST_BODY_TOO_LARGE', max_bytes: maxBytes, received_bytes: declared }),
      { status: 413, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
    );
  }
  return null;
}

// Stream the body with a hard cap; never buffers more than maxBytes (+ one
// chunk). Throws BodyTooLargeError past the cap.
export async function readBodyLimited(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError(maxBytes, declared);
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        try { await reader.cancel(); } catch { /* already closed */ }
        throw new BodyTooLargeError(maxBytes, size);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// Read + JSON-parse with cap. Throws BodyTooLargeError or SyntaxError.
export async function readJsonLimited(request, maxBytes) {
  const bytes = await readBodyLimited(request, maxBytes);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Rebuild a Request carrying already-capped bytes so downstream handlers can
// use formData()/json() without re-reading the original stream.
export function requestWithBody(request, bytes) {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: bytes,
  });
}

// Best-effort per-isolate fixed-window limiter (same shape as clean-v1).
// Not a distributed guarantee: each isolate counts independently, which is
// still enough to blunt single-source floods before expensive parsing.
const buckets = new Map();

export function rateLimit(request, { bucket = 'default', limit = 60, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const client = request.headers.get('cf-connecting-ip') || 'unknown-client';
  const key = bucket + '|' + client;
  for (const [k, b] of buckets) {
    if (now - b.startedAt >= windowMs) buckets.delete(k);
  }
  const current = buckets.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    buckets.set(key, { startedAt: now, count: 1 });
    return null;
  }
  if (current.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((current.startedAt + windowMs - now) / 1000));
    return new Response(
      JSON.stringify({ ok: false, error: 'RATE_LIMITED', retry_after_seconds: retryAfter }),
      { status: 429, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'retry-after': String(retryAfter) } },
    );
  }
  current.count += 1;
  return null;
}
