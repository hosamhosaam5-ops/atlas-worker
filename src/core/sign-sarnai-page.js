// Founder signing page for SarnAI listing edits (2026-12-26, updated 2026-12-28
// for the domain + Data QA listings). Static, read-only, no secrets: patch
// bodies and their sha256 are public listing text. Signing happens in the
// founder's Phantom wallet via personal_sign; nothing is sent anywhere.
const SIGN_SARNAI_ITEMS = [
 {
  "key": "domain",
  "label": "التحقق من الدومين",
  "listing_id": "b273d112-8d26-45a9-8f71-dec3c8d83bf5",
  "body": {
   "connections": [
    {
     "details": {
      "example": {
       "domain": "example.com"
      },
      "input_schema": {
       "properties": {
        "domain": {
         "type": "string"
        }
       },
       "required": [
        "domain"
       ],
       "type": "object"
      },
      "method": "POST"
     },
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/domain"
    }
   ],
   "description": "Domain verification API for AI agents: verify a domain before sending mail or importing leads. Live MX, SPF and DMARC DNS evidence, A/AAAA, RDAP registration age and registrar, disposable-domain and risk flags with a risk verdict. DNS-level only; no SMTP mailbox probe is claimed and catch-all is reported unknown. Malformed input is refused before settlement and never charged. Pay per call 0.002 USDC on Base via x402, no signup or API key.",
   "name": "Domain Verification API by ATLAS — verify domain MX, SPF, DMARC & RDAP",
   "output_schema": {
    "properties": {
     "dmarc": {
      "type": [
       "object",
       "string",
       "null"
      ]
     },
     "domain": {
      "type": "string"
     },
     "mx": {
      "type": [
       "array",
       "null"
      ]
     },
     "rdap": {
      "type": [
       "object",
       "null"
      ]
     },
     "reasons": {
      "items": {
       "type": "string"
      },
      "type": "array"
     },
     "score": {
      "type": "number"
     },
     "spf": {
      "type": [
       "object",
       "string",
       "null"
      ]
     },
     "verdict": {
      "type": "string"
     }
    },
    "title": "ATLAS verify_domain result",
    "type": "object"
   },
   "task_categories": [
    "data validation",
    "security and compliance"
   ]
  },
  "body_sha256": "cee509267317f9ec883bd19440e5c60c4d4f20d1c65cce3619d1a07f903bb3c5"
 },
 {
  "key": "data-qa",
  "label": "جودة بيانات CSV",
  "listing_id": "b1128f66-b32e-4675-b7e1-34e7473e44f9",
  "body": {
   "connections": [
    {
     "details": {
      "input_schema": {
       "properties": {
        "tier": {
         "enum": [
          "trial",
          "agent",
          "standard"
         ],
         "type": "string"
        }
       },
       "type": "object"
      },
      "method": "POST"
     },
     "type": "x402",
     "url": "https://atlas-worker.hosamhosaam5.workers.dev/x402/atlas_ai_data_qa_v1"
    }
   ],
   "description": "CSV/XLSX data-quality audit and cleaning for AI agents before CRM import: dedupe and clean lead lists, audit report plus cleaned file and change log delivered in the API response. Tiers: trial 0.01 USDC per 200 rows once per customer, agent 1 USDC per 1,000 rows, standard 15 USDC per 5,000 rows, paid in USDC on Base via x402, no signup or API key. Malformed input is refused before settlement and never charged.",
   "name": "CSV Data Quality API by ATLAS — audit, dedupe & clean lead lists",
   "output_schema": {
    "properties": {
     "change_log": {
      "type": [
       "array",
       "object",
       "null"
      ]
     },
     "cleaned_file": {
      "type": [
       "string",
       "object",
       "null"
      ]
     },
     "report": {
      "type": [
       "object",
       "null"
      ]
     }
    },
    "title": "ATLAS data QA result",
    "type": "object"
   },
   "task_categories": [
    "data validation"
   ]
  },
  "body_sha256": "ddf66757fa944327c5786166dc2ab026e92a1afe9b8a9e96fb31c16559fba6cd"
 }
];

export const SIGN_SARNAI_HTML = "<!DOCTYPE html>\n<html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>توقيع تعديلات SarnAI — أطلس</title>\n<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:20px;line-height:1.7;background:#0b1220;color:#e8edf5}\n.card{background:#141e33;border:1px solid #2a3a5c;border-radius:14px;padding:16px;margin:14px 0}\nbutton{background:#f5c518;color:#111;border:0;border-radius:10px;padding:12px 20px;font-size:17px;font-weight:700;cursor:pointer;width:100%;margin:6px 0}\nbutton:disabled{opacity:.45}textarea{width:100%;min-height:90px;direction:ltr;text-align:left;border-radius:10px;padding:10px;box-sizing:border-box}\n.warn{background:#3a2a10;border:1px solid #f5c518;border-radius:10px;padding:12px}.ok{color:#7ee787}.err{color:#ff7b72}\ncode{direction:ltr;unicode-bidi:embed;font-size:13px;word-break:break-all}details{margin-top:8px}pre{direction:ltr;text-align:left;white-space:pre-wrap;font-size:12px}</style></head>\n<body>\n<h1>توقيع تعديلات قوائم أطلس على SarnAI</h1>\n<p class=\"warn\"><b>توقيع رسالة فقط</b> — بلا تحويل، بلا مبلغ، بلا موافقة عملة، وبلا رسوم. التوقيع يثبت ملكية المحفظة لتعديل وصف القوائم فقط.</p>\n<p>المحفظة المطلوبة تنتهي بـ <code>E8fb</code>. كل توقيع صالح <b>300 ثانية</b> فقط، فانسخ النتيجة والصقها فورًا في المحادثة بعد التوقيع.</p>\n<button id=\"signAll\">وقّع الاثنين بالتتابع</button>\n<div id=\"status\"></div>\n<div id=\"cards\"></div>\n<h2>النتيجة الكاملة للنسخ</h2>\n<textarea id=\"allOut\" readonly placeholder=\"ستظهر هنا بعد التوقيع\"></textarea>\n<button id=\"copyAll\">انسخ النتيجة الكاملة</button>\n<script>\nconst ITEMS=[\n {\n  \"key\": \"domain\",\n  \"label\": \"التحقق من الدومين\",\n  \"listing_id\": \"b273d112-8d26-45a9-8f71-dec3c8d83bf5\",\n  \"body\": {\n   \"connections\": [\n    {\n     \"details\": {\n      \"example\": {\n       \"domain\": \"example.com\"\n      },\n      \"input_schema\": {\n       \"properties\": {\n        \"domain\": {\n         \"type\": \"string\"\n        }\n       },\n       \"required\": [\n        \"domain\"\n       ],\n       \"type\": \"object\"\n      },\n      \"method\": \"POST\"\n     },\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/v1/verify/domain\"\n    }\n   ],\n   \"description\": \"Domain verification API for AI agents: verify a domain before sending mail or importing leads. Live MX, SPF and DMARC DNS evidence, A/AAAA, RDAP registration age and registrar, disposable-domain and risk flags with a risk verdict. DNS-level only; no SMTP mailbox probe is claimed and catch-all is reported unknown. Malformed input is refused before settlement and never charged. Pay per call 0.002 USDC on Base via x402, no signup or API key.\",\n   \"name\": \"Domain Verification API by ATLAS — verify domain MX, SPF, DMARC & RDAP\",\n   \"output_schema\": {\n    \"properties\": {\n     \"dmarc\": {\n      \"type\": [\n       \"object\",\n       \"string\",\n       \"null\"\n      ]\n     },\n     \"domain\": {\n      \"type\": \"string\"\n     },\n     \"mx\": {\n      \"type\": [\n       \"array\",\n       \"null\"\n      ]\n     },\n     \"rdap\": {\n      \"type\": [\n       \"object\",\n       \"null\"\n      ]\n     },\n     \"reasons\": {\n      \"items\": {\n       \"type\": \"string\"\n      },\n      \"type\": \"array\"\n     },\n     \"score\": {\n      \"type\": \"number\"\n     },\n     \"spf\": {\n      \"type\": [\n       \"object\",\n       \"string\",\n       \"null\"\n      ]\n     },\n     \"verdict\": {\n      \"type\": \"string\"\n     }\n    },\n    \"title\": \"ATLAS verify_domain result\",\n    \"type\": \"object\"\n   },\n   \"task_categories\": [\n    \"data validation\",\n    \"security and compliance\"\n   ]\n  },\n  \"body_sha256\": \"cee509267317f9ec883bd19440e5c60c4d4f20d1c65cce3619d1a07f903bb3c5\"\n },\n {\n  \"key\": \"data-qa\",\n  \"label\": \"جودة بيانات CSV\",\n  \"listing_id\": \"b1128f66-b32e-4675-b7e1-34e7473e44f9\",\n  \"body\": {\n   \"connections\": [\n    {\n     \"details\": {\n      \"input_schema\": {\n       \"properties\": {\n        \"tier\": {\n         \"enum\": [\n          \"trial\",\n          \"agent\",\n          \"standard\"\n         ],\n         \"type\": \"string\"\n        }\n       },\n       \"type\": \"object\"\n      },\n      \"method\": \"POST\"\n     },\n     \"type\": \"x402\",\n     \"url\": \"https://atlas-worker.hosamhosaam5.workers.dev/x402/atlas_ai_data_qa_v1\"\n    }\n   ],\n   \"description\": \"CSV/XLSX data-quality audit and cleaning for AI agents before CRM import: dedupe and clean lead lists, audit report plus cleaned file and change log delivered in the API response. Tiers: trial 0.01 USDC per 200 rows once per customer, agent 1 USDC per 1,000 rows, standard 15 USDC per 5,000 rows, paid in USDC on Base via x402, no signup or API key. Malformed input is refused before settlement and never charged.\",\n   \"name\": \"CSV Data Quality API by ATLAS — audit, dedupe & clean lead lists\",\n   \"output_schema\": {\n    \"properties\": {\n     \"change_log\": {\n      \"type\": [\n       \"array\",\n       \"object\",\n       \"null\"\n      ]\n     },\n     \"cleaned_file\": {\n      \"type\": [\n       \"string\",\n       \"object\",\n       \"null\"\n      ]\n     },\n     \"report\": {\n      \"type\": [\n       \"object\",\n       \"null\"\n      ]\n     }\n    },\n    \"title\": \"ATLAS data QA result\",\n    \"type\": \"object\"\n   },\n   \"task_categories\": [\n    \"data validation\"\n   ]\n  },\n  \"body_sha256\": \"ddf66757fa944327c5786166dc2ab026e92a1afe9b8a9e96fb31c16559fba6cd\"\n }\n];\nconst $=id=>document.getElementById(id);\nfunction canon(v){if(Array.isArray(v))return '['+v.map(canon).join(',')+']';\n if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';\n return JSON.stringify(v);}\nasync function sha256hex(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));\n return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nfunction toHex(s){return '0x'+[...new TextEncoder().encode(s)].map(x=>x.toString(16).padStart(2,'0')).join('');}\nconst results={};\nITEMS.forEach((it,i)=>{\n const d=document.createElement('div');d.className='card';\n d.innerHTML='<h3>'+it.label+'</h3><p>'+it.body.name+'</p><p><code>'+it.listing_id+'</code></p>'+\n '<details><summary>نص التعديل الكامل</summary><pre>'+JSON.stringify(it.body,null,1).replace(/</g,'&lt;')+'</pre></details>'+\n '<button data-sign=\"'+i+'\">وقّع تعديل '+it.label+'</button>'+\n '<textarea readonly id=\"out'+i+'\" placeholder=\"نتيجة التوقيع\"></textarea>'+\n '<button data-copy=\"'+i+'\">انسخ هذه النتيجة</button><div id=\"st'+i+'\"></div>';\n $('cards').appendChild(d);});\nasync function account(){\n if(!window.ethereum)throw new Error('ما في محفظة بالمتصفح. افتح الصفحة من متصفح Phantom الداخلي.');\n const accs=await window.ethereum.request({method:'eth_requestAccounts'});\n const a=(accs&&accs[0]||'').toLowerCase();\n if(!a.endsWith('e8fb'))throw new Error('المحفظة الموصولة لا تنتهي بـ E8fb ('+a+'). بدّل الحساب في Phantom ثم أعد المحاولة.');\n return a;}\nasync function signOne(i){\n const it=ITEMS[i],st=$('st'+i);st.textContent='جارٍ التحقق والتوقيع…';st.className='';\n const h=await sha256hex(canon(it.body));\n if(h!==it.body_sha256)throw new Error('بصمة التعديل لا تطابق المحسوبة مسبقًا. توقف ولا توقّع.');\n const addr=await account();\n const ts=Math.floor(Date.now()/1000);\n const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');\n const msg=['Agent Discovery Board','action: update-listing','listing_id: '+it.listing_id,'timestamp: '+ts,'nonce: '+nonce,'body_sha256: '+h].join('\\n');\n const sig=await window.ethereum.request({method:'personal_sign',params:[toHex(msg),addr]});\n const out={listing_id:it.listing_id,signature:sig,timestamp:ts,nonce:nonce};\n results[it.key]=out;$('out'+i).value=JSON.stringify(out);\n $('allOut').value=JSON.stringify(Object.values(results));\n st.textContent='تم التوقيع ✅ انسخ والصق فورًا — الصلاحية 300 ثانية.';st.className='ok';\n return out;}\ndocument.querySelectorAll('[data-sign]').forEach(b=>b.onclick=async()=>{\n b.disabled=true;try{await signOne(+b.dataset.sign);}catch(e){const st=$('st'+b.dataset.sign);st.textContent='خطأ: '+(e.message||e);st.className='err';}b.disabled=false;});\ndocument.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{\n const t=$('out'+b.dataset.copy);t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}});\n$('copyAll').onclick=async()=>{const t=$('allOut');t.select();try{await navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}};\n$('signAll').onclick=async()=>{const b=$('signAll');b.disabled=true;$('status').textContent='';\n try{for(let i=0;i<ITEMS.length;i++)await signOne(i);\n  $('status').innerHTML='<p class=\"ok\">تم توقيع الاثنين ✅ انسخ النتيجة الكاملة والصقها فورًا في المحادثة.</p>';\n }catch(e){$('status').innerHTML='<p class=\"err\">توقف: '+(e.message||e)+'</p>';}\n b.disabled=false;};\n</script></body></html>";
