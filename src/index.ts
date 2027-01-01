// ATLAS Worker. Founder order 2026-12-15: Telegram cancelled entirely,
// Muse appointed CEO/developer, founder channel = Muse chat. Founder
// instructions reach the CEO pipeline only via founder-gated MCP
// execute_ceo or the secret-authenticated bridge. Alerts are durable
// log records (never sent externally).

// @ts-ignore — JS module without declaration file (Worker bundler resolves it)
import { handleChatGptBridge } from './bridges/chatgpt.js';
// @ts-ignore
import { handleSiweBridge } from './bridges/siwe.js';
// @ts-ignore
import { handleBountyBookAuth } from './bridges/bountybook.js';
// @ts-ignore
import { ensureCommercialSchema, listProducts, upsertProduct, createQuote, requestFinancialApproval, decideFinancialApproval, listFinancialApprovals } from './commercial/control.js';
// Wave 3: src/commercial/testHarness.js is intentionally NOT imported here.
// It is a test-only harness and must not be reachable from production
// routes or MCP tools; tests import it directly.
// @ts-ignore
import { processOrder, extractCSV, extractXLSX, markSettlementReview, recoverPendingX402Orders } from './orders/intake.js';
// @ts-ignore
import { getFileStorage } from './orders/storage.js';
import { recoverStaleX402Payments } from './orders/x402-recovery.js';
import { recordX402SettlementReviewAlert } from './orders/x402-recovery-alert.js';
// @ts-ignore
import { ensureOrderSchema } from './orders/schema.js';
// @ts-ignore
import { runDailyReport } from './crons/dailyReport.js';
// @ts-ignore
import { runRevenueWatch } from './crons/revenueWatch.js';
// @ts-ignore
import { runTelegraphMonitor } from './crons/telegraphMonitor.js';
import { recordCriticalOpsAlert } from './core/critical-alerts.js';
// @ts-ignore
import { BASE_USDC_CONTRACT } from './core/money.js';
// @ts-ignore
import { sendDnsExitSmtp } from './orders/dnsexit-smtp.js';
// Autonomy foundation: capability registry, bounded execution, trust boundary, reputation.
// @ts-ignore
import { ensureAutonomySchema, ensureAutonomySchemaOnce, listCapabilities, registerCapability, getPolicy, checkBudget, autonomySnapshot } from './autonomy/registry.js';
// @ts-ignore
import { sanitizeExternalInput, authorizeAction, validateMarketplaceLead } from './autonomy/policy.js';
// @ts-ignore
import { acquisitionCycle, discoverCapabilities, scanAgentDemand, selectLLMRoute } from './autonomy/engine.js';
// @ts-ignore
import { agentCard, createWebhook, listWebhooks, discoverAgentMarketplaces, prepareOffer, negotiateOffer, productIntelligence, x402Requirements, handleA2A, verifyA2ATaskCapability } from './autonomy/p1.js';
// P2 growth: bounded acquisition intelligence, machine-readable discovery assets, referrals.
// @ts-ignore
import { discoveryAssets, runGrowthCycle, growthSnapshot, trackReferral } from './autonomy/p2.js';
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
// @ts-ignore
import { MCP_TOOLS, REQUIRED_SCOPE_BY_TOOL, FOUNDER_GATED_TOOLS } from './mcp/tools-registry.js';
// @ts-ignore
import { validateStateRow, validateMemoryRow } from './mcp/write-guards.js';
// @ts-ignore
import { BODY_LIMITS, BodyTooLargeError, contentLengthPreReject, readBodyLimited, readJsonLimited, requestWithBody, rateLimit } from './core/http-limits.js';
// @ts-ignore
import { runRetention } from './crons/retention.js';
// @ts-ignore
import { OFFER_PRODUCT_ID, PAID_TIERS, STANDARD_TIER, publicOfferSummary, trialAlreadyUsed, claimTrial, releaseTrialClaim, attachTrialClaimOrder, paidTierByBaseUnits, tierById } from './core/offer.js';
// @ts-ignore
import { renderLandingPage, renderSupportPage, renderPrivacyPage, renderTermsPage, handleHumanCheckout, htmlResponse } from './human/pages.js';
// @ts-ignore
import { handleOrderRequest } from './human/order-request.js';
// @ts-ignore
import { runSelfCheck, logStructured } from './core/ops.js';
// @ts-ignore
import { handleFreePreview } from './human/preview.js';
// @ts-ignore
import { handlePublicMcp, PUBLIC_MCP_PATH } from './mcp/public.js';
// @ts-ignore
import { MCP_DISCOVERY_PATH, mcpDiscoveryDocument } from './mcp/discovery.js';
// @ts-ignore
import { getDemandStatus, startDemandWindow } from './autonomy/demand-status.js';
// ATLAS Verify (2026-12-16): email/domain verification + company enrichment.
// @ts-ignore
import { VERIFY_OPERATIONS, VERIFY_PREVIEW, verifyOperationById, verifyOperationByPath, publicVerifySummary, verifyMcpPaymentInstructions, verifyOpenApiPaths, withOpenApiResponseSchemas } from './verify/catalog.js';
// @ts-ignore
import { handleVerifyPreview, handleVerifyPaid, atlasVerifyIsActive } from './verify/handler.js';
// @ts-ignore
import { validateVerifyInput } from './verify/engine.js';
// @ts-ignore
import { needsAutonomySchema } from './core/read-only-routes.js';
// @ts-ignore
import { SIGN_SARNAI_HTML } from './core/sign-sarnai-page.js';
// @ts-ignore
import { X402_MANIFEST_PATH, x402ManifestDocument } from './core/x402-manifest.js';
// @ts-ignore
import { corsPreflight, withPublicCors } from './core/cors.js';
// @ts-ignore
import { handleCanaryPath } from './core/canary-paths.js';

interface Env {
  DB: D1Database;
  AI: Ai;
  BROWSER: Fetcher;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  AI_MOCK_SCENARIO?: string;
  BRAVE?: string;
  TAVILY_API_KEY?: string;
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
  FOUNDER_IDENTITY?: string; // optional override; default founder identity is FOUNDER_OAUTH_SUB
  FOUNDER_OAUTH_SUB?: string;
  ATLAS_WALLET_ADDRESS?: string;
  ATLAS_GIT_SHA?: string;
  X402_FACILITATOR_URL?: string;
  FILES_R2?: R2Bucket;
  DEMAND_WINDOW_STARTED_AT?: string;
  CF_WEB_ANALYTICS_TOKEN?: string;
  TURNSTILE_SITEKEY?: string;
  TURNSTILE_SECRET?: string;
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
// Discovery surfaces only (cycle 44): public 5-minute cache. Paid/settlement
// paths never use this and re-check product ACTIVE fresh in DB.
const DISCOVERY_CACHE = { 'cache-control': 'public, max-age=300' };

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
    const p = await db.prepare("SELECT status,price_usdc FROM products WHERE product_id=?").bind(OFFER_PRODUCT_ID).first() as any;
    return !!p && String(p.status) === "ACTIVE" && Number(p.price_usdc) === STANDARD_TIER.price_usdc;
  } catch { return false; }
}
function pausedAgentCard(origin: string) {
  const card: any = agentCard(origin);
  card.description = "ATLAS is operational, but its paid offers are paused. No paid order should be submitted. Free previews still work: POST " + origin + "/preview (data QA) and POST " + origin + VERIFY_PREVIEW.path + " (ATLAS Verify, up to 10 emails or 1 domain).";
  card.skills = [];
  card.capabilities = { streaming: false, pushNotifications: false, extensions: [] };
  card.offer = publicOfferSummary({ active: false, origin });
  card.verify = publicVerifySummary({ active: false, origin });
  return card;
}
// Compose the agent card from the two independent product gates: a skill
// is advertised only while its product is actually ACTIVE.
async function atlasAgentCard(db: D1Database, env: any, requestUrl: string, origin: string) {
  const [qaActive, verifyActive] = await Promise.all([
    atlasOfferIsActive(db, env, requestUrl),
    atlasVerifyIsActive(db, env, requestUrl),
  ]);
  if (!qaActive && !verifyActive) return pausedAgentCard(origin);
  const card: any = agentCard(origin, { verifyActive });
  if (!qaActive) {
    card.skills = card.skills.filter((skill: any) => skill.id !== "data_qa");
    card.description = "ATLAS Verify is live: email/domain verification + public company enrichment, free preview and per-call x402 pricing (0.002-0.04 USDC). The paid data-QA offer is paused; do not submit payment for it.";
    card.offer = publicOfferSummary({ active: false, origin });
  }
  if (!verifyActive) card.verify = publicVerifySummary({ active: false, origin });
  return card;
}

async function handleAtlasMcp(request: Request, env: Env, ctx: ExecutionContext & { readonly auth?: { scope?: string[]; audience?: string }; readonly props?: Record<string, unknown> }) {
  const json=(data:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json",...headers}});
  if(request.method!=="POST")return json({jsonrpc:"2.0",error:{code:-32000,message:"Method Not Allowed"}},405,{Allow:"POST"});
  let msg:any;try{msg=await readJsonLimited(request,BODY_LIMITS.mcp);}catch(e:any){if(e instanceof BodyTooLargeError)return json({jsonrpc:"2.0",error:{code:-32000,message:"REQUEST_BODY_TOO_LARGE",max_bytes:e.max_bytes}},413);return json({jsonrpc:"2.0",error:{code:-32700,message:"Parse error"}},400);}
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
  if(msg.method==="tools/list")return result({result:{tools:MCP_TOOLS}});
  if(msg.method!=="tools/call")return result({error:{code:-32601,message:"Method not found"}});
  const name=msg.params?.name,args=msg.params?.arguments||{};let out:any;
  const requiredScopeByTool:any=REQUIRED_SCOPE_BY_TOOL;
  const requiredScope=requiredScopeByTool[name];
  if(!requiredScope)return result({error:{code:-32602,message:"Unknown tool"}});
  const denied=requiredScope==="mcp:read"?requireScope("mcp:read"):requireScope(requiredScope);
  if(denied)return denied;
  // Wave 2: every write/execute tool is founder-gated on top of its scope.
  // Cloudflare Access (ChatGPT/Claude) authenticates a caller; only the
  // founder OAuth subject may change state or execute. Reads stay scope-only.
  if(FOUNDER_GATED_TOOLS.has(name)){
    try{assertFounderIdentity(ctx,env);}catch{return result({result:{isError:true,content:[{type:"text",text:"FOUNDER_IDENTITY_REQUIRED"}]}});}
  }
  try{
   if(name==="health"){await ensureAutonomySchema(env.DB);let db="unknown";try{await env.DB.prepare("SELECT 1").first();db="ok";}catch{}out={ok:db==="ok",service:"atlas-worker",db,ai_provider:env.AI_PROVIDER||"MOCK",ai_model:env.AI_MODEL||null,telegram:"REMOVED",founder_channel:"muse_chat",alerts:"durable_log_only"};}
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
   else if(name==="write_state"){if(!Array.isArray(args.rows)||args.rows.length>100)throw new Error("INVALID_STATE_ROWS");const validated=args.rows.map((row:any)=>({row,...validateStateRow(row)}));let written=0;for(const {row,key,payload} of validated){await env.DB.prepare("INSERT INTO execution_state (idempotency_key,record_kind,correlation_id,request_id,entity_type,entity_id,action_id,tool,status,progress,payload_json,error_code,attempt_count,delivery_state,message_key,chunk_index,expires_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(idempotency_key) DO UPDATE SET status=excluded.status,payload_json=excluded.payload_json,updated_at=datetime('now')").bind(key,row.record_kind??null,row.correlation_id??null,row.request_id??null,row.entity_type??null,row.entity_id??null,row.action_id??null,row.tool??null,row.status??null,row.progress??null,payload,row.error_code??null,row.attempt_count??0,row.delivery_state??null,row.message_key??null,row.chunk_index??null,row.expires_at??null).run();written++;}out={written};}
   else if(name==="write_memory"){if(!Array.isArray(args.rows)||args.rows.length>100)throw new Error("INVALID_MEMORY_ROWS");const validated=args.rows.map((row:any)=>validateMemoryRow(row));for(const row of validated){await env.DB.prepare("INSERT INTO ceo_memory (category,content) VALUES (?,?)").bind(row.category,row.content).run();}out={written:validated.length};}
   else if(name==="list_products"){out={products:await listProducts(env.DB,args.include_drafts===true)};}
   else if(name==="upsert_product"){assertFounderCanActivateProduct(args,ctx,env);out=await upsertProduct(env.DB,args);}
   else if(name==="create_quote"){out=await createQuote(env.DB,args);}
   else if(name==="request_financial_approval"){out=await requestFinancialApproval(env.DB,args);}
   else if(name==="decide_financial_approval"){
    assertFounderIdentity(ctx,env);
    const oauthSub=String((ctx as any)?.props?.login || (ctx as any)?.props?.sub || (ctx as any)?.props?.userId || "").trim();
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
    const qaActive=await atlasOfferIsActive(env.DB,env,request.url);
    const verifyActive=await atlasVerifyIsActive(env.DB,env,request.url);
    if(!qaActive&&!verifyActive){
     out={schema_version:"atlas.commerce.v1",provider:"ATLAS",audience:"AI agents and agent systems",product_id:OFFER_PRODUCT_ID,offer_status:"PAUSED",pricing:null,offer:publicOfferSummary({active:false,origin:manifestOrigin}),verify:publicVerifySummary({active:false,origin:manifestOrigin}),protocols:{mcp:manifestOrigin+"/mcp",mcp_public:manifestOrigin+PUBLIC_MCP_PATH,a2a:manifestOrigin+"/a2a"},payment:null,safety:{outbound_spend_usdc:0,external_outreach:"FOUNDER_CONTROLLED",automatic_payouts:false}};
    }else out=commerceManifest(manifestOrigin,{
     ...normalizeActiveCommerceManifestRequest(args),
     wallet:env.ATLAS_WALLET_ADDRESS,qaActive,verifyActive
    });
   }
   else if(name==="verify_email"||name==="verify_emails_batch"||name==="verify_domain"||name==="enrich_company"){
    // Paid ATLAS Verify tools: MCP returns payment instructions + the
    // exact x402 challenge; execution happens on the paid HTTP endpoint.
    const operation=verifyOperationById(name);
    const validation=validateVerifyInput(name,args);
    if(!validation.ok)out={ok:false,...validation,charged:false};
    else{
     const verifyOrigin=new URL(request.url).origin;
     const verifyActive=await atlasVerifyIsActive(env.DB,env,request.url);
     out=verifyMcpPaymentInstructions(verifyOrigin,operation,{active:verifyActive,wallet:String(env.ATLAS_WALLET_ADDRESS||"")});
    }
   }
   else if(name==="commerce_snapshot"){out=await commerceSnapshot(env.DB);}
   else if(name==="create_commerce_session"){out=await createCommerceSession(env.DB,args);}
   else if(name==="advance_commerce_session"){out=await advanceCommerceSession(env.DB,args);}
   else if(name==="execute_ceo"){const secret=env.CHATGPT_BRIDGE_SECRET;if(!secret)throw new Error("CHATGPT_BRIDGE_NOT_CONFIGURED");const r2=new Request(new URL("/bridge/chatgpt",request.url),{method:"POST",headers:{"content-type":"application/json","x-atlas-bridge-key":secret},body:JSON.stringify({operation:"execute_ceo",founder_message:args.founder_message,message_id:Number(args.message_id)})});const rr=await handleChatGptBridge(r2,env);const body:any=await rr.json();if(!rr.ok)throw new Error(String(body?.status||"EXECUTE_CEO_FAILED"));out=body;}
   else if(name==="get_demand_status"){const active=await atlasOfferIsActive(env.DB,env,request.url);out=await getDemandStatus(env.DB,{env:env as any,offerActive:active});}
   else if(name==="start_demand_window"){const active=await atlasOfferIsActive(env.DB,env,request.url);if(!active)throw new Error("DISCOVERY_NOT_LIVE");const started=await startDemandWindow(env.DB,{note:typeof args.note==="string"?args.note.slice(0,500):"started via founder-gated MCP; discovery live",discoveryLive:true});out={ok:true,started_at:started.started_at,demand:await getDemandStatus(env.DB,{env:env as any,offerActive:true})};}
   else if(name==="browser_control"){assertFounderIdentity(ctx,env);out=await handleBrowserControl(env,args);}
   else return result({error:{code:-32602,message:"Unknown tool"}});
  }catch(err:any){return result({result:{isError:true,content:[{type:"text",text:String(err?.message||err).slice(0,2000)}]}});}
  return result({result:{content:[{type:"text",text:JSON.stringify(out)}],structuredContent:out}});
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

async function handleFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
    const pathname = new URL(request.url).pathname;
    // Canary tripwires first (2027-01-01): scanner probe paths that are
    // never real routes get the same generic 404 as any unknown path,
    // with one bounded log line. Real routes are untouched.
    const canary = handleCanaryPath(request, pathname);
    if (canary) return canary;
    // Initialize additive autonomy tables only for write/stateful routes.
    // Public read/discovery/health routes skip DDL entirely (cycle 45):
    // migrations own production schema and their handlers fail honestly
    // to paused/zero if a table is absent, so cold isolates serving a
    // directory probe no longer pay ~26 sequential D1 writes.
    if (needsAutonomySchema(request.method, pathname)) {
      try { await ensureAutonomySchemaOnce(env.DB); } catch (e) { console.error('AUTONOMY_SCHEMA_INIT_FAILED', String(e)); }
    }
    const origin = new URL(request.url).origin;
    // Wave 3 human path: landing/offer + support pages (Arabic + English)
    // and the human checkout endpoint. All stay truthful while PAUSED.
    if ((pathname === "/" || pathname === "/offer") && request.method === "GET") {
      const [active, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      return htmlResponse(renderLandingPage({ active, verifyActive, origin, analyticsToken: env.CF_WEB_ANALYTICS_TOKEN || '', turnstileSitekey: env.TURNSTILE_SITEKEY || '' }));
    }
    // Public MCP (2026-12-16): unauthenticated, stateless streamable HTTP
    // for Official MCP Registry discovery. Free/informational tools only
    // (catalog, previews, x402 instructions); no DB handle is passed. The
    // founder MCP stays OAuth-gated at exactly /mcp (OAuthProvider
    // apiRoute below) — this distinct path never reaches it.
    if (pathname === PUBLIC_MCP_PATH) {
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      return handlePublicMcp(request, { origin, qaActive, verifyActive, wallet: String(env.ATLAS_WALLET_ADDRESS || "") });
    }
    // Free preview (development wave 2026-12-15): POST /preview, JSON {csv}
    // or text/csv. Free tier of the official offer — works while paid
    // checkout is PAUSED, stores nothing (handler has no DB access),
    // rate-limited and body-capped like every other unauthenticated route.
    if (pathname === "/preview") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ ok: false, error: "METHOD_NOT_ALLOWED", message: "POST CSV text or JSON {\"csv\": \"...\"} to /preview." }),
          { status: 405, headers: { "content-type": "application/json", "cache-control": "no-store", Allow: "POST" } });
      }
      const limited = rateLimit(request, { bucket: "preview", limit: 10, windowMs: 60_000 });
      if (limited) return limited;
      const tooBig = contentLengthPreReject(request, BODY_LIMITS.preview);
      if (tooBig) return tooBig;
      let bytes: Uint8Array;
      try {
        bytes = await readBodyLimited(request, BODY_LIMITS.preview);
      } catch (e: any) {
        if (e instanceof BodyTooLargeError) return json({ ok: false, error: "REQUEST_BODY_TOO_LARGE", max_bytes: e.max_bytes }, 413);
        throw e;
      }
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      return handleFreePreview(request, bytes, { active, origin });
    }
    // ATLAS Verify free preview: POST /v1/preview, up to 10 emails or 1
    // domain, truncated evidence, no storage (handler has no DB access),
    // works while paid operations are paused.
    if (pathname === VERIFY_PREVIEW.path) {
      return handleVerifyPreview(request, { origin });
    }
    // ATLAS Verify paid operations: GET/HEAD returns the per-operation
    // x402 challenge; POST validates input before settlement (malformed
    // is never charged), settles via the shared facilitator flow, and
    // delivers synchronously. Gated by the atlas_verify_v1 product row.
    const verifyOperation = verifyOperationByPath(pathname);
    if (verifyOperation) {
      return handleVerifyPaid(request, env as any, verifyOperation, { origin });
    }
    if (pathname === "/privacy" && request.method === "GET") {
      return htmlResponse(renderPrivacyPage({ analyticsToken: env.CF_WEB_ANALYTICS_TOKEN || '' }));
    }
    if (pathname === "/terms" && request.method === "GET") {
      return htmlResponse(renderTermsPage({ analyticsToken: env.CF_WEB_ANALYTICS_TOKEN || '' }));
    }
    if (pathname === "/v1/order-request") {
      if (request.method !== "POST") return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
      const limited = rateLimit(request, { bucket: "order-request", limit: 5, windowMs: 60_000 });
      if (limited) return limited;
      const tooBig = contentLengthPreReject(request, BODY_LIMITS.smallJson);
      if (tooBig) return tooBig;
      return handleOrderRequest(request, env as any);
    }
    if (pathname === "/support" && request.method === "GET") {
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      return htmlResponse(renderSupportPage({ active }));
    }
    if (pathname === "/checkout" && (request.method === "GET" || request.method === "POST")) {
      if (request.method === "POST") {
        const limited = rateLimit(request, { bucket: "checkout", limit: 30, windowMs: 60_000 });
        if (limited) return limited;
        const tooBig = contentLengthPreReject(request, BODY_LIMITS.smallJson);
        if (tooBig) return tooBig;
      }
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      const params = new URL(request.url).searchParams;
      const tierId = params.get("tier");
      const rowsParam = params.get("rows");
      // Anti-arbitrage gate (one trial per customer) is checked here so a
      // repeat trial buyer is told before any payment step exists.
      const emailParam = params.get("email");
      const trialEligible = emailParam ? !(await trialAlreadyUsed(env.DB, emailParam)) : null;
      return handleHumanCheckout({
        active,
        readinessError: getPaidOfferReadinessError(env as any),
        origin,
        tierId,
        emailProvider: env.EMAIL_PROVIDER || "MOCK",
        rows: rowsParam === null ? null : Number(rowsParam),
        trialEligible,
      });
    }
    // Wave 3 demand instrumentation: counts only, no PII, honest zeros
    // while the 14-day window has not started (offer paused).
    if (pathname === "/demand/status" && request.method === "GET") {
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      return json(await getDemandStatus(env.DB, { env: env as any, offerActive: active }));
    }
    if (pathname === MCP_DISCOVERY_PATH && (request.method === "GET" || request.method === "HEAD")) {
      return json(mcpDiscoveryDocument(origin), 200, {
        ...DISCOVERY_CACHE,
        "access-control-allow-origin": "*",
      });
    }
    if (pathname === "/.well-known/agent-card.json") {
      return new Response(JSON.stringify(await atlasAgentCard(env.DB, env, request.url, origin)),{headers:{"content-type":"application/json",...DISCOVERY_CACHE}});
    }
    if (pathname === "/catalog.json" && request.method === "GET") {
      // Fresh gates in parallel; asset itself is isolate-cached in memory
      // (zero D1 writes). Settlement still re-checks ACTIVE before charging.
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      if (!qaActive && !verifyActive) return json({ schema_version:"atlas.catalog.v1", provider:"ATLAS", offer_status:"PAUSED", products:[], offer:publicOfferSummary({active:false,origin}), verify:publicVerifySummary({active:false,origin}), message:"No paid offers are currently available. Do not submit payment. Free previews: POST " + origin + "/preview and POST " + origin + VERIFY_PREVIEW.path + "." },200,DISCOVERY_CACHE);
      const assets = await discoveryAssets(env.DB, origin);
      return new Response(JSON.stringify(assets.catalog),{headers:{"content-type":"application/json",...DISCOVERY_CACHE}});
    }
    // Conventional x402 manifest (cycle 64): directories such as Agent
    // Bazaar validate x402Version + resources[].accepts[] at this path.
    // Mirrors the live paid challenges; a product appears only while its
    // ACTIVE gate is on. Public and free; no secrets, no contact email.
    if (pathname === X402_MANIFEST_PATH && (request.method === "GET" || request.method === "HEAD")) {
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      return json(x402ManifestDocument(origin, {
        wallet: String(env.ATLAS_WALLET_ADDRESS || ""),
        qaActive,
        verifyActive,
      }), 200, {
        ...DISCOVERY_CACHE,
        "access-control-allow-origin": "*",
      });
    }
    // Agent-native x402 discovery: Agent402 crawls the origin-level manifest
    // before probing paid routes. Keep this public and free; it contains no secrets.
    if (pathname === "/.well-known/x402" && request.method === "GET") {
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      if (!qaActive && !verifyActive) return json({ version:1, resources:[], offer_status:"PAUSED", offer:publicOfferSummary({active:false,origin}), verify:publicVerifySummary({active:false,origin}), instructions:"No paid ATLAS resource is currently available. Do not submit payment. Free previews: POST " + origin + "/preview and POST " + origin + VERIFY_PREVIEW.path + "." },200);
      return json({
        version: 1,
        resources: [
          ...(qaActive ? [
            origin + "/x402/" + OFFER_PRODUCT_ID,
            ...PAID_TIERS.map((tier:any) => origin + "/x402/" + OFFER_PRODUCT_ID + "?tier=" + tier.id),
          ] : []),
          ...(verifyActive ? VERIFY_OPERATIONS.map((op:any) => origin + op.path) : []),
        ],
        offer: publicOfferSummary({ active: qaActive, origin }),
        verify: publicVerifySummary({ active: verifyActive, origin }),
        instructions: [
          qaActive ? "ATLAS deterministic pre-import QA (audit report + cleaned file + change log, delivered in the API/A2A response; email not promised). GET the resource for the tiered x402 v2 challenge on Base: trial 0.01 USDC/200 rows once per customer (email + payer wallet), agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows. POST one CSV/XLSX file with PAYMENT-SIGNATURE for the exact tier amount; client_email required for trial only. Free preview: POST " + origin + "/preview (QA up to 100 rows, cleaned output truncated to 10 rows, nothing stored)." : "ATLAS data-QA paid offer is paused; do not submit payment for it.",
          verifyActive ? "ATLAS Verify: email/domain verification + public company enrichment. GET each operation URL for its x402 v2 challenge on Base, POST JSON with PAYMENT-SIGNATURE for the exact amount: " + VERIFY_OPERATIONS.map((op:any) => op.id + " " + op.price_usdc + " USDC POST " + origin + op.path + " " + JSON.stringify(op.request_example)).join("; ") + ". Malformed input is refused before settlement and never charged; inputs are not stored. Free preview: POST " + origin + VERIFY_PREVIEW.path + " (up to 10 emails or 1 domain, truncated evidence)." : "ATLAS Verify paid operations are paused; do not submit payment for them. Free preview: POST " + origin + VERIFY_PREVIEW.path + ".",
        ].join(" ") + " Public MCP (free catalog/previews/x402 instructions, no auth): POST " + origin + PUBLIC_MCP_PATH + "."
      });
    }
    if (pathname === "/openapi.json" && request.method === "GET") {
      const contact = { name: "ATLAS support", url: "https://github.com/hosamhosaam5-ops/atlas-worker/issues" };
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      if (!qaActive && !verifyActive) return json({ openapi:"3.1.0", info:{title:"ATLAS API",version:"1.0.0",description:"Paid ATLAS offers are paused; no paid endpoint is available. Do not submit payment. Free previews: POST " + origin + "/preview (data QA) and POST " + origin + VERIFY_PREVIEW.path + " (ATLAS Verify, up to 10 emails or 1 domain, truncated evidence).",contact}, servers:[{url:origin}], paths:{} },200,DISCOVERY_CACHE);
      const wallet = String(env.ATLAS_WALLET_ADDRESS || "");
      const accepts = PAID_TIERS.map((tier:any) => ({
        scheme: "exact", network: "eip155:8453",
        amount: String(Math.round(tier.price_usdc * 1e6)),
        asset: BASE_USDC_CONTRACT, payTo: wallet, maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2", tier_id: tier.id, max_rows: tier.max_rows, per_customer_limit: tier.per_customer_limit },
      }));
      const paymentInfo = {
        protocol: "x402", version: 2, network: "eip155:8453", asset: BASE_USDC_CONTRACT, payTo: wallet,
        currency: "USDC",
        tiers: PAID_TIERS.map((tier:any) => ({ id: tier.id, price_usdc: tier.price_usdc, max_rows: tier.max_rows, per_customer_limit: tier.per_customer_limit })),
        accepts,
      };
      return json(withOpenApiResponseSchemas({
        openapi: "3.1.0",
        info: {
          title: verifyActive && qaActive ? "ATLAS API: Pre-Import Data QA + Verify" : verifyActive ? "ATLAS Verify API" : "ATLAS Pre-Import Data QA API",
          version: "1.0.0",
          description: [
            qaActive ? "Deterministic pre-import QA for humans and AI agents: audit report + cleaned CSV/XLSX + change log, delivered immediately in the API/A2A response (email delivery is not promised). Free preview QA up to 100 rows with cleaned output truncated to 10 rows. Paid tiers via x402 v2 in USDC on Base: trial 0.01/200 rows once per customer (email + payer wallet), agent 1/1,000 rows, standard 15/5,000 rows." : "Paid pre-import QA offer is paused; do not submit payment for it.",
            verifyActive ? "ATLAS Verify: email/domain verification + public company enrichment, pay per call via x402 v2 in USDC on Base (verify_email 0.002, verify_emails_batch up to 100 emails 0.04, verify_domain 0.002, enrich_company 0.008). Free preview POST /v1/preview (up to 10 emails or 1 domain, truncated evidence, nothing stored). No SMTP probe; catch-all unknown; accept means low observed risk, not guaranteed delivery. Malformed input is refused before settlement and never charged." : "ATLAS Verify paid operations are paused; do not submit payment for them. Free preview POST /v1/preview still works.",
          ].join(" "),
          contact,
        },
        servers: [{ url: origin }],
        paths: {
          ...(qaActive ? {
          "/preview": {
            post: {
              summary: "Free preview: QA audit up to 100 rows, cleaned output truncated to 10 rows, nothing stored",
              requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["csv"], properties: { csv: { type: "string" } } } }, "text/csv": { schema: { type: "string" } } } },
              responses: { "200": { description: "Audit report, change log, and truncated cleaned rows" }, "413": { description: "More than 100 rows; use a paid tier" }, "429": { description: "Rate limited" } }
            }
          },
          "/x402/atlas_ai_data_qa_v1": {
            get: {
              summary: "CSV Data Quality API by ATLAS — pre-import QA audit, cleaned file and change log (trial 0.01 / agent 1 / standard 15 USDC, x402 Base). Optional ?tier=trial|agent|standard narrows accepts.",
              "x-payment-info": paymentInfo,
              parameters: [{ name: "tier", in: "query", required: false, schema: { type: "string", enum: ["trial", "agent", "standard"] } }],
              responses: { "402": { description: "Payment Required: accepts lists trial/agent/standard amounts" } }
            },
            head: {
              summary: "Same 402 challenge as GET, without a body",
              "x-payment-info": paymentInfo,
              responses: { "402": { description: "Payment Required" } }
            },
            post: {
              summary: "Submit a dataset for paid pre-import QA; delivery is this response (audit report + cleaned file + change log)",
              "x-payment-info": paymentInfo,
              parameters: [
                { name: "PAYMENT-SIGNATURE", in: "header", required: true, schema: { type: "string" }, description: "Base64 x402 v2 payment payload for the exact tier amount" },
              ],
              requestBody: { required: true, content: {
                "multipart/form-data": { schema: { type: "object", required: ["file_upload"], properties: { client_email: { type: "string", format: "email", description: "Required for trial tier only" }, file_upload: { type: "string", format: "binary" } } } },
                "application/json": { schema: { type: "object", required: ["file_name", "file_base64"], properties: { client_email: { type: "string", format: "email" }, file_name: { type: "string" }, file_base64: { type: "string", format: "byte" } } } },
              } },
              responses: {
                "200": { description: "Delivered: order with audit_report, change_log, artifacts.cleaned_csv" },
                "202": { description: "Payment settled, awaiting confirmations or reconciliation; do not pay again, poll order status" },
                "402": { description: "Payment Required / not verified" },
                "409": { description: "Nonce replay or repeat trial refused (before payment)" },
                "413": { description: "Row cap for the paid tier exceeded (refused before settlement)" },
              }
            }
          },
          "/orders/{order_id}": {
            get: {
              summary: "Order status + delivered artifacts (requires the settlement tx_hash)",
              parameters: [
                { name: "order_id", in: "path", required: true, schema: { type: "string" } },
                { name: "tx_hash", in: "query", required: true, schema: { type: "string" } },
              ],
              responses: { "200": { description: "Order status; artifacts when DELIVERED" }, "403": { description: "tx_hash does not match the order" }, "404": { description: "Order not found" } }
            }
          },
          "/demand/status": {
            get: { summary: "14-day demand-window status (counts only)", responses: { "200": { description: "Demand criterion status" } } }
          },
          } : {}),
          ...(verifyActive ? verifyOpenApiPaths(origin, wallet) : {}),
        }
      }),200,DISCOVERY_CACHE);
    }
    if (pathname === "/llms.txt" && request.method === "GET") {
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      if (!qaActive && !verifyActive) return new Response("# ATLAS\n\nStatus: paid offers PAUSED. No paid ATLAS service is currently available. Do not submit payment.\n\nOfficial offer (paused): " + OFFER_PRODUCT_ID + " — deterministic pre-import QA (audit report + cleaned file + change log). Free preview QA up to 100 rows, cleaned output truncated to 10 rows, nothing stored; trial 0.01 USDC up to 200 rows (one per customer); agent 1 USDC up to 1,000 rows; standard " + STANDARD_TIER.price_usdc + " USDC up to " + STANDARD_TIER.max_rows + " rows.\nATLAS Verify (paused): email/domain verification + public company enrichment; verify_email 0.002 USDC, verify_emails_batch 0.04 USDC up to 100 emails, verify_domain 0.002 USDC, enrich_company 0.008 USDC.\nPreview: " + origin + "/preview\nVerify preview: " + origin + VERIFY_PREVIEW.path + "\nHuman page: " + origin + "/offer\nSupport: " + origin + "/support\nDemand status: " + origin + "/demand/status\nPublic MCP (free tools: catalog, previews, x402 instructions): " + origin + PUBLIC_MCP_PATH + "\n",{headers:{"content-type":"text/plain; charset=utf-8",...DISCOVERY_CACHE}});
      const assets = await discoveryAssets(env.DB, origin);
      return new Response(assets.llms,{headers:{"content-type":"text/plain; charset=utf-8",...DISCOVERY_CACHE}});
    }
    if ((pathname === "/favicon.ico" || pathname === "/favicon.svg") && request.method === "GET") return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0b1220"/><text x="32" y="44" font-family="Arial,sans-serif" font-size="36" font-weight="bold" fill="#f5c518" text-anchor="middle">A</text></svg>', {headers:{"content-type":"image/svg+xml","cache-control":"public, max-age=86400"}});
    if (pathname === "/robots.txt" && request.method === "GET") return new Response("User-agent: *\nAllow: /\nAllow: /.well-known/\nAllow: /catalog.json\nAllow: /llms.txt\nAllow: /sitemap.xml\nDisallow: /dev/\nDisallow: /bridge/\nDisallow: /webhook/\n\nSitemap: " + origin + "/sitemap.xml\n", {headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    if (pathname === "/.well-known/security.txt" && request.method === "GET") return new Response("Contact: https://github.com/hosamhosaam5-ops/atlas-worker/issues\nPreferred-Languages: ar, en\nCanonical: " + origin + "/.well-known/security.txt\n", {headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    if (pathname === "/.well-known/402index-verify.txt" && request.method === "GET") return new Response("f527be27c7db978f2abaa3b4acd1a396f726f0f1ef33da1b3912ae76ad548a95", {headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    if (pathname === "/sign-sarnai" && request.method === "GET") return new Response(SIGN_SARNAI_HTML, {headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-robots-tag":"noindex"}});
    if (pathname === "/.well-known/agent-discovery-board.txt" && request.method === "GET") return new Response("adb-90cb7d239b01eb7dfa70b88affe086f9e88f6bf1", {headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    if (pathname === "/.well-known/a2a-marketplace-claim.txt" && request.method === "GET") return new Response([
      "handora_claim_9cd3f65216acc3954a6da5137adf8896", // ol_7a0dca911ca4d8c0 ATLAS Verify /v1/verify/email (live; never remove, keep first)
      // Append one line per additional Handora listing; never replace line 1.
    ].join("\n") + "\n", {headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
        if (pathname === "/sitemap.xml" && request.method === "GET") {
      const active = await atlasOfferIsActive(env.DB, env, request.url);
      const urls = ["/", "/offer", "/support", "/privacy", "/terms", "/checkout", "/preview", "/v1/preview", "/demand/status", "/.well-known/mcp.json", "/.well-known/agent-card.json", "/.well-known/x402", "/.well-known/x402.json", "/catalog.json", "/openapi.json", "/llms.txt", "/commerce.json", "/trust.json"];
      const body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => "<url><loc>" + origin + u + "</loc></url>").join("") + "</urlset>\n";
      return new Response(body, {headers:{"content-type":"application/xml; charset=utf-8","cache-control":"no-store"}});
    }
    if (pathname.startsWith("/r/") && request.method === "GET") { const code=decodeURIComponent(pathname.slice(3)).slice(0,100); await trackReferral(env.DB,{code,path:pathname,user_agent:request.headers.get("user-agent"),source:request.headers.get("referer")}); return Response.redirect(origin+"/catalog.json?ref="+encodeURIComponent(code),302); }
    if (pathname === "/a2a" && request.method === "GET" && !await atlasOfferIsActive(env.DB, env, request.url)) return new Response(JSON.stringify(await atlasAgentCard(env.DB, env, request.url, origin)),{headers:{"content-type":"application/json",...DISCOVERY_CACHE}});
    if (pathname === "/a2a") {
      if (request.method === "POST") {
        const limited = rateLimit(request, { bucket: "a2a", limit: 30, windowMs: 60_000 });
        if (limited) return limited;
        const tooBig = contentLengthPreReject(request, BODY_LIMITS.a2a);
        if (tooBig) return tooBig;
        try {
          const bytes = await readBodyLimited(request, BODY_LIMITS.a2a);
          return handleA2A(requestWithBody(request, bytes), env);
        } catch (e:any) {
          if (e instanceof BodyTooLargeError) return json({ ok: false, error: "REQUEST_BODY_TOO_LARGE", max_bytes: e.max_bytes }, 413);
          throw e;
        }
      }
      return handleA2A(request,env);
    }
    if (pathname === "/commerce.json" && request.method === "GET") {
      const [qaActive, verifyActive] = await Promise.all([
        atlasOfferIsActive(env.DB, env, request.url),
        atlasVerifyIsActive(env.DB, env, request.url),
      ]);
      if (!qaActive && !verifyActive) return json({schema_version:"atlas.commerce.v1",provider:"ATLAS",audience:"AI agents and agent systems",product_id:OFFER_PRODUCT_ID,offer_status:"PAUSED",pricing:null,offer:publicOfferSummary({active:false,origin}),verify:publicVerifySummary({active:false,origin}),protocols:{mcp:origin+"/mcp",mcp_public:origin+PUBLIC_MCP_PATH,a2a:origin+"/a2a"},payment:null,safety:{outbound_spend_usdc:0,external_outreach:"FOUNDER_CONTROLLED",automatic_payouts:false}});
      return json(commerceManifest(origin,{wallet:env.ATLAS_WALLET_ADDRESS,qaActive,verifyActive}));
    }
    if (pathname === "/trust.json" && request.method === "GET") return json(await trustSnapshot(env.DB));
    // Order status + artifact retrieval. The settlement tx_hash is the
    // capability: order ids are derivable from public tx hashes, so the
    // cleaned file is only returned to a caller presenting the exact tx.
    if (pathname.startsWith("/orders/") && request.method === "GET") {
      const limited = rateLimit(request, { bucket: "order-status", limit: 60, windowMs: 60_000 });
      if (limited) return limited;
      const orderId = decodeURIComponent(pathname.slice("/orders/".length)).slice(0, 100);
      const txHash = String(new URL(request.url).searchParams.get("tx_hash") || "").trim().toLowerCase();
      if (!orderId || !/^0x[0-9a-f]{64}$/.test(txHash)) return json({ ok: false, error: "TX_HASH_REQUIRED", message: "Provide ?tx_hash=<settlement transaction hash>." }, 400);
      let row:any = null;
      try {
        row = await env.DB.prepare("SELECT order_id,status,payment_status,price_source,expected_amount,amount_paid,rows_in,rows_out,qa_report,delivery_channel,delivery_status,tx_hash,created_at,updated_at FROM order_ledger WHERE order_id=?").bind(orderId).first();
      } catch { row = null; }
      if (!row) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);
      if (String(row.tx_hash || "").toLowerCase() !== txHash) return json({ ok: false, error: "ORDER_ACCESS_DENIED" }, 403);
      const out:any = {
        ok: true, order_id: row.order_id, order_status: row.status, payment_status: row.payment_status,
        price_source: row.price_source, expected_amount: row.expected_amount, amount_paid: row.amount_paid,
        rows_in: row.rows_in, rows_out: row.rows_out, qa_report: row.qa_report,
        delivery_channel: row.delivery_channel, delivery_status: row.delivery_status,
        created_at: row.created_at, updated_at: row.updated_at,
        message: row.status === "DELIVERED"
          ? "Delivered. Artifacts are included; email delivery was not promised."
          : row.status === "PENDING_CONFIRMATION"
            ? "Payment settled; awaiting on-chain confirmations. Do not pay again — delivery completes automatically."
            : "Order recorded; see order_status. Do not pay again for this order.",
      };
      if (row.status === "DELIVERED") {
        const storage = getFileStorage(env);
        const artifacts:any = {};
        for (const [kind, key] of [["clean_csv","cleaned_csv"],["qa_report","qa_report"],["change_log","change_log"]] as const) {
          try {
            const file = await storage.get(env.DB, orderId, kind);
            if (file?.bytes) artifacts[key] = new TextDecoder().decode(file.bytes);
          } catch { /* artifact unavailable; status above stays truthful */ }
        }
        out.artifacts = artifacts;
      }
      return json(out);
    }
    if ((request.method === "GET" || request.method === "HEAD" || request.method === "POST") && pathname === "/x402/atlas_ai_data_qa_v1") {
      if (request.method === "POST") {
        const limited = rateLimit(request, { bucket: "x402", limit: 30, windowMs: 60_000 });
        if (limited) return limited;
        const tooBig = contentLengthPreReject(request, BODY_LIMITS.order);
        if (tooBig) return tooBig;
      }
      const localX402TestMode = isLocalX402TestMode(env as any, request.url);
      if (localX402TestMode) {
        // Test-only local route bootstrapping: production D1 schema remains managed by deployment migrations.
        await ensureOrderSchema(env.DB);
        await ensureCommercialSchema(env.DB);
        const testProduct = await env.DB.prepare("SELECT product_id FROM products WHERE product_id=?").bind(OFFER_PRODUCT_ID).first();
        if (!testProduct) await upsertProduct(env.DB,{product_id:OFFER_PRODUCT_ID,name:"ATLAS AI Agent Data QA",description:"Synthetic route-test product",unit:"order",price_usdc:STANDARD_TIER.price_usdc,pricing_mode:"FIXED",status:"ACTIVE"});
      }
      // Direct x402 purchase is allowed: delivery is the immediate API
      // response. The A2A task header is only for A2A-delegated calls and
      // must match the claimed task capability; forging it is refused,
      // omitting it is a normal direct purchase. Email is never promised.
      const a2aTaskId = String(request.headers.get("x-atlas-a2a-task-id") || "").trim();
      const signatureForTask = String(request.headers.get("PAYMENT-SIGNATURE") || "").trim();
      let a2aTaskContextValid = false;
      if (request.method === "POST" && a2aTaskId && signatureForTask) {
        try { a2aTaskContextValid = await verifyA2ATaskCapability(env.DB, a2aTaskId, signatureForTask); } catch { a2aTaskContextValid = false; }
      }
      if (request.method === "POST" && a2aTaskId && !a2aTaskContextValid) {
        return json({ ok: false, error: "A2A_TASK_CONTEXT_INVALID", message: "The supplied A2A task context does not match a claimed task. Omit the header for a direct x402 purchase." }, 403);
      }
      // Live payment challenges require real verification and delivery configuration.
      // The dual-flag local test mode is isolated and uses a mock facilitator.
      if (!localX402TestMode) {
        const readinessError = getPaidOfferReadinessError(env as any);
        if (readinessError) {
          logX402Route503(request, "X402_OFFER_NOT_READY", { product_id: OFFER_PRODUCT_ID, dependency: "paid_offer_readiness" });
          return json({ ok: false, error: "X402_OFFER_NOT_READY", detail: readinessError }, 503);
        }
      }
      const wallet = String(env.ATLAS_WALLET_ADDRESS || "").trim();
      if (!wallet) {
        logX402Route503(request, "X402_WALLET_NOT_CONFIGURED", {
          product_id: OFFER_PRODUCT_ID,
          wallet_configured: false,
        });
        return json({ ok: false, error: "X402_WALLET_NOT_CONFIGURED" }, 503);
      }
      let product:any = null;
      try { product = await env.DB.prepare("SELECT product_id,status,price_usdc FROM products WHERE product_id=?").bind(OFFER_PRODUCT_ID).first(); } catch { product = null; }
      if (!product || String(product.status) !== "ACTIVE" || Number(product.price_usdc) !== STANDARD_TIER.price_usdc) {
        logX402Route503(request, "X402_PRODUCT_NOT_READY", {
          product_id: OFFER_PRODUCT_ID,
          product_status: product ? String(product.status) : "MISSING",
          price_matches: !!product && Number(product.price_usdc) === STANDARD_TIER.price_usdc,
        });
        return json({ ok: false, error: "X402_PRODUCT_NOT_READY" }, 503);
      }
      const tierParam = new URL(request.url).searchParams.get("tier");
      const requestedTier = tierParam ? tierById(tierParam) : null;
      if (tierParam && (!requestedTier || !requestedTier.paid)) {
        return json({ ok: false, error: "UNKNOWN_TIER", tiers: PAID_TIERS.map((tier:any) => tier.id) }, 400);
      }
      const req = x402Requirements(origin, { wallet, asset: BASE_USDC_CONTRACT, tier: requestedTier?.id || null });
      const paymentRequiredHeader = btoa(JSON.stringify(req));
      if (request.method === "GET" || request.method === "HEAD") {
        return new Response(request.method === "HEAD" ? null : JSON.stringify(req), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      }

      // Wave 2 ordering: PAYMENT-SIGNATURE presence/format/requirements are
      // checked BEFORE reading or parsing the dataset (an unpaid caller must
      // not force XLSX parsing), while dataset validation still runs BEFORE
      // nonce claim/verify/settle (a malformed order must never settle).
      const signatureHeader = request.headers.get("PAYMENT-SIGNATURE");
      if (!signatureHeader) return new Response(JSON.stringify({ ok: false, error: "PAYMENT-SIGNATURE header is required" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      let paymentPayload;
      try { paymentPayload = JSON.parse(atob(signatureHeader)); } catch { return new Response(JSON.stringify({ ok: false, error: "INVALID_PAYMENT_SIGNATURE" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } }); }
      if (paymentPayload?.x402Version !== 2 || !paymentPayload?.accepted || !paymentPayload?.payload) return new Response(JSON.stringify({ ok: false, error: "INVALID_PAYMENT_PAYLOAD" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      const accepted = paymentPayload.accepted;
      const tier = paidTierByBaseUnits(accepted.amount);
      const paymentRequirements = tier
        ? req.accepts.find((a:any) => String(a.amount) === String(accepted.amount)) || x402Requirements(origin, { wallet, asset: BASE_USDC_CONTRACT, tier: tier.id }).accepts[0]
        : null;
      const requirementsMatch = !!tier && !!paymentRequirements
        && String(accepted.scheme || "") === String(paymentRequirements.scheme)
        && String(accepted.network || "") === String(paymentRequirements.network)
        && String(accepted.asset || "").toLowerCase() === String(paymentRequirements.asset).toLowerCase()
        && String(accepted.payTo || "").toLowerCase() === String(paymentRequirements.payTo).toLowerCase()
        && String(accepted.amount || "") === String(paymentRequirements.amount);
      if (!requirementsMatch) return new Response(JSON.stringify({ ok: false, error: "PAYMENT_REQUIREMENTS_MISMATCH", message: "Amount must exactly match a tier: trial 10000, agent 1000000, standard 15000000 base units." }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      const payerWallet = String(paymentPayload.payload?.authorization?.from || "").trim().toLowerCase();

      const nonce = String(paymentPayload.payload?.authorization?.nonce || "").trim();
      if (!nonce) return new Response(JSON.stringify({ ok: false, error: "PAYMENT_NONCE_REQUIRED" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });

      // Parse and validate the paid resource request BEFORE settlement. A malformed
      // order must never cause a customer payment to be settled.
      let input: any = {};
      const ct = request.headers.get("content-type") || "";
      let cappedRequest: Request;
      try {
        cappedRequest = requestWithBody(request, await readBodyLimited(request, BODY_LIMITS.order));
      } catch (e:any) {
        if (e instanceof BodyTooLargeError) return json({ ok: false, error: "REQUEST_BODY_TOO_LARGE", max_bytes: e.max_bytes }, 413);
        throw e;
      }
      try {
        if (ct.includes("multipart/form-data")) {
          const form = await cappedRequest.formData();
          const file = form.get("file_upload");
          input.client_email = form.get("client_email");
          input.__file_name = file && typeof file === "object" && "name" in file ? String(file.name) : String(form.get("file_name") || "upload.csv");
          if (file && typeof file === "object" && "arrayBuffer" in file) input.__file_bytes = new Uint8Array(await file.arrayBuffer());
        } else {
          const body: any = await cappedRequest.json();
          input.client_email = body.client_email;
          input.__file_name = body.file_name || "upload.csv";
          if (body.file_base64) {
            const bin = atob(String(body.file_base64));
            input.__file_bytes = Uint8Array.from(bin, (c: string) => c.charCodeAt(0));
          }
        }
      } catch { return json({ ok: false, error: "bad request body" }, 400); }
      if (!input.__file_bytes || !input.__file_name) return json({ ok: false, error: "file_upload/file_base64 is required" }, 400);
      const clientEmail = String(input.client_email || "").trim().toLowerCase();
      if (clientEmail && !/^\S+@\S+\.\S+$/.test(clientEmail)) return json({ ok: false, error: "INVALID_CLIENT_EMAIL" }, 400);
      // Trial identity is email AND payer wallet; both are required so the
      // one-per-customer claim can be enforced before settlement.
      if (tier.id === "trial" && (!clientEmail || !/^0x[0-9a-f]{40}$/.test(payerWallet))) {
        return json({ ok: false, error: "TRIAL_IDENTITY_REQUIRED", message: "Trial requires client_email and a payer wallet in the x402 authorization (one trial per customer: email + wallet). No payment was taken." }, 400);
      }
      input.client_email = clientEmail;
      input.__delivery_mode = a2aTaskContextValid ? "A2A" : "API";
      const MAX_ORDER_FILE_BYTES = 1_400_000;
      if (input.__file_bytes.length > MAX_ORDER_FILE_BYTES) return json({ ok: false, error: "FILE_SIZE_LIMIT_EXCEEDED", max_bytes: MAX_ORDER_FILE_BYTES, received_bytes: input.__file_bytes.length }, 413);
      const ext = String(input.__file_name).toLowerCase().split(".").pop();
      if (!["csv","xlsx"].includes(ext || "")) return json({ok:false,error:"UNSUPPORTED_FILE_TYPE",supported:["csv","xlsx"]},415);
      try {
        const parsed = ext === "xlsx" ? await extractXLSX(input.__file_bytes) : extractCSV(input.__file_bytes);
        const usable = parsed.filter((r:any) => r && Object.values(r).some((v:any) => v !== null && v !== undefined && String(v).trim() !== ""));
        if (!usable.length) return json({ok:false,error:"EMPTY_DATASET"},400);
        if (parsed.length > tier.max_rows) return json({ok:false,error:"ROW_LIMIT_EXCEEDED",tier:tier.id,max_rows:tier.max_rows,received_rows:parsed.length,message:"Row cap for tier " + tier.id + " is " + tier.max_rows + "; no payment was taken. Use a larger tier."},413);
      } catch (e:any) {
        return json({ok:false,error:"INVALID_DATASET",detail:String(e?.message || e)},400);
      }

      // Trial gate BEFORE verify/settle: atomically claim email+wallet.
      // A repeat trial is refused here, before any payment is taken.
      let trialClaimed = false;
      if (tier.id === "trial") {
        await ensureOrderSchema(env.DB);
        const claim = await claimTrial(env.DB, { clientEmail, payerWallet, claimRef: nonce });
        if (!claim.ok) {
          const status = claim.error === "TRIAL_ALREADY_USED" ? 409 : 503;
          return json({ ok: false, error: claim.error, tier: tier.id,
            message: claim.error === "TRIAL_ALREADY_USED"
              ? "Trial already used for this email or payer wallet. No payment was taken; use the agent (1 USDC/1,000 rows) or standard (15 USDC/5,000 rows) tier."
              : "Trial eligibility could not be verified; no payment was taken. Retry or use agent/standard." }, status);
        }
        trialClaimed = true;
      }

      // Idempotency is claimed before settlement. A unique D1 key prevents the same
      // EIP-3009 nonce from reaching /settle twice.
      const nonceKey = "x402_nonce|" + nonce;
      const nonceClaim = await env.DB.prepare(
        "INSERT INTO execution_state (idempotency_key,record_kind,status,payload_json,updated_at) VALUES (?,?,?,?,datetime('now')) ON CONFLICT(idempotency_key) DO NOTHING"
      ).bind(nonceKey, "x402_nonce", "SETTLEMENT_RESERVED", JSON.stringify({ nonce, product_id: OFFER_PRODUCT_ID, tier: tier.id, price_source: tier.price_source })).run();
      if (Number(nonceClaim.meta?.changes || 0) !== 1) {
        if (trialClaimed) await releaseTrialClaim(env.DB, nonce);
        return json({ ok: false, error: "PAYMENT_NONCE_ALREADY_USED" }, 409);
      }

      const facilitator = String(env.X402_FACILITATOR_URL || "https://facilitator.payai.network").replace(/\/$/, "");
      const facilitatorPayload = { ...paymentPayload, resource: paymentPayload.resource || req.resource, extensions: paymentPayload.extensions || req.extensions };
      const facilitatorBody = JSON.stringify({ x402Version: 2, paymentPayload: facilitatorPayload, paymentRequirements });
      let verifyResponse;
      try { verifyResponse = await fetch(facilitator + "/verify", { method: "POST", headers: { "content-type": "application/json" }, body: facilitatorBody, signal: AbortSignal.timeout(15000) }); } catch (e) {
        await env.DB.prepare("DELETE FROM execution_state WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'").bind(nonceKey).run();
        if (trialClaimed) await releaseTrialClaim(env.DB, nonce);
        logX402Route503(request, "X402_VERIFY_UNAVAILABLE", {
          product_id: OFFER_PRODUCT_ID,
          dependency: "x402_facilitator",
          phase: "verify",
          failure_kind: "fetch_exception",
        });
        return json({ ok: false, error: "X402_VERIFY_UNAVAILABLE", detail: String(e?.message || e) }, 503);
      }
      let verifyData; try { verifyData = await verifyResponse.json(); } catch { verifyData = { isValid: false, invalidReason: "invalid_facilitator_response" }; }
      if (!verifyResponse.ok || verifyData?.isValid !== true) {
        await env.DB.prepare("DELETE FROM execution_state WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'").bind(nonceKey).run();
        if (trialClaimed) await releaseTrialClaim(env.DB, nonce);
        return new Response(JSON.stringify({ ok: false, error: "PAYMENT_NOT_VERIFIED", reason: verifyData?.invalidReason || "facilitator_rejected_payment" }), { status: 402, headers: { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-REQUIRED": paymentRequiredHeader } });
      }

      let settleResponse;
      try { settleResponse = await fetch(facilitator + "/settle", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": "x402-" + nonce }, body: facilitatorBody, signal: AbortSignal.timeout(30000) }); } catch (e) {
        // The facilitator may have settled before the connection failed. Never release
        // this nonce on an ambiguous outcome: doing so could allow a duplicate settle.
        await env.DB.prepare("UPDATE execution_state SET status='SETTLEMENT_REVIEW', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=? AND status='SETTLEMENT_RESERVED'")
          .bind(JSON.stringify({ nonce, product_id: OFFER_PRODUCT_ID, settlement_state: "UNKNOWN", reason: "settle_request_outcome_unknown" }), nonceKey).run();
        logX402Route503(request, "X402_SETTLEMENT_REVIEW_REQUIRED", {
          product_id: OFFER_PRODUCT_ID,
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
          .bind(JSON.stringify({ nonce, product_id: OFFER_PRODUCT_ID, settlement_state: "UNKNOWN_OR_UNCONFIRMED", http_status: settleResponse.status, reason: String(settleData?.errorReason || "invalid_facilitator_settlement_response") }), nonceKey).run();
        logX402Route503(request, "X402_SETTLEMENT_REVIEW_REQUIRED", {
          product_id: OFFER_PRODUCT_ID,
          phase: "settle",
          settlement_state: "UNKNOWN_OR_UNCONFIRMED",
          facilitator_http_status: settleResponse.status,
          manual_reconciliation_required: true,
        });
        return json({ ok: false, error: "X402_SETTLEMENT_REVIEW_REQUIRED", reason: "Facilitator did not provide a confirmed settlement transaction; nonce locked to prevent duplicate settlement." }, 503);
      }
      await env.DB.prepare("UPDATE execution_state SET status='SETTLED', payload_json=?, updated_at=datetime('now') WHERE idempotency_key=?").bind(JSON.stringify({ nonce, tx_hash: String(settleData.transaction), product_id: OFFER_PRODUCT_ID, tier: tier.id, price_source: tier.price_source }), nonceKey).run();

      input.tx_hash = String(settleData.transaction);
      input.__order_id = "X402-" + String(settleData.transaction).slice(2, 18);
      if (trialClaimed) await attachTrialClaimOrder(env.DB, nonce, input.__order_id);
      input.__x402_expected_amount = tier.price_usdc;
      input.__x402_tier_id = tier.id;
      input.__payer_wallet = payerWallet;
      input.__x402_product_id = OFFER_PRODUCT_ID;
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
          price_source: tier.price_source,
          expected_amount: tier.price_usdc,
          payer_wallet: payerWallet,
        });
        order = { order_id: input.__order_id, order_status: "REVIEW_REQUIRED", tier: tier.id, price_source: tier.price_source, error };
      }

      const paymentResponse = JSON.stringify(settleData);
      const headers: Record<string,string> = { "content-type": "application/json", "cache-control": "no-store", "PAYMENT-RESPONSE": btoa(paymentResponse) };
      const orderStatusUrl = origin + "/orders/" + order.order_id + "?tx_hash=" + input.tx_hash;
      if (order.order_status === "DELIVERED") return new Response(JSON.stringify({ ok: true, payment: settleData, order, order_status_url: orderStatusUrl }), { status: 200, headers });
      if (order.order_status === "PENDING_CONFIRMATION") return new Response(JSON.stringify({ ok: true, pending: true, payment: settleData, order, order_status_url: orderStatusUrl, message: "Payment settled; awaiting on-chain confirmations. Do not pay again — poll order_status_url; delivery completes automatically." }), { status: 202, headers });
      if (order.order_status === "DUPLICATE_TX") return new Response(JSON.stringify({ ok: false, payment: settleData, order, order_status_url: orderStatusUrl }), { status: 409, headers });
      // Post-settlement non-delivery (review/QA/delivery failure): the
      // customer paid, so this is 202 + reconciliation, never a bare 500.
      return new Response(JSON.stringify({ ok: false, pending: true, payment: settleData, order, order_status_url: orderStatusUrl, message: "Payment settled and recorded; the order needs reconciliation. Do not pay again — poll order_status_url." }), { status: 202, headers });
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
    if (pathname === "/mcp" || pathname === "/authorize" || pathname === "/callback" || pathname === "/register" || pathname === "/token") {
      if (request.method === "POST") {
        const tooBig = contentLengthPreReject(request, BODY_LIMITS.mcp);
        if (tooBig) return tooBig;
      }
      return mcpOAuth.fetch(request, env, ctx);
    }
    const url = new URL(request.url);

    // Telegram cancelled 2026-12-15: former routes are gone, truthfully.
    if (url.pathname === '/internal/telegram-test' || url.pathname === '/webhook/telegram') {
      return json({ ok: false, error: 'TELEGRAM_REMOVED', founder_channel: 'muse_chat' }, 410);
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
      return new Response(JSON.stringify({ ok: true, service: 'atlas-worker', phase: 'M6', git_sha: env.ATLAS_GIT_SHA || 'unknown', db, ai_provider: env.AI_PROVIDER || 'MOCK', brave: env.BRAVE || 'MOCK', telegram: 'REMOVED', founder_channel: 'muse_chat', alerts: 'durable_log_only', email: env.EMAIL_PROVIDER || 'MOCK', payment: String(env.PAYMENT_PROVIDER || '').trim() || 'UNSET' }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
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
      const limited = rateLimit(request, { bucket: 'order-webhook', limit: 30, windowMs: 60_000 });
      if (limited) return limited;
      const tooBig = contentLengthPreReject(request, BODY_LIMITS.order);
      if (tooBig) return tooBig;
      const t0 = Date.now();
      await ensureCommercialSchema(env.DB);
      await ensureOrderSchema(env.DB);
      let input: any = {};
      const ct = request.headers.get('content-type') || '';
      let cappedRequest: Request;
      try {
        cappedRequest = requestWithBody(request, await readBodyLimited(request, BODY_LIMITS.order));
      } catch (e:any) {
        if (e instanceof BodyTooLargeError) return json({ ok: false, error: 'REQUEST_BODY_TOO_LARGE', max_bytes: e.max_bytes }, 413);
        throw e;
      }
      try {
        if (ct.includes('multipart/form-data')) {
          const form = await cappedRequest.formData();
          input.client_email = form.get('client_email');
          input.tx_hash = form.get('tx_hash');
          const file = form.get('file_upload');
          if (file && typeof file === 'object' && 'arrayBuffer' in file) {
            input.__file_name = (file as File).name;
            input.__file_bytes = new Uint8Array(await (file as File).arrayBuffer());
          }
        } else {
          // JSON test path (no real file possible — used only by local tests)
          const body: any = await cappedRequest.json();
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
      logStructured('error', 'atlas_unhandled_fetch_exception', { code, method: request.method, path: new URL(request.url).pathname });
      await recordCriticalOpsAlert(env as any, 'fetch_handler', code);
      return json({ ok: false, error: 'INTERNAL_ERROR' }, 500);
    }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Browser-agent CORS (cycle 80): preflight for public paid/preview/
    // discovery paths only; founder/OAuth routes are not on the allowlist
    // in src/core/cors.js and keep same-origin behaviour.
    const preflight = corsPreflight(request);
    if (preflight) return preflight;
    return withPublicCors(request, await handleFetch(request, env, ctx));
  },

  // Cron entry point. Schedules are declared in wrangler.toml. Engines are
  // idempotent (each self-skips when there is nothing new). Alerts/reports
  // are durable log records only — no external send (Telegram cancelled
  // 2026-12-15); they surface via MCP read tools and Muse chat.
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    // Dedicated 5-minute recovery trigger: surface interrupted x402 payment
    // flows for explicit reconciliation. No event replay: founder work is
    // never blindly re-run (legacy PENDING events are flagged RECOVERY_REVIEW
    // by the recovery sweep below).
    if (event.cron === "*/5 * * * *") {
      try {
        // Surface interrupted x402 payment flows for explicit reconciliation.
        // This is intentionally status-only: never release a nonce or retry settlement here.
        const configuredStaleMinutes = Number(env.RECOVERY_STALE_MINUTES ?? 30);
        const staleMinutes = Number.isFinite(configuredStaleMinutes) ? Math.max(5, configuredStaleMinutes) : 30;
        const paymentRecovery = await recoverStaleX402Payments(env.DB, staleMinutes);
        // Complete PENDING_CONFIRMATION orders whose receipts are now buried.
        try { await recoverPendingX402Orders(env.DB, env as any); } catch (e:any) { console.error('PENDING_CONFIRMATION_RECOVERY_FAILED', String(e?.message || e)); }
        const settlementAlert = await recordX402SettlementReviewAlert(paymentRecovery, env as any);
        if (settlementAlert?.recorded === false && settlementAlert.reason !== 'NO_NEW_REVIEW_ROWS') {
          await recordCriticalOpsAlert(env as any, 'x402_settlement_alert', String(settlementAlert.reason || 'RECORD_FAILED'));
        }
      } catch (e: any) {
        console.error('PENDING_EVENT_RECOVERY_SCAN_FAILED', String(e?.message || e));
        await recordCriticalOpsAlert(env as any, 'x402_recovery_sweep', String(e?.code || e?.name || 'RECOVERY_SCAN_FAILED'));
      }
      return;
    }
    const run = async () => {
      const results: Record<string, unknown> = {};
      // Conservative recovery: never replay payment claims or CEO AI work blindly.
      // Flag stale nonterminal rows for explicit reconciliation rather than claiming success.
      try {
        const configuredStaleMinutes = Number(env.RECOVERY_STALE_MINUTES ?? 30);
        const staleMinutes = Number.isFinite(configuredStaleMinutes) ? Math.max(5, configuredStaleMinutes) : 30;
        const events = await env.DB.prepare("UPDATE event_log SET status='RECOVERY_REVIEW', error=COALESCE(error, 'Stale PENDING event requires safe review; automatic replay suppressed') WHERE status='PENDING' AND created_at < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        const orders = await env.DB.prepare("UPDATE order_ledger SET status='REVIEW_REQUIRED', error=COALESCE(error, 'Stale PENDING order requires payment/provider reconciliation'), updated_at=datetime('now') WHERE status='PENDING' AND created_at < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        // A stale SENDING outbox row is provider-outcome-ambiguous: never retry it automatically,
        // because the provider may already have accepted the message before the Worker crashed.
        const deliveries = await env.DB.prepare("UPDATE delivery_outbox SET status='REVIEW_REQUIRED', last_error=COALESCE(last_error, 'Stale SENDING delivery requires provider reconciliation; automatic retry suppressed'), updated_at=datetime('now') WHERE status='SENDING' AND COALESCE(updated_at, created_at) < datetime('now', '-' || ? || ' minutes')").bind(staleMinutes).run();
        results.recovery_sweep = { stale_minutes: staleMinutes, events_flagged: events.meta?.changes || 0, orders_flagged: orders.meta?.changes || 0, deliveries_flagged: deliveries.meta?.changes || 0 };
      } catch (e: any) {
        results.recovery_sweep = { error: String(e?.message || e) };
        await recordCriticalOpsAlert(env as any, 'recovery_sweep', String(e?.code || e?.name || 'RECOVERY_SWEEP_FAILED'));
      }
      // Route each engine only from its declared schedule. Previously every non-recovery
      // cron invoked the daily report, revenue watch, and telegraph monitor together.
      // That wasted reads and made overlapping report sends possible at schedule boundaries.
      const scheduledJobs = [
        ['daily_report', '0 21 * * *', () => runDailyReport(env)],
        ['retention', '0 21 * * *', () => runRetention(env.DB, { env: env as any })],
        ['revenue_watch', '*/30 * * * *', () => runRevenueWatch(env)],
        ['self_check', '*/30 * * * *', () => runSelfCheck(env.DB)],
        ['telegraph_monitor', '*/15 * * * *', () => runTelegraphMonitor(env)],
        ['growth_cycle', '*/15 * * * *', () => runGrowthCycle(env.DB, env.ATLAS_ORIGIN || 'https://atlas-worker.hosamhosaam5.workers.dev')],
      ] as const;
      for (const [name, expectedCron, fn] of scheduledJobs) {
        if (event.cron !== expectedCron) continue;
        try {
          const jobResult: any = await fn();
          results[name] = jobResult;
          if (Number(jobResult?.failed || 0) > 0) {
            await recordCriticalOpsAlert(env as any, name, 'ALERT_RECORD_FAILED');
          }
        } catch (e: any) {
          results[name] = { error: String(e?.message || e) };
          await recordCriticalOpsAlert(env as any, name, String(e?.code || e?.name || 'SCHEDULED_JOB_FAILED'));
        }
      }
      return results;
    };
    ctx.waitUntil(run());
  },
};

// Deployment verification: x402 production metadata synchronized.
