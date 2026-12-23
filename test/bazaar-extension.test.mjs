// Bazaar discovery extension regression tests (CEO cycle 15, 2026-12-17):
// every paid 402 challenge must carry extensions.bazaar info+schema so a
// facilitator can catalog ATLAS after the first real settlement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bazaarExtension, qaBazaarExtension } from '../src/core/bazaar.js';
import { VERIFY_OPERATIONS, verifyRequirements } from '../src/verify/catalog.js';
import { x402Requirements } from '../src/autonomy/p1.js';

const ORIGIN = 'https://atlas.example';
const WALLET = '0x' + '1'.repeat(40);

function assertBazaar(extensions, label) {
  const bazaar = extensions?.bazaar;
  assert.ok(bazaar, label + ': extensions.bazaar present');
  assert.equal(bazaar.info.input.type, 'http', label);
  assert.equal(bazaar.info.input.method, 'POST', label);
  assert.equal(bazaar.info.input.bodyType, 'json', label);
  assert.equal(typeof bazaar.info.input.body, 'object', label + ': example body is plain data');
  assert.equal(bazaar.info.output.type, 'json', label);
  assert.equal(bazaar.schema.$schema, 'https://json-schema.org/draft/2020-12/schema', label);
  assert.deepEqual(bazaar.schema.required, ['input'], label);
  assert.equal(bazaar.schema.properties.input.properties.type.const, 'http', label);
  assert.deepEqual(
    bazaar.schema.properties.input.required,
    ['type', 'method', 'bodyType', 'body'],
    label,
  );
  assert.ok(!JSON.stringify(bazaar.schema).includes('"$ref"'), label + ': no $ref');
}

test('bazaarExtension builds spec-shaped info+schema', () => {
  assertBazaar(bazaarExtension({
    body: { email: 'jane@acme.com' },
    bodySchema: { type: 'object', required: ['email'], properties: { email: { type: 'string' } } },
  }), 'generic');
});

test('every ATLAS Verify paid challenge carries extensions.bazaar', () => {
  for (const op of VERIFY_OPERATIONS) {
    const challenge = verifyRequirements(ORIGIN, op, WALLET);
    assertBazaar(challenge.extensions, op.id);
    assert.deepEqual(challenge.extensions.bazaar.info.input.body, op.request_example, op.id);
    assert.deepEqual(
      challenge.extensions.bazaar.schema.properties.input.properties.body,
      op.input_schema,
      op.id + ': schema body is the operation input schema',
    );
  }
});

test('data-QA paid challenge carries extensions.bazaar with a copyable body', () => {
  const challenge = x402Requirements(ORIGIN, { wallet: WALLET, asset: '0x' + '2'.repeat(40) });
  assertBazaar(challenge.extensions, 'data_qa');
  const body = challenge.extensions.bazaar.info.input.body;
  assert.equal(body.file_name, 'contacts.csv');
  assert.match(Buffer.from(body.file_base64, 'base64').toString('utf8'), /jane@acme\.com/);
  assertBazaar(qaBazaarExtension(), 'qaBazaarExtension');
});

test('paid challenges carry catalog-valid service metadata and USD Coin domain', () => {
  const challenges = VERIFY_OPERATIONS.map((op) => verifyRequirements(ORIGIN, op, WALLET));
  challenges.push(x402Requirements(ORIGIN, { wallet: WALLET, asset: '0x' + '2'.repeat(40) }));
  for (const challenge of challenges) {
    const { serviceName, tags, description } = challenge.resource;
    assert.ok(serviceName.length <= 32, serviceName);
    assert.ok(/^[\x20-\x7e]+$/.test(serviceName), serviceName);
    assert.ok(tags.length >= 1 && tags.length <= 5, JSON.stringify(tags));
    for (const tag of tags) {
      assert.ok(tag.length <= 32 && /^[\x20-\x7e]+$/.test(tag), tag);
    }
    assert.ok(description.length > 40);
    for (const accept of challenge.accepts) {
      assert.equal(accept.extra.name, 'USD Coin');
      assert.equal(accept.extra.version, '2');
    }
  }
  const serviceNames = new Set(challenges.map((c) => c.resource.serviceName));
  assert.equal(serviceNames.size, challenges.length, 'each endpoint has its own serviceName');
});
