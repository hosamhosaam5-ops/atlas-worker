// x402 Bazaar discovery extension (CEO cycle 15, 2026-12-17).
// Spec: coinbase/x402 specs/extensions/bazaar.md — a facilitator catalogs
// a resource only when the 402 challenge carries extensions.bazaar with
// info (a worked example input/output) and schema (JSON Schema draft
// 2020-12 validating info), and a paid call then settles through it.
// info.input.body / queryParams hold plain example values, not schemas;
// the schema document describes that example data.

export function bazaarExtension({ body, bodySchema, outputExample = { ok: true } }) {
  return {
    bazaar: {
      info: {
        input: { type: 'http', method: 'POST', bodyType: 'json', body },
        output: { type: 'json', example: outputExample },
      },
      schema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {
          input: {
            type: 'object',
            properties: {
              type: { type: 'string', const: 'http' },
              method: { type: 'string', enum: ['POST', 'PUT', 'PATCH'] },
              bodyType: { type: 'string', enum: ['json', 'form-data', 'text'] },
              body: bodySchema,
              queryParams: { type: 'object', additionalProperties: { type: 'string' } },
              headers: { type: 'object', additionalProperties: { type: 'string' } },
            },
            required: ['type', 'method', 'bodyType', 'body'],
            additionalProperties: false,
          },
          output: {
            type: 'object',
            properties: {
              type: { type: 'string' },
              example: { type: 'object' },
            },
            required: ['type'],
          },
        },
        required: ['input'],
      },
    },
  };
}

// Paid data-QA purchase body (JSON form; multipart file_upload also works
// but the Bazaar example must be one concrete JSON body an agent can copy).
export function qaBazaarExtension() {
  return bazaarExtension({
    body: {
      file_name: 'contacts.csv',
      file_base64: 'ZW1haWwsbmFtZQpqYW5lQGFjbWUuY29tLEphbmUK',
    },
    bodySchema: {
      type: 'object',
      required: ['file_name', 'file_base64'],
      additionalProperties: false,
      properties: {
        file_name: { type: 'string', description: 'CSV or XLSX file name, e.g. contacts.csv.' },
        file_base64: { type: 'string', description: 'Base64-encoded CSV/XLSX file content.' },
        client_email: { type: 'string', format: 'email', description: 'Required for the trial tier only (once-per-customer limit).' },
      },
    },
    outputExample: { ok: true, order_id: 'example-order-id' },
  });
}
