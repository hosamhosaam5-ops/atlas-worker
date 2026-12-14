// Founder-only gate for the Telegram CEO bot (founder decision 2026-12-14:
// the bot is founder-only, never a customer channel).
//
// Reuses the same server-side founder identity already used for financial
// approvals and critical alerts: env.FOUNDER_CHAT_ID. In a private Telegram
// chat the chat id equals the sender's user id, so both must match exactly.
// Fail closed: if FOUNDER_CHAT_ID is not configured, nobody is processed —
// the same pattern as TELEGRAM_WEBHOOK_SECRET and critical alerts. The
// founder is never locked out by this gate as long as FOUNDER_CHAT_ID stays
// configured (it is declared in wrangler.toml [vars]).
export function telegramFounderGate(env, update) {
  const founderChatId = String(env?.FOUNDER_CHAT_ID || '').trim();
  if (!founderChatId) return { allowed: false, reason: 'FOUNDER_CHAT_ID_NOT_CONFIGURED' };
  const msg = update?.message || update?.edited_message || {};
  const senderId = String(msg.from?.id ?? '');
  const chatId = String(msg.chat?.id ?? '');
  if (senderId !== founderChatId || chatId !== founderChatId) {
    return { allowed: false, reason: 'NON_FOUNDER_SENDER' };
  }
  return { allowed: true, reason: 'FOUNDER' };
}
