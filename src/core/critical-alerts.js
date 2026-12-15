import { createOutbox } from './outbox.js';

const ALERT_PREFIX = 'critical-ops|';
const DEDUPE_WINDOW_MS = 15 * 60 * 1000;

function safeLabel(value, fallback) {
  const label = String(value || fallback).toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64);
  return label || fallback;
}

/**
 * Record a deduplicated critical operational alert durably (delivery_outbox,
 * channel 'log', status RECORDED). Telegram was cancelled 2026-12-15: alerts
 * are NOT sent externally. They surface via /health, STATUS, MCP read tools
 * (read_state/read_events) and the founder channel, Muse chat.
 * Error details are intentionally excluded to avoid leaking secrets.
 */
export async function recordCriticalOpsAlert(env, category, code, dependencies = {}) {
  const logger = dependencies.logger || console;
  const safeCategory = safeLabel(category, 'UNKNOWN');
  const safeCode = safeLabel(code, 'UNCLASSIFIED');
  if (!env?.DB) {
    logger.error('ATLAS_CRITICAL_ALERT_NOT_RECORDED', { reason: 'D1_NOT_CONFIGURED', category: safeCategory });
    return { sent: false, recorded: false, reason: 'D1_NOT_CONFIGURED' };
  }
  const now = (dependencies.now || Date.now)();
  const bucket = Math.floor(now / DEDUPE_WINDOW_MS);
  const dedupeKey = ALERT_PREFIX + safeCategory + '|' + safeCode + '|' + bucket;
  const text = [
    '🚨 ATLAS: تنبيه تشغيلي حرج',
    'المسار: ' + safeCategory,
    'الرمز: ' + safeCode,
    'يرجى مراجعة سجلات Cloudflare وATLAS.',
    'لم تُنفذ أي معاملة مالية بواسطة هذا التنبيه.',
  ].join('\n');
  try {
    const outbox = (dependencies.outboxFactory || createOutbox)(env.DB);
    const record = await outbox.recordOnly({ dedupeKey, orderId: dedupeKey, text });
    logger.warn('ATLAS_CRITICAL_ALERT_RECORDED', {
      category: safeCategory, code: safeCode, dedupe_key: dedupeKey,
      duplicate: record.duplicate === true,
    });
    return { sent: false, recorded: true, reason: 'RECORDED_LOG_ONLY', dedupe_key: dedupeKey, duplicate: record.duplicate === true };
  } catch (error) {
    logger.error('ATLAS_CRITICAL_ALERT_EXCEPTION', {
      category: safeCategory, code: safeCode,
      error_code: safeLabel(error?.code, 'RECORD_EXCEPTION'),
    });
    return { sent: false, recorded: false, reason: 'RECORD_EXCEPTION', dedupe_key: dedupeKey };
  }
}
