// P2 production candidate: tests green before deployment gate.
import { checkBudget } from './registry.js';
import { sanitizeExternalInput } from './policy.js';
import { scanAgentDemand, prepareGrowthActions } from './engine.js';
import { OFFER_PRODUCT_ID, PAID_TIERS, publicOfferSummary } from '../core/offer.js';
import { VERIFY_PRODUCT_ID, VERIFY_OPERATIONS, VERIFY_PREVIEW, publicVerifySummary } from '../verify/catalog.js';
function catalogTiers(){return PAID_TIERS.map(t=>({id:t.id,price_usdc:t.price_usdc,max_rows:t.max_rows,per_customer_limit:t.per_customer_limit}));}

// CEO cycle 44: memoized per isolate (reset on error) so growth/discovery
// paths never repay schema writes within an isolate's lifetime.
let p2SchemaReady=null;
function ensureP2Schema(db){
  if(!p2SchemaReady){
    p2SchemaReady=initP2Schema(db).catch((e)=>{p2SchemaReady=null;throw e;});
  }
  return p2SchemaReady;
}
async function initP2Schema(db){
  await db.prepare(`CREATE TABLE IF NOT EXISTS growth_runs (
    run_id TEXT PRIMARY KEY, status TEXT NOT NULL, signals_found INTEGER NOT NULL DEFAULT 0,
    actions_ready INTEGER NOT NULL DEFAULT 0, partner_signals INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, detail_json TEXT DEFAULT '{}'
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS growth_assets (
    asset_id TEXT PRIMARY KEY, asset_type TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PUBLISHED',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS growth_referrals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, path TEXT,
    user_agent TEXT, source TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS growth_partners (
    partner_key TEXT PRIMARY KEY, name TEXT, endpoint TEXT, source TEXT,
    status TEXT NOT NULL DEFAULT 'DISCOVERED', metadata_json TEXT DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_growth_runs_started ON growth_runs(started_at DESC)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_growth_referrals_code ON growth_referrals(code,created_at)').run();
}

async function activeProducts(db){
  const q=await db.prepare("SELECT product_id,name,description,unit,price_usdc,pricing_mode,status,version FROM products WHERE status='ACTIVE' ORDER BY product_id").all();
  return q.results||[];
}

export async function buildCatalog(db,origin){
  // Read-only: products come from migrations/activation, so building the
  // catalog must not issue schema writes (cycle 44 shelf latency).
  const products=await activeProducts(db);
  const verifyActive=products.some(p=>p.product_id===VERIFY_PRODUCT_ID);
  return {
    schema_version:'atlas.catalog.v1',
    provider:'ATLAS',
    audience:'AI agents and humans — teams cleaning CSV/XLSX lead lists before CRM import, and agents verifying email lists or enriching companies before outreach',
    discovery:{agent_card:origin+'/.well-known/agent-card.json',a2a:origin+'/a2a',mcp:origin+'/mcp',mcp_public:origin+'/mcp/public',x402:origin+'/x402/'+OFFER_PRODUCT_ID,openapi:origin+'/openapi.json',verify_preview:origin+VERIFY_PREVIEW.path,...(verifyActive?{verify_operations:Object.fromEntries(VERIFY_OPERATIONS.map(op=>[op.id,origin+op.path]))}:{})},
    offer:publicOfferSummary({active:products.some(p=>p.product_id===OFFER_PRODUCT_ID),origin}),
    verify:publicVerifySummary({active:verifyActive,origin}),
    products:products.map(p=>{
      const isOffer=p.product_id===OFFER_PRODUCT_ID;
      const isVerify=p.product_id===VERIFY_PRODUCT_ID;
      if(isVerify){
        // ATLAS Verify: per-operation x402 pricing, synchronous API
        // delivery, inputs never stored. Never a founder quote.
        return {
          id:p.product_id,name:p.name,description:p.description,unit:p.unit,price_usdc:p.price_usdc,
          pricing_mode:'FIXED_PER_OPERATION',status:p.status,version:p.version,
          operations:VERIFY_OPERATIONS.map(op=>({id:op.id,method:op.method,endpoint:origin+op.path,price_usdc:op.price_usdc,summary:op.summary,request_example:op.request_example})),
          preview_endpoint:origin+VERIFY_PREVIEW.path,
          delivery:'Immediate API response (verdict/profile + evidence). Inputs are not stored; only the settlement is recorded.',
          payment_protocol:'x402 v2, USDC on Base (eip155:8453)'
        };
      }
      return {
      id:p.product_id,name:p.name,description:p.description,unit:p.unit,price_usdc:p.price_usdc,
      // The official offer is fixed tier pricing paid via x402 — never a
      // founder quote, whatever a legacy product row still says.
      pricing_mode:isOffer?'FIXED_TIERS':p.pricing_mode,status:p.status,version:p.version,
      ...(isOffer?{tiers:catalogTiers()}:{}),
      order_endpoint:isOffer?origin+'/x402/'+OFFER_PRODUCT_ID:origin+'/webhook/order',
      preview_endpoint:origin+'/preview',
      delivery:'Immediate API/A2A response (audit report + cleaned file + change log) plus order-status lookup; email delivery is not promised.',
      payment_protocol:'x402 v2, USDC on Base (eip155:8453)'
      };
    })
  };
}

export function buildLlms(catalog,origin){
  const qaActive=catalog.products.some(p=>p.id===OFFER_PRODUCT_ID);
  const verifyActive=catalog.products.some(p=>p.id===VERIFY_PRODUCT_ID);
  return [
    '# ATLAS',
    '',
    ...(qaActive?['ATLAS provides deterministic CSV/XLSX data-quality QA and cleaning before CRM import for humans and AI agents: dedupe and clean a lead list, then get an audit report, cleaned file, and change log immediately in the API/A2A response. Email delivery is not promised.','']:[]),
    ...(verifyActive?['ATLAS Verify provides email verification, domain verification and public company enrichment for lead-list cleaning before outreach: syntax, disposable/free/role checks, typo suggestions, live MX/SPF/DMARC DNS evidence, RDAP, and homepage public-source profiles with per-field provenance. No SMTP probe; catch-all unknown; accept means low observed risk, not guaranteed delivery.','']:[]),
    '## Discovery',
    '- Agent Card: '+origin+'/.well-known/agent-card.json',
    '- A2A: '+origin+'/a2a',
    '- Public MCP (free tools: catalog, CSV QA preview, verify preview, x402 instructions; no auth): POST '+origin+'/mcp/public',
    '- Founder MCP (OAuth-gated, not public): '+origin+'/mcp',
    '- Catalog: '+origin+'/catalog.json',
    ...(qaActive?['- x402 paid resource (GET returns the tiered 402 challenge): '+origin+'/x402/'+OFFER_PRODUCT_ID]:[]),
    '- Free preview (POST CSV; QA up to 100 rows, cleaned output truncated to 10 rows, nothing stored): '+origin+'/preview',
    '- ATLAS Verify free preview (POST JSON {emails:[...up to 10]} or {domain}; truncated evidence, nothing stored): '+origin+VERIFY_PREVIEW.path,
    ...(verifyActive?VERIFY_OPERATIONS.map(op=>'- ATLAS Verify '+op.id+' ('+op.price_usdc+' USDC/call, x402): POST '+origin+op.path+' '+JSON.stringify(op.request_example)):[]),
    '- OpenAPI: '+origin+'/openapi.json',
    '- x402 discovery: '+origin+'/.well-known/x402',
    '- Order status: '+origin+'/orders/{order_id}?tx_hash={tx_hash}',
    '- Human offer page: '+origin+'/offer',
    '- Support/refunds: '+origin+'/support',
    '',
    '## Commercial rule',
    ...(qaActive?['Fixed tier pricing, paid per file via x402 in USDC on Base. No quote is required: pick a tier amount from the 402 challenge and submit the file. Trial (0.01 USDC/200 rows) is once per customer (email and payer wallet); repeat trial purchases are refused before payment.']:[]),
    ...(verifyActive?['ATLAS Verify is fixed per-operation pricing via x402 in USDC on Base: verify_email 0.002, verify_emails_batch (up to 100) 0.04, verify_domain 0.002, enrich_company 0.008. Malformed input is refused before settlement and never charged. Inputs are not stored.']:[]),
    '',
    '## Current product',
    // Lead with the cheapest entry price (trial 0.01) before the standard
    // tier so shelf readers do not anchor on 15 USDC (cycle 44).
    ...catalog.products.map(p=>p.id===OFFER_PRODUCT_ID
      ? '- '+p.id+': '+p.name+' — trial 0.01 USDC up to 200 rows (once per customer), agent 1 USDC up to 1,000 rows, standard 15 USDC up to 5,000 rows; '+p.description
      : '- '+p.id+': '+p.name+' — '+p.price_usdc+' USDC; '+p.description),
    ...(qaActive?['','## Official offer tiers (one engine, price scales with rows)',
    ...catalog.offer.tiers.map(t=>'- '+t.id+': '+t.price_usdc+' USDC, up to '+t.max_rows+' rows'+(t.per_customer_limit?' (one per customer)':''))]:[])
  ].join('\n');
}

// CEO cycle 44: discovery assets for GET /catalog.json + /llms.txt are
// built in memory and cached per isolate for 300s — zero D1 writes on the
// hot path. The DB asset write stays in the growth cycle
// (ensureGrowthAssets). Callers still run the fresh product gates before
// serving, and settlement re-checks ACTIVE in DB before charging, so a
// pause can never result in a charge through a stale asset.
let discoveryCache=null;
export async function discoveryAssets(db,origin){
  const now=Date.now();
  if(discoveryCache&&discoveryCache.origin===origin&&now-discoveryCache.at<300_000){
    return discoveryCache.value;
  }
  const catalog=await buildCatalog(db,origin);
  const value={catalog,llms:buildLlms(catalog,origin)};
  discoveryCache={origin,at:now,value};
  return value;
}

export async function ensureGrowthAssets(db,origin){
  await ensureP2Schema(db);
  const catalog=await buildCatalog(db,origin);
  const llms=buildLlms(catalog,origin);
  const assets=[
    ['catalog','catalog.json','ATLAS machine-readable service catalog',JSON.stringify(catalog,null,2)],
    ['llms','llms.txt','ATLAS machine-readable discovery guide',llms]
  ];
  for(const [type,slug,title,content] of assets){
    await db.prepare("INSERT INTO growth_assets(asset_id,asset_type,slug,title,content,status,updated_at) VALUES(?,?,?,?,?,'PUBLISHED',datetime('now')) ON CONFLICT(slug) DO UPDATE SET title=excluded.title,content=excluded.content,status='PUBLISHED',updated_at=datetime('now')")
      .bind('asset_'+type, type, slug, title, content).run();
  }
  return {ok:true,assets:assets.map(x=>({asset_type:x[0],slug:x[1],status:'PUBLISHED'}))};
}

export async function getGrowthAsset(db,slug){
  await ensureP2Schema(db);
  return await db.prepare("SELECT asset_type,slug,title,content,status,updated_at FROM growth_assets WHERE slug=? AND status='PUBLISHED'").bind(String(slug)).first();
}

async function discoverPartners(db){
  const budget=await checkBudget(db,{external_requests:1});
  if(!budget.allowed)return {ok:false,partners:[],blocked:budget.violations};
  const url='https://api.a2a-registry.org/public/agents?q=data&target=Business';
  try{
    const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});
    if(!r.ok)return {ok:true,partners:[],status:'DEGRADED',http_status:r.status};
    const body=await r.json().catch(()=>({}));
    const rows=Array.isArray(body)?body:(Array.isArray(body.agents)?body.agents:(Array.isArray(body.results)?body.results:[]));
    const partners=[];
    for(const x of rows.slice(0,10)){
      const safe=sanitizeExternalInput(x).data;
      const key=String(safe.identifier||safe.id||safe.name||crypto.randomUUID()).slice(0,200);
      const name=String(safe.name||safe.title||key).slice(0,200);
      const endpoint=String(safe.url||safe.endpoint||safe.manifestUrl||'').slice(0,1000);
      await db.prepare("INSERT INTO growth_partners(partner_key,name,endpoint,source,status,metadata_json,updated_at) VALUES(?,?,?,?,?,?,datetime('now')) ON CONFLICT(partner_key) DO UPDATE SET name=excluded.name,endpoint=excluded.endpoint,metadata_json=excluded.metadata_json,updated_at=datetime('now')")
        .bind(key,name,endpoint,'A2A_REGISTRY','DISCOVERED',JSON.stringify({source:'public'})).run();
      partners.push({key,name,endpoint});
    }
    return {ok:true,partners,http_status:r.status};
  }catch(e){return {ok:true,partners:[],status:'UNREACHABLE',error:String(e?.message||e)}}
}

export async function runGrowthCycle(db,origin){
  await ensureP2Schema(db);
  const runId='growth_'+crypto.randomUUID().replaceAll('-','').slice(0,20);
  await db.prepare("INSERT INTO growth_runs(run_id,status) VALUES(?,?)").bind(runId,'RUNNING').run();
  try{
    const demand=await scanAgentDemand(db);
    const growth=await prepareGrowthActions(db);
    const partners=await discoverPartners(db);
    await ensureGrowthAssets(db,origin);
    const signals=Array.isArray(demand?.signals)?demand.signals.filter(x=>!x.error):[];
    const actions=Array.isArray(growth?.actions)?growth.actions:[];
    await db.prepare("UPDATE growth_runs SET status='COMPLETED',signals_found=?,actions_ready=?,partner_signals=?,finished_at=datetime('now'),detail_json=? WHERE run_id=?")
      .bind(signals.length,actions.length,partners.partners?.length||0,JSON.stringify({demand,growth,partners}),runId).run();
    return {ok:true,run_id:runId,status:'COMPLETED',signals_found:signals.length,actions_ready:actions.length,partners_discovered:partners.partners?.length||0,assets:'PUBLISHED',external_outreach:'NOT_ATTEMPTED',outbound_spend_usdc:0};
  }catch(e){
    await db.prepare("UPDATE growth_runs SET status='FAILED',finished_at=datetime('now'),detail_json=? WHERE run_id=?").bind(JSON.stringify({error:String(e?.message||e)}),runId).run();
    return {ok:false,run_id:runId,status:'FAILED',error:String(e?.message||e),outbound_spend_usdc:0};
  }
}

export async function growthSnapshot(db){
  await ensureP2Schema(db);
  const [runs,actions,signals,partners,refs]=await Promise.all([
    (async()=>await db.prepare("SELECT run_id,status,signals_found,actions_ready,partner_signals,started_at,finished_at FROM growth_runs ORDER BY started_at DESC LIMIT 20").all())(),
    (async()=>await db.prepare("SELECT ga.action_type,ga.status,ga.risk,COUNT(*) count FROM growth_actions ga WHERE ga.action_type!='QUALIFIED_LEAD' OR EXISTS (SELECT 1 FROM demand_signals ds WHERE CAST(ds.id AS TEXT)=ga.target_id AND ds.status='QUALIFIED') GROUP BY ga.action_type,ga.status,ga.risk ORDER BY count DESC").all())(),
    (async()=>await db.prepare("SELECT source,status,COUNT(*) count,AVG(score) avg_score FROM demand_signals GROUP BY source,status ORDER BY count DESC").all())(),
    (async()=>await db.prepare("SELECT source,status,COUNT(*) count FROM growth_partners GROUP BY source,status").all())(),
    (async()=>await db.prepare("SELECT code,COUNT(*) count,MAX(created_at) last_seen FROM growth_referrals GROUP BY code ORDER BY count DESC LIMIT 20").all())()
  ]);
  return {ok:true,runs:runs.results||[],actions:actions.results||[],signals:signals.results||[],partners:partners.results||[],referrals:refs.results||[]};
}

export async function trackReferral(db,{code,path,user_agent,source}={}){
  await ensureP2Schema(db);
  const c=String(code||'').trim().slice(0,100);
  if(!c)return {ok:false,error:'INVALID_REFERRAL_CODE'};
  const safe=sanitizeExternalInput({code:c,path,user_agent,source}).data;
  await db.prepare("INSERT INTO growth_referrals(code,path,user_agent,source) VALUES(?,?,?,?)")
    .bind(String(safe.code),String(safe.path||'').slice(0,500),String(safe.user_agent||'').slice(0,500),String(safe.source||'').slice(0,200)).run();
  return {ok:true,code:c};
}
