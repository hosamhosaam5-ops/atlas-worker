// ATLAS packaged lead qualification (founder decision 2026-12-28):
// the ready-made human outcome sold alongside the per-call tools.
// One call takes a lead list and returns the finished result a human
// or agent actually wants: every lead verified, deduplicated,
// segmented (ready / review / suppress), enriched with the public
// company profile for its domain, and rendered as a ready-to-import
// CSV. Built only from the existing verify + enrichment engines —
// same honesty contract: no SMTP probe, catch-all unknown, accept =
// low observed risk (not guaranteed delivery), enrichment fields are
// public-source with provenance or honest nulls, Wikidata unverified.
// Inputs are never stored; only settlement counts reach the ledger.

import { verifyEmailsBatch, enrichCompany, parseEmail, VERIFY_LIMITS } from './engine.js';
import { FREE_PROVIDER_DOMAINS, DISPOSABLE_DOMAINS } from './lists.js';

export const LEADS_LIMITS = Object.freeze({
  max_leads: 100,
  preview_max_leads: 10,
  // Enrichment does a homepage + RDAP + DNS pass per unique company
  // domain; cap it inside the Workers subrequest budget and say so in
  // the result instead of silently skipping (same pattern as the
  // batch unique-domain resolution cap).
  max_enriched_domains: 20,
  max_name_length: 200,
});

// Structural validation BEFORE settlement: malformed shapes are never
// charged. Individual invalid emails inside the list are verdicts
// (that is the product), exactly like the batch endpoint.
export function validateLeadsInput(body, { preview = false } = {}) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  if (!Array.isArray(body.leads)) {
    return fail('LEADS_ARRAY_REQUIRED', {
      message: 'Send {"leads":[{"email":"jane@acme.com","name":"Jane","company_name":"Acme"}, ...]}. Only email is required per lead.',
    });
  }
  const max = preview ? LEADS_LIMITS.preview_max_leads : LEADS_LIMITS.max_leads;
  if (body.leads.length === 0) return fail('LEADS_EMPTY');
  if (body.leads.length > max) {
    return fail('LEADS_TOO_MANY', { max_leads: max, received: body.leads.length });
  }
  const leads = [];
  for (const raw of body.leads) {
    // A bare email string is accepted as shorthand for {email}.
    const lead = typeof raw === 'string' ? { email: raw } : raw;
    if (!lead || typeof lead !== 'object' || Array.isArray(lead)) return fail('LEAD_MUST_BE_OBJECT');
    if (typeof lead.email !== 'string' || !lead.email.trim()
      || lead.email.length > VERIFY_LIMITS.max_email_length) {
      return fail('LEAD_EMAIL_REQUIRED', { max_email_length: VERIFY_LIMITS.max_email_length });
    }
    const clean = { email: lead.email.trim(), name: null, company_name: null };
    for (const key of ['name', 'company_name']) {
      if (lead[key] === undefined || lead[key] === null) continue;
      if (typeof lead[key] !== 'string' || lead[key].trim().length > LEADS_LIMITS.max_name_length) {
        return fail('LEAD_FIELD_INVALID', {
          field: key, max_length: LEADS_LIMITS.max_name_length,
          message: 'Not charged: ' + key + ', when sent, must be a string of at most '
            + LEADS_LIMITS.max_name_length + ' characters.',
        });
      }
      clean[key] = lead[key].trim() || null;
    }
    leads.push(clean);
  }
  return { ok: true, input: { leads } };
}

function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  // Spreadsheet formula-injection guard for customer-supplied text.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

// enrich=false is the free preview: verdict/segment/score only, no
// company profile, no CSV (the finished file is the paid outcome).
export async function qualifyLeads(fetchFn, leads, { enrich = true } = {}) {
  const { results, summary } = await verifyEmailsBatch(fetchFn, leads.map((l) => l.email));

  // Company enrichment per unique enrichable domain (first company_name
  // seen for that domain feeds the Wikidata exact-label lookup).
  const domainCompanyName = new Map();
  for (const lead of leads) {
    const parsed = parseEmail(lead.email);
    if (!parsed.ok || !parsed.domain) continue;
    if (FREE_PROVIDER_DOMAINS.has(parsed.domain) || DISPOSABLE_DOMAINS.has(parsed.domain)) continue;
    if (!domainCompanyName.has(parsed.domain)) domainCompanyName.set(parsed.domain, lead.company_name);
    else if (!domainCompanyName.get(parsed.domain) && lead.company_name) {
      domainCompanyName.set(parsed.domain, lead.company_name);
    }
  }
  const enrichable = [...domainCompanyName.keys()];
  const toEnrich = enrich ? enrichable.slice(0, LEADS_LIMITS.max_enriched_domains) : [];
  const profiles = new Map();
  await mapLimit(toEnrich, 4, async (domain) => {
    try {
      profiles.set(domain, await enrichCompany(fetchFn, domain, {
        companyName: domainCompanyName.get(domain),
      }));
    } catch {
      profiles.set(domain, null); // upstream failure => honest null, paid call still delivers
    }
  });

  const seenEmails = new Set();
  const rows = leads.map((lead, i) => {
    const r = results[i];
    const duplicate = seenEmails.has(r.email);
    seenEmails.add(r.email);
    const segment = duplicate || r.verdict === 'reject' ? 'suppress'
      : r.verdict === 'accept' ? 'ready' : 'review';
    const profile = r.domain ? profiles.get(r.domain) : undefined;
    const company = profile ? {
      name: profile.company.name,
      description: profile.company.description,
      website: profile.company.website,
      socials: profile.company.socials,
      contact_emails: profile.company.contact_emails,
      phone_numbers: profile.company.phone_numbers,
      domain_age_days: profile.company.domain_age_days,
      mail_readiness: profile.mail_readiness,
      wikidata: profile.wikidata,
    } : null;
    return {
      email: r.email,
      name: lead.name,
      company_name: lead.company_name,
      domain: r.domain,
      verdict: r.verdict,
      score: r.score,
      segment,
      duplicate,
      reasons: duplicate ? ['duplicate_in_list', ...r.reasons] : r.reasons,
      role_account: r.checks.role_account,
      free_provider: r.checks.free_provider,
      typo_suggestion: r.checks.typo_suggestion,
      ...(enrich ? { company } : {}),
    };
  });

  const counts = { total: rows.length, ready: 0, review: 0, suppress: 0, duplicates: 0 };
  for (const row of rows) {
    counts[row.segment] += 1;
    if (row.duplicate) counts.duplicates += 1;
  }

  const out = {
    outcome: 'qualified_lead_list',
    summary: {
      ...counts,
      accept: summary.accept, verdict_review: summary.review, reject: summary.reject,
      unique_domains: summary.unique_domains,
      domains_enriched: toEnrich.length,
      domains_over_enrichment_cap: enrich
        ? Math.max(0, enrichable.length - toEnrich.length) : enrichable.length,
    },
    segments: {
      ready: 'Low observed risk: import and send first. Not a delivery guarantee (no SMTP probe, catch-all unknown).',
      review: 'Ambiguous or risky evidence (role account, typo, missing DNS evidence): a human decides before sending.',
      suppress: 'Do not send: invalid/reserved/disposable/no-mail-route evidence, or a duplicate inside the list.',
    },
    leads: rows,
    stored_inputs: false,
  };
  if (enrich) {
    const header = ['email', 'name', 'company_name', 'domain', 'segment', 'score',
      'verdict', 'duplicate', 'company_name_public', 'company_website', 'domain_age_days', 'reasons'];
    out.csv = [header.join(',')].concat(rows.map((row) => [
      row.email, row.name, row.company_name, row.domain, row.segment, row.score,
      row.verdict, row.duplicate, row.company?.name?.value ?? null,
      row.company?.website?.value ?? null, row.company?.domain_age_days?.value ?? null,
      row.reasons.join(';'),
    ].map(csvCell).join(','))).join('\n') + '\n';
    out.csv_note = 'Ready-to-import qualified list. company_name_public/company_website/domain_age_days come from public sources (homepage/RDAP) or are empty — never guessed. Full per-field provenance is in leads[].company.';
  }
  return out;
}
