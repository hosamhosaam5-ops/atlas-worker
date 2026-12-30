// Founder signing page for SarnAI listing edits (2026-12-26, updated 2026-12-29
// for the qualify_leads listing claim + patch) and AgentX registration
// (2026-12-30). Static, read-only, no secrets:
// patch bodies and their sha256 are public listing text. Signing happens in
// the founder's Phantom wallet via personal_sign; nothing is sent anywhere.
const SIGN_SARNAI_ITEMS = [
 {
  "key": "qualify-leads",
  "label": "تأهيل قوائم الليدز",
  "listing_id": "4790d781-ff9e-4ed8-bb9c-3b325306edef",
  "body": {
   "connections": [
    {
     "details": {
      "example": {
       "leads": [
        {
         "company_name": "Acme",
         "email": "jane@acme.com",
         "name": "Jane Doe"
        }
       ]
      },
      "input_schema": {
       "properties": {
        "leads": {
         "items": {
          "properties": {
           "company_name": {
            "type": "string"
           },
           "email": {
            "type": "string"
           },
           "name": {
            "type": "string"
           }
          },
          "required": [
           "email"
          ],
          "type": "object"
         },
         "maxItems": 100,
         "type": "array"
        }
       },
       "required": [
        "leads"
       ],
       "type": "object"
      },
      "method": "POST"
     },
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/leads/qualify"
    }
   ],
   "name": "Lead List Qualification API by ATLAS — verify, segment & enrich up to 100 leads",
   "pricing_amount": "0.99 USDC per call"
  },
  "body_sha256": "f4d067a932f7db88b1cb25a65d612a0ee4daf13d2812312a1d9f6f4b69565278"
 }
];

export const SIGN_SARNAI_HTML = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>توقيع تعديلات SarnAI — أطلس</title>\n<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.7;background:#0b1220;color:#e8edf5}\n.card{background:#141e33;border:1px solid #2a3a5c;border-radius:14px;padding:16px;margin:14px 0}\nbutton{background:#f5c518;color:#111;border:0;border-radius:10px;padding:12px 20px;font-size:17px;font-weight:700;cursor:pointer;width:100%;margin:6px 0}\nbutton:disabled{opacity:.45}textarea{width:100%;min-height:90px;direction:ltr;text-align:left;border-radius:10px;padding:10px;box-sizing:border-box}\n.warn{background:#3a2a10;border:1px solid #f5c518;border-radius:10px;padding:12px}.ok{color:#7ee787}.err{color:#ff7b72}\ncode{direction:ltr;unicode-bidi:embed;font-size:13px;word-break:break-all}details{margin-top:8px}pre{direction:ltr;text-align:left;white-space:pre-wrap;font-size:12px}a{color:#f5c518}</style></head>\n<body>\n<h1>مطالبة وتوقيع إدراج تأهيل الليدز على SarnAI</h1>\n<p class=\"warn\"><b>توقيع رسالة فقط</b> — بلا تحويل، بلا مبلغ، بلا موافقة عملة، وبلا رسوم. التوقيع يثبت ملكية المحفظة لتعديل وصف القائمة فقط.</p>\n<div class=\"card\"><h3>الخطوة 1 — توكن إثبات الملكية (claim)</h3>\n<p>افتح <a href=\"https://board.sarnai.dev/listings/4790d781-ff9e-4ed8-bb9c-3b325306edef/ownership?claimant=0x8c2Afa56FC7474C9902f7bBf43eABe642C06E8fb\">رابط الملكية</a> وانسخ قيمة <code>file_content</code> والصقها في المحادثة. التوكن عام ومخصص للنشر، مو سر. بعدها ننشره على الدومين ونطالب بالإدراج لمحفظة E8fb.</p></div>\n<p>الخطوة 2 — بعد تأكيد المطالبة: وقّع التعديل أدناه من متصفح Phantom. المحفظة المطلوبة تنتهي بـ <code>E8fb</code>. التوقيع صالح <b>300 ثانية</b> فقط، فانسخ النتيجة والصقها فورًا في المحادثة.</p>\n<div id=\"status\"></div>\n<div id=\"cards\"></div>\n<h2>تسجيل AgentX — تأهيل الليدز</h2>\n<div class=\"card\" id=\"agentxCard\"><h3>بطاقة AgentX</h3><p class=\"warn\"><b>توقيع رسالة فقط</b> — بلا تحويل، بلا مبلغ، بلا موافقة عملة، وبلا رسوم. التوقيع يثبت ملكية المحفظة لتسجيل إدراج AgentX فقط.</p><p>المحفظة المطلوبة تنتهي بـ <code>E8fb</code>. التوقيت يُولَّد لحظة التوقيع وصلاحيته <b>10 دقائق</b>، فانسخ النتيجة والصقها فورًا في المحادثة.</p><button id=\"agentxSign\">وقّع تسجيل AgentX</button><textarea readonly id=\"agentxOut\" placeholder=\"نتيجة توقيع AgentX\"></textarea><button id=\"agentxCopy\">انسخ نتيجة AgentX</button><div id=\"agentxSt\"></div></div>\n<h2>النتيجة الكاملة للنسخ</h2>\n<textarea id=\"allOut\" readonly placeholder=\"ستظهر هنا بعد التوقيع\"></textarea>\n<button id=\"copyAll\">انسخ النتيجة الكاملة</button>\n<script>\nconst ITEMS=[\n {\n  \"key\": \"qualify-leads\",\n  \"label\": \"تأهيل قوائم الليدز\",\n  \"listing_id\": \"4790d781-ff9e-4ed8-bb9c-3b325306edef\",\n  \"body\": {\n   \"connections\": [\n    {\n     \"details\": {\n      \"example\": {\n       \"leads\": [\n        {\n         \"company_name\": \"Acme\",\n         \"email\": \"jane@acme.com\",\n         \"name\": \"Jane Doe\"\n        }\n       ]\n      },\n      \"input_schema\": {\n       \"properties\": {\n        \"leads\": {\n         \"items\": {\n          \"properties\": {\n           \"company_name\": {\n            \"type\": \"string\"\n           },\n           \"email\": {\n            \"type\": \"string\"\n           },\n           \"name\": {\n            \"type\": \"string\"\n           }\n          },\n          \"required\": [\n           \"email\"\n          ],\n          \"type\": \"object\"\n         },\n         \"maxItems\": 100,\n         \"type\": \"array\"\n        }\n       },\n       \"required\": [\n        \"leads\"\n       ],\n       \"type\": \"object\"\n      },\n      \"method\": \"POST\"\n     },\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/leads/qualify\"\n    }\n   ],\n   \"name\": \"Lead List Qualification API by ATLAS — verify, segment & enrich up to 100 leads\",\n   \"pricing_amount\": \"0.99 USDC per call\"\n  },\n  \"body_sha256\": \"f4d067a932f7db88b1cb25a65d612a0ee4daf13d2812312a1d9f6f4b69565278\"\n }\n];\nconst $=id=>document.getElementById(id);\nfunction canon(v){if(Array.isArray(v))return '['+v.map(canon).join(',')+']';\n if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';\n return JSON.stringify(v);}\nasync function sha256hex(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));\n return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nfunction toHex(s){return '0x'+[...new TextEncoder().encode(s)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nconst results={};\nITEMS.forEach((it,i)=>{\n const d=document.createElement('div');d.className='card';\n d.innerHTML='<h3>'+it.label+'</h3><p>'+it.body.name+'</p><p><code>'+it.listing_id+'</code></p>'+\n '<details><summary>نص التعديل الكامل</summary><pre>'+JSON.stringify(it.body,null,1).replace(/</g,'&lt;')+'</pre></details>'+\n '<button data-sign=\"'+i+'\">وقّع تعديل '+it.label+'</button>'+\n '<textarea readonly id=\"out'+i+'\" placeholder=\"نتيجة التوقيع\"></textarea>'+\n '<button data-copy=\"'+i+'\">انسخ هذه النتيجة</button><div id=\"st'+i+'\"></div>';\n $('cards').appendChild(d);});\nasync function account(){\n if(!window.ethereum)throw new Error('ما في محفظة بالمتصفح. افتح الصفحة من متصفح Phantom الداخلي.');\n const accs=await window.ethereum.request({method:'eth_requestAccounts'});\n const a=(accs&&accs[0]||'').toLowerCase();\n if(!a.endsWith('e8fb'))throw new Error('المحفظة الموصولة لا تنتهي بـ E8fb ('+a+'). بدّل الحساب في Phantom ثم أعد المحاولة.');\n return a;}\nasync function signOne(i){\n const it=ITEMS[i],st=$('st'+i);st.textContent='جارٍ التحقق والتوقيع…';st.className='';\n const h=await sha256hex(canon(it.body));\n if(h!==it.body_sha256)throw new Error('بصمة التعديل لا تطابق المحسوبة مسبقًا. توقف ولا توقّع.');\n const addr=await account();\n const ts=Math.floor(Date.now()/1000);\n const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');\n const msg=['Agent Discovery Board','action: update-listing','listing_id: '+it.listing_id,'timestamp: '+ts,'nonce: '+nonce,'body_sha256: '+h].join('\\n');\n const sig=await window.ethereum.request({method:'personal_sign',params:[toHex(msg),addr]});\n const out={listing_id:it.listing_id,signature:sig,timestamp:ts,nonce:nonce};\n results[it.key]=out;$('out'+i).value=JSON.stringify(out);\n $('allOut').value=JSON.stringify(Object.values(results));\n st.textContent='تم التوقيع ✅ انسخ والصق فورًا — الصلاحية 300 ثانية.';st.className='ok';\n return out;}\ndocument.querySelectorAll('[data-sign]').forEach(b=>b.onclick=async()=>{\n b.disabled=true;try{await signOne(+b.dataset.sign);}catch(e){const st=$('st'+b.dataset.sign);st.textContent='خطأ: '+(e.message||e);st.className='err';}b.disabled=false;});\ndocument.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{\n const t=$('out'+b.dataset.copy);t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}});\n$('copyAll').onclick=async()=>{const t=$('allOut');t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}};\nconst AGENTX={id:'atlas-lead-qualification',name:'Lead Qualification API by ATLAS',description:'Qualify up to 100 leads per call: email/domain verification, dedupe, segmentation and company enrichment (cap 20), returns ready-to-contact CSV. Free 10-lead preview at /v1/leads/qualify/preview on the same host. No SMTP mailbox check claimed.',endpoint:'https://atlas-worker.hosamhosaam5.workers.dev/v1/leads/qualify',priceUsdc:0.99,unit:'per_call',wallet:'0x8c2afa56fc7474c9902f7bbf43eabe642c06e8fb',e2ePublicKey:''};\nasync function signAgentX(){\n const st=$('agentxSt');st.textContent='جارٍ التحقق والتوقيع…';st.className='';\n const addr=await account();\n if(addr!==AGENTX.wallet)throw new Error('المحفظة الموصولة ليست محفظة أطلس E8fb ('+addr+'). بدّل الحساب في Phantom ثم أعد المحاولة.');\n const ts=Math.floor(Date.now()/1000);\n const msg=['AgentX-Registration-v1','action: register','id: '+AGENTX.id,'name: '+AGENTX.name,'description: '+AGENTX.description,'endpoint: '+AGENTX.endpoint,'priceUsdc: '+AGENTX.priceUsdc,'unit: '+AGENTX.unit,'wallet: '+AGENTX.wallet,'e2ePublicKey: '+AGENTX.e2ePublicKey,'timestamp: '+ts].join('\\n');\n const sig=await window.ethereum.request({method:'personal_sign',params:[toHex(msg),addr]});\n const out={id:AGENTX.id,name:AGENTX.name,description:AGENTX.description,endpoint:AGENTX.endpoint,priceUsdc:AGENTX.priceUsdc,unit:AGENTX.unit,wallet:AGENTX.wallet,e2ePublicKey:AGENTX.e2ePublicKey,timestamp:ts,signature:sig};\n $('agentxOut').value=JSON.stringify(out);\n st.textContent='تم توقيع AgentX ✅ انسخ والصق فورًا — الصلاحية 10 دقائق.';st.className='ok';\n return out;}\n$('agentxSign').onclick=async e=>{const b=e.target;b.disabled=true;try{await signAgentX();}catch(err){const st=$('agentxSt');st.textContent='خطأ: '+(err.message||err);st.className='err';}b.disabled=false;};\n$('agentxCopy').onclick=async()=>{const t=$('agentxOut');t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}};\n</script></body></html>";
