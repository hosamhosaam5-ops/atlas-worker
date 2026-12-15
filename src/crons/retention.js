// Retention cron (Wave 2) — enforces the founder policy from STATUS.md:
//   * Customer files are deleted 7 days after delivery.
//   * Order/payment metadata is kept 12 months, then purged.
//   * Refund review (72h/7d) is a founder process; this cron never touches
//     non-terminal orders, so an order under review keeps its files.
//
// "Terminal" = DELIVERED, DELIVERY_FAILED, QA_FAILED, PAYMENT_FAILED,
// REJECTED, NO_QUOTE, MULTIPLE_QUOTES, DUPLICATE_TX. PENDING and
// REVIEW_REQUIRED are never purged. The 7-day clock runs from the ledger
// row's last update (finalizeLedger stamps updated_at at the terminal
// transition). File bodies (order_files.content_base64) are deleted;
// email-bearing payloads (delivery_outbox recipient/body, event_log order
// payloads, customer_events payloads, agent_tasks input/output) are scrubbed
// for the same orders. After 12 months the metadata rows themselves go.
//
// Every step is best-effort per table: a missing table (fresh DB) is counted
// as skipped, never fatal to the daily cron.

export const TERMINAL_ORDER_STATUSES = [
  'DELIVERED', 'DELIVERY_FAILED', 'QA_FAILED', 'PAYMENT_FAILED',
  'REJECTED', 'NO_QUOTE', 'MULTIPLE_QUOTES', 'DUPLICATE_TX',
];

const TERMINAL_SQL = TERMINAL_ORDER_STATUSES.map(s => `'${s}'`).join(',');

async function run(db, sql, binds = []) {
  const res = await db.prepare(sql).bind(...binds).run();
  return Number(res?.meta?.changes || 0);
}

export async function runRetention(db, { now = null, env = {} } = {}) {
  const summary = {
    files_deleted: 0,
    r2_objects_deleted: 0,
    outbox_scrubbed: 0,
    event_payloads_scrubbed: 0,
    customer_events_scrubbed: 0,
    agent_tasks_scrubbed: 0,
    metadata_purged: {},
    skipped: [],
  };
  const step = async (name, fn) => {
    try { return await fn(); } catch (e) {
      summary.skipped.push(name + ':' + String(e?.message || e).slice(0, 120));
      return 0;
    }
  };

  // Orders whose files are due for deletion: terminal and untouched for >7d.
  // updated_at is stamped by finalizeLedger; fall back to created_at.
  const dueOrdersSql = `SELECT order_id FROM order_ledger
    WHERE status IN (${TERMINAL_SQL})
      AND COALESCE(updated_at, created_at) < datetime('now', '-7 days')`;

  // Wave 3: when files live in R2, the objects must be deleted too — a D1
  // metadata delete alone would leave customer bytes in the bucket. If R2
  // rows exist but the binding is missing, this step fails loudly (counted
  // in skipped) instead of reporting a deletion that did not happen.
  summary.r2_objects_deleted = await step('order_files_r2', async () => {
    let rows;
    try {
      const q = await db.prepare(
        `SELECT r2_key, order_id, file_kind FROM order_files
         WHERE storage_backend = 'R2' AND order_id IN (${dueOrdersSql})`).bind().all();
      rows = q?.results || [];
    } catch (e) {
      if (/no such column|has no column named/i.test(String(e?.message || e))) return 0; // pre-0010: D1-only
      throw e;
    }
    if (!rows.length) return 0;
    if (!env?.FILES_R2) throw new Error('STORAGE_R2_BINDING_MISSING');
    let deleted = 0;
    for (const row of rows) {
      await env.FILES_R2.delete(row.r2_key || ('orders/' + row.order_id + '/' + row.file_kind));
      deleted++;
    }
    return deleted;
  });

  summary.files_deleted = await step('order_files', () =>
    run(db, `DELETE FROM order_files WHERE order_id IN (${dueOrdersSql})`));

  // Mark the ledger so the purge is auditable (column added by migration
  // 0009 / runtime DDL; skipped gracefully on older schemas).
  await step('files_purged_at', () =>
    run(db, `UPDATE order_ledger SET files_purged_at = datetime('now')
      WHERE files_purged_at IS NULL AND order_id IN (${dueOrdersSql})`));

  // Email-bearing delivery payloads for the same orders. Recipient/body are
  // scrubbed, the dedupe row stays so a late retry can never re-send.
  summary.outbox_scrubbed = await step('delivery_outbox', () =>
    run(db, `UPDATE delivery_outbox SET recipient = '', body = NULL, subject = NULL
      WHERE order_id IN (${dueOrdersSql}) AND (recipient != '' OR body IS NOT NULL)`));

  // Order audit payloads embed client_email (see intake audit()).
  summary.event_payloads_scrubbed = await step('event_log', () =>
    run(db, `UPDATE event_log SET payload_json = '{}'
      WHERE source = 'order' AND external_id IN (${dueOrdersSql}) AND payload_json != '{}'`));

  summary.customer_events_scrubbed = await step('customer_events', () =>
    run(db, `UPDATE customer_events SET payload_json = '{}'
      WHERE entity_id IN (${dueOrdersSql}) AND payload_json != '{}'`));

  // A2A task rows: terminal tasks older than 7d lose input/output payloads
  // (output can embed QA results; input holds the result-access hash, which
  // must die with the files it protects).
  summary.agent_tasks_scrubbed = await step('agent_tasks', () =>
    run(db, `UPDATE agent_tasks SET input_json = '{}', output_json = '{}'
      WHERE status IN ('COMPLETED', 'FAILED')
        AND COALESCE(updated_at, created_at) < datetime('now', '-7 days')
        AND (input_json != '{}' OR output_json != '{}')`));

  // 12-month metadata purge. Ledger first (files/outbox keyed by order_id
  // are already scrubbed/deleted by the 7-day step long before this).
  const purge = async (table, sql) => {
    summary.metadata_purged[table] = await step('purge_' + table, () => run(db, sql));
  };
  await purge('order_files', `DELETE FROM order_files WHERE created_at < datetime('now', '-12 months')`);
  await purge('delivery_outbox', `DELETE FROM delivery_outbox WHERE COALESCE(updated_at, created_at) < datetime('now', '-12 months') AND status IN ('SENT', 'FAILED', 'REVIEW_REQUIRED')`);
  await purge('event_log', `DELETE FROM event_log WHERE created_at < datetime('now', '-12 months') AND status NOT IN ('PENDING', 'PROCESSING')`);
  await purge('customer_events', `DELETE FROM customer_events WHERE created_at < datetime('now', '-12 months')`);
  await purge('agent_tasks', `DELETE FROM agent_tasks WHERE COALESCE(updated_at, created_at) < datetime('now', '-12 months') AND status IN ('COMPLETED', 'FAILED')`);
  await purge('order_quotes', `DELETE FROM order_quotes WHERE created_at < datetime('now', '-12 months') AND status != 'ACTIVE'`);
  await purge('order_ledger', `DELETE FROM order_ledger WHERE COALESCE(updated_at, created_at) < datetime('now', '-12 months') AND status IN (${TERMINAL_SQL})`);

  return summary;
}
