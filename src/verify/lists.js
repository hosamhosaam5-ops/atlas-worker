// Bundled classification lists for ATLAS Verify (CEO decision 2026-12-16).
//
// These are deliberately SMALL, hand-curated, $0 lists — not a licensed
// disposable-domain database. Absence from DISPOSABLE_DOMAINS therefore
// never proves a domain is legitimate; the engine reports the check as
// "not in bundled list" and the verdict rests on syntax + live DNS
// evidence. Growing these lists is safe; shrinking them changes verdicts
// customers may rely on, so treat removals as a product decision.

export const FREE_PROVIDER_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'yahoo.ca',
  'yahoo.com.au', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'live.com',
  'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me',
  'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'gmx.net', 'mail.com',
  'yandex.com', 'yandex.ru', 'qq.com', '163.com', '126.com', 'naver.com',
  'daum.net', 'zoho.com', 'fastmail.com', 'tutanota.com', 'tuta.io',
  'hey.com', 'inbox.com', 'rediffmail.com', 'seznam.cz', 'wp.pl', 'o2.pl',
  'libero.it', 'orange.fr', 'free.fr', 'web.de', 't-online.de', 'bol.com.br',
  'uol.com.br', 'terra.com.br', 'sina.com', 'sohu.com', 'foxmail.com',
]);

export const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.info',
  'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.biz',
  'guerrillamail.de', 'guerrillamailblock.com', 'sharklasers.com', 'grr.la',
  '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org',
  'temp-mail.io', 'throwawaymail.com', 'yopmail.com', 'yopmail.fr',
  'getnada.com', 'nada.email', 'maildrop.cc', 'dispostable.com',
  'fakeinbox.com', 'trashmail.com', 'trashmail.net', 'mintemail.com',
  'mytemp.email', 'tempinbox.com', 'emailondeck.com', 'mohmal.com',
  'mailnesia.com', 'spamgourmet.com', 'jetable.org', 'discard.email',
  'tmpmail.org', 'tmpeml.com', 'pokemail.net', 'spam4.me', 'binkmail.com',
  'bobmail.info', 'chogmail.com', 'devnullmail.com', 'mailcatch.com',
  'mailexpire.com', 'mailforspam.com', 'mailmoat.com', 'mailshell.com',
  'mailsiphon.com', 'mailtemp.info', 'mailzilla.com', 'meltmail.com',
  'oneoffmail.com', 'onewaymail.com', 'pookmail.com', 'proxymail.eu',
  'safetymail.info', 'sendspamhere.com', 'spambox.us', 'spamfree24.org',
  'tempemail.co', 'tempemail.net', 'tempmailaddress.com', 'throwaway.email',
  'tmail.ws', 'vomoto.com', 'wegwerfmail.de', 'wegwerfmail.net',
  'yopmail.net', 'zetmail.com', 'mailnator.com', 'inboxbear.com',
  'luxusmail.org', 'mailboxy.fun', 'moakt.com', 'mohmal.in', 'tempr.email',
]);

// Role / functional mailboxes: deliverable, but not a person. Verdict is
// review (not reject) — a support@ inbox is real, it just is not a lead.
export const ROLE_LOCALPARTS = new Set([
  'admin', 'administrator', 'info', 'support', 'sales', 'contact', 'hello',
  'team', 'office', 'mail', 'webmaster', 'postmaster', 'abuse', 'noreply',
  'no-reply', 'donotreply', 'do-not-reply', 'billing', 'accounts', 'hr',
  'jobs', 'careers', 'marketing', 'press', 'legal', 'privacy', 'security',
  'help', 'service', 'customerservice', 'customer.service', 'enquiries',
  'inquiries', 'orders', 'booking', 'bookings', 'reservations',
  'newsletter', 'notifications', 'alerts', 'system', 'root', 'hostmaster',
  'usenet', 'news', 'uucp', 'ftp', 'daemon', 'web', 'enquiry', 'inquiry',
  'feedback', 'general', 'reception', 'secretary', 'finance', 'invoices',
  'payments', 'compliance', 'dpo', 'gdpr', 'unsubscribe', 'subscribe',
  'list', 'everyone', 'all', 'staff', 'members', 'users', 'guest', 'test',
  'demo', 'example', 'sample', 'user', 'username', 'name', 'email',
]);

// Well-known mailbox domains used ONLY as typo-suggestion targets.
export const TYPO_TARGET_DOMAINS = [
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com',
  'aol.com', 'protonmail.com', 'proton.me', 'gmx.com', 'live.com',
  'msn.com', 'mail.com', 'yandex.com', 'qq.com', '163.com', 'zoho.com',
  'fastmail.com', 'yahoo.co.uk', 'hotmail.co.uk', 'googlemail.com',
];

// Reserved / special-use names (RFC 2606 / 6761 + private suffixes).
// Mail to these is never deliverable on the public internet.
export const RESERVED_DOMAINS = new Set([
  'example.com', 'example.net', 'example.org', 'example.edu',
]);
export const RESERVED_SUFFIXES = [
  '.example', '.test', '.invalid', '.localhost', '.local', '.internal',
  '.home', '.corp', '.lan', '.intranet', '.private',
];
