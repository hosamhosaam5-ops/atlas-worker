// ATLAS commercial control plane: product catalog, quotes, and financial approvals.
// No payment is initiated here. Financial state is explicit and founder-gated.
// D1 statements support unbound run()/all(); lightweight test shims may only
// expose bind().run(). Accept both so the order pipeline can call this safely.
const execStmt = (db, sql) => { const st = db.prepare(sql); return st.run ? st.run() : st.bind().run(); };
const allStmt = (db, sql) => { const st = db.prepare(sql); return st.all ? st.all() : st.bind().all(); };

export async function ensureCommercialSchema(db) {
  await execStmt(db, `CREATE TABLE IF NOT EXISTS products (
    product_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'order',
    price_usdc REAL,
    pricing_mode TEXT NOT NULL DEFAULT 'FOUNDER_QUOTE',
    status TEXT NOT NULL DEFAULT 'DRAFT',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  await execStmt(db, `CREATE TABLE IF NOT EXISTS financial_approvals (
    approval_id TEXT PRIMARY KEY,
    order_id TEXT,
    quote_id INTEGER,
    action TEXT NOT NULL,
    amount_usdc REAL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    requested_by TEXT NOT NULL,
    approved_by TEXT,
    reason TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT
  )`);

  // Quote/product integrity: every product quote records the exact catalog item.
  await execStmt(db, `CREATE TABLE IF NOT EXISTS order_quotes (
    quote_id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_email TEXT NOT NULL,
    agreed_amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    note TEXT,
    product_id TEXT,
    expires_at TEXT,
    consumed_at TEXT,
    consumed_by_order_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  const { results: quoteCols } = await allStmt(db, 'PRAGMA table_info(order_quotes)');
  const quoteHave = new Set((quoteCols || []).map(c => c.name));
  if (!quoteHave.has('product_id')) {
    await execStmt(db, 'ALTER TABLE order_quotes ADD COLUMN product_id TEXT');
  }
  // Wave 2: quotes expire (default 7 days) and are single-use.
  if (!quoteHave.has('expires_at')) {
    await execStmt(db, 'ALTER TABLE order_quotes ADD COLUMN expires_at TEXT');
  }
  if (!quoteHave.has('consumed_at')) {
    await execStmt(db, 'ALTER TABLE order_quotes ADD COLUMN consumed_at TEXT');
  }
  if (!quoteHave.has('consumed_by_order_id')) {
    await execStmt(db, 'ALTER TABLE order_quotes ADD COLUMN consumed_by_order_id TEXT');
  }
  // Legacy ACTIVE rows created before expiry existed get a fresh 7-day
  // window from first sight, not an instant expiry.
  await execStmt(db, "UPDATE order_quotes SET expires_at = datetime('now', '+7 days') WHERE status='ACTIVE' AND expires_at IS NULL");
  await execStmt(db, 'CREATE INDEX IF NOT EXISTS idx_order_quotes_product ON order_quotes(product_id, status)');
  await execStmt(db, 'CREATE INDEX IF NOT EXISTS idx_order_quotes_email ON order_quotes(client_email, status)');
  await execStmt(db, 'CREATE INDEX IF NOT EXISTS idx_products_status ON products(status)');
  await execStmt(db, 'CREATE INDEX IF NOT EXISTS idx_financial_approvals_status ON financial_approvals(status, created_at)');
}

export async function listProducts(db, includeDrafts=false) {
  await ensureCommercialSchema(db);
  const q = includeDrafts
    ? 'SELECT product_id,name,description,unit,price_usdc,pricing_mode,status,version,created_at,updated_at FROM products ORDER BY updated_at DESC'
    : "SELECT product_id,name,description,unit,price_usdc,pricing_mode,status,version,created_at,updated_at FROM products WHERE status='ACTIVE' ORDER BY updated_at DESC";
  const { results } = await db.prepare(q).all();
  return results || [];
}

export async function upsertProduct(db, p) {
  await ensureCommercialSchema(db);
  const productId=String(p.product_id||'').trim();
  const name=String(p.name||'').trim();
  const description=String(p.description||'').trim();
  if(!productId||!name||!description) throw new Error('INVALID_PRODUCT');
  const status=['DRAFT','ACTIVE','PAUSED','ARCHIVED'].includes(String(p.status||'DRAFT'))?String(p.status||'DRAFT'):'DRAFT';
  const pricingMode=String(p.pricing_mode||(productId==='atlas_ai_data_qa_v1'?'FIXED_TIERS':'FOUNDER_QUOTE'));
  const price=p.price_usdc==null?null:Number(p.price_usdc);
  if(price!==null && (!Number.isFinite(price)||price<=0)) throw new Error('INVALID_PRODUCT_PRICE');
  await db.prepare(`INSERT INTO products(product_id,name,description,unit,price_usdc,pricing_mode,status,version)
    VALUES(?,?,?,?,?,?,?,1)
    ON CONFLICT(product_id) DO UPDATE SET name=excluded.name,description=excluded.description,unit=excluded.unit,
    price_usdc=excluded.price_usdc,pricing_mode=excluded.pricing_mode,status=excluded.status,
    version=products.version+1,updated_at=datetime('now')`).bind(productId,name,description,String(p.unit||'order'),price,pricingMode,status).run();
  return await db.prepare('SELECT * FROM products WHERE product_id=?').bind(productId).first();
}

export const DEFAULT_QUOTE_TTL_DAYS = 7;
export async function createQuote(db,{client_email,agreed_amount,note='',product_id=null,expires_in_days=DEFAULT_QUOTE_TTL_DAYS}) {
  await ensureCommercialSchema(db);
  const email=String(client_email||'').trim().toLowerCase();
  const amount=Number(agreed_amount);
  if(!email||!Number.isFinite(amount)||amount<=0) throw new Error('INVALID_QUOTE');

  const productId=product_id==null?'':String(product_id).trim();
  let product=null;
  if(productId) {
    product=await db.prepare("SELECT product_id,status FROM products WHERE product_id=?").bind(productId).first();
    if(!product || product.status!=='ACTIVE') throw new Error('PRODUCT_NOT_ACTIVE');
  }

  const ttlDays=Math.min(90,Math.max(1,Math.floor(Number(expires_in_days)||DEFAULT_QUOTE_TTL_DAYS)));
  const expiresAt=new Date(Date.now()+ttlDays*24*60*60*1000).toISOString().replace('T',' ').slice(0,19);
  const r=await db.prepare('INSERT INTO order_quotes(client_email,agreed_amount,status,note,product_id,expires_at) VALUES(?,?,\'ACTIVE\',?,?,?)')
    .bind(email,amount,String(note||''),productId||null,expiresAt).run();
  return {quote_id:r.meta.last_row_id,client_email:email,agreed_amount:amount,status:'ACTIVE',product_id:productId||null,expires_at:expiresAt};
}

export async function requestFinancialApproval(db,{order_id=null,quote_id=null,action,amount_usdc=null,requested_by='founder',reason=''}) {
  await ensureCommercialSchema(db);
  const allowed=['REFUND','PAYOUT','DISCOUNT','PRICE_OVERRIDE','EXTERNAL_SPEND'];
  if(!allowed.includes(String(action))) throw new Error('INVALID_FINANCIAL_ACTION');
  const amount=amount_usdc==null?null:Number(amount_usdc);
  if(amount!==null && (!Number.isFinite(amount)||amount<0)) throw new Error('INVALID_FINANCIAL_AMOUNT');
  const approvalId='apr_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);
  await db.prepare('INSERT INTO financial_approvals(approval_id,order_id,quote_id,action,amount_usdc,status,requested_by,reason) VALUES(?,?,?,?,?,?,?,?)')
    .bind(approvalId,order_id,quote_id,String(action),amount,'PENDING',String(requested_by),String(reason||'')).run();
  return {approval_id:approvalId,status:'PENDING',action:String(action),amount_usdc:amount};
}

export async function decideFinancialApproval(db,{approval_id,status,decided_by,reason=''}) {
  await ensureCommercialSchema(db);
  const id=String(approval_id||'').trim();
  const next=String(status||'').toUpperCase();
  const actor=String(decided_by||'').trim();
  if(!id||!actor) throw new Error('INVALID_APPROVAL_DECISION');
  if(!['APPROVED','REJECTED'].includes(next)) throw new Error('INVALID_APPROVAL_STATUS');
  const row=await db.prepare('SELECT * FROM financial_approvals WHERE approval_id=?').bind(id).first();
  if(!row) throw new Error('APPROVAL_NOT_FOUND');
  if(String(row.status)!=='PENDING') throw new Error('APPROVAL_ALREADY_DECIDED');
  await db.prepare("UPDATE financial_approvals SET status=?,approved_by=?,reason=?,decided_at=datetime('now') WHERE approval_id=? AND status='PENDING'")
    .bind(next,actor,String(reason||''),id).run();
  return await db.prepare('SELECT * FROM financial_approvals WHERE approval_id=?').bind(id).first();
}

export async function listFinancialApprovals(db,{status=null,limit=50}={}) {
  await ensureCommercialSchema(db);
  const n=Math.min(100,Math.max(1,Number(limit||50)));
  if(status){
    const s=String(status).toUpperCase();
    const {results}=await db.prepare('SELECT * FROM financial_approvals WHERE status=? ORDER BY created_at DESC LIMIT ?').bind(s,n).all();
    return results||[];
  }
  const {results}=await db.prepare('SELECT * FROM financial_approvals ORDER BY created_at DESC LIMIT ?').bind(n).all();
  return results||[];
}

// Atomically claim a quote for one order (single-use). Returns true only for
// the caller that flipped ACTIVE+unexpired+unconsumed -> USED. The order
// pipeline claims only after payment is confirmed PAID, so a failed payment
// never burns the customer's quote; a second paid order with the same quote
// loses the claim and must be reviewed instead of delivered free.
export async function claimQuote(db, quoteId, orderId) {
  await ensureCommercialSchema(db);
  const res = await db.prepare(
    "UPDATE order_quotes SET status='USED', consumed_at=datetime('now'), consumed_by_order_id=? " +
    "WHERE quote_id=? AND status='ACTIVE' AND consumed_at IS NULL " +
    "AND (expires_at IS NULL OR expires_at > datetime('now'))"
  ).bind(String(orderId), Number(quoteId)).run();
  return Number(res?.meta?.changes || 0) === 1;
}
