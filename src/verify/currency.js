// Atlas currency conversion / rates tool.
// Cloudflare Worker compatible ESM, no dependencies. Node 22+ compatible.
//
// Data sources (free, no API key):
//   Primary:  https://open.er-api.com/v6/latest/<BASE>
//   Fallback: https://api.frankfurter.dev/v1/latest?base=<BASE>  (ECB currencies only)

const SUPPORTED_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'SAR', 'AED', 'KWD', 'QAR', 'BHD', 'OMR', 'EGP',
  'JOD', 'TRY', 'INR', 'PKR', 'PHP', 'IDR', 'CNY', 'JPY', 'KRW', 'CHF',
  'CAD', 'AUD', 'NZD', 'ZAR', 'BRL', 'MXN', 'SEK', 'NOK', 'DKK', 'PLN',
  'THB', 'MYR', 'SGD', 'HKD', 'ILS', 'HUF', 'CZK', 'VND', 'NGN', 'ARS',
]);

const TOP_MAJORS = ['EUR', 'GBP', 'SAR', 'AED', 'JPY', 'CNY', 'CHF', 'CAD', 'AUD', 'INR'];

const LIMITS =
  'Daily reference rates, not live trading quotes; spreads/fees not included.';
const PREVIEW_NOTE =
  'Free preview: full result includes inverse rate / full rates table.';
const PRIMARY_SOURCE = 'open.er-api.com (daily reference rates)';
const FALLBACK_SOURCE = 'frankfurter.dev / ECB reference rates';

const MAX_AMOUNT = 1e12;
const MAX_SYMBOLS = 20;

function normalizeCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  if (!SUPPORTED_CURRENCIES.has(code)) return null;
  return code;
}

function codeError(field, value) {
  return `${field} must be a supported 3-letter ISO currency code (got ${JSON.stringify(value ?? null)})`;
}

/**
 * Validate a request body.
 * Convert mode: { from: 'USD', to: 'SAR', amount?: 100 }
 * Rates mode:   { base: 'USD', symbols?: ['EUR', 'SAR'] }
 * @returns {{ok:true, input:object} | {ok:false, error:string}}
 */
export function validateCurrencyInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'body must be an object' };
  }

  const hasConvert = body.from !== undefined || body.to !== undefined;
  const hasRates = body.base !== undefined || body.symbols !== undefined;

  if (hasConvert && hasRates) {
    return {
      ok: false,
      error: 'provide either {from,to,amount} or {base,symbols}, not both',
    };
  }
  if (!hasConvert && !hasRates) {
    return {
      ok: false,
      error: 'provide either {from,to,amount} or {base,symbols}',
    };
  }

  if (hasConvert) {
    const from = normalizeCode(body.from);
    if (!from) return { ok: false, error: codeError('from', body.from) };
    const to = normalizeCode(body.to);
    if (!to) return { ok: false, error: codeError('to', body.to) };

    const amount = body.amount === undefined ? 1 : body.amount;
    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > MAX_AMOUNT
    ) {
      return {
        ok: false,
        error: `amount must be a finite number > 0 and <= ${MAX_AMOUNT}`,
      };
    }
    return { ok: true, input: { mode: 'convert', from, to, amount } };
  }

  // Rates mode.
  const base = normalizeCode(body.base);
  if (!base) return { ok: false, error: codeError('base', body.base) };

  let symbols = [];
  if (body.symbols !== undefined) {
    if (!Array.isArray(body.symbols)) {
      return { ok: false, error: 'symbols must be an array of currency codes' };
    }
    if (body.symbols.length > MAX_SYMBOLS) {
      return { ok: false, error: `symbols must contain at most ${MAX_SYMBOLS} codes` };
    }
    const seen = new Set();
    for (const raw of body.symbols) {
      const code = normalizeCode(raw);
      if (!code) return { ok: false, error: codeError('symbols[]', raw) };
      if (!seen.has(code)) {
        seen.add(code);
        symbols.push(code);
      }
    }
  }
  return { ok: true, input: { mode: 'rates', base, symbols } };
}

// Round to 6 decimal places (trimming trailing zeros via Number()), but keep
// 6 significant figures for very small values that would round to 0.
function roundConverted(value) {
  if (!Number.isFinite(value)) return value;
  if (value !== 0 && Math.abs(value) < 1e-6) {
    return Number(value.toPrecision(6));
  }
  return Number(value.toFixed(6));
}

function roundRate(value) {
  if (!Number.isFinite(value)) return value;
  return Number(value.toPrecision(10));
}

function unavailable(message) {
  return { ok: false, charged: false, error: 'RATES_UNAVAILABLE', message };
}

async function fetchJson(fetchFn, url) {
  const options = { headers: { accept: 'application/json' } };
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      options.signal = AbortSignal.timeout(8000);
    }
  } catch {
    // Timeout signal is best-effort only.
  }
  const res = await fetchFn(url, options);
  if (!res || res.ok === false) {
    throw new Error(`HTTP ${res?.status ?? 'error'} from ${url}`);
  }
  if (typeof res.json !== 'function') {
    throw new Error(`No JSON body from ${url}`);
  }
  return res.json();
}

function validRates(rates) {
  return rates && typeof rates === 'object' && !Array.isArray(rates);
}

function rateFor(rates, base, code) {
  if (code === base) return 1;
  const rate = rates[code];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null;
}

/**
 * Fetch rates for `base`, trying the primary source then the fallback.
 * `needed` lists codes that must be present (empty = any rates will do).
 * Returns { rates, as_of, source } or null if neither source can satisfy it.
 */
async function fetchRates(fetchFn, base, needed) {
  const attempts = [
    {
      url: `https://open.er-api.com/v6/latest/${base}`,
      source: PRIMARY_SOURCE,
      parse(data) {
        if (!data || data.result !== 'success' || !validRates(data.rates)) return null;
        return { rates: data.rates, as_of: data.time_last_update_utc ?? null };
      },
    },
    {
      url: `https://api.frankfurter.dev/v1/latest?base=${base}`,
      source: FALLBACK_SOURCE,
      parse(data) {
        if (!data || !validRates(data.rates)) return null;
        return { rates: data.rates, as_of: data.date ?? null };
      },
    },
  ];

  for (const attempt of attempts) {
    try {
      const data = await fetchJson(fetchFn, attempt.url);
      const parsed = attempt.parse(data);
      if (!parsed) continue;
      // If a needed code is missing here, the other source might have it.
      if (needed.some((code) => rateFor(parsed.rates, base, code) === null)) continue;
      return { ...parsed, source: attempt.source };
    } catch {
      // Fall through to the next source.
    }
  }
  return null;
}

/**
 * Run a validated input (from validateCurrencyInput). A raw body is also
 * accepted and validated here for convenience.
 */
export async function currencyConvert(fetchFn, input) {
  let normalized = input;
  if (!input || (input.mode !== 'convert' && input.mode !== 'rates')) {
    const validated = validateCurrencyInput(input);
    if (!validated.ok) {
      return { ok: false, charged: false, error: 'INVALID_INPUT', message: validated.error };
    }
    normalized = validated.input;
  }

  if (normalized.mode === 'convert') {
    const { from, to, amount } = normalized;

    if (from === to) {
      return {
        ok: true,
        mode: 'convert',
        from,
        to,
        amount,
        rate: 1,
        converted: roundConverted(amount),
        inverse_rate: 1,
        as_of: new Date().toISOString(),
        source: 'same currency (no conversion needed)',
        limits: LIMITS,
      };
    }

    if (typeof fetchFn !== 'function') {
      return unavailable('No fetch function available to retrieve exchange rates.');
    }
    const fetched = await fetchRates(fetchFn, from, [to]);
    if (!fetched) {
      return unavailable(
        `Exchange rate ${from}->${to} is unavailable from both rate sources right now.`,
      );
    }
    const rate = rateFor(fetched.rates, from, to);
    return {
      ok: true,
      mode: 'convert',
      from,
      to,
      amount,
      rate,
      converted: roundConverted(amount * rate),
      inverse_rate: roundRate(1 / rate),
      as_of: fetched.as_of,
      source: fetched.source,
      limits: LIMITS,
    };
  }

  // Rates mode.
  const { base } = normalized;
  const requested = Array.isArray(normalized.symbols) ? normalized.symbols : [];
  const wanted = requested.length > 0 ? requested : TOP_MAJORS.filter((c) => c !== base);

  if (typeof fetchFn !== 'function') {
    return unavailable('No fetch function available to retrieve exchange rates.');
  }
  // Explicitly requested symbols must all be present; the default top-majors
  // list is best-effort (e.g. the ECB fallback has no SAR/AED).
  const fetched = await fetchRates(fetchFn, base, requested.length > 0 ? wanted : []);
  if (!fetched) {
    return unavailable(
      `Exchange rates for base ${base} are unavailable from both rate sources right now.`,
    );
  }
  const rates = {};
  for (const code of wanted) {
    const rate = rateFor(fetched.rates, base, code);
    if (rate !== null) rates[code] = rate;
  }
  if (Object.keys(rates).length === 0) {
    return unavailable(
      `Exchange rates for base ${base} are unavailable from both rate sources right now.`,
    );
  }
  return {
    ok: true,
    mode: 'rates',
    base,
    as_of: fetched.as_of,
    source: fetched.source,
    rates,
    limits: LIMITS,
  };
}

/** Smaller free-preview version of a successful result. */
export function truncateCurrencyResult(result) {
  if (!result || result.ok !== true) return result;

  if (result.mode === 'rates') {
    const rates = {};
    for (const [code, rate] of Object.entries(result.rates ?? {}).slice(0, 5)) {
      rates[code] = rate;
    }
    return {
      ok: true,
      mode: 'rates',
      base: result.base,
      as_of: result.as_of,
      source: result.source,
      rates,
      preview_note: PREVIEW_NOTE,
    };
  }

  return {
    ok: true,
    mode: 'convert',
    from: result.from,
    to: result.to,
    amount: result.amount,
    rate: result.rate,
    converted: result.converted,
    as_of: result.as_of,
    source: result.source,
    preview_note: PREVIEW_NOTE,
  };
}
