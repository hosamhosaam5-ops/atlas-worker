import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  validatePhoneInput,
  phoneValidate,
  truncatePhoneResult,
} from '../src/verify/phone.js';

async function one(body) {
  const checked = validatePhoneInput(body);
  assert.equal(checked.ok, true, checked.error);
  const result = await phoneValidate(null, checked.input);
  assert.equal(result.ok, true);
  assert.equal(result.count, 1);
  return result.results[0];
}

test('SA mobile valid with STC carrier from prefix allocation', async () => {
  const r = await one({ phone: '+966 50 123 4567' });
  assert.equal(r.valid, true);
  assert.equal(r.possible, true);
  assert.equal(r.e164, '+966501234567');
  assert.equal(r.international_format, '+966 50 123 4567');
  assert.equal(r.national_format, '050 123 4567');
  assert.equal(r.country_code, 'SA');
  assert.equal(r.country, 'Saudi Arabia');
  assert.equal(r.calling_code, '966');
  assert.equal(r.line_type, 'mobile');
  assert.equal(r.carrier, 'STC');
  assert.equal(r.carrier_confidence, 'prefix allocation, porting not reflected');
  assert.deepEqual(r.reasons, []);
});

test('SA carriers: Mobily and Zain; uncertain prefixes return null', async () => {
  assert.equal((await one({ phone: '+966541234567' })).carrier, 'Mobily');
  assert.equal((await one({ phone: '+966561234567' })).carrier, 'Mobily');
  assert.equal((await one({ phone: '+966581234567' })).carrier, 'Zain');
  assert.equal((await one({ phone: '+966591234567' })).carrier, 'Zain');
  assert.equal((await one({ phone: '+966531234567' })).carrier, 'STC');
  // 051 / 057 allocations are not asserted: valid mobile, carrier unknown.
  const mvno = await one({ phone: '+966511234567' });
  assert.equal(mvno.valid, true);
  assert.equal(mvno.carrier, null);
  assert.equal((await one({ phone: '+966571234567' })).carrier, null);
});

test('SA fixed line and toll-free', async () => {
  const fixed = await one({ phone: '+966112345678' });
  assert.equal(fixed.valid, true);
  assert.equal(fixed.line_type, 'fixed');
  assert.equal(fixed.carrier, null);

  const toll = await one({ phone: '+966800123456' });
  assert.equal(toll.valid, true);
  assert.equal(toll.line_type, 'toll_free');
});

test('AE mobile carriers: etisalat (e&) and du; fixed line', async () => {
  const etisalat = await one({ phone: '+971501234567' });
  assert.equal(etisalat.valid, true);
  assert.equal(etisalat.country_code, 'AE');
  assert.equal(etisalat.line_type, 'mobile');
  assert.equal(etisalat.carrier, 'etisalat (e&)');
  assert.equal((await one({ phone: '+971541234567' })).carrier, 'etisalat (e&)');
  assert.equal((await one({ phone: '+971521234567' })).carrier, 'du');
  assert.equal((await one({ phone: '+971551234567' })).carrier, 'du');
  assert.equal((await one({ phone: '+971581234567' })).carrier, 'du');

  const fixed = await one({ phone: '+97141234567' }); // Dubai 04 + 7 digits
  assert.equal(fixed.valid, true);
  assert.equal(fixed.line_type, 'fixed');
});

test('EG carriers: Vodafone, Etisalat, Orange, WE', async () => {
  assert.equal((await one({ phone: '+201012345678' })).carrier, 'Vodafone');
  assert.equal((await one({ phone: '+201112345678' })).carrier, 'Etisalat');
  assert.equal((await one({ phone: '+201212345678' })).carrier, 'Orange');
  const we = await one({ phone: '+201512345678' });
  assert.equal(we.valid, true);
  assert.equal(we.country_code, 'EG');
  assert.equal(we.line_type, 'mobile');
  assert.equal(we.carrier, 'WE');
});

test('JO carriers and KW carrier never guessed', async () => {
  assert.equal((await one({ phone: '+962771234567' })).carrier, 'Orange');
  assert.equal((await one({ phone: '+962781234567' })).carrier, 'Zain');
  assert.equal((await one({ phone: '+962791234567' })).carrier, 'Umniah');

  const kw = await one({ phone: '+96551234567' });
  assert.equal(kw.valid, true);
  assert.equal(kw.country_code, 'KW');
  assert.equal(kw.line_type, 'mobile');
  assert.equal(kw.carrier, null);
});

test('US NANP valid, toll-free, and Canadian area code labelled CA', async () => {
  const us = await one({ phone: '+1 (415) 555-0132' });
  assert.equal(us.valid, true);
  assert.equal(us.country_code, 'US');
  assert.equal(us.e164, '+14155550132');
  assert.equal(us.national_format, '(415) 555-0132');
  assert.equal(us.line_type, 'unknown'); // NANP: mobile/fixed not separable
  assert.equal(us.carrier, null);

  const toll = await one({ phone: '+18005550132' });
  assert.equal(toll.valid, true);
  assert.equal(toll.line_type, 'toll_free');

  const ca = await one({ phone: '+14165550132' }); // Toronto 416
  assert.equal(ca.valid, true);
  assert.equal(ca.country_code, 'CA');
  assert.equal(ca.country, 'Canada');
});

test('US NANP invalid area code starting with 0 or 1', async () => {
  for (const phone of ['+10155550132', '+11155550132']) {
    const r = await one({ phone });
    assert.equal(r.valid, false, phone);
    assert.equal(r.possible, true, phone); // length is plausible
    assert.equal(r.e164, null);
    assert.match(r.reasons.join(' '), /invalid_area_code/);
  }
  const badExchange = await one({ phone: '+14151550132' });
  assert.equal(badExchange.valid, false);
  assert.match(badExchange.reasons.join(' '), /invalid_exchange/);
});

test('GB mobile 07, national and international', async () => {
  const intl = await one({ phone: '+44 7123 456789' });
  assert.equal(intl.valid, true);
  assert.equal(intl.country_code, 'GB');
  assert.equal(intl.line_type, 'mobile');
  assert.equal(intl.e164, '+447123456789');
  assert.equal(intl.national_format, '07123 456 789');
  assert.equal(intl.carrier, null); // ported

  const national = await one({ phone: '07123 456789', default_country: 'GB' });
  assert.equal(national.valid, true);
  assert.equal(national.e164, '+447123456789');
});

test('national format with default_country SA', async () => {
  const r = await one({ phone: '050 123 4567', default_country: 'SA' });
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+966501234567');
  assert.equal(r.carrier, 'STC');

  // Lower-case default_country is normalized.
  const lower = await one({ phone: '0501234567', default_country: 'sa' });
  assert.equal(lower.valid, true);
});

test('national format without default_country is invalid, not an error', async () => {
  const r = await one({ phone: '0501234567' });
  assert.equal(r.valid, false);
  assert.match(r.reasons.join(' '), /missing_country_code/);
});

test('00 international prefix', async () => {
  const r = await one({ phone: '00966 50 123 4567' });
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+966501234567');
});

test('separators and extension are stripped, extension noted', async () => {
  const r = await one({ phone: '+966-50.123.4567 ext. 42' });
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+966501234567');
  assert.equal(r.extension, '42');
  assert.match(r.notes.join(' '), /extension 42 stripped/);

  const x = await one({ phone: '+14155550132 x9' });
  assert.equal(x.valid, true);
  assert.equal(x.extension, '9');
});

test('Arabic-Indic digits are converted', async () => {
  const r = await one({ phone: '+٩٦٦٥٠١٢٣٤٥٦٧' });
  assert.equal(r.valid, true);
  assert.equal(r.e164, '+966501234567');
  assert.equal(r.carrier, 'STC');

  const national = await one({ phone: '٠٥٠١٢٣٤٥٦٧', default_country: 'SA' });
  assert.equal(national.valid, true);
  assert.equal(national.e164, '+966501234567');
});

test('too short and too long are possible:false with reasons', async () => {
  const short = await one({ phone: '+96650123' });
  assert.equal(short.valid, false);
  assert.equal(short.possible, false);
  assert.equal(short.country_code, 'SA');
  assert.match(short.reasons.join(' '), /too_short/);

  const long = await one({ phone: '+9665012345678' });
  assert.equal(long.valid, false);
  assert.equal(long.possible, false);
  assert.match(long.reasons.join(' '), /too_long/);
});

test('unknown calling code', async () => {
  const r = await one({ phone: '+999123456789' });
  assert.equal(r.valid, false);
  assert.equal(r.possible, false);
  assert.equal(r.country_code, null);
  assert.equal(r.country, null);
  assert.equal(r.calling_code, null);
  assert.equal(r.e164, null);
  assert.match(r.reasons.join(' '), /unknown_calling_code/);
});

test('unrecognized prefix is possible but not valid', async () => {
  const r = await one({ phone: '+966201234567' }); // SA NSN starting 2
  assert.equal(r.valid, false);
  assert.equal(r.possible, true);
  assert.match(r.reasons.join(' '), /unrecognized_prefix/);
});

test('empty and garbage strings are valid:false, still ok:true', async () => {
  for (const phone of ['', '   ', 'not a number', '+966-ABC-4567']) {
    const checked = validatePhoneInput({ phone });
    assert.equal(checked.ok, true, JSON.stringify(phone));
    const result = await phoneValidate(null, checked.input);
    assert.equal(result.ok, true);
    assert.equal(result.valid_count, 0);
    assert.equal(result.results[0].valid, false);
    assert.ok(result.results[0].reasons.length > 0);
  }
});

test('masking hides middle digits', async () => {
  const r = await one({ phone: '+966 50 123 4567' });
  assert.equal(r.input_masked, '+9665****4567');
  assert.ok(!r.input_masked.includes('50123'));

  const us = await one({ phone: '+14155550132' });
  assert.equal(us.input_masked, '+1415***0132');

  const garbage = await one({ phone: 'hello' });
  assert.equal(garbage.input_masked, '***');
});

test('batch of 3 with mixed validity and limits text', async () => {
  const checked = validatePhoneInput({
    phones: ['+966501234567', '+971521234567', '+96650123'],
  });
  assert.equal(checked.ok, true);
  const result = await phoneValidate(null, checked.input);
  assert.equal(result.ok, true);
  assert.equal(result.count, 3);
  assert.equal(result.valid_count, 2);
  assert.deepEqual(result.results.map((r) => r.valid), [true, true, false]);
  assert.match(result.limits, /No live HLR\/reachability check/);
  assert.match(result.limits, /no owner identity/);
  assert.match(result.limits, /does not reflect number porting/);
});

test('shared calling codes: RU vs KZ on +7', async () => {
  const ru = await one({ phone: '+79161234567' });
  assert.equal(ru.valid, true);
  assert.equal(ru.country_code, 'RU');
  assert.equal(ru.line_type, 'mobile');

  const kz = await one({ phone: '+77011234567' });
  assert.equal(kz.valid, true);
  assert.equal(kz.country_code, 'KZ');
  assert.equal(kz.line_type, 'mobile');
});

test('spot-check other supported plans', async () => {
  const cases = [
    ['+97433123456', 'QA', 'mobile'],
    ['+97333123456', 'BH', 'mobile'],
    ['+96892123456', 'OM', 'mobile'],
    ['+96170123456', 'LB', 'mobile'],
    ['+9647712345678', 'IQ', 'mobile'],
    ['+963931234567', 'SY', 'mobile'],
    ['+967771234567', 'YE', 'mobile'],
    ['+970591234567', 'PS', 'mobile'],
    ['+212612345678', 'MA', 'mobile'],
    ['+213551234567', 'DZ', 'mobile'],
    ['+21620123456', 'TN', 'mobile'],
    ['+905321234567', 'TR', 'mobile'],
    ['+4915123456789', 'DE', 'mobile'],
    ['+33612345678', 'FR', 'mobile'],
    ['+34612345678', 'ES', 'mobile'],
    ['+393331234567', 'IT', 'mobile'],
    ['+390612345678', 'IT', 'fixed'], // leading 0 kept in E.164
    ['+31612345678', 'NL', 'mobile'],
    ['+919876543210', 'IN', 'mobile'],
    ['+923001234567', 'PK', 'mobile'],
    ['+8801712345678', 'BD', 'mobile'],
    ['+6281212345678', 'ID', 'mobile'],
    ['+60121234567', 'MY', 'mobile'],
    ['+6591234567', 'SG', 'mobile'],
    ['+639171234567', 'PH', 'mobile'],
    ['+8613812345678', 'CN', 'mobile'],
    ['+819012345678', 'JP', 'mobile'],
    ['+821012345678', 'KR', 'mobile'],
    ['+61412345678', 'AU', 'mobile'],
    ['+5511987654321', 'BR', 'mobile'],
    ['+525512345678', 'MX', 'unknown'],
    ['+27821234567', 'ZA', 'mobile'],
    ['+2348031234567', 'NG', 'mobile'],
    ['+254712345678', 'KE', 'mobile'],
  ];
  for (const [phone, code, lineType] of cases) {
    const r = await one({ phone });
    assert.equal(r.valid, true, `${phone} reasons: ${r.reasons.join('; ')}`);
    assert.equal(r.country_code, code, phone);
    assert.equal(r.line_type, lineType, phone);
    assert.equal(r.e164, phone, phone);
  }
});

test('validatePhoneInput rejects malformed shapes', () => {
  const bad = [
    null,
    'phone',
    [],
    {},
    { phone: 966501234567 },
    { phone: '+966501234567', phones: ['+966501234567'] },
    { phones: '+966501234567' },
    { phones: [] },
    { phones: Array(21).fill('+966501234567') },
    { phones: ['+966501234567', 42] },
    { phone: '+966501234567', default_country: 'XX' },
    { phone: '+966501234567', default_country: 'Saudi' },
    { phone: '+966501234567', default_country: 966 },
    { phone: 'x'.repeat(65) },
  ];
  for (const body of bad) {
    const checked = validatePhoneInput(body);
    assert.equal(checked.ok, false, JSON.stringify(body));
    assert.equal(typeof checked.error, 'string');
  }
  assert.equal(validatePhoneInput({ phones: Array(20).fill('+966501234567') }).ok, true);
});

test('phoneValidate accepts raw body and reports shape errors as ok:false', async () => {
  const raw = await phoneValidate(null, { phone: '+966501234567' });
  assert.equal(raw.ok, true);
  assert.equal(raw.valid_count, 1);

  const bad = await phoneValidate(null, { phones: 'nope' });
  assert.equal(bad.ok, false);
  assert.equal(typeof bad.error, 'string');
});

test('truncatePhoneResult keeps first result plus counts', async () => {
  const checked = validatePhoneInput({
    phones: ['+966501234567', 'garbage', '+971521234567'],
  });
  const result = await phoneValidate(null, checked.input);
  const preview = truncatePhoneResult(result);
  assert.equal(preview.ok, true);
  assert.equal(preview.count, 3);
  assert.equal(preview.valid_count, 2);
  assert.equal(preview.results.length, 1);
  assert.equal(preview.results[0].e164, '+966501234567');
  assert.equal(preview.truncated, true);
  assert.match(preview.preview_note, /first of 3/);
  assert.equal(preview.limits, result.limits);
  // Original result is untouched.
  assert.equal(result.results.length, 3);

  const single = truncatePhoneResult(await phoneValidate(null, { phone: '+966501234567' }));
  assert.equal(single.results.length, 1);
  assert.equal(single.truncated, false);
  assert.match(single.preview_note, /only result/);
});
