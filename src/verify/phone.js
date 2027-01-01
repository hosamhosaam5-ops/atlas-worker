// Atlas phone validation — format / numbering-plan validation only.
//
// No personal data, no owner lookup, no HLR / reachability check.
// Carrier, where returned, is the original well-known public prefix
// allocation only and does not reflect number porting. Where the
// allocation is not well known, carrier is null — never guessed.
//
// Pure logic, no dependencies, ESM. The fetchFn parameter of
// phoneValidate is accepted (and ignored) to match the Atlas tool
// signature used by network-backed tools.

const LIMITS =
  'Format/numbering-plan validation only. No live HLR/reachability check, ' +
  'no owner identity, carrier is original prefix allocation and does not ' +
  'reflect number porting.';

const CARRIER_CONFIDENCE = 'prefix allocation, porting not reflected';
const MAX_BATCH = 20;
const MAX_PHONE_CHARS = 64;

// ---------------------------------------------------------------------------
// Numbering-plan data.
//
// lengths:     possible national significant number (NSN) lengths
// trunk:       national trunk prefix ('' where none / kept in the NSN)
// mobile / fixed / tollFree / voip / unknown:
//              prefix patterns matched against the NSN
// typeLengths: optional per-line-type NSN lengths, where a prefix is only
//              valid at a specific length (e.g. AE mobile 9, fixed 8)
// groups:      display grouping of the NSN for formatted output
// carriers:    [prefix, name] pairs, ONLY for well-known public allocations
// ---------------------------------------------------------------------------

const COUNTRIES = {
  SA: {
    name: 'Saudi Arabia', cc: '966', lengths: [9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^5/], fixed: [/^1[123467]/], tollFree: [/^800/],
    // 051 / 052 / 057 allocations are MVNO / less certain: carrier null.
    carriers: [
      ['50', 'STC'], ['53', 'STC'], ['55', 'STC'],
      ['54', 'Mobily'], ['56', 'Mobily'],
      ['58', 'Zain'], ['59', 'Zain'],
    ],
  },
  AE: {
    name: 'United Arab Emirates', cc: '971', lengths: [7, 8, 9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^5[024568]/], fixed: [/^[234679]/], tollFree: [/^800/],
    typeLengths: { mobile: [9], fixed: [8], toll_free: [7, 9] },
    carriers: [
      ['50', 'etisalat (e&)'], ['54', 'etisalat (e&)'], ['56', 'etisalat (e&)'],
      ['52', 'du'], ['55', 'du'], ['58', 'du'],
    ],
  },
  KW: {
    name: 'Kuwait', cc: '965', lengths: [8], trunk: '', groups: [4, 4],
    mobile: [/^[569]/], fixed: [/^2/], tollFree: [],
    carriers: [], // ranges are approximate / ported: never guess
  },
  QA: {
    name: 'Qatar', cc: '974', lengths: [8], trunk: '', groups: [4, 4],
    mobile: [/^[3567]/], fixed: [/^4/], tollFree: [/^800/],
    carriers: [],
  },
  BH: {
    name: 'Bahrain', cc: '973', lengths: [8], trunk: '', groups: [4, 4],
    mobile: [/^[36]/], fixed: [/^17/], tollFree: [/^800/],
    carriers: [],
  },
  OM: {
    name: 'Oman', cc: '968', lengths: [8], trunk: '', groups: [4, 4],
    mobile: [/^[79]/], fixed: [/^2/], tollFree: [/^800/],
    carriers: [],
  },
  EG: {
    name: 'Egypt', cc: '20', lengths: [8, 9, 10], trunk: '0', groups: [3, 3, 4],
    mobile: [/^1[0125]/],
    fixed: [/^(?:2|3|[45]\d|6[245689]|8[2468]|9[235-9])/],
    tollFree: [/^800/],
    typeLengths: { mobile: [10], fixed: [8, 9], toll_free: [9] },
    carriers: [
      ['10', 'Vodafone'], ['11', 'Etisalat'], ['12', 'Orange'], ['15', 'WE'],
    ],
  },
  JO: {
    name: 'Jordan', cc: '962', lengths: [8, 9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^7[789]/], fixed: [/^[2356]/], tollFree: [/^800/],
    typeLengths: { mobile: [9], fixed: [8], toll_free: [9] },
    carriers: [['77', 'Orange'], ['78', 'Zain'], ['79', 'Umniah']],
  },
  LB: {
    name: 'Lebanon', cc: '961', lengths: [7, 8], trunk: '0', groups: [2, 3, 3],
    mobile: [/^3/, /^7[01689]/, /^81/], fixed: [/^[1456789]/], tollFree: [],
    typeLengths: { mobile: [7, 8], fixed: [7] },
    carriers: [],
  },
  IQ: {
    name: 'Iraq', cc: '964', lengths: [8, 9, 10], trunk: '0', groups: [3, 3, 4],
    mobile: [/^7[5-9]/], fixed: [/^[1-6]/], tollFree: [],
    typeLengths: { mobile: [10], fixed: [8, 9] },
    carriers: [],
  },
  SY: {
    name: 'Syria', cc: '963', lengths: [9], trunk: '0', groups: [3, 3, 3],
    mobile: [/^9[3-9]/], fixed: [/^[1-6]/], tollFree: [],
    carriers: [],
  },
  YE: {
    name: 'Yemen', cc: '967', lengths: [8, 9], trunk: '0', groups: [3, 3, 3],
    mobile: [/^7[01378]/], fixed: [/^[1-7]/], tollFree: [],
    typeLengths: { mobile: [9], fixed: [8] },
    carriers: [],
  },
  PS: {
    name: 'Palestine', cc: '970', lengths: [8, 9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^5[69]/], fixed: [/^[2489]/], tollFree: [],
    typeLengths: { mobile: [9], fixed: [8] },
    carriers: [],
  },
  MA: {
    name: 'Morocco', cc: '212', lengths: [9], trunk: '0', groups: [3, 3, 3],
    mobile: [/^[67]/], fixed: [/^5/], tollFree: [/^80/],
    carriers: [],
  },
  DZ: {
    name: 'Algeria', cc: '213', lengths: [8, 9], trunk: '0', groups: [3, 3, 3],
    mobile: [/^[567]/], fixed: [/^[234]/], tollFree: [],
    typeLengths: { mobile: [9], fixed: [8] },
    carriers: [],
  },
  TN: {
    name: 'Tunisia', cc: '216', lengths: [8], trunk: '', groups: [2, 3, 3],
    mobile: [/^[2459]/], fixed: [/^7/], tollFree: [/^80/],
    carriers: [],
  },
  TR: {
    name: 'Türkiye', cc: '90', lengths: [10], trunk: '0', groups: [3, 3, 2, 2],
    mobile: [/^5/], fixed: [/^[234]/], tollFree: [/^800/], voip: [/^850/],
    carriers: [],
  },
  GB: {
    name: 'United Kingdom', cc: '44', lengths: [10], trunk: '0', groups: [4, 3, 3],
    mobile: [/^7[1-9]/], fixed: [/^[12]/], tollFree: [/^80[08]/], voip: [/^56/],
    carriers: [], // ported: never guess
  },
  DE: {
    name: 'Germany', cc: '49', lengths: [10, 11], trunk: '0', groups: [3, 4, 4],
    mobile: [/^1[567]/], fixed: [/^[234689]/], tollFree: [/^800/],
    carriers: [],
  },
  FR: {
    name: 'France', cc: '33', lengths: [9], trunk: '0', groups: [1, 2, 2, 2, 2],
    mobile: [/^[67]/], fixed: [/^[1-5]/], tollFree: [/^800/], voip: [/^9/],
    carriers: [],
  },
  ES: {
    name: 'Spain', cc: '34', lengths: [9], trunk: '', groups: [3, 3, 3],
    mobile: [/^[67]/], fixed: [/^[89]/], tollFree: [/^[89]00/],
    carriers: [],
  },
  IT: {
    // Italy keeps the leading 0 of fixed numbers in the NSN / E.164.
    name: 'Italy', cc: '39', lengths: [9, 10], trunk: '', groups: [3, 3, 4],
    mobile: [/^3/], fixed: [/^0/], tollFree: [/^800/],
    carriers: [],
  },
  NL: {
    name: 'Netherlands', cc: '31', lengths: [9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^6/], fixed: [/^[123457]/], tollFree: [/^800/], voip: [/^85/],
    carriers: [],
  },
  US: {
    name: 'United States', cc: '1', lengths: [10], trunk: '1', groups: [3, 3, 4],
    mobile: [], fixed: [], tollFree: [], nanp: true,
    carriers: [], // ported: never guess
  },
  CA: {
    name: 'Canada', cc: '1', lengths: [10], trunk: '1', groups: [3, 3, 4],
    mobile: [], fixed: [], tollFree: [], nanp: true,
    carriers: [],
  },
  IN: {
    name: 'India', cc: '91', lengths: [10, 11], trunk: '0', groups: [5, 5],
    mobile: [/^[6-9]/], fixed: [/^[1-5]/], tollFree: [/^1800/],
    typeLengths: { mobile: [10], fixed: [10], toll_free: [11] },
    carriers: [],
  },
  PK: {
    name: 'Pakistan', cc: '92', lengths: [9, 10], trunk: '0', groups: [3, 3, 4],
    mobile: [/^3/], fixed: [/^[2-9]/], tollFree: [/^800/],
    typeLengths: { mobile: [10], fixed: [9, 10], toll_free: [10] },
    carriers: [],
  },
  BD: {
    name: 'Bangladesh', cc: '880', lengths: [9, 10], trunk: '0', groups: [4, 3, 3],
    mobile: [/^1[3-9]/], fixed: [/^[2-9]/], tollFree: [],
    typeLengths: { mobile: [10], fixed: [9, 10] },
    carriers: [],
  },
  ID: {
    name: 'Indonesia', cc: '62', lengths: [9, 10, 11, 12], trunk: '0', groups: [3, 4, 4],
    mobile: [/^8/], fixed: [/^[2-7]/], tollFree: [/^800/],
    typeLengths: { mobile: [10, 11, 12], fixed: [9, 10, 11], toll_free: [10, 11] },
    carriers: [],
  },
  MY: {
    name: 'Malaysia', cc: '60', lengths: [8, 9, 10], trunk: '0', groups: [2, 3, 4],
    mobile: [/^1/], fixed: [/^[3-9]/], tollFree: [/^800/],
    typeLengths: { mobile: [9, 10], fixed: [8, 9], toll_free: [9, 10] },
    carriers: [],
  },
  SG: {
    name: 'Singapore', cc: '65', lengths: [8], trunk: '', groups: [4, 4],
    mobile: [/^[89]/], fixed: [/^6/], tollFree: [], voip: [/^3/],
    carriers: [],
  },
  PH: {
    name: 'Philippines', cc: '63', lengths: [9, 10], trunk: '0', groups: [3, 3, 4],
    mobile: [/^9/], fixed: [/^[2-8]/], tollFree: [/^1800/],
    typeLengths: { mobile: [10], fixed: [9, 10], toll_free: [10] },
    carriers: [],
  },
  CN: {
    name: 'China', cc: '86', lengths: [10, 11], trunk: '0', groups: [3, 4, 4],
    mobile: [/^1[3-9]/], fixed: [/^[1-9]/], tollFree: [/^800/],
    typeLengths: { mobile: [11], fixed: [10, 11], toll_free: [10] },
    carriers: [],
  },
  JP: {
    name: 'Japan', cc: '81', lengths: [9, 10], trunk: '0', groups: [2, 4, 4],
    mobile: [/^[789]0/], fixed: [/^[1-9]/], tollFree: [/^120/],
    typeLengths: { mobile: [10], fixed: [9, 10], toll_free: [10] },
    carriers: [],
  },
  KR: {
    name: 'South Korea', cc: '82', lengths: [9, 10], trunk: '0', groups: [2, 4, 4],
    mobile: [/^1[016789]/], fixed: [/^[2-6]/], tollFree: [/^80/],
    typeLengths: { mobile: [9, 10], fixed: [9, 10], toll_free: [10] },
    carriers: [],
  },
  AU: {
    name: 'Australia', cc: '61', lengths: [9, 10], trunk: '0', groups: [3, 3, 3],
    mobile: [/^4/], fixed: [/^[2378]/], tollFree: [/^1800/],
    typeLengths: { mobile: [9], fixed: [9], toll_free: [10] },
    carriers: [],
  },
  BR: {
    name: 'Brazil', cc: '55', lengths: [10, 11], trunk: '0', groups: [2, 5, 4],
    mobile: [/^[1-9]\d9/], fixed: [/^[1-9]\d[2-5]/], tollFree: [/^800/],
    typeLengths: { mobile: [11], fixed: [10], toll_free: [10] },
    carriers: [],
  },
  MX: {
    // Mobile and fixed share one numbering plan: line type is unknown.
    name: 'Mexico', cc: '52', lengths: [10], trunk: '', groups: [2, 4, 4],
    mobile: [], fixed: [], tollFree: [/^800/], unknown: [/^[2-9]/],
    carriers: [],
  },
  ZA: {
    name: 'South Africa', cc: '27', lengths: [9], trunk: '0', groups: [2, 3, 4],
    mobile: [/^[678]/], fixed: [/^[1-5]/], tollFree: [/^800/],
    carriers: [],
  },
  NG: {
    name: 'Nigeria', cc: '234', lengths: [9, 10], trunk: '0', groups: [3, 3, 4],
    mobile: [/^[789][01]/], fixed: [/^1/], tollFree: [/^800/],
    typeLengths: { mobile: [10], fixed: [9], toll_free: [10] },
    carriers: [],
  },
  KE: {
    name: 'Kenya', cc: '254', lengths: [9], trunk: '0', groups: [3, 3, 3],
    mobile: [/^[71]/], fixed: [/^20/], tollFree: [/^800/],
    carriers: [],
  },
  RU: {
    name: 'Russia', cc: '7', lengths: [10], trunk: '8', groups: [3, 3, 2, 2],
    mobile: [/^9/], fixed: [/^[348]/], tollFree: [/^800/],
    carriers: [],
  },
  KZ: {
    name: 'Kazakhstan', cc: '7', lengths: [10], trunk: '8', groups: [3, 3, 2, 2],
    mobile: [/^7[0478]/], fixed: [/^(?:6|7[12])/], tollFree: [/^800/],
    carriers: [],
  },
};

export const SUPPORTED_COUNTRIES = Object.freeze(Object.keys(COUNTRIES));

// NANP toll-free area codes.
const NANP_TOLL_FREE = new Set([
  '800', '833', '844', '855', '866', '877', '888',
]);

// Well-known Canadian NANP area codes (used only to label +1 numbers when
// no default_country disambiguates US vs CA).
const CA_AREA_CODES = new Set([
  '204', '226', '236', '249', '250', '289', '306', '343', '365', '367',
  '368', '403', '416', '418', '431', '437', '438', '450', '468', '474',
  '506', '514', '519', '548', '579', '581', '587', '604', '613', '639',
  '647', '672', '683', '705', '709', '742', '753', '778', '780', '782',
  '807', '819', '825', '867', '873', '879', '902', '905',
]);

// Calling codes, longest first, so e.g. 880 wins over 88 (not a code) and
// 966 is tried before any shorter prefix.
const CALLING_CODES = [...new Set(Object.values(COUNTRIES).map((c) => c.cc))]
  .sort((a, b) => b.length - a.length);

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate the request shape. A malformed shape is an error; an individual
 * empty/garbage number is NOT — it comes back as a result with valid:false.
 *
 * @returns {{ok:true, input:{phones:string[], default_country:string|null}}}
 *          | {ok:false, error:string}}
 */
export function validatePhoneInput(body) {
  if (!isPlainObject(body)) {
    return { ok: false, error: 'body must be an object with "phone" or "phones"' };
  }

  const hasPhone = Object.prototype.hasOwnProperty.call(body, 'phone');
  const hasPhones = Object.prototype.hasOwnProperty.call(body, 'phones');
  if (hasPhone && hasPhones) {
    return { ok: false, error: 'provide either "phone" or "phones", not both' };
  }
  if (!hasPhone && !hasPhones) {
    return { ok: false, error: 'provide "phone" (string) or "phones" (array of strings)' };
  }

  let phones;
  if (hasPhone) {
    if (typeof body.phone !== 'string') {
      return { ok: false, error: '"phone" must be a string' };
    }
    phones = [body.phone];
  } else {
    if (!Array.isArray(body.phones)) {
      return { ok: false, error: '"phones" must be an array of strings' };
    }
    if (body.phones.length === 0) {
      return { ok: false, error: '"phones" must contain at least 1 number' };
    }
    if (body.phones.length > MAX_BATCH) {
      return { ok: false, error: `"phones" is limited to ${MAX_BATCH} numbers per request` };
    }
    if (!body.phones.every((p) => typeof p === 'string')) {
      return { ok: false, error: 'every entry in "phones" must be a string' };
    }
    phones = [...body.phones];
  }

  if (phones.some((p) => p.length > MAX_PHONE_CHARS)) {
    return { ok: false, error: `each phone number is limited to ${MAX_PHONE_CHARS} characters` };
  }

  let defaultCountry = null;
  if (body.default_country !== undefined && body.default_country !== null) {
    if (typeof body.default_country !== 'string') {
      return { ok: false, error: '"default_country" must be an ISO 3166-1 alpha-2 string, e.g. "SA"' };
    }
    const code = body.default_country.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || !COUNTRIES[code]) {
      return {
        ok: false,
        error: `"default_country" must be a supported ISO2 country code (${SUPPORTED_COUNTRIES.join(', ')})`,
      };
    }
    defaultCountry = code;
  }

  return { ok: true, input: { phones, default_country: defaultCountry } };
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

function convertDigits(str) {
  // Arabic-Indic (٠-٩), Eastern Arabic-Indic (۰-۹) and full-width digits.
  return str.replace(/[٠-٩۰-۹０-９]/g, (ch) => {
    const code = ch.codePointAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return String(code - 0xff10);
  });
}

function maskDigits(digits, plus) {
  if (!digits) return '***';
  if (digits.length <= 4) return (plus ? '+' : '') + '*'.repeat(digits.length);
  if (digits.length <= 7) {
    return `${plus ? '+' : ''}${digits[0]}${'*'.repeat(digits.length - 3)}${digits.slice(-2)}`;
  }
  // Keep the first 4 digits (calling code + first national digit for most
  // plans, e.g. +9665****4567) and the last 4; mask everything between.
  const head = digits.slice(0, 4);
  const tail = digits.slice(-4);
  return `${plus ? '+' : ''}${head}${'*'.repeat(digits.length - 8)}${tail}`;
}

function groupNsn(nsn, groups) {
  const parts = [];
  let rest = nsn;
  for (const size of groups) {
    if (!rest) break;
    parts.push(rest.slice(0, size));
    rest = rest.slice(size);
  }
  if (rest) parts[parts.length - 1] += rest;
  return parts.filter(Boolean);
}

function formatsFor(code, country, nsn, lineType) {
  let groups = country.groups;
  if (code === 'BR') groups = nsn.length === 11 ? [2, 5, 4] : [2, 4, 4];
  if (code === 'GB' && lineType === 'fixed') groups = [2, 4, 4];
  if (code === 'EG' && lineType === 'fixed') groups = nsn.length === 9 ? [1, 4, 4] : [1, 3, 4];

  const grouped = groupNsn(nsn, groups);
  const international = `+${country.cc} ${grouped.join(' ')}`;

  let national;
  if (country.nanp) {
    national = `(${nsn.slice(0, 3)}) ${nsn.slice(3, 6)}-${nsn.slice(6)}`;
  } else if (country.trunk) {
    const [first, ...rest] = grouped;
    national = [`${country.trunk}${first}`, ...rest].join(' ');
  } else {
    national = grouped.join(' ');
  }
  return { international, national };
}

function carrierFor(country, nsn, lineType) {
  if (lineType !== 'mobile') return null;
  for (const [prefix, name] of country.carriers) {
    if (nsn.startsWith(prefix)) return name;
  }
  return null;
}

function baseResult(inputMasked) {
  return {
    input_masked: inputMasked,
    valid: false,
    possible: false,
    e164: null,
    international_format: null,
    national_format: null,
    country_code: null,
    country: null,
    calling_code: null,
    line_type: 'unknown',
    carrier: null,
    carrier_confidence: null,
    carrier_note: null,
    extension: null,
    notes: [],
    reasons: [],
  };
}

// Pick the country entry for a calling code + NSN. Only +1 (US/CA) and
// +7 (RU/KZ) are shared among the supported plans.
function countryForCallingCode(cc, nsn, defaultCountry) {
  if (cc === '1') {
    if (defaultCountry === 'US' || defaultCountry === 'CA') return defaultCountry;
    return CA_AREA_CODES.has(nsn.slice(0, 3)) ? 'CA' : 'US';
  }
  if (cc === '7') {
    if (defaultCountry === 'RU' || defaultCountry === 'KZ') return defaultCountry;
    return /^[67]/.test(nsn) ? 'KZ' : 'RU';
  }
  return Object.keys(COUNTRIES).find((code) => COUNTRIES[code].cc === cc) || null;
}

function classify(country, nsn) {
  // Returns a line type whose prefix matches AND whose allowed lengths
  // (if specified) include this NSN length; otherwise null.
  const candidates = [
    ['toll_free', country.tollFree],
    ['voip', country.voip],
    ['mobile', country.mobile],
    ['fixed', country.fixed],
    ['unknown', country.unknown],
  ];
  for (const [lineType, patterns] of candidates) {
    if (!patterns || patterns.length === 0) continue;
    if (!patterns.some((re) => re.test(nsn))) continue;
    const allowed = country.typeLengths?.[lineType];
    if (allowed && !allowed.includes(nsn.length)) continue;
    return lineType;
  }
  return null;
}

function validateOne(raw, defaultCountry) {
  const notes = [];
  let text = convertDigits(String(raw)).trim();

  // Extension: "... ext 123", "... x123", "... extension 123".
  let extension = null;
  const extMatch = text.match(/[\s,;]*(?:ext\.?|extension|x)\s*[:.]?\s*(\d{1,6})\s*$/i);
  if (extMatch && /\d/.test(text.slice(0, extMatch.index))) {
    extension = extMatch[1];
    text = text.slice(0, extMatch.index).trim();
    notes.push(`extension ${extension} stripped before validation`);
  }

  const hasPlus = text.startsWith('+');
  const stripped = text.replace(/[\s\-()./]/g, '');
  const digitsOnly = stripped.replace(/^\+/, '');

  if (!digitsOnly) {
    const result = baseResult('***');
    result.extension = extension;
    result.notes = notes;
    result.reasons.push('empty: no digits in input');
    return result;
  }
  if (!/^\d+$/.test(digitsOnly)) {
    const result = baseResult(maskDigits(digitsOnly.replace(/\D/g, ''), hasPlus));
    result.extension = extension;
    result.notes = notes;
    result.reasons.push('invalid_characters: input contains characters other than digits, +, spaces, dashes, parentheses or dots');
    return result;
  }

  // Resolve to calling code + NSN.
  let cc = null;
  let nsn = null;
  let countryCode = null;

  const internationalDigits = hasPlus
    ? digitsOnly
    : digitsOnly.startsWith('00')
      ? digitsOnly.slice(2)
      : null;

  if (internationalDigits !== null) {
    if (hasPlus === false) notes.push('leading 00 treated as +');
    cc = CALLING_CODES.find((code) => internationalDigits.startsWith(code)) || null;
    if (!cc) {
      const result = baseResult(maskDigits(internationalDigits, true));
      result.extension = extension;
      result.notes = notes;
      result.reasons.push('unknown_calling_code: calling code is not in the supported numbering plans');
      return result;
    }
    nsn = internationalDigits.slice(cc.length);
    countryCode = countryForCallingCode(cc, nsn, defaultCountry);
  } else if (defaultCountry) {
    countryCode = defaultCountry;
    const country = COUNTRIES[countryCode];
    cc = country.cc;
    nsn = digitsOnly;

    if (country.nanp) {
      if (nsn.length === 11 && nsn.startsWith('1')) nsn = nsn.slice(1);
    } else if ((countryCode === 'RU' || countryCode === 'KZ') && nsn.length === 11 && nsn.startsWith('8')) {
      nsn = nsn.slice(1); // Russian/Kazakh trunk 8
      notes.push('national trunk 8 stripped');
    } else if (countryCode === 'IT') {
      // Leading 0 is part of the NSN for Italian fixed numbers: keep it.
      if (nsn.startsWith(cc) && !country.lengths.includes(nsn.length)) nsn = nsn.slice(cc.length);
    } else if (nsn.startsWith('0')) {
      nsn = nsn.replace(/^0+/, '');
      notes.push('national trunk 0 stripped');
    } else if (nsn.startsWith(cc) && nsn.length > Math.max(...country.lengths)) {
      // Calling code given without + / 00, e.g. 966501234567 with SA default.
      nsn = nsn.slice(cc.length);
      notes.push('calling code without + accepted using default_country');
    }
  } else {
    const result = baseResult(maskDigits(digitsOnly, false));
    result.extension = extension;
    result.notes = notes;
    result.reasons.push('missing_country_code: use international format (+...) or provide default_country for national format');
    return result;
  }

  const country = COUNTRIES[countryCode];
  const result = baseResult(maskDigits(cc + nsn, true));
  result.extension = extension;
  result.notes = notes;
  result.country_code = countryCode;
  result.country = country.name;
  result.calling_code = cc;

  // Possible = NSN length is plausible for this numbering plan.
  result.possible = country.lengths.includes(nsn.length);
  if (!result.possible) {
    const expected = country.lengths.join(' or ');
    result.reasons.push(
      nsn.length < Math.min(...country.lengths)
        ? `too_short: national number has ${nsn.length} digits, expected ${expected} for ${country.name}`
        : `too_long: national number has ${nsn.length} digits, expected ${expected} for ${country.name}`,
    );
    return result;
  }

  // Valid = possible + prefix matches the numbering plan.
  let lineType = null;
  if (country.nanp) {
    const area = nsn.slice(0, 3);
    const exchange = nsn.slice(3, 6);
    if (!/^[2-9]/.test(area) || area.endsWith('11')) {
      result.reasons.push(`invalid_area_code: NANP area code ${area} must start with 2-9 and not end in 11`);
      return result;
    }
    if (!/^[2-9]/.test(exchange) || exchange.endsWith('11')) {
      result.reasons.push('invalid_exchange: NANP exchange (digits 4-6) must start with 2-9 and not end in 11');
      return result;
    }
    lineType = NANP_TOLL_FREE.has(area) ? 'toll_free' : 'unknown';
    if (lineType === 'unknown') {
      notes.push('NANP numbers do not distinguish mobile from fixed by prefix');
    }
  } else {
    lineType = classify(country, nsn);
    if (!lineType) {
      result.reasons.push(
        `unrecognized_prefix: prefix of the national number does not match a known mobile, fixed or toll-free range for ${country.name}`,
      );
      return result;
    }
  }

  result.valid = true;
  result.line_type = lineType;
  result.e164 = `+${cc}${nsn}`;
  const { international, national } = formatsFor(countryCode, country, nsn, lineType);
  result.international_format = international;
  result.national_format = national;

  result.carrier = carrierFor(country, nsn, lineType);
  if (result.carrier) {
    result.carrier_confidence = CARRIER_CONFIDENCE;
    result.carrier_note =
      `Original prefix allocation (${CARRIER_CONFIDENCE}); the current carrier may differ if the number was ported.`;
  } else {
    result.carrier_note =
      lineType === 'mobile'
        ? 'Carrier not determined: prefix allocation is not well-known public data for this plan, or porting makes it unreliable.'
        : 'Carrier applies to mobile numbers only and is not determined for this line type.';
  }

  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Validate one or more phone numbers.
 *
 * @param {Function|null} fetchFn accepted for Atlas tool-signature
 *   compatibility; unused (pure logic, no network).
 * @param {{phones:string[], default_country:string|null}} input
 *   the normalized input from validatePhoneInput (a raw {phone}/{phones}
 *   body is also accepted and validated here).
 * @returns {Promise<{ok:true, count:number, valid_count:number,
 *   results:object[], limits:string} | {ok:false, error:string}>}
 *
 * Invalid numbers are still ok:true with valid:false — that is the answer.
 * Only a malformed input shape is an error.
 */
export async function phoneValidate(fetchFn, input) {
  // Tolerate phoneValidate(input) as well as phoneValidate(fetchFn, input).
  if (input === undefined && isPlainObject(fetchFn)) {
    input = fetchFn;
    fetchFn = null;
  }
  void fetchFn;

  if (!isPlainObject(input)) {
    return { ok: false, error: 'input must be an object with "phone" or "phones"' };
  }
  const checked = Array.isArray(input.phones)
    ? validatePhoneInput({ phones: input.phones, default_country: input.default_country ?? undefined })
    : validatePhoneInput(input);
  if (!checked.ok) return checked;

  const { phones, default_country: defaultCountry } = checked.input;
  const results = phones.map((phone) => validateOne(phone, defaultCountry));

  return {
    ok: true,
    count: results.length,
    valid_count: results.filter((r) => r.valid).length,
    results,
    limits: LIMITS,
  };
}

/**
 * Preview form of a result: first result only, counts preserved.
 */
export function truncatePhoneResult(result) {
  if (!isPlainObject(result) || !Array.isArray(result.results)) return result;
  const total = result.count ?? result.results.length;
  return {
    ...result,
    results: result.results.slice(0, 1),
    truncated: result.results.length > 1,
    preview_note:
      total > 1
        ? `Preview: showing the first of ${total} results; valid_count covers all ${total}. Request a single number for a full result.`
        : 'Preview: showing the only result.',
  };
}
