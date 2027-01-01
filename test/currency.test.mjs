import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateCurrencyInput,
  currencyConvert,
  truncateCurrencyResult,
} from '../src/verify/currency.js';

// --- Mock fetch helpers (no network) ---

function jsonResponse(data, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => data };
}

const ER_API_USD = {
  result: 'success',
  base_code: 'USD',
  rates: { USD: 1, EUR: 0.92, GBP: 0.79, SAR: 3.75, AED: 3.6725, JPY: 155.5, CNY: 7.24, CHF: 0.88, CAD: 1.36, AUD: 1.52, INR: 83.9 },
  time_last_update_utc: 'Fri, 02 Jan 2027 00:00:01 +0000',
  time_next_update_utc: 'Sat, 03 Jan 2027 00:00:01 +0000',
};

const FRANKFURTER_USD = {
  base: 'USD',
  date: '2027-01-02',
  rates: { EUR: 0.92, GBP: 0.79, JPY: 155.5, CHF: 0.88 },
};

// Records calls; handler(url) returns a response or throws.
function mockFetch(handler) {
  const calls = [];
  const fetchFn = async (url, options) => {
    calls.push({ url, options });
    return handler(url, options);
  };
  fetchFn.calls = calls;
  return fetchFn;
}

function convertInput(body) {
  const v = validateCurrencyInput(body);
  assert.equal(v.ok, true, v.error);
  return v.input;
}

// --- Validation ---

test('validation: normalizes codes and defaults amount to 1', () => {
  const v = validateCurrencyInput({ from: ' usd ', to: 'sar' });
  assert.deepEqual(v, {
    ok: true,
    input: { mode: 'convert', from: 'USD', to: 'SAR', amount: 1 },
  });
});

test('validation: rates mode normalizes and dedupes symbols', () => {
  const v = validateCurrencyInput({ base: 'eur', symbols: ['usd', 'SAR', 'usd'] });
  assert.deepEqual(v, {
    ok: true,
    input: { mode: 'rates', base: 'EUR', symbols: ['USD', 'SAR'] },
  });
});

test('validation errors: bad bodies and codes', () => {
  for (const body of [null, undefined, 'USD', [], {}, { from: 'USD' }, { to: 'SAR' }]) {
    assert.equal(validateCurrencyInput(body).ok, false, JSON.stringify(body));
  }
  // Unsupported / malformed codes.
  assert.equal(validateCurrencyInput({ from: 'XXX', to: 'SAR' }).ok, false);
  assert.equal(validateCurrencyInput({ from: 'US', to: 'SAR' }).ok, false);
  assert.equal(validateCurrencyInput({ from: 'USDD', to: 'SAR' }).ok, false);
  assert.equal(validateCurrencyInput({ from: 123, to: 'SAR' }).ok, false);
  assert.equal(validateCurrencyInput({ base: 'ZZZ' }).ok, false);
  assert.equal(validateCurrencyInput({ base: 'USD', symbols: ['EUR', 'NOPE'] }).ok, false);
  // Both modes at once.
  assert.equal(
    validateCurrencyInput({ from: 'USD', to: 'SAR', base: 'USD' }).ok,
    false,
  );
});

test('validation errors: amount bounds', () => {
  for (const amount of [0, -5, NaN, Infinity, -Infinity, 1e12 + 1, '100', null]) {
    assert.equal(
      validateCurrencyInput({ from: 'USD', to: 'SAR', amount }).ok,
      false,
      String(amount),
    );
  }
  assert.equal(validateCurrencyInput({ from: 'USD', to: 'SAR', amount: 1e12 }).ok, true);
  assert.equal(validateCurrencyInput({ from: 'USD', to: 'SAR', amount: 0.01 }).ok, true);
});

test('validation errors: symbols must be an array of at most 20', () => {
  assert.equal(validateCurrencyInput({ base: 'USD', symbols: 'EUR' }).ok, false);
  const tooMany = Array.from({ length: 21 }, () => 'EUR');
  assert.equal(validateCurrencyInput({ base: 'USD', symbols: tooMany }).ok, false);
  const exactlyMax = Array.from({ length: 20 }, () => 'EUR');
  assert.equal(validateCurrencyInput({ base: 'USD', symbols: exactlyMax }).ok, true);
});

// --- Convert mode ---

test('convert: math, fields and primary source via mocked er-api', async () => {
  const fetchFn = mockFetch((url) => {
    assert.equal(url, 'https://open.er-api.com/v6/latest/USD');
    return jsonResponse(ER_API_USD);
  });
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'SAR', amount: 100 }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'convert');
  assert.equal(result.from, 'USD');
  assert.equal(result.to, 'SAR');
  assert.equal(result.amount, 100);
  assert.equal(result.rate, 3.75);
  assert.equal(result.converted, 375);
  assert.ok(Math.abs(result.inverse_rate - 1 / 3.75) < 1e-9);
  assert.equal(result.as_of, 'Fri, 02 Jan 2027 00:00:01 +0000');
  assert.equal(result.source, 'open.er-api.com (daily reference rates)');
  assert.match(result.limits, /not live trading quotes/);
  // Request shape: JSON accept header + timeout signal when available.
  assert.equal(fetchFn.calls.length, 1);
  assert.equal(fetchFn.calls[0].options.headers.accept, 'application/json');
  if (typeof AbortSignal.timeout === 'function') {
    assert.ok(fetchFn.calls[0].options.signal instanceof AbortSignal);
  }
});

test('convert: converted is rounded to 6 decimals, trailing zeros trimmed', async () => {
  const fetchFn = mockFetch(() =>
    jsonResponse({ ...ER_API_USD, rates: { AED: 3.6725 } }),
  );
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'AED', amount: 33.333 }),
  );
  assert.equal(result.converted, Number((33.333 * 3.6725).toFixed(6)));
});

test('convert: falls back to frankfurter when er-api fails', async () => {
  const fetchFn = mockFetch((url) => {
    if (url.startsWith('https://open.er-api.com/')) throw new Error('network down');
    assert.equal(url, 'https://api.frankfurter.dev/v1/latest?base=USD');
    return jsonResponse(FRANKFURTER_USD);
  });
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'EUR', amount: 50 }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.rate, 0.92);
  assert.equal(result.converted, 46);
  assert.equal(result.as_of, '2027-01-02');
  assert.equal(result.source, 'frankfurter.dev / ECB reference rates');
  assert.equal(fetchFn.calls.length, 2);
});

test('convert: falls back when er-api returns HTTP error / bad payload', async () => {
  const fetchFn = mockFetch((url) =>
    url.startsWith('https://open.er-api.com/')
      ? jsonResponse({ result: 'error' }, { ok: false, status: 500 })
      : jsonResponse(FRANKFURTER_USD),
  );
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'GBP', amount: 10 }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.converted, 7.9);
  assert.equal(result.source, 'frankfurter.dev / ECB reference rates');
});

test('convert: missing code in both sources -> RATES_UNAVAILABLE, not charged', async () => {
  // SAR is absent from the ECB fallback; simulate it missing from primary too.
  const fetchFn = mockFetch((url) =>
    url.startsWith('https://open.er-api.com/')
      ? jsonResponse({ ...ER_API_USD, rates: { EUR: 0.92 } })
      : jsonResponse(FRANKFURTER_USD),
  );
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'SAR', amount: 100 }),
  );
  assert.equal(result.ok, false);
  assert.equal(result.charged, false);
  assert.equal(result.error, 'RATES_UNAVAILABLE');
  assert.match(result.message, /USD->SAR/);
  assert.equal(fetchFn.calls.length, 2);
});

test('convert: both sources down -> RATES_UNAVAILABLE, not charged', async () => {
  const fetchFn = mockFetch(() => {
    throw new Error('offline');
  });
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'EUR', amount: 1 }),
  );
  assert.deepEqual(
    { ok: result.ok, charged: result.charged, error: result.error },
    { ok: false, charged: false, error: 'RATES_UNAVAILABLE' },
  );
});

test('convert: same currency is rate 1 without any fetch', async () => {
  const fetchFn = mockFetch(() => {
    throw new Error('must not be called');
  });
  const result = await currencyConvert(
    fetchFn,
    convertInput({ from: 'SAR', to: 'sar', amount: 42.5 }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.rate, 1);
  assert.equal(result.converted, 42.5);
  assert.equal(result.inverse_rate, 1);
  assert.equal(fetchFn.calls.length, 0);
});

// --- Rates mode ---

test('rates: returns only requested symbols', async () => {
  const fetchFn = mockFetch(() => jsonResponse(ER_API_USD));
  const result = await currencyConvert(
    fetchFn,
    convertInput({ base: 'USD', symbols: ['SAR', 'EUR'] }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'rates');
  assert.equal(result.base, 'USD');
  assert.deepEqual(result.rates, { SAR: 3.75, EUR: 0.92 });
  assert.equal(result.as_of, ER_API_USD.time_last_update_utc);
  assert.equal(result.source, 'open.er-api.com (daily reference rates)');
  assert.match(result.limits, /spreads\/fees not included/);
});

test('rates: no symbols returns top majors (excluding base)', async () => {
  const fetchFn = mockFetch(() => jsonResponse(ER_API_USD));
  const result = await currencyConvert(fetchFn, convertInput({ base: 'USD' }));
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.rates), [
    'EUR', 'GBP', 'SAR', 'AED', 'JPY', 'CNY', 'CHF', 'CAD', 'AUD', 'INR',
  ]);
  assert.equal(result.rates.SAR, 3.75);
});

test('rates: base listed in symbols gets rate 1 even from fallback', async () => {
  const fetchFn = mockFetch((url) => {
    if (url.startsWith('https://open.er-api.com/')) throw new Error('down');
    return jsonResponse(FRANKFURTER_USD);
  });
  const result = await currencyConvert(
    fetchFn,
    convertInput({ base: 'USD', symbols: ['USD', 'EUR'] }),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.rates, { USD: 1, EUR: 0.92 });
});

test('rates: missing requested symbol -> RATES_UNAVAILABLE, not charged', async () => {
  const fetchFn = mockFetch((url) =>
    url.startsWith('https://open.er-api.com/')
      ? jsonResponse({ ...ER_API_USD, rates: { EUR: 0.92 } })
      : jsonResponse(FRANKFURTER_USD),
  );
  const result = await currencyConvert(
    fetchFn,
    convertInput({ base: 'USD', symbols: ['EUR', 'SAR'] }),
  );
  assert.equal(result.ok, false);
  assert.equal(result.charged, false);
  assert.equal(result.error, 'RATES_UNAVAILABLE');
});

// --- Truncate / preview ---

test('truncate: convert keeps headline fields, drops inverse_rate and limits', async () => {
  const fetchFn = mockFetch(() => jsonResponse(ER_API_USD));
  const full = await currencyConvert(
    fetchFn,
    convertInput({ from: 'USD', to: 'SAR', amount: 100 }),
  );
  const preview = truncateCurrencyResult(full);
  assert.deepEqual(preview, {
    ok: true,
    mode: 'convert',
    from: 'USD',
    to: 'SAR',
    amount: 100,
    rate: 3.75,
    converted: 375,
    as_of: ER_API_USD.time_last_update_utc,
    source: 'open.er-api.com (daily reference rates)',
    preview_note: 'Free preview: full result includes inverse rate / full rates table.',
  });
  assert.equal('inverse_rate' in preview, false);
});

test('truncate: rates keeps only first 5 rates', async () => {
  const fetchFn = mockFetch(() => jsonResponse(ER_API_USD));
  const full = await currencyConvert(fetchFn, convertInput({ base: 'USD' }));
  assert.equal(Object.keys(full.rates).length, 10);
  const preview = truncateCurrencyResult(full);
  assert.equal(preview.mode, 'rates');
  assert.equal(preview.base, 'USD');
  assert.deepEqual(Object.keys(preview.rates), ['EUR', 'GBP', 'SAR', 'AED', 'JPY']);
  assert.equal(
    preview.preview_note,
    'Free preview: full result includes inverse rate / full rates table.',
  );
});

test('truncate: error results pass through unchanged', () => {
  const err = { ok: false, charged: false, error: 'RATES_UNAVAILABLE', message: 'x' };
  assert.equal(truncateCurrencyResult(err), err);
});
