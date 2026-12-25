// Founder signing page for SarnAI listing edits (2026-12-26). Static, read-only,
// no secrets: patch bodies and their sha256 are public listing text. Signing
// happens in the founder's Phantom wallet via personal_sign; nothing is sent
// anywhere by this page.
const SIGN_SARNAI_ITEMS = [
 {
  "key": "verify-email",
  "label": "التحقق من الإيميل",
  "listing_id": "98d9f3b4-97e4-47a6-a459-56085187d161",
  "body": {
   "name": "ATLAS Email Verification API — verify email address, disposable & MX checks",
   "description": "Email verification API for AI agents: verify an email address before sending or importing leads. Syntax validation, disposable-email detection, free-provider and role-account checks, typo suggestions, and live MX, SPF and DMARC DNS evidence with a risk verdict. No SMTP probe is claimed; catch-all domains are reported unknown and accept means low observed risk, not guaranteed delivery. Pay per call 0.002 USDC on Base via x402, no signup or API key. Free preview for up to 10 emails; batch verification up to 100 per call.",
   "task_categories": [
    "data validation",
    "security and compliance"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/email",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "email"
       ],
       "properties": {
        "email": {
         "type": "string",
         "format": "email"
        }
       }
      }
     }
    }
   ]
  },
  "body_sha256": "2badffc21e99cc91a817d81006a5c962b4178b68c1877c6dc448aba6c5aaafcc"
 },
 {
  "key": "batch",
  "label": "التحقق الجماعي",
  "listing_id": "adccd4c1-8d6d-48f5-a146-345f24ce7c4c",
  "body": {
   "name": "ATLAS Batch Email Verification — verify up to 100 emails per call",
   "description": "Bulk / batch email verification for AI agents: verify up to 100 email addresses in one call for 0.04 USDC on Base via x402. Syntax, disposable, free-provider, role and typo checks plus MX/SPF/DMARC DNS evidence and a risk verdict per address. No SMTP probe claimed; catch-all reported unknown. No signup or API key; pay per call.",
   "task_categories": [
    "data validation",
    "security and compliance"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/emails",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "emails"
       ],
       "properties": {
        "emails": {
         "type": "array",
         "items": {
          "type": "string"
         },
         "maxItems": 100
        }
       }
      }
     }
    }
   ]
  },
  "body_sha256": "425f184a10d91dd7e2cc61965d924a7184ced56809929af6af20dc619480fd99"
 },
 {
  "key": "enrichment",
  "label": "إثراء الشركات",
  "listing_id": "470e8450-0d66-43da-b0b5-3af90c262a1b",
  "body": {
   "name": "ATLAS Company Enrichment API — enrich company data by domain",
   "description": "Company enrichment API for AI agents: enrich a company by domain with source-attributed firmographic data (name, website, industry, location and identifiers where available) from public sources including Wikidata, explicitly unverified. 0.008 USDC per call on Base via x402, no signup or API key. No SMTP or contact-verification claim.",
   "task_categories": [
    "data extraction",
    "research/search"
   ],
   "connections": [
    {
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/enrich/company",
     "details": {
      "method": "POST",
      "input_schema": {
       "type": "object",
       "required": [
        "domain"
       ],
       "properties": {
        "domain": {
         "type": "string"
        }
       }
      }
     }
    }
   ]
  },
  "body_sha256": "3600d38f4bdbb09cd737e3af0dd1b585ede0aac38be1477a0b87a410f2152d72"
 }
];

export const SIGN_SARNAI_HTML = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>توقيع تعديلات SarnAI — أطلس</title>\n<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.7;background:#0b1220;color:#e8edf5}\n.card{background:#141e33;border:1px solid #2a3a5c;border-radius:14px;padding:16px;margin:14px 0}\nbutton{background:#f5c518;color:#111;border:0;border-radius:10px;padding:12px 20px;font-size:17px;font-weight:700;cursor:pointer;width:100%;margin:6px 0}\nbutton:disabled{opacity:.45}textarea{width:100%;min-height:90px;direction:ltr;text-align:left;border-radius:10px;padding:10px;box-sizing:border-box}\n.warn{background:#3a2a10;border:1px solid #f5c518;border-radius:10px;padding:12px}.ok{color:#7ee787}.err{color:#ff7b72}\ncode{direction:ltr;unicode-bidi:embed;font-size:13px;word-break:break-all}details{margin-top:8px}pre{direction:ltr;text-align:left;white-space:pre-wrap;font-size:12px}</style></head>\n<body>\n<h1>توقيع تعديلات قوائم أطلس على SarnAI</h1>\n<p class=\"warn\"><b>توقيع رسالة فقط</b> — بلا تحويل، بلا مبلغ، بلا موافقة عملة، وبلا رسوم. التوقيع يثبت ملكية المحفظة لتعديل وصف القوائم فقط.</p>\n<p>المحفظة المطلوبة تنتهي بـ <code>E8fb</code>. كل توقيع صالح <b>300 ثانية</b> فقط، فانسخ النتيجة والصقها فورًا في المحادثة بعد التوقيع.</p>\n<button id=\"signAll\">وقّع الثلاثة بالتتابع</button>\n<div id=\"status\"></div>\n<div id=\"cards\"></div>\n<h2>النتيجة الكاملة للنسخ</h2>\n<textarea id=\"allOut\" readonly placeholder=\"ستظهر هنا بعد التوقيع\"></textarea>\n<button id=\"copyAll\">انسخ النتيجة الكاملة</button>\n<script>\nconst ITEMS=[\n {\n  \"key\": \"verify-email\",\n  \"label\": \"التحقق من الإيميل\",\n  \"listing_id\": \"98d9f3b4-97e4-47a6-a459-56085187d161\",\n  \"body\": {\n   \"name\": \"ATLAS Email Verification API — verify email address, disposable & MX checks\",\n   \"description\": \"Email verification API for AI agents: verify an email address before sending or importing leads. Syntax validation, disposable-email detection, free-provider and role-account checks, typo suggestions, and live MX, SPF and DMARC DNS evidence with a risk verdict. No SMTP probe is claimed; catch-all domains are reported unknown and accept means low observed risk, not guaranteed delivery. Pay per call 0.002 USDC on Base via x402, no signup or API key. Free preview for up to 10 emails; batch verification up to 100 per call.\",\n   \"task_categories\": [\n    \"data validation\",\n    \"security and compliance\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/email\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"email\"\n       ],\n       \"properties\": {\n        \"email\": {\n         \"type\": \"string\",\n         \"format\": \"email\"\n        }\n       }\n      }\n     }\n    }\n   ]\n  },\n  \"body_sha256\": \"2badffc21e99cc91a817d81006a5c962b4178b68c1877c6dc448aba6c5aaafcc\"\n },\n {\n  \"key\": \"batch\",\n  \"label\": \"التحقق الجماعي\",\n  \"listing_id\": \"adccd4c1-8d6d-48f5-a146-345f24ce7c4c\",\n  \"body\": {\n   \"name\": \"ATLAS Batch Email Verification — verify up to 100 emails per call\",\n   \"description\": \"Bulk / batch email verification for AI agents: verify up to 100 email addresses in one call for 0.04 USDC on Base via x402. Syntax, disposable, free-provider, role and typo checks plus MX/SPF/DMARC DNS evidence and a risk verdict per address. No SMTP probe claimed; catch-all reported unknown. No signup or API key; pay per call.\",\n   \"task_categories\": [\n    \"data validation\",\n    \"security and compliance\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/emails\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"emails\"\n       ],\n       \"properties\": {\n        \"emails\": {\n         \"type\": \"array\",\n         \"items\": {\n          \"type\": \"string\"\n         },\n         \"maxItems\": 100\n        }\n       }\n      }\n     }\n    }\n   ]\n  },\n  \"body_sha256\": \"425f184a10d91dd7e2cc61965d924a7184ced56809929af6af20dc619480fd99\"\n },\n {\n  \"key\": \"enrichment\",\n  \"label\": \"إثراء الشركات\",\n  \"listing_id\": \"470e8450-0d66-43da-b0b5-3af90c262a1b\",\n  \"body\": {\n   \"name\": \"ATLAS Company Enrichment API — enrich company data by domain\",\n   \"description\": \"Company enrichment API for AI agents: enrich a company by domain with source-attributed firmographic data (name, website, industry, location and identifiers where available) from public sources including Wikidata, explicitly unverified. 0.008 USDC per call on Base via x402, no signup or API key. No SMTP or contact-verification claim.\",\n   \"task_categories\": [\n    \"data extraction\",\n    \"research/search\"\n   ],\n   \"connections\": [\n    {\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/enrich/company\",\n     \"details\": {\n      \"method\": \"POST\",\n      \"input_schema\": {\n       \"type\": \"object\",\n       \"required\": [\n        \"domain\"\n       ],\n       \"properties\": {\n        \"domain\": {\n         \"type\": \"string\"\n        }\n       }\n      }\n     }\n    }\n   ]\n  },\n  \"body_sha256\": \"3600d38f4bdbb09cd737e3af0dd1b585ede0aac38be1477a0b87a410f2152d72\"\n }\n];\nconst $=id=>document.getElementById(id);\nfunction canon(v){if(Array.isArray(v))return '['+v.map(canon).join(',')+']';\n if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';\n return JSON.stringify(v);}\nasync function sha256hex(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));\n return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nfunction toHex(s){return '0x'+[...new TextEncoder().encode(s)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nconst results={};\nITEMS.forEach((it,i)=>{\n const d=document.createElement('div');d.className='card';\n d.innerHTML='<h3>'+it.label+'</h3><p>'+it.body.name+'</p><p><code>'+it.listing_id+'</code></p>'+\n '<details><summary>نص التعديل الكامل</summary><pre>'+JSON.stringify(it.body,null,1).replace(/</g,'&lt;')+'</pre></details>'+\n '<button data-sign=\"'+i+'\">وقّع تعديل '+it.label+'</button>'+\n '<textarea readonly id=\"out'+i+'\" placeholder=\"نتيجة التوقيع\"></textarea>'+\n '<button data-copy=\"'+i+'\">انسخ هذه النتيجة</button><div id=\"st'+i+'\"></div>';\n $('cards').appendChild(d);});\nasync function account(){\n if(!window.ethereum)throw new Error('ما في محفظة بالمتصفح. افتح الصفحة من متصفح Phantom الداخلي.');\n const accs=await window.ethereum.request({method:'eth_requestAccounts'});\n const a=(accs&&accs[0]||'').toLowerCase();\n if(!a.endsWith('e8fb'))throw new Error('المحفظة الموصولة لا تنتهي بـ E8fb ('+a+'). بدّل الحساب في Phantom ثم أعد المحاولة.');\n return a;}\nasync function signOne(i){\n const it=ITEMS[i],st=$('st'+i);st.textContent='جارٍ التحقق والتوقيع…';st.className='';\n const h=await sha256hex(canon(it.body));\n if(h!==it.body_sha256)throw new Error('بصمة التعديل لا تطابق المحسوبة مسبقًا. توقف ولا توقّع.');\n const addr=await account();\n const ts=Math.floor(Date.now()/1000);\n const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');\n const msg=['Agent Discovery Board','action: update-listing','listing_id: '+it.listing_id,'timestamp: '+ts,'nonce: '+nonce,'body_sha256: '+h].join('\\n');\n const sig=await window.ethereum.request({method:'personal_sign',params:[toHex(msg),addr]});\n const out={listing_id:it.listing_id,signature:sig,timestamp:ts,nonce:nonce};\n results[it.key]=out;$('out'+i).value=JSON.stringify(out);\n $('allOut').value=JSON.stringify(Object.values(results));\n st.textContent='تم التوقيع ✅ انسخ والصق فورًا — الصلاحية 300 ثانية.';st.className='ok';\n return out;}\ndocument.querySelectorAll('[data-sign]').forEach(b=>b.onclick=async()=>{\n b.disabled=true;try{await signOne(+b.dataset.sign);}catch(e){const st=$('st'+b.dataset.sign);st.textContent='خطأ: '+(e.message||e);st.className='err';}b.disabled=false;});\ndocument.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{\n const t=$('out'+b.dataset.copy);t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}});\n$('copyAll').onclick=async()=>{const t=$('allOut');t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}};\n$('signAll').onclick=async()=>{const b=$('signAll');b.disabled=true;$('status').textContent='';\n try{for(let i=0;i<ITEMS.length;i++)await signOne(i);\n  $('status').innerHTML='<p class=\"ok\">تم توقيع الثلاثة ✅ انسخ النتيجة الكاملة والصقها فورًا في المحادثة.</p>';\n }catch(e){$('status').innerHTML='<p class=\"err\">توقف: '+(e.message||e)+'</p>';}\n b.disabled=false;};\n</script></body></html>";
