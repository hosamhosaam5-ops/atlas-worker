// ATLAS Model Routing Intelligence (2025 top-10 gap #1, founder order
// 2027-01-01): ATLAS cannot run GPU inference at $0, so this product is
// NOT inference and never calls a model. It is a routing/pricing
// decision aid over a curated table of PUBLIC list prices: given a
// task shape, context need, and token volumes, it ranks models by
// estimated cost and names the cheapest fit, with provider source
// URLs. Prices change; every result carries as_of + verify note.

export const MODEL_PRICES_AS_OF = '2026-12-31';

// Indicative public list prices, USD per 1M tokens (input/output).
const MODELS = Object.freeze([
  { id: 'gpt-5', provider: 'OpenAI', input: 1.25, output: 10, context: 400000, tier: 'frontier', tasks: ['reasoning', 'coding', 'chat', 'extraction'], source: 'https://openai.com/api/pricing/' },
  { id: 'gpt-5-mini', provider: 'OpenAI', input: 0.25, output: 2, context: 400000, tier: 'mid', tasks: ['coding', 'chat', 'extraction', 'classification'], source: 'https://openai.com/api/pricing/' },
  { id: 'gpt-4.1', provider: 'OpenAI', input: 2, output: 8, context: 1000000, tier: 'frontier', tasks: ['coding', 'chat', 'extraction'], source: 'https://openai.com/api/pricing/' },
  { id: 'o4-mini', provider: 'OpenAI', input: 1.1, output: 4.4, context: 200000, tier: 'reasoning', tasks: ['reasoning', 'coding'], source: 'https://openai.com/api/pricing/' },
  { id: 'claude-opus-4-5', provider: 'Anthropic', input: 5, output: 25, context: 200000, tier: 'frontier', tasks: ['reasoning', 'coding', 'chat'], source: 'https://www.anthropic.com/pricing' },
  { id: 'claude-sonnet-4-5', provider: 'Anthropic', input: 3, output: 15, context: 200000, tier: 'frontier', tasks: ['coding', 'chat', 'extraction', 'reasoning'], source: 'https://www.anthropic.com/pricing' },
  { id: 'claude-haiku-4-5', provider: 'Anthropic', input: 1, output: 5, context: 200000, tier: 'mid', tasks: ['chat', 'extraction', 'classification', 'coding'], source: 'https://www.anthropic.com/pricing' },
  { id: 'gemini-2.5-pro', provider: 'Google', input: 1.25, output: 10, context: 1000000, tier: 'frontier', tasks: ['reasoning', 'coding', 'chat', 'extraction'], source: 'https://ai.google.dev/gemini-api/docs/pricing' },
  { id: 'gemini-2.5-flash', provider: 'Google', input: 0.3, output: 2.5, context: 1000000, tier: 'mid', tasks: ['chat', 'extraction', 'classification', 'coding'], source: 'https://ai.google.dev/gemini-api/docs/pricing' },
  { id: 'gemini-2.5-flash-lite', provider: 'Google', input: 0.1, output: 0.4, context: 1000000, tier: 'budget', tasks: ['classification', 'extraction', 'chat'], source: 'https://ai.google.dev/gemini-api/docs/pricing' },
  { id: 'deepseek-chat', provider: 'DeepSeek', input: 0.27, output: 1.1, context: 128000, tier: 'budget', tasks: ['chat', 'coding', 'extraction', 'classification'], source: 'https://api-docs.deepseek.com/quick_start/pricing' },
  { id: 'deepseek-reasoner', provider: 'DeepSeek', input: 0.55, output: 2.19, context: 128000, tier: 'reasoning', tasks: ['reasoning', 'coding'], source: 'https://api-docs.deepseek.com/quick_start/pricing' },
  { id: 'mistral-large', provider: 'Mistral', input: 2, output: 6, context: 128000, tier: 'frontier', tasks: ['chat', 'coding', 'extraction'], source: 'https://mistral.ai/pricing' },
  { id: 'mistral-small', provider: 'Mistral', input: 0.1, output: 0.3, context: 128000, tier: 'budget', tasks: ['classification', 'extraction', 'chat'], source: 'https://mistral.ai/pricing' },
  { id: 'llama-3.3-70b-groq', provider: 'Groq', input: 0.59, output: 0.79, context: 128000, tier: 'mid', tasks: ['chat', 'extraction', 'classification', 'coding'], source: 'https://groq.com/pricing' },
  { id: 'qwen3-235b', provider: 'Alibaba', input: 0.3, output: 1.2, context: 256000, tier: 'mid', tasks: ['chat', 'coding', 'extraction', 'reasoning'], source: 'https://www.alibabacloud.com/help/en/model-studio/models' },
]);

const TASKS = ['reasoning', 'coding', 'chat', 'extraction', 'classification'];

export function validateModelRouteInput(body) {
  const fail = (error, detail = {}) => ({ ok: false, error, ...detail });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('INVALID_JSON_BODY');
  const allowed = ['task', 'min_context_tokens', 'input_tokens_per_call', 'output_tokens_per_call', 'calls_per_month', 'max_cost_per_call_usd', 'tier'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) return fail('UNKNOWN_FIELDS', { fields: extra, message: 'Send {task, min_context_tokens, input_tokens_per_call, output_tokens_per_call, calls_per_month}. Not charged.' });
  const task = body.task ?? 'chat';
  if (!TASKS.includes(task)) return fail('INVALID_TASK', { message: 'task must be one of ' + TASKS.join(', ') + '. Not charged.' });
  const num = (v, d, max) => (v === undefined ? d : (Number.isFinite(v) && v >= 0 && v <= max ? v : null));
  const minContext = num(body.min_context_tokens, 0, 2000000);
  const inTok = num(body.input_tokens_per_call, 2000, 1000000);
  const outTok = num(body.output_tokens_per_call, 500, 200000);
  const calls = num(body.calls_per_month, 1000, 100000000);
  if ([minContext, inTok, outTok, calls].includes(null)) return fail('INVALID_NUMBERS', { message: 'Token/call numbers out of range. Not charged.' });
  if (body.tier !== undefined && !['budget', 'mid', 'frontier', 'reasoning'].includes(body.tier)) return fail('INVALID_TIER', { message: 'tier must be budget, mid, frontier, or reasoning. Not charged.' });
  if (body.max_cost_per_call_usd !== undefined && !(Number.isFinite(body.max_cost_per_call_usd) && body.max_cost_per_call_usd > 0)) return fail('INVALID_MAX_COST', { message: 'max_cost_per_call_usd must be a positive number. Not charged.' });
  return { ok: true, input: { task, min_context_tokens: minContext, input_tokens_per_call: inTok, output_tokens_per_call: outTok, calls_per_month: calls, tier: body.tier ?? null, max_cost_per_call_usd: body.max_cost_per_call_usd ?? null } };
}

export async function modelRoute(_fetchFn, input) {
  const ranked = MODELS
    .filter((m) => m.tasks.includes(input.task) && m.context >= input.min_context_tokens && (!input.tier || m.tier === input.tier))
    .map((m) => {
      const perCall = (input.input_tokens_per_call * m.input + input.output_tokens_per_call * m.output) / 1e6;
      return {
        model: m.id, provider: m.provider, tier: m.tier, context_tokens: m.context,
        input_usd_per_1m: m.input, output_usd_per_1m: m.output,
        est_cost_per_call_usd: Number(perCall.toFixed(6)),
        est_monthly_cost_usd: Number((perCall * input.calls_per_month).toFixed(2)),
        source_url: m.source,
      };
    })
    .filter((m) => input.max_cost_per_call_usd === null || m.est_cost_per_call_usd <= input.max_cost_per_call_usd)
    .sort((a, b) => a.est_cost_per_call_usd - b.est_cost_per_call_usd);
  if (!ranked.length) {
    return { ok: false, error: 'NO_MODEL_FITS', charged: false, message: 'No model in the curated table fits those constraints. Relax context, tier, or max cost. Nothing was charged.' };
  }
  return {
    ok: true,
    task: input.task,
    assumptions: { ...input },
    prices_as_of: MODEL_PRICES_AS_OF,
    recommendation: ranked[0],
    alternatives: ranked.slice(1, 8),
    models_considered: MODELS.length,
    note: 'Routing intelligence only: ATLAS does not run inference, proxy requests, or hold provider keys. Prices are indicative public list prices as of ' + MODEL_PRICES_AS_OF + '; verify on the provider pricing page before committing spend. Cached/batch discounts and negotiated rates are not modelled.',
  };
}

export function truncateModelRouteResult(result) {
  if (!result.ok) return result;
  return {
    ok: true, task: result.task, prices_as_of: result.prices_as_of,
    recommendation: result.recommendation,
    alternatives: result.alternatives.slice(0, 2),
    note: 'Free preview: cheapest fit + 2 alternatives. The paid model_route operation (0.002 USDC/call) returns up to 8 ranked alternatives with monthly estimates. Routing intelligence only, not inference.',
  };
}
