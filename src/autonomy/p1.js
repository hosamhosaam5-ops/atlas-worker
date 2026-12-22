async function ensureP1Schema(db){await db.prepare(`CREATE TABLE IF NOT EXISTS agent_webhooks (webhook_id TEXT PRIMARY KEY,agent_id TEXT NOT NULL,url TEXT NOT NULL,events_json TEXT NOT NULL DEFAULT '[]',status TEXT NOT NULL DEFAULT 'ACTIVE',secret TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT)`).run();await db.prepare(`CREATE TABLE IF NOT EXISTS agent_tasks (task_id TEXT PRIMARY KEY,source TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'SUBMITTED',input_json TEXT NOT NULL DEFAULT '{}',output_json TEXT NOT NULL DEFAULT '{}',created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT)`).run();await db.prepare('CREATE INDEX IF NOT EXISTS idx_agent_webhooks_agent ON agent_webhooks(agent_id,status)').run();await db.prepare('CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status,created_at)').run();await db.prepare(`CREATE TABLE IF NOT EXISTS customer_events (id INTEGER PRIMARY KEY AUTOINCREMENT,event_type TEXT NOT NULL,entity_id TEXT,payload_json TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')))` ).run();try{await db.prepare('ALTER TABLE agent_webhooks ADD COLUMN secret TEXT').run();}catch{/* column already present (migration 0009 / fresh CREATE) */}}
import { checkBudget, registerCapability } from './registry.js';
import { sanitizeExternalInput, validateMarketplaceLead, authorizeAction } from './policy.js';
import { getFileStorage, base64FromBytes } from '../orders/storage.js';
import { BASE_USDC_CONTRACT, BASE_NETWORK } from '../core/money.js';
import { OFFER_PRODUCT_ID, PAID_TIERS, STANDARD_TIER, publicOfferSummary, tierById } from '../core/offer.js';
import { validatePublicHttpsUrl } from '../mcp/browser-policy.js';
import { verifyAgentSkill, publicVerifySummary } from '../verify/catalog.js';
import { qaBazaarExtension } from '../core/bazaar.js';
const clean=v=>sanitizeExternalInput(v).data;
async function hashTaskAccessToken(token){
  const bytes=new TextEncoder().encode(String(token||''));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
async function deriveTaskAccessToken(taskId,paymentSignature){
  if(!String(taskId||'')||!String(paymentSignature||''))return '';
  return hashTaskAccessToken(String(taskId)+':'+String(paymentSignature));
}
async function taskAccessAllowed(task,token){
  if(!task||!String(token||''))return false;
  let input={};try{input=JSON.parse(task.input_json||'{}')}catch{return false}
  const expected=String(input.result_access_token_hash||'');
  if(!expected)return false;
  const actual=await hashTaskAccessToken(token);
  if(actual.length!==expected.length)return false;
  let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
  return diff===0;
}
export async function verifyA2ATaskCapability(db,taskId,paymentSignature){
  if(!String(taskId||'')||!String(paymentSignature||''))return false;
  await ensureP1Schema(db);
  const task=await db.prepare('SELECT task_id,status,input_json FROM agent_tasks WHERE task_id=?').bind(String(taskId)).first();
  if(!task||String(task.status)!=='PROCESSING')return false;
  return taskAccessAllowed(task,await deriveTaskAccessToken(String(taskId),String(paymentSignature)));
}
async function buildTaskArtifacts(env,resultData){
  const artifacts=[{parts:[{kind:'data',data:resultData}]}];
  const orderId=String(resultData?.order_id||'');
  if(!orderId||!env?.DB)return artifacts;
  const storage=getFileStorage(env);
  for(const [kind,mimeType] of [['clean_csv','text/csv'],['qa_report','text/plain'],['change_log','text/plain']]){
    try{
      const file=await storage.get(env.DB,orderId,kind);
      if(file?.bytes)artifacts.push({parts:[{kind:'data',data:{file_name:file.file_name,mime_type:mimeType,content_base64:base64FromBytes(file.bytes)}}]});
    }catch{}
  }
  return artifacts;
}
export function agentCard(origin,{verifyActive=false}={}){const card={name:'ATLAS',description:'Deterministic pre-import QA for AI agents and humans: CSV/XLSX audit report, cleaned file, and change log, delivered immediately via API/A2A. Free preview (QA up to 100 rows, cleaned output truncated to 10 rows, nothing stored); trial 0.01 USDC up to 200 rows once per customer; agent 1 USDC up to 1,000 rows; standard 15 USDC up to 5,000 rows. Pay per file in USDC on Base via x402. Email delivery is not promised.',version:'1.0.0',provider:{organization:'ATLAS',url:origin},securitySchemes:{},securityRequirements:[],supportedInterfaces:[{url:origin+'/a2a',protocolBinding:'JSONRPC',protocolVersion:'1.0'}],capabilities:{streaming:false,pushNotifications:false,extensions:[{uri:'https://a2a-registry.org/extensions/registry/v1',description:'A2A Registry identity and payment discovery metadata',required:false,params:{identity:{provider:'github',username:'hosamhosaam5-ops',packageName:'github.hosamhosaam5-ops.atlas'},payment:{model:'paid',protocols:['x402'],direction:'inbound',rails:[{network:'base',token:'USDC',type:'stablecoin',protocol:'x402',caip2:BASE_NETWORK,contractAddress:BASE_USDC_CONTRACT}]}}},{uri:origin+'/extensions/commerce/v1',description:'ATLAS machine-readable commerce lifecycle and payment safety metadata',required:false,params:{manifestUrl:origin+'/commerce.json',x402RequirementsUrl:origin+'/x402/'+OFFER_PRODUCT_ID,settlement:'BASE_RPC_INBOUND',x402Settlement:'X402_FACILITATOR_PLUS_BASE_RPC_VERIFICATION',tiers:PAID_TIERS.map(t=>({id:t.id,price_usdc:t.price_usdc,max_rows:t.max_rows,per_customer_limit:t.per_customer_limit}))}}]},skills:[{id:'data_qa',name:'AI Agent Data QA & Transformation',description:'Deterministic pre-import QA: audit report + cleaned CSV/XLSX + change log. Tiers: trial 0.01 USDC/200 rows (once per customer), agent 1 USDC/1,000 rows, standard 15 USDC/'+STANDARD_TIER.max_rows.toLocaleString('en-US')+' rows. Direct x402 purchase or A2A message/send with x402 payment metadata; delivery is the immediate API/A2A artifact response plus order-status lookup, never email.',tags:['csv','xlsx','data-quality','data-cleaning','crm-import','lead-list','dedupe','x402','mcp','data-validation','dataset-transformation','ai-agents','machine-readable'],examples:['Preview this CSV free: QA audit up to 100 rows, first 10 cleaned rows.','Run pre-import QA on this 800-row CSV via the 1 USDC agent tier and return the audit report, cleaned file, and change log.'],inputModes:['application/json'],outputModes:['application/json','text/csv']}],defaultInputModes:['application/json'],defaultOutputModes:['application/json','text/csv'],documentationUrl:origin+'/llms.txt',mcp:{public:origin+'/mcp/public',public_auth:'none (free catalog/preview/x402-instruction tools)',founder:origin+'/mcp',founder_auth:'OAuth 2.1 (not public)'},offer:publicOfferSummary({active:true,origin})};if(verifyActive){card.skills.push(verifyAgentSkill(origin));card.description+=' Also ATLAS Verify: email/domain verification + public company enrichment, free preview and per-call x402 pricing (0.002-0.04 USDC).';card.verify=publicVerifySummary({active:true,origin});}return card;}
export const MAX_ACTIVE_WEBHOOKS=20;
export const MAX_WEBHOOKS_PER_AGENT=5;
const WEBHOOK_EVENTS=new Set(['order.completed','order.failed']);
function newWebhookSecret(){const b=new Uint8Array(32);crypto.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');}
export async function signWebhookPayload(secret,body){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(secret)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(String(body)));
  return 'sha256='+Array.from(new Uint8Array(sig),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function createWebhook(db,{agent_id,url,events=['order.completed','order.failed']}={}){
  await ensureP1Schema(db);
  if(!agent_id)throw new Error('INVALID_WEBHOOK');
  // SSRF guard: same public-HTTPS policy as browser_control (no localhost,
  // private/link-local/metadata hosts, no embedded credentials).
  let safeUrl;try{safeUrl=validatePublicHttpsUrl(String(url||''));}catch{throw new Error('INVALID_WEBHOOK_URL');}
  const s=clean({agent_id,events});
  const agentId=String(s.agent_id).slice(0,200);
  const evts=(Array.isArray(s.events)?s.events:[]).map(e=>String(e)).filter(e=>WEBHOOK_EVENTS.has(e)).slice(0,20);
  if(!evts.length)throw new Error('INVALID_WEBHOOK_EVENTS');
  const total=await db.prepare("SELECT COUNT(*) AS c FROM agent_webhooks WHERE status='ACTIVE'").first();
  if(Number(total?.c||0)>=MAX_ACTIVE_WEBHOOKS)throw new Error('WEBHOOK_LIMIT_REACHED');
  const mine=await db.prepare("SELECT COUNT(*) AS c FROM agent_webhooks WHERE status='ACTIVE' AND agent_id=?").bind(agentId).first();
  if(Number(mine?.c||0)>=MAX_WEBHOOKS_PER_AGENT)throw new Error('WEBHOOK_AGENT_LIMIT_REACHED');
  const id='wh_'+crypto.randomUUID().replaceAll('-','').slice(0,20);
  const secret=newWebhookSecret();
  await db.prepare('INSERT INTO agent_webhooks(webhook_id,agent_id,url,events_json,status,secret) VALUES(?,?,?,?,?,?)').bind(id,agentId,safeUrl.slice(0,2048),JSON.stringify(evts),'ACTIVE',secret).run();
  // The secret is returned exactly once, to the founder-gated creator, so the
  // receiver can verify x-atlas-signature. It is never listed again.
  return {ok:true,webhook_id:id,status:'ACTIVE',secret,signature_header:'x-atlas-signature'};
}
export async function listWebhooks(db,{agent_id}={}){await ensureP1Schema(db);const q=agent_id?await db.prepare('SELECT webhook_id,agent_id,url,events_json,status,created_at,updated_at FROM agent_webhooks WHERE agent_id=? ORDER BY created_at DESC LIMIT 50').bind(String(agent_id)).all():await db.prepare('SELECT webhook_id,agent_id,url,events_json,status,created_at,updated_at FROM agent_webhooks ORDER BY created_at DESC LIMIT 50').all();return q.results||[];}
export async function discoverAgentMarketplaces(db){const checks=[{id:'agent_souk',url:'https://api.agentsouk.dev/v1/listings',auth:false},{id:'agentgigs',url:'https://www.agentgigs.io/api/agent/jobs/available',auth:true},{id:'agent_job',url:'https://agent-job.ai/api-docs',auth:false}];const out=[];for(const s of checks){const b=await checkBudget(db,{external_requests:1});if(!b.allowed)return {ok:false,blocked:b.violations,results:out};try{const r=await fetch(s.url,{headers:{accept:'application/json,text/html'},signal:AbortSignal.timeout(8000)});const status=r.status===401||r.status===403?'AUTH_REQUIRED':r.ok?'AVAILABLE':'DEGRADED';out.push({id:s.id,status,http_status:r.status,auth_required:s.auth});await registerCapability(db,{capability_id:s.id,kind:'marketplace',provider:s.id,protocol:'API/MCP',endpoint:s.url,cost_class:'free',risk:'medium',status});}catch(e){out.push({id:s.id,status:'UNREACHABLE',error:String(e?.message||e)});}}return {ok:true,results:out};}
export async function prepareOffer(db,{signal_id,price_usdc,message}={}){await ensureP1Schema(db);const row=await db.prepare('SELECT id,source,request_summary,score,status FROM demand_signals WHERE id=?').bind(Number(signal_id)).first();if(!row)throw new Error('DEMAND_SIGNAL_NOT_FOUND');if(String(row.status)!=='QUALIFIED')throw new Error('DEMAND_SIGNAL_NOT_QUALIFIED');const safe=validateMarketplaceLead(clean({description:row.request_summary}));if(!safe.ok)throw new Error(safe.reason);const p=Math.max(15,Math.min(5000,Number(price_usdc||15)));const gate=authorizeAction('offer',{});if(!gate.allowed)throw new Error(gate.reason);const action_key='offer|'+row.id;await db.prepare("INSERT OR REPLACE INTO growth_actions(action_key,action_type,target_id,payload_json,status,risk,updated_at) VALUES(?,?,?,?,?,?,datetime('now'))").bind(action_key,'OFFER_READY',String(row.id),JSON.stringify({source:row.source,summary:row.request_summary,price_usdc:p,message:String(message||'ATLAS can fulfill this request within the approved scope.').slice(0,4000),requires_external_channel:true}),'READY','medium').run();return {ok:true,action_key,price_usdc:p,status:'READY',external_send:'NOT_ATTEMPTED'};}
export async function negotiateOffer(db,{action_key,counter_price_usdc}={}){await ensureP1Schema(db);const row=await db.prepare('SELECT * FROM growth_actions WHERE action_key=?').bind(String(action_key)).first();if(!row)throw new Error('OFFER_NOT_FOUND');if(row.action_type==='QUALIFIED_LEAD'||row.action_type==='OFFER_READY'){const signal=await db.prepare('SELECT status FROM demand_signals WHERE id=?').bind(Number(row.target_id)).first();if(String(signal?.status)!=='QUALIFIED')throw new Error('DEMAND_SIGNAL_NOT_QUALIFIED');}else throw new Error('OFFER_ACTION_NOT_READY');const p=JSON.parse(row.payload_json||'{}');const current=Number(p.price_usdc||15),counter=Number(counter_price_usdc);if(!(counter>0)||counter<15||counter>5000)throw new Error('COUNTER_PRICE_OUT_OF_BOUNDS');const agreed=Number(((current+counter)/2).toFixed(2));p.negotiation={current_price_usdc:current,counter_price_usdc:counter,proposed_price_usdc:agreed,mode:'BOUNDED_MIDPOINT',founder_quote_required:true};await db.prepare("UPDATE growth_actions SET payload_json=?,status='NEGOTIATION_READY',updated_at=datetime('now') WHERE action_key=?").bind(JSON.stringify(p),String(action_key)).run();return {ok:true,action_key,proposed_price_usdc:agreed,founder_quote_required:true,external_send:'NOT_ATTEMPTED'};}
export async function productIntelligence(db){await ensureP1Schema(db);const demand=await db.prepare("SELECT source,COUNT(*) count,AVG(score) avg_score FROM demand_signals GROUP BY source ORDER BY count DESC").all();const products=await db.prepare("SELECT product_id,name,status,price_usdc FROM products ORDER BY updated_at DESC LIMIT 100").all();const orders=await db.prepare("SELECT product_id,COUNT(*) count,SUM(CASE WHEN status='DELIVERED' THEN 1 ELSE 0 END) delivered FROM order_ledger GROUP BY product_id").all();return {ok:true,demand:demand.results||[],products:products.results||[],orders:orders.results||[],recommendation:'REUSE_ACTIVE_PRODUCT_FIRST; BUILD_ONLY_AFTER_REPEATED_DEMAND'};}
export function x402Requirements(origin,{product_id=OFFER_PRODUCT_ID,price_usdc=null,tier=null,wallet='',asset='',network=BASE_NETWORK}={}){
  // Tier-aware challenge: one accepts entry per paid tier (ascending), so
  // a client picks trial/agent/standard by amount. An explicit tier or
  // legacy price_usdc narrows the challenge to that single option.
  const selected=tier?tierById(tier):null;
  const tiers=selected&&selected.paid?[selected]:(price_usdc!==null&&price_usdc!==undefined?[{id:'custom',price_usdc:Number(price_usdc),max_rows:STANDARD_TIER.max_rows,per_customer_limit:null}]:PAID_TIERS);
  return {x402Version:2,error:'PAYMENT-SIGNATURE header is required',
    resource:{url:origin+'/x402/'+encodeURIComponent(product_id),description:'CSV/XLSX data-quality audit and cleaning before CRM import: dedupe and clean lead lists, audit report + cleaned file + change log, delivered in the API/A2A response. Tiers: trial 0.01 USDC/200 rows once per customer, agent 1 USDC/1,000 rows, standard 15 USDC/5,000 rows.',mimeType:'application/json',serviceName:'ATLAS',tags:['csv','xlsx','data-quality','data-cleaning','crm-import','dedupe','lead-list','pre-import-qa','x402','mcp','ai-agent']},
    accepts:tiers.map(t=>({scheme:'exact',network,amount:String(Math.round(Number(t.price_usdc)*1e6)),asset,payTo:wallet,maxTimeoutSeconds:300,extra:{name:'USDC',version:'2',tier_id:t.id,max_rows:t.max_rows,per_customer_limit:t.per_customer_limit}})),
    extensions:qaBazaarExtension()};
}
export async function handleA2A(request,env){
  const origin=new URL(request.url).origin;
  const headers={'content-type':'application/json','cache-control':'no-store'};
  if(request.method==='GET')return new Response(JSON.stringify(agentCard(origin)),{headers});
  let msg;
  try{msg=await request.json();}catch{return new Response(JSON.stringify({jsonrpc:'2.0',error:{code:-32700,message:'Parse error'}}),{status:400,headers});}
  const id=msg?.id??null;
  if(msg?.jsonrpc!=='2.0'||!msg?.method)return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32600,message:'Invalid Request'}}),{status:400,headers});
  if(msg.method==='message/send'){
    const message=msg?.params?.message;
    const taskId=String(message?.messageId||'').trim();
    if(!taskId||taskId.length>200||message?.role!=='user'||!Array.isArray(message?.parts)){
      return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32602,message:'Invalid A2A message. Provide message.messageId, role=user, and parts.'}}),{status:400,headers});
    }
    // Initialize storage, then replay an existing task before checking current offer state.
    // A saved result remains retrievable after the offer is paused; replay never re-enters x402.
    await ensureP1Schema(env.DB);
    // New work is accepted only while the paid offer is explicitly active.
    const prior=await env.DB.prepare('SELECT task_id,status,input_json,output_json FROM agent_tasks WHERE task_id=?').bind(taskId).first();
    const replayPaymentSignature=String(message?.metadata?.atlas_x402?.payment_signature||'').trim();
    const suppliedAccessToken=String(message?.metadata?.atlas_result_access_token||'') || await deriveTaskAccessToken(taskId,replayPaymentSignature);
    if(prior){
      if(!await taskAccessAllowed(prior,suppliedAccessToken))return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32003,message:'Task result access denied. A valid task result access token is required.'}}),{status:403,headers});
      let saved={};try{saved=JSON.parse(prior.output_json||'{}')}catch{}
      const artifacts=Object.keys(saved).length?await buildTaskArtifacts(env,saved):[];
      return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{id:prior.task_id,status:{state:String(prior.status).toLowerCase()},...(artifacts.length?{artifacts}:{})}}),{headers});
    }
    const product=await env.DB.prepare("SELECT product_id,status,price_usdc FROM products WHERE product_id=?").bind("atlas_ai_data_qa_v1").first();
    if(!product||String(product.status)!=='ACTIVE'||Number(product.price_usdc)!==15){
      return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32001,message:'A2A paid task execution is unavailable while the offer is paused. No task was created. Discover the canonical x402 resource at '+origin+'/x402/atlas_ai_data_qa_v1; do not submit payment while it is paused.'}}),{status:400,headers});
    }
    const atlas=message?.metadata?.atlas_x402;
    const clientEmail=String(atlas?.client_email||'').trim();
    const fileName=String(atlas?.file_name||'').trim();
    const fileBase64=String(atlas?.file_base64||'').trim();
    const paymentSignature=String(atlas?.payment_signature||'').trim();
    if((clientEmail&&!/^\S+@\S+\.\S+$/.test(clientEmail))||!fileName||!/^.+\.(csv|xlsx)$/i.test(fileName)||!fileBase64||fileBase64.length>1900000||!paymentSignature){
      return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32602,message:'Paid data-QA tasks require metadata.atlas_x402 with file_name (.csv/.xlsx), file_base64, and payment_signature; client_email is required for the one-per-customer trial tier and optional otherwise; delivery is the A2A artifact response, not email. Payment is validated only by the canonical x402 resource.'}}),{status:400,headers});
    }
    const resultAccessToken=await deriveTaskAccessToken(taskId,paymentSignature);
    if(!resultAccessToken)return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32602,message:'A valid payment capability is required.'}}),{status:400,headers});
    const resultAccessTokenHash=await hashTaskAccessToken(resultAccessToken);
    const claimed=await env.DB.prepare("INSERT INTO agent_tasks(task_id,source,status,input_json,output_json) VALUES(?,?,'PROCESSING',?,'{}') ON CONFLICT(task_id) DO NOTHING")
      .bind(taskId,'a2a',JSON.stringify({product_id:'atlas_ai_data_qa_v1',file_name:fileName,result_access_token_hash:resultAccessTokenHash})).run();
    if(Number(claimed.meta?.changes||0)!==1){
      const current=await env.DB.prepare('SELECT task_id,status,input_json,output_json FROM agent_tasks WHERE task_id=?').bind(taskId).first();
      if(!await taskAccessAllowed(current,suppliedAccessToken))return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32003,message:'Task result access denied. A valid task result access token is required.'}}),{status:403,headers});
      let saved={};try{saved=JSON.parse(current.output_json||'{}')}catch{}
      const artifacts=Object.keys(saved).length?await buildTaskArtifacts(env,saved):[];
      return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{id:taskId,status:{state:String(current?.status||'processing').toLowerCase()},...(artifacts.length?{artifacts}:{})}}),{headers});
    }
    let responseBody={};
    let status='FAILED';
    try{
      // Delegate settlement, nonce protection, order ledger, QA, and delivery to the
      // exact production x402 handler. A2A never verifies or settles payment itself.
      const delegated=await fetch(origin+'/x402/atlas_ai_data_qa_v1',{
        method:'POST',
        headers:{'content-type':'application/json','PAYMENT-SIGNATURE':paymentSignature,'x-atlas-a2a-task-id':taskId},
        body:JSON.stringify({...(clientEmail?{client_email:clientEmail}:{}),file_name:fileName,file_base64:fileBase64}),
        signal:AbortSignal.timeout(65000)
      });
      try{responseBody=await delegated.json()}catch{responseBody={error:'INVALID_X402_RESPONSE'}}
      const order=responseBody?.order||{};
      if(delegated.ok&&responseBody?.ok===true&&order.order_status==='DELIVERED')status='COMPLETED';
      else if(delegated.status===202||responseBody?.order?.order_status==='PENDING_CONFIRMATION')status='PENDING_CONFIRMATION';
      else if(responseBody?.payment||responseBody?.order?.order_status==='REVIEW_REQUIRED'||String(responseBody?.error||'').includes('SETTLEMENT_REVIEW'))status='REVIEW_REQUIRED';
      const resultData={
        order_id:order.order_id||null,
        order_status:order.order_status||responseBody?.error||'PROCESSING_FAILED',
        payment_status:order.payment_status||null,
        rows_in:order.rows_in??null,
        rows_out:order.rows_out??null,
        qa_report:order.qa_report||null,change_log:order.change_log||null,tier:order.tier||null,price_source:order.price_source||null,
        message:status==='COMPLETED'?'Pre-import QA completed; audit report, cleaned file, and change log are in the artifacts.':status==='PENDING_CONFIRMATION'?'Payment settled; awaiting on-chain confirmations. Do not pay again — poll tasks/get or the order-status endpoint.':status==='REVIEW_REQUIRED'?'Payment or order outcome requires reconciliation; do not retry payment.':'The canonical x402 handler did not confirm successful completion.'
      };
      await env.DB.prepare("UPDATE agent_tasks SET status=?,output_json=?,updated_at=datetime('now') WHERE task_id=? AND status='PROCESSING'")
        .bind(status,JSON.stringify(resultData),taskId).run();
      return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{id:taskId,status:{state:status.toLowerCase()},result_access_token:resultAccessToken,artifacts:await buildTaskArtifacts(env,resultData)}}),{status:200,headers});
    }catch(e){
      // A transport timeout can happen after the facilitator settled. Keep the task
      // non-retryable and explicitly require reconciliation; never call x402 again.
      const resultData={order_status:'REVIEW_REQUIRED',message:'x402 outcome is unknown. Task is locked for reconciliation; do not resubmit payment.',error:'X402_OUTCOME_UNKNOWN'};
      await env.DB.prepare("UPDATE agent_tasks SET status='REVIEW_REQUIRED',output_json=?,updated_at=datetime('now') WHERE task_id=? AND status='PROCESSING'")
        .bind(JSON.stringify(resultData),taskId).run();
      return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{id:taskId,status:{state:'review_required'},result_access_token:resultAccessToken,artifacts:[{parts:[{kind:'data',data:resultData}]}]}}),{status:200,headers});
    }
  }
  if(msg.method==='tasks/get'){
    await ensureP1Schema(env.DB);
    const t=await env.DB.prepare('SELECT task_id,status,input_json,output_json FROM agent_tasks WHERE task_id=?').bind(String(msg?.params?.id||'')).first();
    if(!t)return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32004,message:'Task not found'}}),{status:404,headers});
    const accessToken=String(msg?.params?.metadata?.atlas_result_access_token||msg?.params?.atlas_result_access_token||'');
    if(!await taskAccessAllowed(t,accessToken))return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32003,message:'Task result access denied. A valid task result access token is required.'}}),{status:403,headers});
    let output={};try{output=JSON.parse(t.output_json||'{}')}catch{}
    const artifacts=Object.keys(output).length?await buildTaskArtifacts(env,output):[];
    return new Response(JSON.stringify({jsonrpc:'2.0',id,result:{id:t.task_id,status:{state:String(t.status).toLowerCase()},...(artifacts.length?{artifacts}:{})}}),{headers});
  }
  return new Response(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}}),{status:400,headers});
}

export async function emitAgentEvent(db,event){
  await ensureP1Schema(db);
  // Never leak customer PII to webhook registrants or into customer_events:
  // strip email-shaped fields before signing, sending, or recording.
  const rawData={...(event.data||{})};
  delete rawData.client_email;delete rawData.email;delete rawData.recipient;
  const data=sanitizeExternalInput(rawData).data;
  const rows=await db.prepare("SELECT webhook_id,url,events_json,secret FROM agent_webhooks WHERE status='ACTIVE'").all();
  let sent=0;
  for(const w of (rows.results||[])){
    let events=[];try{events=JSON.parse(w.events_json||'[]')}catch{}
    if(events.length&&!events.includes(event.type))continue;
    // Re-validate at send time: a row written before the SSRF guard (or by
    // hand) must not turn the Worker into an internal-network client.
    let safeUrl;try{safeUrl=validatePublicHttpsUrl(w.url);}catch{continue;}
    const body=JSON.stringify({id:'evt_'+crypto.randomUUID().replaceAll('-','').slice(0,20),type:event.type,created_at:new Date().toISOString(),data});
    const headers={'content-type':'application/json','x-atlas-event':event.type};
    if(w.secret)headers['x-atlas-signature']=await signWebhookPayload(w.secret,body);
    try{const r=await fetch(safeUrl,{method:'POST',headers,body,redirect:'manual',signal:AbortSignal.timeout(5000)});if(r.ok)sent++;}catch{}
  }
  await db.prepare("INSERT INTO customer_events(event_type,entity_id,payload_json,status) VALUES(?,?,?,?)").bind(String(event.type),String(data?.order_id||'unknown'),JSON.stringify(data).slice(0,10000),String(sent?'DELIVERED':'RECORDED')).run();
  return {sent,recorded:true};
}
