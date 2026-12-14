// Production verification: test suite green; deploy current main.
// ATLAS Worker — M2: Telegram webhook (receive + log only) + async CEO pipeline.
// The webhook NEVER runs CEO reasoning synchronously: it inserts into event_log
// (idempotency at DB level) and defers heavy processing via ctx.waitUntil.
// AI_PROVIDER=MOCK by default — zero external AI calls in M2.

// @ts-ignore — JS module without declaration file (Worker bundler resolves it)
import { processUpdate } from './ceo/pipeline.js';
// @ts-ignore
import { handleChatGptBridge } from './bridges/chatgpt.js';
// @ts-ignore
import { handleSiweBridge } from './bridges/siwe.js';
// @ts-ignore
import { handleBountyBookAuth } from './bridges/bountybook.js';
// @ts-ignore
import { ensureCommercialSchema, listProducts, upsertProduct, createQuote, requestFinancialApproval, decideFinancialApproval, listFinancialApprovals } from './commercial/control.js';
// @ts-ignore
import { runCommercialIntegration } from './commercial/testHarness.js';
// @ts-ignore
import { processOrder, extractCSV, extractXLSX, markSettlementReview } from './orders/intake.js';
import { recoverStaleX402Payments } from './orders/x402-recovery.js';
import { sendX402SettlementReviewAlert } from './orders/x402-recovery-alert.js';
// @ts-ignore
import { ensureOrderSchema } from './orders/schema.js';
// @ts-ignore
import { runDailyReport } from './crons/dailyReport.js';
// @ts-ignore
import { runRevenueWatch } from './crons/revenueWatch.js';
// @ts-ignore
import { runTelegraphMonitor } from './crons/telegraphMonitor.js';
// @ts-ignore
import { getTelegramProvider } from './core/outbox.js';
import { sendCriticalOpsAlert } from './core/critical-alerts.js';
import { handleTelegramSmokeTest } from './core/telegram-smoke-test.js';
// @ts-ignore
import { BASE_USDC_CONTRACT } from './core/money.js';
// @ts-ignore
import { telegramFounderGate } from './core/founder-gate.js';
// @ts-ignore
import { sendDnsExitSmtp } from './orders/dnsexit-smtp.js';
// Autonomy foundation: capability registry, bounded execution, trust boundary, reputation.
// @ts-ignore
import { ensureAutonomySchema, listCapabilities, registerCapability, getPolicy, checkBudget, autonomySnapshot } from './autonomy/registry.js';
// @ts-ignore
import { sanitizeExternalInput, authorizeAction, validateMarketplaceLead } from './autonomy/policy.js';
// @ts-ignore
import { acquisitionCycle, discoverCapabilities, scanAgentDemand, selectLLMRoute } from './autonomy/engine.js';
// @ts-ignore
import { agentCard, createWebhook, listWebhooks, discoverAgentMarketplaces, prepareOffer, negotiateOffer, productIntelligence, x402Requirements, handleA2A, verifyA2ATaskCapability } from './autonomy/p1.js';
// P2 growth: bounded acquisition intelligence, machine-readable discovery assets, referrals.
// @ts-ignore
import { ensureGrowthAssets, getGrowthAsset, runGrowthCycle, growthSnapshot, trackReferral } from './autonomy/p2.js';
// P3 trust + agent commerce lifecycle.
// @ts-ignore
import { commerceManifest, trustSnapshot, createCommerceSession, advanceCommerceSession, commerceSnapshot } from './autonomy/p3.js';
import OAuthProvider, { insufficientScope } from '@cloudflare/workers-oauth-provider';
import { handleAccessRequest } from './mcp/access-handler.ts';
// @ts-ignore — Cloudflare Browser Run control module
import { handleBrowserControl } from './mcp/browser-control.js';
// @ts-ignore
import { assertFounderCanActivateProduct, assertFounderIdentity } from './mcp/authorization.js';
// @ts-ignore
import { isLocalX402TestMode } from './core/runtimeFlags.js';
// @ts-ignore
import { getPaidOfferReadinessError } from './core/paidOfferReadiness.js';
// @ts-ignore
import { normalizeActiveCommerceManifestRequest } from './core/commerceManifestGuard.js';

interface Env {
  DB: D1Database;
  AI: Ai;
  BROWSER: Fetcher;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  AI_MOCK_SCENARIO?: string;
  BRAVE?: string;
  TAVILY_API_KEY?: string;
  TELEGRAM_PROVIDER?: string;
  EMAIL_PROVIDER?: string;
  DELIVERY_PROVIDER?: string;
  EMAIL_MOCK_SCENARIO?: string;
  EMAIL_FROM?: string;
  DNS_EXIT_SMTP_HOST?: string;
  DNS_EXIT_SMTP_PORT?: string;
  DNS_EXIT_SMTP_USERNAME?: string;
  DNS_EXIT_SMTP_PASSWORD?: string;
  SMTP_TEST_TOKEN?: string;
  PAYMENT_MOCK_SCENARIO?: string;
  PAYMENT_PROVIDER?: string;
  OPENROUTER_API_KEY?: string;
  ORDER_WEBHOOK_SECRET?: string;
  RECOVERY_STALE_MINUTES?: string;
  PROCESS_SYNC?: string; // '1' for local tests: run pipeline inline and return its result
  DEV_MODE?: string;     // '1' for local tests only: enables /dev/* inspection endpoints. NEVER set in production.
  OAUTH_KV: KVNamespace;
  ACCESS_CLIENT_ID: string;
  ACCESS_CLIENT_SECRET: string;
  ACCESS_TOKEN_URL: string;
  ACCESS_AUTHORIZATION_URL: string;
  ACCESS_JWKS_URL: string;
  OPENROUTER_FREE_MODEL?: string;
  GITHUB_MODELS_TOKEN?: string;
  GITHUB_MODELS_MODEL?: string;
  CHATGPT_BRIDGE_SECRET?: string;
  ATLAS_ORIGIN?: string;
  FOUNDER_CHAT_ID?: string;
  FOUNDER_OAUTH_SUB?: string;
  ATLAS_WALLET_ADDRESS?: string;
  ATLAS_GIT_SHA?: string;
  X402_FACILITATOR_URL?: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

// Emit safe, structured diagnostics for x402 route responses with HTTP 503.
// Never include request bodies, payment signatures, wallet values, or facilitator payloads.
function logX402Route503(
  request: Request,
  errorCode: string,
  fields: Record<string, string | number | boolean | null> = {},
) {
  console.warn(JSON.stringify({
    event: "atlas_x402_route_503",
    error_code: errorCode,
    method: request.method,
    path: new URL(request.url).pathname,
    ray_id: request.headers.get("cf-ray"),
    ...fields,
  }));
}

// Fail closed for every public discovery surface when the paid offer is paused
// or its status cannot be read.
async function atlasOfferIsActive(db: D1Database, env: any, requestUrl: string): Promise<boolean> {
  // A mock readiness bypass is possible only for an explicitly flagged loopback request.
  if (!isLocalX402TestMode(env, requestUrl) && getPaidOfferReadinessError(env)) return false;
  try {
    const p = await db.prepare("SELECT status,price_usdc FROM products WHERE product_id=?").bind("atlas_ai_data_qa_v1").first() as any;
    return !!p && String(p.status) === "ACTIVE" && Number(p.price_usdc) === 15;
  } catch { return false; }
}
function pausedAgentCard(origin: string) {
  const card: any = agentCard(origin);
  card.description = "ATLAS is operational, but its paid data-QA offer is paused. No paid order should be submitted.";
  card.skills = [];
  card.capabilities = { streaming: false, pushNotifications: false, extensions: [] };
  return card;
}

async function handleAtlasMcp(request: Request, env: Env, ctx: ExecutionContext & { readonly auth?: { scope?: string[]; audience?: string }; readonly props?: Record<string, unknown> }) {
  const json=(data:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json",...headers}});
  if(request.method!=="POST")return json({jsonrpc:"2.0",error:{code:-32000,message:"Method Not Allowed"}},405,{Allow:"POST"});
  let msg:any;try{msg=await request.json();}catch{return json({jsonrpc:"2.0",error:{code:-32700,message:"Parse error"}},400);}
  const id=msg&&Object.prototype.hasOwnProperty.call(msg,"id")?msg.id:null;const result=(payload:any)=>json({jsonrpc:"2.0",id,...payload},200,{"MCP-Protocol-Version":"2025-03-26"});
  if(!msg||msg.jsonrpc!=="2.0")return result({error:{code:-32600,message:"Invalid Request"}});
  const authScopes=Array.isArray(ctx?.auth?.scope)?ctx.auth.scope:[];
  const requireScope=(scope:string)=>{
    if(authScopes.includes(scope)) return null;
    if(ctx?.auth?.audience) return insufficientScope(ctx.auth as any,[scope]);
    return json({jsonrpc:"2.0",id,error:{code:-32001,message:"insufficient_scope",required_scope:scope}},403,{"WWW-Authenticate":`Bearer error="insufficient_scope", scope="${scope}"`});
  };
  if(msg.method==="tools/list"){
    const denied=requireScope("mcp:read"); if(denied) return denied;
  }

  if(msg.method==="initialize")return result({result:{protocolVersion:"2025-03-26",capabilities:{tools:{listChanged:false}},serverInfo:{name:"ATLAS Cloudflare",version:"2.1.0"}}});
  if(msg.method==="notifications/initialized")return new Response(null,{status:202});
  if(msg.method==="ping")return result({result:{}});
  if(msg.method==="tools/list")return result({result:{tools:[
   {name:"health",description:"Read ATLAS Worker health and provider status.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"read_state",description:"Read ATLAS execution state from D1.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{limit:{type:"integer",minimum:1,maximum:200}},additionalProperties:false}},
   {name:"read_tables",description:"Read ATLAS CEO memory and operational table counts.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{memory_limit:{type:"integer",minimum:1,maximum:100}},additionalProperties:false}},
   {name:"read_workflow_metadata",description:"Read ATLAS Worker and MCP metadata.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"read_events",description:"Read Telegram/bridge event log metadata for safe recovery diagnostics. Payload bodies are never returned.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{source:{type:["string","null"]},status:{type:["string","null"]},limit:{type:"integer",minimum:1,maximum:100}},additionalProperties:false}},
   {name:"write_state",description:"Upsert up to 100 validated execution-state rows.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{rows:{type:"array",maxItems:100}},required:["rows"],additionalProperties:false}},
   {name:"write_memory",description:"Append up to 100 validated CEO memory rows.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{rows:{type:"array",maxItems:100}},required:["rows"],additionalProperties:false}},
   {name:"list_products",description:"List ATLAS products. Drafts require explicit include_drafts.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{include_drafts:{type:"boolean"}},additionalProperties:false}},
   {name:"upsert_product",description:"Create or update a product. Default status is DRAFT; no launch or payment occurs.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{product_id:{type:"string"},name:{type:"string"},description:{type:"string"},unit:{type:"string"},price_usdc:{type:"number"},pricing_mode:{type:"string"},status:{type:"string"}},required:["product_id","name","description"],additionalProperties:false}},
   {name:"create_quote",description:"Create a founder-controlled quote for an ACTIVE product or standalone client.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{client_email:{type:"string"},agreed_amount:{type:"number"},note:{type:"string"},product_id:{type:["string","null"]}},required:["client_email","agreed_amount"],additionalProperties:false}},
   {name:"request_financial_approval",description:"Create a PENDING founder financial approval record. It never moves funds.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{order_id:{type:["string","null"]},quote_id:{type:["integer","null"]},action:{type:"string"},amount_usdc:{type:["number","null"]},requested_by:{type:"string"},reason:{type:"string"}},required:["action"],additionalProperties:false}},
   {name:"decide_financial_approval",description:"Record a founder approval decision (APPROVED or REJECTED). Identity is derived server-side from the authenticated OAuth subject; client-supplied decided_by is not accepted.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{approval_id:{type:"string"},status:{type:"string",enum:["APPROVED","REJECTED"]},reason:{type:"string"}},required:["approval_id","status"],additionalProperties:false}},
   {name:"list_capabilities",description:"List ATLAS capability registry entries and health metadata.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{kind:{type:"string"},limit:{type:"integer",minimum:1,maximum:200}},additionalProperties:false}},
   {name:"autonomy_snapshot",description:"Read the bounded autonomy snapshot: capabilities, policy, identity, and demand signals.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"get_autonomy_policy",description:"Read ATLAS autonomous execution guardrails.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"check_autonomy_budget",description:"Check whether a proposed autonomous workload stays within ATLAS execution limits.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{tool_calls:{type:"integer"},retries:{type:"integer"},execution_seconds:{type:"number"},external_requests:{type:"integer"},build_iterations:{type:"integer"},outbound_spend_usdc:{type:"number"}},additionalProperties:false}},
   {name:"discover_capabilities",description:"Read-only discovery and health probe of configured free-first capabilities and agent-native services.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"scan_agent_demand",description:"Read-only scan for public agent-native demand signals; never applies, messages, pays, or creates an order.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"acquisition_cycle",description:"Run the bounded autonomous acquisition discovery cycle: capability discovery plus public demand scan.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"select_llm_route",description:"Select currently available free-first LLM routes without invoking a provider.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{preferFree:{type:"boolean"}},additionalProperties:false}},
   {name:"list_financial_approvals",description:"List financial approval records and lifecycle states.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{status:{type:["string","null"]},limit:{type:"integer"}},additionalProperties:false}},
   {name:"discover_agent_marketplaces",description:"Probe public agent marketplaces. Never authenticates, applies, messages, or spends.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"prepare_offer",description:"Prepare a bounded offer from a qualified demand signal. External sending is never attempted.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{signal_id:{type:"integer"},price_usdc:{type:"number"},message:{type:"string"}},required:["signal_id"],additionalProperties:false}},
   {name:"negotiate_offer",description:"Calculate a bounded midpoint proposal; founder quote remains required.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{action_key:{type:"string"},counter_price_usdc:{type:"number"}},required:["action_key","counter_price_usdc"],additionalProperties:false}},
   {name:"product_intelligence",description:"Read demand, product, and order signals to recommend reuse before building.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"create_agent_webhook",description:"Register an HTTPS webhook for agent lifecycle events.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{agent_id:{type:"string"},url:{type:"string"},events:{type:"array"}},required:["agent_id","url"],additionalProperties:false}},
   {name:"list_agent_webhooks",description:"List registered agent webhooks.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{agent_id:{type:"string"}},additionalProperties:false}},
   {name:"growth_snapshot",description:"Read P2 growth runs, qualified actions, demand signals, partner discovery, and referral metrics.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"run_growth_cycle",description:"Run the bounded P2 growth cycle: public demand discovery, lead preparation, A2A partner discovery, and machine-readable acquisition assets. No outbound messages, applications, purchases, or spending.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"trust_snapshot",description:"Read verified ATLAS service trust metrics derived from real order and reputation records; no customer PII is returned.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"commerce_manifest",description:"Read the machine-readable ATLAS agent commerce lifecycle and payment safety contract.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{product_id:{type:"string"},price_usdc:{type:"number"}},additionalProperties:false}},
   {name:"commerce_snapshot",description:"Read agent commerce session stages and verified trust metrics.",securitySchemes:[{type:"oauth2",scopes:["mcp:read"]}],inputSchema:{type:"object",properties:{},additionalProperties:false}},
   {name:"create_commerce_session",description:"Start an inbound agent commerce session at DISCOVER. No payment or outbound action occurs.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{agent_id:{type:"string"},product_id:{type:"string"}},additionalProperties:false}},
   {name:"advance_commerce_session",description:"Advance one bounded commerce lifecycle stage. This records state only and never sends funds.",securitySchemes:[{type:"oauth2",scopes:["mcp:write"]}],inputSchema:{type:"object",properties:{session_id:{type:"string"},stage:{type:"string"},quote_id:{type:["integer","null"]},payment_ref:{type:["string","null"]},order_id:{type:["string","null"]}},required:["session_id","stage"],additionalProperties:false}},
   {name:"run_commercial_integration",description:"Run a real D1-backed order/quote/payment-gate/QA/delivery/idempotency/recovery integration suite using only MOCK payment and email adapters. Defaults to the active commercial catalog product when product_id is omitted; an explicit product_id may target another ACTIVE product.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{product_id:{type:"string"}},additionalProperties:false}},
   {name:"replay_pending_events",description:"Explicitly replay one durably logged Telegram event stuck in PENDING. Atomic claim; no payment execution is performed by this tool itself.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{event_id:{type:"integer",minimum:1}},required:["event_id"],additionalProperties:false}},
   {name:"execute_ceo",description:"Execute an ATLAS CEO request through the authenticated production bridge.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{founder_message:{type:"string",minLength:1,maxLength:20000},message_id:{type:"integer"}},required:["founder_message","message_id"],additionalProperties:false}},
   {name:"browser_control",description:"Founder-only bounded browser control using Cloudflare Browser Run. Navigate, click, fill forms, press keys, select options, wait briefly, and inspect the current page. Three short launches per UTC day; HTTPS public sites only.",securitySchemes:[{type:"oauth2",scopes:["mcp:execute"]}],inputSchema:{type:"object",properties:{url:{type:"string",format:"uri"},actions:{type:"array",maxItems:6,items:{type:"object",properties:{type:{type:"string",enum:["navigate","click","fill","press","select","wait","inspect"]},url:{type:"string"},selector:{type:"string"},value:{type:"string"},key:{type:"string"},ms:{type:"integer",minimum:0,maximum:3000}},required:["type"],additionalProperties:false}}},required:["url"],additionalProperties:false}}
  ]}});
  if(msg.method!=="tools/call")return result({error:{code:-32601,message:"Method not found"}});
  const name=msg.params?.name,args=msg.params?.arguments||{};let out:any;
  const requiredScopeByTool:any={
    health:"mcp:read",read_state:"mcp:read",read_tables:"mcp:read",read_workflow_metadata:"mcp:read",read_events:"mcp:read",list_capabilities:"mcp:read",autonomy_snapshot:"mcp:read",get_autonomy_policy:"mcp:read",check_autonomy_budget:"mcp:read",select_llm_route:"mcp:read",
    discover_capabilities:"mcp:execute",scan_agent_demand:"mcp:execute",acquisition_cycle:"mcp:execute",trust_snapshot:"mcp:read",commerce_manifest:"mcp:read",commerce_snapshot:"mcp:read",create_commerce_session:"mcp:write",advance_commerce_session:"mcp:write",
    list_products:"mcp:read",list_financial_approvals:"mcp:read",
    write_state:"mcp:write",write_memory:"mcp:write",upsert_product:"mcp:write",create_quote:"mcp:write",
    request_financial_approval:"mcp:write",decide_financial_approval:"mcp:write",
    run_commercial_integration:"mcp:execute",discover_agent_marketplaces:"mcp:execute",prepare_offer:"mcp:execute",negotiate_offer:"mcp:execute",product_intelligence:"mcp:read",create_agent_webhook:"mcp:write",list_agent_webhooks:"mcp:read",growth_snapshot:"mcp:read",run_growth_cycle:"mcp:execute",replay_pending_events:"mcp:execute",execute_ceo:"mcp:execute",browser_control:"mcp:execute"
  };
  const requiredScope=requiredScopeByTool[name];
  if(!requiredScope)return result({error:{code:-32602,message:"Unknown tool"}});
  const denied=requiredScope==="mcp:read"?requireScope("mcp:read"):requireScope(requiredScope);
  if(denied)return denied;
  try{
   if(name==="health"){await ensureAutonomySchema(env.DB);let db="unknown";try{await env.DB.prepare("SELECT 1").first();db="ok";}catch{}out={ok:db==="ok",service:"atlas-worker",db,ai_provider:env.AI_PROVIDER||"MOCK",ai_model:env.AI_MODEL||null,telegram:env.TELEGRAM_PROVIDER||"MOCK"};}
   else if(name==="read_state"){const limit=Math.min(200,Math.max(1,Number(args.limit||50)));const q=await env.DB.prepare("SELECT idempotency_key,record_kind,correlation_id,request_id,entity_type,entity_id,action_id,tool,status,progress,error_code,attempt_count,delivery_state,message_key,expires_at,created_at,updated_at FROM execution_state ORDER BY updated_at DESC LIMIT ?").bind(limit).all();out={rows:q.results||[]};}
   else if(name==="read_events"){const limit=Math.min(100,Math.max(1,Number(args.limit||50)));const where:string[]=[];const binds:any[]=[];if(args.source!==undefined&&args.source!==null){where.push("source=?");binds.push(String(args.source));}if(args.status!==undefined&&args.status!==null){where.push("status=?");binds.push(String(args.status));}const sql="SELECT id,source,external_id,status,error,created_at FROM event_log "+(where.length?"WHERE "+where.join(" AND "):"")+" ORDER BY id DESC LIMIT ?";binds.push(limit);const q=await env.DB.prepare(sql).bind(...binds).all();out={rows:q.results||[]};}else if(name==="read_tables"){const limit=Math.min(100,Math.max(1,Number(args.memory_limit||20)));const memory=await env.DB.prepare("SELECT id,category,content,created_at FROM ceo_memory ORDER BY id DESC LIMIT ?").bind(limit).all();const counts:any={};await ensureCommercialSchema(env.DB);for(const t of ["event_log","execution_state","ceo_memory","delivery_outbox","bridge_audit","products","financial_approvals","order_quotes","order_ledger","capabilities","agent_identity","reputation_events","demand_signals"]){try{const row:any=await env.DB.prepare("SELECT COUNT(*) AS count FROM "+t).first();counts[t]=Number(row?.count||0);}catch{counts[t]=null;}}const autonomy=await autonomySnapshot(env.DB);out={counts,ceo_memory:memory.results||[],autonomy:{capabilities:autonomy.capabilities,policy:autonomy.policy,identity:autonomy.identity,demand_signals:autonomy.demand_signals}};}
   else if(name==="list_capabilities"){out={capabilities:await listCapabilities(env.DB,args)};}
   else if(name==="autonomy_snapshot"){out=await autonomySnapshot(env.DB);}
   else if(name==="get_autonomy_policy"){out=await getPolicy(env.DB);}
   else if(name==="check_autonomy_budget"){out=await checkBudget(env.DB,args);}
   else if(name==="select_llm_route"){out={routes:selectLLMRoute(env,{preferFree:args.preferFree!==false})};}
   else if(name==="discover_capabilities"){out=await discoverCapabilities(env.DB);}
   else if(name==="scan_agent_demand"){out=await scanAgentDemand(env.DB);}
   else if(name==="acquisition_cycle"){out=await acquisitionCycle(env.DB);}
   else if(name==="read_workflow_metadata")out={service:"ATLAS Cloudflare Worker",bridge:"/bridge/chatgpt",mcp:"/mcp",mcp_mode:"READ_WRITE_EXECUTE",mcp_transport:"Streamable HTTP",auth:"OAuth 2.1 via Cloudflare Access"};
   else if(name==="write_state"){if(!Array.isArray(args.rows)||args.rows.length>100)throw new Error("INVALID_STATE_ROWS");let written=0;for(const row of args.rows){if(!row||!row.idempotency_key)throw new Error("INVALID_STATE_ROW");if(String(row.record_kind||"").toLowerCase()==="approval"||String(row.entity_type||"").toLowerCase()==="approval")throw new Error("APPROVAL_STATE_FORBIDDEN");const payload=row.payload_json!==undefined?String(row.payload_json):JSON.stringify(row.payload??{});await env.DB.prepare("INSERT INTO execution_state (idempotency_key,record_kind,correlation_id,request_id,entity_type,entity_id,action_id,tool,status,progress,payload_json,error_code,attempt_count,delivery_state,message_key,chunk_index,expires_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(idempotency_key) DO UPDATE SET status=excluded.status,payload_json=excluded.payload_json,updated_at=datetime('now')").bind(String(row.idempotency_key),row.record_kind??null,row.correlation_id??null,row.request_id??null,row.entity_type??null,row.entity_id??null,row.action_id??null,row.tool??null,row.status??null,row.progress??null,payload,row.error_code??null,row.attempt_count??0,row.delivery_state??null,row.message_key??null,row.chunk_index??null,row.expires_at??null).run();written++;}out={written};}
   else if(name==="write_memory"){if(!Array.isArray(args.rows)||args.rows.length>100)throw new Error("INVALID_MEMORY_ROWS");for(const row of args.rows){if(!row||!String(row.content||"").trim())throw new Error("INVALID_MEMORY_ROW");await env.DB.prepare("INSERT INTO ceo_memory (category,content) VALUES (?,?)").bind(String(row.category||"fact"),String(row.content)).run();}out={written:args.rows.length};}
   else if(name==="list_products"){out={products:await listProducts(env.DB,args.include_drafts===true)};}
   else if(name==="upsert_product"){assertFounderCanActivateProduct(args,ctx,env);out=await upsertProduct(env.DB,args);}
   else if(name==="create_quote"){out=await createQuote(env.DB,args);}
   else if(name==="request_financial_approval"){out=await requestFinancialApproval(env.DB,args);}
   else if(name==="decide_financial_approval"){
    const oauthSub=String((ctx as any)?.props?.login || (ctx as any)?.props?.sub || (ctx as any)?.props?.userId || "").trim();
    const founderOauthSub=String(env.FOUNDER_OAUTH_SUB || "").trim();
    if(!oauthSub || !founderOauthSub || oauthSub!==founderOauthSub) throw new Error("FOUNDER_IDENTITY_REQUIRED");
    out=await decideFinancialApproval(env.DB,{...args,decided_by:oauthSub});
   }
   else if(name==="list_financial_approvals"){out={approvals:await listFinancialApprovals(env.DB,args)};}
   else if(name==="discover_agent_marketplaces"){out=await discoverAgentMarketplaces(env.DB);}
   else if(name==="prepare_offer"){out=await prepareOffer(env.DB,args);}
   else if(name==="negotiate_offer"){out=await negotiateOffer(env.DB,args);}
   else if(name==="product_intelligence"){out=await productIntelligence(env.DB);}
   else if(name==="create_agent_webhook"){out=await createWebhook(env.DB,args);}
   else if(name==="list_agent_webhooks"){out={webhooks:await listWebhooks(env.DB,args)};}
   else if(name==="growth_snapshot"){out=await growthSnapshot(env.DB);}
   else if(name==="run_growth_cycle"){out=await runGrowthCycle(env.DB,new URL(request.url).origin);}
   else if(name==="trust_snapshot"){out=await trustSnapshot(env.DB);}
   else if(name==="commerce_manifest"){
    const manifestOrigin=new URL(request.url).origin;
    if(!await atlasOfferIsActive(env.DB,env)){
     out={schema_version:"atlas.commerce.v1",provider:"ATLAS",audience:"AI agents and agent systems",product_id:"atlas_ai_data_qa_v1",offer_status:"PAUSED",pricing:null,protocols:{mcp:manifestOrigin+"/mcp",a2a:manifestOrigin+"/a2a"},payment:null,safety:{outbound_spend_usdc:0,external_outreach:"FOUNDER_CONTROLLED",automatic_payouts:false}};
    }else out=commerceManifest(manifestOrigin,{
     ...normalizeActiveCommerceManifestRequest(args),
     wallet:env.ATLAS_WALLET_ADDRESS
    });
   }
   else if(name==="commerce_snapshot"){out=await commerceSnapshot(env.DB);}
   else if(name==="create_commerce_session"){out=await createCommerceSession(env.DB,args);}
   else if(name==="advance_commerce_session"){out=await advanceCommerceSession(env.DB,args);}
   else if(name==="run_commercial_integration"){out=await runCommercialIntegration(env.DB,env,{product_id:args.product_id || "atlas_ai_data_qa_v1"});}
   else if(name==="replay_pending_events"){out=await replayPendingTelegramEvent(env,Number(args.event_id));}
   else if(name==="execute_ceo"){const secret=env.CHATGPT_BRIDGE_SECRET;if(!secret)throw new Error("CHATGPT_BRIDGE_NOT_CONFIGURED");const r2=new Request(new URL("/bridge/chatgpt",request.url),{method:"POST",headers:{"content-type":"application/json","x-atlas-bridge-key":secret},body:JSON.stringify({operation:"execute_ceo",founder_message:args.founder_message,message_id:Number(args.message_id)})});const rr=await handleChatGptBridge(r2,env);const body=await rr.json();if(!rr.ok)throw new Error(String(body?.status||"EXECUTE_CEO_FAILED"));out=body;}
   else if(name==="browser_control"){assertFounderIdentity(ctx,env);out=await handleBrowserControl(env,args);}
   else return result({error:{code:-32602,message:"Unknown tool"}});
  }catch(err:any){return result({result:{isError:true,content:[{type:"text",text:String(err?.message||err).slice(0,2000)}]}});}
  return result({result:{content:[{type:"text",text:JSON.stringify(out)}],structuredContent:out}});
}


// Recovery tool: explicitly replay one Telegram event that was durably logged but not completed.
// Claim is atomic so the same event cannot be replayed concurrently by two callers.
async function replayPendingTelegramEvent(env: Env, eventId: number) {
  const id = Number(eventId);
  if (!Number.isInteger(id) || id < 1) throw new Error('INVALID_EVENT_ID');
  const row: any = await env.DB.prepare("SELECT id, source, status, payload_json FROM event_log WHERE id=?").bind(id).first();
  if (!row) throw new Error('EVENT_NOT_FOUND');
  if (String(row.source) !== 'telegram') throw new Error('EVENT_SOURCE_NOT_TELEGRAM');
  if (String(row.status) !== 'PENDING') return { event_id: id, status: row.status, replayed: false };
  const claim = await env.DB.prepare("UPDATE event_log SET status='PROCESSING', error=NULL WHERE id=? AND status='PENDING'").bind(id).run();
  if (Number(claim.meta?.changes || 0) !== 1) return { event_id: id, status: 'NOT_CLAIMED', replayed: false };
  let update: any;
  try {
    update = JSON.parse(String(row.payload_json || '{}'));
  } catch (e: any) {
    await env.DB.prepare("UPDATE event_log SET status='PIPELINE_ERROR', error=? WHERE id=?").bind('INVALID_EVENT_PAYLOAD', id).run();
    throw new Error('INVALID_EVENT_PAYLOAD');
  }
  const timings: Record<string, number> = {};
  try {
    const result = await processUpdate(env, update, id, timings);
    return { event_id: id, replayed: true, pipeline: result, timings };
  } catch (e: any) {
    const error = String(e?.message || e);
    await env.DB.prepare("UPDATE event_log SET status='PIPELINE_ERROR', error=? WHERE id=? AND status='PROCESSING'").bind(error, id).run();
    return { event_id: id, replayed: true, pipeline: { outcome: 'PIPELINE_ERROR', error }, timings };
  }
}

const mcpOAuth = new OAuthProvider({
  resourceMetadata: { resource: "https://atlas-worker.hosamhosaam5.workers.dev/mcp", authorization_servers: ["https://atlas-worker.hosamhosaam5.workers.dev"], scopes_supported: ["mcp:read","mcp:write","mcp:execute"], bearer_methods_supported: ["header"], resource_name: "ATLAS MCP" },
  apiHandler: { fetch: handleAtlasMcp },
  apiRoute: "/mcp",
  authorizeEndpoint: "/authorize",
  clientRegistrationEndpoint: "/register",
  defaultHandler: { fetch: handleAccessRequest as any },
  tokenEndpoint: "/token",
  scopesSupported: ["mcp:read","mcp:write","mcp:execute"],
  clientIdMetadataDocumentEnabled: false,
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
    const pathname = new URL(request.url).pathname;
    // Initialize additive autonomy tables on first request; migration remains the canonical schema artifact.
    try { await ensureAutonomySchema(env.DB); } catch (e) { console.error('AUTONOMY_SCHEMA_INIT_FAILED', String(e)); }
    const origin = new URL(request.url).origin;
    if (pathname === "/.well-known/agent-card.json") {
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      return new Response(JSON.stringify(active ? agentCard(origin) : pausedAgentCard(origin)),{headers:{"content-type":"application/json","cache-control":"no-store"}});
    }
    if (pathname === "/catalog.json" && request.method === "GET") {
      if (!await atlasOfferIsActive(env.DB, env, request.url)) return json({ schema_version:"atlas.catalog.v1", provider:"ATLAS", offer_status:"PAUSED", products:[], message:"No paid offers are currently available." },200);
      await ensureGrowthAssets(env.DB,origin); const a=await getGrowthAsset(env.DB,"catalog.json");
      return new Response(a?.content||"{}",{headers:{"content-type":"application/json","cache-control":"no-store"}});
    }
    // Agent-native x402 discovery: Agent402 crawls the origin-level manifest
    // before probing paid routes. Keep this public and free; it contains no secrets.
    if (pathname === "/.well-known/x402" && request.method === "GET") {
      if (!await atlasOfferIsActive(env.DB, env, request.url)) return json({ version:1, resources:[], offer_status:"PAUSED", instructions:"No paid ATLAS resource is currently available. Do not submit payment." },200);
      return json({
        version: 1,
        resources: [origin + "/x402/atlas_ai_data_qa_v1"],
        instructions: "ATLAS AI Agent Data QA & Transformation. Pay 15 USDC on Base via x402 v2, then submit client_email and one CSV/XLSX file to the resource endpoint."
      });
    }
    if (pathname === "/openapi.json" && request.method === "GET") {
      if (!await atlasOfferIsActive(env.DB, env, request.url)) return json({ openapi:"3.1.0", info:{title:"ATLAS API",version:"1.0.0",description:"Paid data-QA offer is paused; no paid endpoint is available."}, servers:[{url:origin}], paths:{} },200);
      return json({
        openapi: "3.1.0",
        info: {
          title: "ATLAS AI Agent Data QA & Transformation API",
          version: "1.0.0",
          description: "Machine-ready CSV/XLSX data cleaning and QA for AI agents. Payment is required through x402 v2 on the paid resource route."
        },
        servers: [{ url: origin }],
        paths: {
          "/x402/atlas_ai_data_qa_v1": {
            get: {
              summary: "Get x402 payment requirements",
              responses: { "402": { description: "Payment Required" } }
            },
            post: {
              summary: "Submit a dataset for paid QA and transformation",
              requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["client_email", "file_upload"], properties: { client_email: { type: "string", format: "email" }, file_upload: { type: "string", format: "binary" } } } } } },
              responses: { "200": { description: "Dataset processed and delivered" }, "402": { description: "Payment Required" } }
            }
          }
        }
      });
    }
    if (pathname === "/llms.txt" && request.method === "GET") {
      if (!await atlasOfferIsActive(env.DB, env, request.url)) return new Response("# ATLAS\n\nStatus: paid offer PAUSED. No paid data-QA service is currently available. Do not submit payment.\n",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
      await ensureGrowthAssets(env.DB,origin); const a=await getGrowthAsset(env.DB,"llms.txt");
      return new Response(a?.content||"# ATLAS",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    }
    if (pathname === "/robots.txt" && request.method === "GET") return new Response("User-agent: *\nAllow: /\nAllow: /.well-known/\nAllow: /catalog.json\nAllow: /llms.txt\nDisallow: /dev/\nDisallow: /bridge/\nDisallow: /webhook/\n", {headers:{"content-type":"text/plain"}});
    if (pathname.startsWith("/r/") && request.method === "GET") { const code=decodeURIComponent(pathname.slice(3)).slice(0,100); await trackReferral(env.DB,{code,path:pathname,user_agent:request.headers.get("user-agent"),source:request.headers.get("referer")}); return Response.redirect(origin+"/catalog.json?ref="+encodeURIComponent(code),302); }
    if (pathname === "/a2a" && request.method === "GET" && !await atlasOfferIsActive(env.DB, env, request.url)) return new Response(JSON.stringify(pausedAgentCard(origin)),{headers:{"content-type":"application/json","cache-control":"no-store"}});
    if (pathname === "/a2a") return handleA2A(request,env);
    if (pathname === "/commerce.json" && request.method === "GET") {
      if (!await atlasOfferIsActive(env.DB, env, request.url)) return json({schema_version:"atlas.commerce.v1",provider:"ATLAS",audience:"AI agents and agent systems",offer_status:"PAUSED",pricing:null,protocols:{mcp:origin+"/mcp",a2a:origin+"/a2a"},payment:null,safety:{outbound_spend_usdc:0,external_outreach:"FOUNDER_CONTROLLED",automatic_payouts:false}});
      return json(commerceManifest(origin,{wallet:env.ATLAS_WALLET_ADDRESS}));
    }
    if (pathname === "/trust.json" && request.method === "GET") return json(await trustSnapshot(env.DB));
    if ((request.method === "GET" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1") {
      const localX402TestMode = isLocalX402TestMode(env as any, request.url);
      if (localX402TestMode) {
        // Test-only local route bootstrapping: production D1 schema remains managed by deployment migrations.
        await ensureOrderSchema(env.DB);
        await ensureCommercialSchema(env.DB);
        const testProduct = await env.DB.prepare("SELECT product_id FROM products WHERE product_id=?").bind("atlas_ai_data_qa_v1").first();
        if (!testProduct) await upsertProduct(env.DB,{product_id:"atlas_ai_data_qa_v1",name:"ATLAS AI Agent Data QA",description:"Synthetic route-test product",unit:"order",price_usdc:15,pricing_mode:"FIXED",status:"ACTIVE"});
      }
      // API/A2A delivery is only allowed for a task already claimed by /a2a and
      // whose payment proof matches the task-scoped capability hash in D1. A caller
      // cannot bypass the email delivery path by forging this header alone.
      const deliveryProvider = String(env.DELIVERY_PROVIDER || "EMAIL").trim().toUpperCase();
      const a2aTaskId = String(request.headers.get("x-atlas-a2a-task-id") || "").trim();
      const signatureForTask = String(request.headers.get("PAYMENT-SIGNATURE") || "").trim();
      let a2aTaskContextValid = false;
      if (request.method === "POST" && a2aTaskId && signatureForTask) {
        try { a2aTaskContextValid = await verifyA2ATaskCapability(env.DB, a2aTaskId, signatureForTask); } catch { a2aTaskContextValid = false; }
      }
      if (!localX402TestMode && deliveryProvider === "A2A" && request.method === "POST" && !a2aTaskContextValid) {
        return json({ ok: false, error: "A2A_TASK_CONTEXT_REQUIRED", message: "When API/A2A delivery is configured, submit work through the authenticated A2A task route." }, 403);
      }
      // Live payment challenges require real verification and delivery configuration.
      // The dual-flag local test mode is isolated and uses a mock facilitator.
      if (!localX402TestMode) {
        const readinessError = getPaidOfferReadinessError(env as any);
        if (readinessError) {
          logX402Route503(request, "X402_OFFER_NOT_READY", { product_id: "atlas_ai_data_qa_v1", dependency: "paid_offer_readiness" });
          return json({ ok: false, error: "X402_OFFER_NOT_READY", detail: readinessError }, 503);
        }
      }
      const wallet = String(env.ATLAS_WALLET_ADDRESS || "").trim();
      if (!wallet) {
        logX402Route503(request, "X402_WALLET_NOT_CONFIGURED", {
          product_id: "atlas_ai_data_qa_v1",
          wallet_configured: false,
        });
        return json({ ok: false, error: "X402_WALLET_NOT_CONFIGURED" }, 503);
      }
      const product = await env.DB.prepare("SELECT product_id,status,price_usdc FROM products WHERE product_id=?").bind("atlas_ai_data_qa_v1").first() as any;
      if (!product || String(product.status) !== "ACTIVE" || Number(product.price_usdc) !== 15) {
        logX402Route503(request, "X402_PRODUCT_NOT_READY", {
          product_id: "atlas_ai_data_qa_v1",
          product_status: product ? String(product.status) : "MISSING",
          price_matches: !!product && Number(product.price_usdc) === 15,
        });
        return json({ ok: false, error: "X402_PRODUCT_NOT_READY" }, 503);
      }
      const req = x402Requirements(origin, { wallet, asset: BASE_USDC_CONTRACT });
      const paymentRequirements = req.accepts[0];
      const paymentRequiredHeader = btoa(JSON.stringify(req));
      if (request.method === "GET") return new Response(JSON.stringify(req), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });

      // Parse and validate the paid resource request BEFORE settlement. A malformed
      // order must never cause a customer payment to be settled.
      let input: any = {};
      const ct = request.headers.get("content-type") || "";
      try {
        if (ct.includes("multipart/form-data")) {
          const form = await request.formData();
          const file = form.get("file_upload");
          input.client_email = form.get("client_email");
          input.__file_name = file && typeof file === "object" && "name" in file ? String(file.name) : String(form.get("file_name") || "upload.csv");
          if (file && typeof file === "object" && "arrayBuffer" in file) input.__file_bytes = new Uint8Array(await file.arrayBuffer());
        } else {
          const body: any = await request.json();
          input.client_email = body.client_email;
          input.__file_name = body.file_name || "upload.csv";
          if (body.file_base64) {
            const bin = atob(String(body.file_base64));
            input.__file_bytes = Uint8Array.from(bin, (c: string) => c.charCodeAt(0));
          }
        }
      } catch { return json({ ok: false, error: "bad request body" }, 400); }
      if ((!input.client_email && !(deliveryProvider === "A2A" && a2aTaskContextValid)) || !input.__file_bytes || !input.__file_name) return json({ ok: false, error: a2aTaskContextValid ? "file_upload/file_base64 is required" : "client_email and file_upload/file_base64 are required" }, 400);
      input.__delivery_mode = deliveryProvider === "A2A" && a2aTaskContextValid ? "A2A" : "EMAIL";
      const MAX_ORDER_FILE_BYTES = 1_400_000;
      if (input.__file_bytes.length > MAX_ORDER_FILE_BYTES) return json({ ok: false, error: "FILE_SIZE_LIMIT_EXCEEDED", max_bytes: MAX_ORDER_FILE_BYTES, received_bytes: input.__file_bytes.length }, 413);
      const ext = String(input.__file_name).toLowerCase().split(".").pop();
      if (!["csv","xlsx"].includes(ext || "")) return json({ok:false,error:"UNSUPPORTED_FILE_TYPE",supported:["csv","xlsx"]},415);
      try {
        const parsed = ext === "xlsx" ? await extractXLSX(input.__file_bytes) : extractCSV(input.__file_bytes);
        const usable = parsed.filter((r:any) => r && Object.values(r).some((v:any) => v !== null && v !== undefined && String(v).trim() !== ""));
        if (!usable.length) return json({ok:false,error:"EMPTY_DATASET"},400);
        if (parsed.length > 5000) return json({ok:false,error:"ROW_LIMIT_EXCEEDED",max_rows:5000,received_rows:parsed.length},413);
      } catch (e:any) {
        return json({ok:false,error:"INVALID_DATASET",detail:String(e?.message || e)},400);
      }

      const signatureHeader = request.headers.get("PAYMENT-SIGNATURE");
      if (!signatureHeader) return new Response(JSON.stringify({ ok: false, error: "PAYMENT-SIGNATURE header is required" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      let paymentPayload;
      try { paymentPayload = JSON.parse(atob(signatureHeader)); } catch { return new Response(JSON.stringify({ ok: false, error: "INVALID_PAYMENT_SIGNATURE" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } }); }
      if (paymentPayload?.x402Version !== 2 || !paymentPayload?.accepted || !paymentPayload?.payload) return new Response(JSON.stringify({ ok: false, error: "INVALID_PAYMENT_PAYLOAD" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      const accepted = paymentPayload.accepted;
      const requirementsMatch = String(accepted.scheme || "") === String(paymentRequirements.scheme)
        && String(accepted.network || "") === String(paymentRequirements.network)
        && String(accepted.asset || "").toLowerCase() === String(paymentRequirements.asset).toLowerCase()
        && String(accepted.payTo || "").toLowerCase() === String(paymentRequirements.payTo).toLowerCase()
        && String(accepted.amount || "") === String(paymentRequirements.amount);
      if (!requirementsMatch) return new Response(JSON.stringify({ ok: false, error: "PAYMENT_REQUIREMENTS_MISMATCH" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });

      const nonce = String(paymentPayload.payload?.authorization?.nonce || "").trim();
      if (!nonce) return new Response(JSON.stringify({ ok: false, error: "PAYMENT_NONCE_REQUIRED" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });

      // Idempotency is claimed before settlement. A unique D1 key prevents the same
      // EIP-3009 nonce from reaching /settle twice.
      const nonceKey = "x402_nonce|" + nonce;
      const nonceClaim = await env.DB.prepare(
        "INSERT INTO execution_state (idempotency_key,record_kind,status,payload_json,updated_at) VALUES (?,?,?,?,datetime('now')) ON CONFLICT(idempotency_key) DO NOTHING"
      ).bind(nonceKey, "x402_nonce", "SETTLEMENT_RESERVED", JSON.stringify({ nonce, product_id: "atlas_ai_data_qa_v1" })).run();
      if (Number(nonceClaim.meta?.changes || 0) !== 1) return json({ ok: false, error: "PAYMENT_NONCE_ALREADY_USED" }, 409);

      const facilitator = String(env.X402_FACILITATOR_URL || "https://facilitator.openx402.ai").replace(/\/$/, "");
      const facilitatorBody = JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements });
      let verifyResponse;
      try { verifyResponse = await fetch(facilitator + "/verify", { method: "POST", headers: { "content-type": "application/json" }, body: facilitatorBody, signal: AbortSignal.timeout(15000) }); } catch (e) {
        await env.DB.prepare("DELETE FROM execution_state WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'").bind(nonceKey).run();
        logX402Route503(request, "X402_VERIFY_UNAVAILABLE", {
          product_id: "atlas_ai_data_qa_v1",
          dependency: "x402_facilitator",
          phase: "verify",
          failure_kind: "fetch_exception",
        });
        return json({ ok: false, error: "X402_VERIFY_UNAVAILABLE", detail: String(e?.message || e) }, 503);
      }
      let verifyData; try { verifyData = await verifyResponse.json(); } catch { verifyData = { isValid: false, invalidReason: "invalid_facilitator_response" }; }
      if (!verifyResponse.ok || verifyData?.isValid !== true) {
        await env.DB.prepare("DELETE FROM execution_state WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'").bind(nonceKey).run();
        return new Response(JSON.stringify({ ok: false, error: "PAYMENT_NOT_VERIFIED", reason: verifyData?.invalidReason || "facilitator_rejected_payment" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      }

      let settleResponse;
      try { settleResponse = await fetch(facilitator + "/settle", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": "x402-" + nonce }, body: facilitatorBody, signal: AbortSignal.timeout(30000) }); } catch (e) {
        // The facilitator may have settled before the connection failed. Never release
        // this nonce on an ambiguous outcome: doing so could allow a duplicate settle.
        await env.DB.prepare("UPDATE execution_state SET status='SETTLEMENT_REVIEW', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'")
          .bind(JSON.stringify({ nonce, product_id: "atlas_ai_data_qa_v1", settlement_state: "UNKNOWN", reason: "settle_request_outcome_unknown" }), nonceKey).run();
        logX402Route503(request, "X402_SETTLEMENT_REVIEW_REQUIRED", {
          product_id: "atlas_ai_data_qa_v1",
          phase: "settle",
          settlement_state: "UNKNOWN",
          manual_reconciliation_required: true,
        });
        return json({ ok: false, error: "X402_SETTLEMENT_REVIEW_REQUIRED", detail: "Settlement outcome is unknown; nonce locked to prevent duplicate settlement." }, 503);
      }
      let settleData; try { settleData = await settleResponse.json(); } catch { settleData = { success: false, errorReason: "invalid_facilitator_response" }; }
      if (!settleResponse.ok || settleData?.success !== true || !/^0x[0-9a-fA-F]{64}$/.test(String(settleData?.transaction || ""))) {
        // A malformed or negative settlement response is not enough to prove no funds
        // moved. Keep the nonce locked and require reconciliation before any retry.
        await env.DB.prepare("UPDATE execution_state SET status='SETTLEMENT_REVIEW', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'")
          .bind(JSON.stringify({ nonce, product_id: "atlas_ai_data_qa_v1", settlement_state: "UNKNOWN_OR_UNCONFIRMED", http_status: settleResponse.status, reason: String(settleData?.errorReason || "invalid_facilitator_settlement_response") }), nonceKey).run();
        logX402Route503(request, "X402_SETTLEMENT_REVIEW_REQUIRED", {
          product_id: "atlas_ai_data_qa_v1",
          phase: "settle",
          settlement_state: "UNKNOWN_OR_UNCONFIRMED",
          facilitator_http_status: settleResponse.status,
          manual_reconciliation_required: true,
        });
        return json({ ok: false, error: "X402_SETTLEMENT_REVIEW_REQUIRED", reason: "Facilitator did not provide a confirmed settlement transaction; nonce locked to prevent duplicate settlement." }, 503);
      }
      await env.DB.prepare("UPDATE execution_state SET status='SETTLED', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=?").bind(JSON.stringify({ nonce, tx_hash: String(settleData.transaction), product_id: "atlas_ai_data_qa_v1" }), nonceKey).run();

      input.tx_hash = String(settleData.transaction);
      input.__order_id = "X402-" + String(settleData.transaction).slice(2, 18);
      input.__x402_expected_amount = Number(paymentRequirements.amount) / 1e6;
      input.__x402_product_id = "atlas_ai_data_qa_v1";
      input.__settlement_mode = "REAL";
      input.__chain_id = "eip155:8453";

      let order;
      try {
        order = await processOrder(env.DB, env, input);
      } catch (e) {
        // Settlement already succeeded; preserve the paid transaction for reconciliation.
        const error = String(e?.message || e);
        await ensureOrderSchema(env.DB);
        await markSettlementReview(env.DB, {
          order_id: input.__order_id,
          client_email: input.client_email,
          tx_hash: input.tx_hash,
          product_id: input.__x402_product_id,
          error,
        });
        order = { order_id: input.__order_id, order_status: "REVIEW_REQUIRED", error };
      }

      const paymentResponse = JSON.stringify(settleData);
      const headers: Record<string,string> = { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-RESPONSE": btoa(paymentResponse) };
      if (order.order_status === "DELIVERED") return new Response(JSON.stringify({ ok: true, payment: settleData, order }), { status: 200, headers });
      return new Response(JSON.stringify({ ok: false, payment: settleData, order }), { status: 500, headers });
    }
    if (request.method === "GET" && pathname === "/.well-known/oauth-authorization-server") {
      return new Response(JSON.stringify({
        issuer: origin,
        authorization_endpoint: origin + "/authorize",
        token_endpoint: origin + "/token",
        registration_endpoint: origin + "/register",
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code","refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        scopes_supported: ["mcp:read","mcp:write","mcp:execute"],
        protected_resources: [origin + "/mcp"],
        client_id_metadata_document_supported: false
      }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" } });
    }
    if (request.method === "GET" && (pathname === "/.well-known/oauth-protected-resource" || pathname === "/.well-known/oauth-protected-resource/mcp")) {
      return new Response(JSON.stringify({
        resource: "https://atlas-worker.hosamhosaam5.workers.dev/mcp",
        authorization_servers: [origin],
        scopes_supported: ["mcp:read","mcp:write","mcp:execute"],
        bearer_methods_supported: ["header"],
        resource_name: "ATLAS MCP"
      }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" } });
    }
    if (pathname === "/mcp" || pathname === "/authorize" || pathname === "/callback" || pathname === "/register" || pathname === "/token") return mcpOAuth.fetch(request, env, ctx);
    const url = new URL(request.url);

    // One-shot founder-authorized Telegram smoke test. Fixed founder recipient; never touches orders or settlements.
    if (url.pathname === '/internal/telegram-test') {
      return handleTelegramSmokeTest(request, env as any);
    }

    // One-shot founder-authorized SMTP smoke test. Fixed recipient, no customer-order path.
    // D1 uniqueness claim is inserted before sending, so retries cannot send a second test email.
    if (url.pathname === '/internal/smtp-test' && request.method === 'POST') {
      const expected = env.SMTP_TEST_TOKEN;
      const supplied = request.headers.get('authorization') || '';
      if (!expected || supplied !== 'Bearer ' + expected) return json({ ok: false, error: 'forbidden' }, 403);
      if (!env.DB || !env.DNS_EXIT_SMTP_USERNAME || !env.DNS_EXIT_SMTP_PASSWORD || !env.EMAIL_FROM) {
        return json({ ok: false, error: 'smtp_test_not_configured' }, 503);
      }
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS smtp_test_runs (test_key TEXT PRIMARY KEY, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, error_code TEXT)").run();
      let claim;
      try {
        claim = await env.DB.prepare("INSERT INTO smtp_test_runs (test_key, status) VALUES ('founder-one-shot-20261020', 'SENDING')").run();
      } catch {
        return json({ ok: false, error: 'smtp_test_already_claimed' }, 409);
      }
      if (Number(claim.meta?.changes || 0) !== 1) return json({ ok: false, error: 'smtp_test_already_claimed' }, 409);
      try {
        const providerMessageId = await sendDnsExitSmtp(env, {
          to: 'hosamhosaam5@gmail.com',
          subject: 'ATLAS SMTP connectivity test',
          text: 'This is the single founder-authorized ATLAS SMTP connectivity test via DNSExit. No action is required. Delivery to the inbox is not guaranteed by SMTP acceptance alone.'
        });
        await env.DB.prepare("UPDATE smtp_test_runs SET status='SMTP_ACCEPTED', finished_at=datetime('now') WHERE test_key='founder-one-shot-20261020'").run();
        return json({ ok: true, status: 'SMTP_ACCEPTED', provider_message_id: providerMessageId, recipient: 'hosamhosaam5@gmail.com', note: 'SMTP accepted the message; inbox delivery must be confirmed by the recipient.' });
      } catch (e: any) {
        const message = String(e?.message || 'smtp test failed');
        const safeCode = message.match(/SMTP \\d{3}/)?.[0] || (message.includes('not configured') ? 'NOT_CONFIGURED' : 'SMTP_TRANSPORT_FAILED');
        await env.DB.prepare("UPDATE smtp_test_runs SET status='FAILED', error_code=?, finished_at=datetime('now') WHERE test_key='founder-one-shot-20261020'").bind(safeCode).run();
        return json({ ok: false, status: 'FAILED', error: safeCode }, 502);
      }
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      let db = 'unknown';
      try {
        await env.DB.prepare('SELECT 1').first();
        db = 'ok';
      } catch (e) {
        db = 'error';
      }
      return new Response(JSON.stringify({ ok: true, service: 'atlas-worker', phase: 'M6', git_sha: env.ATLAS_GIT_SHA || 'unknown', db, ai_provider: env.AI_PROVIDER || 'MOCK', brave: env.BRAVE || 'MOCK', telegram: env.TELEGRAM_PROVIDER || 'MOCK', email: env.EMAIL_PROVIDER || 'MOCK', payment: String(env.PAYMENT_PROVIDER || '').trim() || 'UNSET' }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }

    // ---- M3 bridges (same contracts as backup workflows; MOCK adapters by default) ----
    if (url.pathname === '/bridge/chatgpt' && request.method === 'POST') {
      return handleChatGptBridge(request, env);
    }
    if (url.pathname === '/bridge/siwe') {
      return handleSiweBridge(request, env);
    }
    if (url.pathname === '/bridge/bountybook') {
      return handleBountyBookAuth(request, env);
    }

    // ---- M4 Order Intake (ports the n8n Form Trigger; multipart/form-data with file upload) ----
    if (url.pathname === '/webhook/order' && request.method === 'POST') {
      // Fail closed: this endpoint handles paid orders and must never be public by
      // accident. A missing secret disables the endpoint rather than bypassing auth.
      if (!env.ORDER_WEBHOOK_SECRET) {
        return json({ ok: false, error: 'ORDER_WEBHOOK_NOT_CONFIGURED' }, 503);
      }
      const suppliedSecret = request.headers.get('x-atlas-order-webhook-secret');
      if (suppliedSecret !== env.ORDER_WEBHOOK_SECRET) {
        return json({ ok: false, error: 'forbidden' }, 403);
      }
      const orderReadinessError = getPaidOfferReadinessError(env as any);
      if (orderReadinessError) {
        return json({ ok: false, error: 'ORDER_NOT_READY', detail: orderReadinessError }, 503);
      }
      const t0 = Date.now();
      await ensureCommercialSchema(env.DB);
      await ensureOrderSchema(env.DB);
      let input: any = {};
      const ct = request.headers.get('content-type') || '';
      try {
        if (ct.includes('multipart/form-data')) {
          const form = await request.formData();
          input.client_email = form.get('client_email');
          input.tx_hash = form.get('tx_hash');
          const file = form.get('file_upload');
          if (file && typeof file === 'object' && 'arrayBuffer' in file) {
            input.__file_name = (file as File).name;
            input.__file_bytes = new Uint8Array(await (file as File).arrayBuffer());
          }
        } else {
          // JSON test path (no real file possible — used only by local tests)
          const body: any = await request.json();
          input.client_email = body.client_email;
          input.tx_hash = body.tx_hash;
          if (body.file_base64) {
            input.__file_name = body.file_name || 'upload.csv';
            const bin = atob(body.file_base64);
            input.__file_bytes = Uint8Array.from(bin, (c: string) => c.charCodeAt(0));
          }
        }
      } catch {
        return json({ ok: false, error: 'bad request body' }, 400);
      }
      if (input.__file_bytes && input.__file_bytes.length > 1_400_000) {
        return json({ ok: false, error: 'FILE_SIZE_LIMIT_EXCEEDED', max_bytes: 1_400_000, received_bytes: input.__file_bytes.length }, 413);
      }
      try {
        const result = await processOrder(env.DB, env, input);
        return json({ ok: true, ...result, webhook_latency_ms: Date.now() - t0 });
      } catch (e: any) {
        return json({ ok: false, error: String(e?.message || e) }, 500);
      }
    }

    if (url.pathname === '/webhook/telegram' && request.method === 'POST') {
      // Fail closed: Telegram webhook must have a configured secret in any deployed environment.
      if (!env.TELEGRAM_WEBHOOK_SECRET) {
        return json({ ok: false, error: 'TELEGRAM_WEBHOOK_NOT_CONFIGURED' }, 503);
      }
      const token = request.headers.get('x-telegram-bot-api-secret-token');
      if (token !== env.TELEGRAM_WEBHOOK_SECRET) return json({ ok: false, error: 'forbidden' }, 403);

      const t0 = Date.now();
      let update: any;
      try {
        update = await request.json();
      } catch {
        return json({ ok: false, error: 'bad json' }, 400);
      }

      const updateId = update?.update_id;
      if (updateId === undefined || updateId === null) {
        return json({ ok: false, error: 'missing update_id' }, 400);
      }
      // webhook only accepts message-bearing updates for CEO processing; others are ACKed
      const hasMessage = !!(update.message && typeof update.message.text === 'string');

      let eventPk: number | null = null;
      let status: 'ACCEPTED' | 'DUPLICATE' | 'IGNORED' | 'ERROR';
      let errorText: string | null = null;

      if (!hasMessage) {
        return json({ ok: true, status: 'IGNORED', update_id: updateId, latency_ms: Date.now() - t0 });
      }

      // Founder-only bot (founder decision 2026-12-14): reject any
      // non-founder sender before logging or CEO processing. Fail closed
      // when FOUNDER_CHAT_ID is not configured, like the webhook secret.
      const founderGate = telegramFounderGate(env, update);
      if (!founderGate.allowed) {
        if (founderGate.reason === 'FOUNDER_CHAT_ID_NOT_CONFIGURED') {
          return json({ ok: false, error: 'TELEGRAM_FOUNDER_NOT_CONFIGURED' }, 503);
        }
        return json({ ok: true, status: 'IGNORED_NON_FOUNDER', update_id: updateId, latency_ms: Date.now() - t0 });
      }

      try {
        const res = await env.DB.prepare(
          "INSERT INTO event_log (source, external_id, payload_json, status) VALUES (?, ?, ?, 'PENDING')"
        )
          .bind('telegram', String(updateId), JSON.stringify(update))
          .run();
        eventPk = res.meta.last_row_id as number;
        status = 'ACCEPTED';
      } catch (e: any) {
        const msg = String(e?.message ?? e);
        if (msg.toLowerCase().includes('unique')) {
          status = 'DUPLICATE';
        } else {
          status = 'ERROR';
          errorText = msg;
        }
      }

      const latency = Date.now() - t0;

      if (status === 'ACCEPTED' && eventPk !== null) {
        const timings: Record<string, number> = {};
        const run = () => processUpdate(env, update, eventPk as number, timings)
          .then((result: any) => ({ result, timings }))
          .catch(async (err: any) => {
            // last-resort: never lose the event; record the failure
            try {
              await env.DB.prepare('UPDATE event_log SET status = ?, error = ? WHERE id = ?')
                .bind('PIPELINE_ERROR', String(err?.message || err), eventPk).run();
            } catch { /* nothing else to do */ }
            return { result: { outcome: 'PIPELINE_ERROR', error: String(err?.message || err) }, timings };
          });
        if (env.PROCESS_SYNC === '1') {
          // local test mode: run inline so tests can assert on the result
          const out = await run();
          return json({ ok: true, status, update_id: updateId, latency_ms: latency, pipeline: out.result, timings: out.timings });
        }
        // production shape: async — webhook returns immediately, heavy work continues
        ctx.waitUntil(run());
      }

      return json({ ok: true, status, update_id: updateId, error: errorText, latency_ms: latency });
    }

    // ---- local test/inspection endpoints (dev only, no secrets) ----
    // Production guard: /dev/* is reachable ONLY when DEV_MODE='1' is set explicitly.
    // DEV_MODE is never declared in wrangler.toml [vars], so a deployed Worker 404s these.
    if (url.pathname.startsWith('/dev/') && env.DEV_MODE !== '1') {
      return json({ ok: false, error: 'not found' }, 404);
    }
    // Dev-only inspection of order state (local tests)
    if (url.pathname === '/dev/orders' && request.method === 'GET') {
      await ensureOrderSchema(env.DB);
      const { results } = await env.DB.prepare('SELECT * FROM order_ledger ORDER BY created_at DESC LIMIT 50').all();
      const outbox = await env.DB.prepare('SELECT order_id, channel, status, attempts, last_error FROM delivery_outbox ORDER BY id DESC LIMIT 50').all();
      return json({ ok: true, ledger: results, outbox: outbox.results });
    }

    if (url.pathname === '/dev/state' && request.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT idempotency_key, record_kind, request_id, entity_type, entity_id, status, progress, error_code, delivery_state FROM execution_state LIMIT 200').all();
      return json({ ok: true, rows: results });
    }
    if (url.pathname === '/dev/memory' && request.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, category, content, created_at FROM ceo_memory ORDER BY id DESC LIMIT 50').all();
      return json({ ok: true, rows: results });
    }
    if (url.pathname === '/dev/events' && request.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, source, external_id, status, error, created_at FROM event_log ORDER BY id DESC LIMIT 50').all();
      return json({ ok: true, rows: results });
    }
    if (url.pathname === '/dev/reset' && request.method === 'POST') {
      // local-only reset between test scenarios — never exposed in production config
      await env.DB.prepare('DELETE FROM event_log').run();
      await env.DB.prepare('DELETE FROM execution_state').run();
      await env.DB.prepare('DELETE FROM ceo_memory').run();
      await ensureOrderSchema(env.DB);
      await env.DB.prepare('DELETE FROM order_ledger').run();
      await env.DB.prepare('DELETE FROM order_quotes').run();
      await env.DB.prepare('DELETE FROM order_files').run();
      await env.DB.prepare('DELETE FROM delivery_outbox').run();
      return json({ ok: true, reset: true });
    }

    return json({ ok: false, error: 'not found' }, 404);
    } catch (error: any) {
      const code = String(error?.code || error?.name || 'UNHANDLED_FETCH_EXCEPTION');
      console.error('UNHANDLED_FETCH_EXCEPTION', code);
      await sendCriticalOpsAlert(env as any, 'fetch_handler', code);
      return json({ ok: false, error: 'INTERNAL_ERROR' }, 500);
    }
  },

  // M6A item 7/8: Cron entry point. Schedules are declared in wrangler.toml but stay
  // commented until the founder activates them at deploy. The handler runs all three
  // engines idempotently (each engine self-skips when there is nothing new).
  // alertAdapter bridges to the LIVE/MOCK telegram provider; MOCK sends nothing.
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    // Dedicated 5-minute recovery trigger: replay only durably logged Telegram events
    // that remained PENDING. processUpdate has a durable duplicate precheck, so recovery
    // is safe after a waitUntil cancellation and does not blindly duplicate completed work.
    if (event.cron === "*/5 * * * *") {
      try {
        // Surface interrupted x402 payment flows for explicit reconciliation.
        // This is intentionally status-only: never release a nonce or retry settlement here.
        const configuredStaleMinutes = Number(env.RECOVERY_STALE_MINUTES ?? 30);
        const staleMinutes = Number.isFinite(configuredStaleMinutes) ? Math.max(5, configuredStaleMinutes) : 30;
        const paymentRecovery = await recoverStaleX402Payments(env.DB, staleMinutes);
        const settlementAlert = await sendX402SettlementReviewAlert(paymentRecovery, env as any);
        if (settlementAlert?.sent === false && settlementAlert.reason !== 'NO_NEW_REVIEW_ROWS') {
          await sendCriticalOpsAlert(env as any, 'x402_settlement_alert', String(settlementAlert.reason || 'DELIVERY_NOT_CONFIRMED'));
        }
        const rows: any = await env.DB.prepare(
          "SELECT id FROM event_log WHERE source='telegram' AND status='PENDING' AND created_at < datetime('now','-1 minute') ORDER BY id ASC LIMIT 3"
        ).all();
        for (const row of (rows.results || [])) {
          try { await replayPendingTelegramEvent(env, Number(row.id)); }
          catch (e) { console.error('PENDING_EVENT_REPLAY_FAILED', Number(row.id), String(e?.message || e)); }
        }
      } catch (e: any) {
        console.error('PENDING_EVENT_RECOVERY_SCAN_FAILED', String(e?.message || e));
        await sendCriticalOpsAlert(env as any, 'pending_event_recovery', String(e?.code || e?.name || 'RECOVERY_SCAN_FAILED'));
      }
      return;
    }
    const tg = getTelegramProvider(env as any);
    const alertAdapter = {
      async send(chatId: string, text: string, _opts: any) {
        const res = await tg.send({ to: chatId, text });
        return res && res.ok ? { message_id: res.provider_message_id } : null;
      },
    };
    const run = async () => {
      const results: Record<string, unknown> = {};
      // Conservative recovery: never replay payment claims or CEO AI work blindly.
      // Flag stale nonterminal rows for explicit reconciliation rather than claiming success.
      try {
        const configuredStaleMinutes = Number(env.RECOVERY_STALE_MINUTES ?? 30);
        const staleMinutes = Number.isFinite(configuredStaleMinutes) ? Math.max(5, configuredStaleMinutes) : 30;
        const events = await env.DB.prepare("UPDATE event_log SET status='RECOVERY_REVIEW', error=COALESCE(error, 'Stale PENDING event requires safe review; automatic replay suppressed') WHERE status='PENDING' AND source != 'telegram' AND created_at < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        const orders = await env.DB.prepare("UPDATE order_ledger SET status='REVIEW_REQUIRED', error=COALESCE(error, 'Stale PENDING order requires payment/provider reconciliation'), updated_at=datetime('now') WHERE status='PENDING' AND created_at < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        // A stale SENDING outbox row is provider-outcome-ambiguous: never retry it automatically,
        // because the provider may already have accepted the message before the Worker crashed.
        const deliveries = await env.DB.prepare("UPDATE delivery_outbox SET status='REVIEW_REQUIRED', last_error=COALESCE(last_error, 'Stale SENDING delivery requires provider reconciliation; automatic retry suppressed'), updated_at=datetime('now') WHERE status='SENDING' AND COALESCE(updated_at, created_at) < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        results.recovery_sweep = { stale_minutes: staleMinutes, events_flagged: events.meta?.changes || 0, orders_flagged: orders.meta?.changes || 0, deliveries_flagged: deliveries.meta?.changes || 0 };
      } catch (e: any) {
        results.recovery_sweep = { error: String(e?.message || e) };
        await sendCriticalOpsAlert(env as any, 'recovery_sweep', String(e?.code || e?.name || 'RECOVERY_SWEEP_FAILED'));
      }
      // Route each engine only from its declared schedule. Previously every non-recovery
      // cron invoked the daily report, revenue watch, and telegraph monitor together.
      // That wasted reads and made overlapping report sends possible at schedule boundaries.
      const scheduledJobs = [
        ['daily_report', '0 21 * * *', () => runDailyReport(env, undefined, alertAdapter)],
        ['revenue_watch', '*/30 * * * *', () => runRevenueWatch(env, undefined, alertAdapter)],
        ['telegraph_monitor', '*/15 * * * *', () => runTelegraphMonitor(env, undefined, alertAdapter)],
        ['growth_cycle', '*/15 * * * *', () => runGrowthCycle(env.DB, env.ATLAS_ORIGIN || 'https://atlas-worker.hosamhosaam5.workers.dev')],
      ] as const;
      for (const [name, expectedCron, fn] of scheduledJobs) {
        if (event.cron !== expectedCron) continue;
        try {
          const jobResult: any = await fn();
          results[name] = jobResult;
          if (Number(jobResult?.failed || 0) > 0) {
            await sendCriticalOpsAlert(env as any, name, 'ALERT_DELIVERY_FAILED');
          }
        } catch (e: any) {
          results[name] = { error: String(e?.message || e) };
          await sendCriticalOpsAlert(env as any, name, String(e?.code || e?.name || 'SCHEDULED_JOB_FAILED'));
        }
      }
      return results;
    };
    ctx.waitUntil(run());
  },
};

// Deployment verification: x402 production metadata synchronized.
