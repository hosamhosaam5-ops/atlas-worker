import { createOutbox } from '../core/outbox.js';

// x402 settlement-review alert: durable log record only. Telegram was
// cancelled 2026-12-15, so nothing is sent externally and there is no
// provider retry sweep; the record surfaces via MCP read tools / Muse chat.
// The minute-bucket dedupe key makes overlapping Cron invocations idempotent.
const ALERT_PREFIX = 'x402-settlement-review|';

export async function recordX402SettlementReviewAlert(paymentRecovery, env, dependencies = {}) {
  const reservations = Number(paymentRecovery?.reservations_flagged || 0);
  const missingOrders = Number(paymentRecovery?.settled_without_order_flagged || 0);
  const total = reservations + missingOrders;
  const logger = dependencies.logger || console;
  if (total <= 0) return { sent: false, recorded: false, reason: 'NO_NEW_REVIEW_ROWS' };
  logger.warn('X402_PAYMENT_RECOVERY_REVIEW_REQUIRED', {
    reservations_flagged: reservations,
    settled_without_order_flagged: missingOrders,
  });
  if (!env?.DB) {
    logger.error('X402_PAYMENT_RECOVERY_ALERT_NOT_RECORDED', 'D1_NOT_CONFIGURED');
    return { sent: false, recorded: false, reason: 'D1_NOT_CONFIGURED' };
  }
  const text = [
    '⚠️ ATLAS: مراجعة تسوية دفع مطلوبة',
    'تم وضع حالات دفع جديدة في SETTLEMENT_REVIEW.',
    'حجوزات قديمة: ' + reservations,
    'تسويات مؤكدة بلا سجل طلب: ' + missingOrders,
    'لم تُفك حجوزات nonce ولم تُعَد أي تسوية تلقائيًا.',
    'يرجى إجراء المطابقة يدويًا قبل أي إجراء مالي.',
  ].join('\n');
  try {
    const now = (dependencies.now || Date.now)();
    const dedupeKey = ALERT_PREFIX + Math.floor(now / 60_000) + '|' + reservations + '|' + missingOrders;
    const outbox = (dependencies.outboxFactory || createOutbox)(env.DB);
    const record = await outbox.recordOnly({ dedupeKey, orderId: dedupeKey, text });
    logger.log('X402_PAYMENT_RECOVERY_ALERT_RECORDED', {
      dedupe_key: dedupeKey, duplicate: record.duplicate === true,
      reservations_flagged: reservations, settled_without_order_flagged: missingOrders,
    });
    return { sent: false, recorded: true, reason: 'RECORDED_LOG_ONLY', dedupe_key: dedupeKey, duplicate: record.duplicate === true, reservations_flagged: reservations, settled_without_order_flagged: missingOrders };
  } catch (error) {
    logger.error('X402_PAYMENT_RECOVERY_ALERT_FAILED', String(error?.message || error));
    return { sent: false, recorded: false, reason: 'RECORD_EXCEPTION' };
  }
}
