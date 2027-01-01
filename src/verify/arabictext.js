// arabic_text — Arabic extractive summary + classification + sentiment.
// Price: 0.002 USDC. Rule-based only: no LLM, no translation, no storage,
// no network. Summary sentences are copied verbatim from the source text.

const STOPWORDS = new Set(
  ("في من إلى على عن أن إن ما لا لم لن هو هي كان كانت يكون تكون هذا هذه ذلك تلك الذي التي الذين " +
   "مع بعد قبل عند لدى بين غير كل أي أيضا كما لكن بل أو ثم حتى إذا لو لولا كي لكي حيث إذ منذ خلال " +
   "نحو ضد دون لدى لديه لديها فيه فيها منه منها عليه عليها به بها له لها وهو وهي فهو فهي وقد لقد " +
   "أيضا جدا فقط نفس ذات بينهما عليهما إليه إليها أم هل يا ذو ذات أولئك هؤلاء هناك هنا الآن اليوم")
    .split(/\s+/).map(normalizeWord),
);

const CATEGORIES = {
  "تقنية": "تقنية تكنولوجيا ذكاء اصطناعي برمجيات برنامج تطبيق حاسوب كمبيوتر بيانات إنترنت رقمي منصة روبوت خوارزمية شبكة سيبراني هاتف ذكي إلكتروني موقع سحابة معالج شاشة جهاز نظام تشغيل برمجة مطور",
  "اقتصاد وأعمال": "اقتصاد أعمال شركة شركات سوق أسهم بورصة استثمار تجارة مال أموال بنك مصرف ربح أرباح خسارة مبيعات عميل عملاء منتج أسعار سعر نمو مالي تمويل قرض ميزانية إيرادات تسويق ريال دولار",
  "رياضة": "رياضة كرة قدم مباراة فريق لاعب لاعبين هدف أهداف بطولة دوري مدرب ملعب فوز خسارة تعادل كأس منتخب تدريب لياقة سباق ميدالية أولمبياد حكم شوط تمرين",
  "صحة": "صحة طبيب أطباء مرض مرضى علاج دواء أدوية مستشفى عيادة أعراض لقاح فيروس عدوى جراحة تغذية قلب دم ضغط سكري سرطان مناعة وقاية تشخيص مريض شفاء",
  "تعليم": "تعليم مدرسة مدارس جامعة طالب طلاب معلم أستاذ درس دروس منهج امتحان اختبار شهادة دراسة علم علوم بحث أبحاث كتاب قراءة صف فصل محاضرة تخرج معرفة",
  "سياسة": "سياسة حكومة رئيس وزير وزراء برلمان انتخابات حزب أحزاب دولة دولي اتفاق معاهدة سلام حرب جيش أمن حدود سفير دبلوماسي قانون دستور مجلس تصويت معارضة",
  "ثقافة وفن": "ثقافة فن فنون مسرح سينما فيلم أفلام موسيقى أغنية شعر شاعر رواية أدب كاتب رسم لوحة معرض مهرجان ممثل إخراج تراث حضارة قصيدة مسلسل",
  "دين": "دين إسلام مسلم قرآن حديث مسجد صلاة رمضان حج نبي فقه عبادة دعاء زكاة صوم إيمان الله روحاني خطبة إمام مكة مدنية سنة شريعة تلاوة",
  "طقس وبيئة": "طقس بيئة مطر أمطار حرارة رياح عاصفة ثلج مناخ تلوث هواء ماء مياه شمس غيوم رطوبة فيضان جفاف غابات أشجار طبيعة كوكب انبعاثات طاقة شمسية",
  "عقارات": "عقارات عقار شقة شقق فيلا فلل منزل منازل أرض أراضي بناء مبنى سكن سكني إيجار إيجارات بيع شراء مكتب مكاتب مشروع سكني حي أحياء متر مساحة",
};

const POSITIVE = ("ممتاز رائع جميل سعيد نجاح ناجح مفيد قوي أفضل تقدم ازدهار سعادة حب أمل فرح إنجاز فوز " +
  "مبهر مذهل لطيف كريم صادق شجاع حكيم مبدع متميز مثالي راقي عظيم مهم إيجابي صحي آمن مستقر مزدهر " +
  "محبوب مرغوب فخور واثق متفائل مرح نشيط ذكي بارع سلس مريح").split(/\s+/);
const NEGATIVE = ("سيئ فشل فاشل حزين مؤلم خطير ضعيف خسارة أزمة مشكلة صعب قبيح كره غضب خوف قلق توتر " +
  "مرض موت دمار كارثة فساد ظلم عنف حرب فقر جوع بطالة تدهور انهيار تراجع سلبي مزعج ممل بطيء غالي " +
  "مخيف مؤسف محبط يائس متعب مرهق فوضوي").split(/\s+/);

function normalizeWord(word) {
  return String(word)
    .replace(/[ً-ٰٟـ]/g, "") // tashkeel + tatweel
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase();
}

// Light stemming for matching only: strip common prefixes/suffixes so
// التقنية/تقنية and الشركات/شركات meet in the lexicons.
function stem(word) {
  let w = normalizeWord(word);
  w = w.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
  if (w.length > 4) w = w.replace(/^(و|ف)/, "");
  if (w.length > 4) w = w.replace(/ات$/, "ه"); // شركات/منصات -> شركه/منصه
  if (w.length > 4) w = w.replace(/(ون|ين|ها|هم|هن|نا|كم|ه)$/, "");
  return w.length >= 2 ? w : normalizeWord(word);
}

// Feminine/nisba variants: قوية->قوي, ذكية->ذكي, ممتازة->ممتاز.
function inLexicon(set, s) {
  return set.has(s)
    || (s.endsWith("يه") && set.has(s.slice(0, -2)))
    || (s.endsWith("ه") && set.has(s.slice(0, -1)));
}

const stemSet = (text) => new Set(text.split(/\s+/).map(stem));
const CATEGORY_LEXICONS = Object.fromEntries(
  Object.entries(CATEGORIES).map(([label, words]) => [label, stemSet(words)]),
);
const POSITIVE_SET = stemSet(POSITIVE.join(" "));
const NEGATIVE_SET = stemSet(NEGATIVE.join(" "));
const STOP_STEMS = new Set([...STOPWORDS].map(stem));

function fail(error, message) {
  return { ok: false, error, message, charged: false };
}

export function validateArabicTextInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("INVALID_INPUT", "Body must be a JSON object with a text field.");
  }
  for (const key of Object.keys(body)) {
    if (key !== "text" && key !== "max_sentences") {
      return fail("UNKNOWN_FIELD", `Unknown field: ${key}`);
    }
  }
  if (typeof body.text !== "string") {
    return fail("INVALID_INPUT", "text is required and must be a string.");
  }
  const text = body.text.trim();
  if (text.length < 50 || text.length > 20000) {
    return fail("INVALID_INPUT", "text must be 50..20000 characters.");
  }
  let maxSentences = 3;
  if (body.max_sentences !== undefined) {
    if (!Number.isInteger(body.max_sentences) || body.max_sentences < 1 || body.max_sentences > 10) {
      return fail("INVALID_INPUT", "max_sentences must be an integer 1..10.");
    }
    maxSentences = body.max_sentences;
  }
  return { ok: true, input: { text, max_sentences: maxSentences } };
}

function splitSentences(text) {
  const matches = text.match(/[^.؟!…\n\r]+(?:[.؟!…]+)?/g) || [];
  return matches.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

function tokens(text) {
  return text.match(/[\p{L}\p{N}]+/gu) || [];
}

const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;

export async function arabicText(fetchFn, input) {
  void fetchFn; // fully local/rule-based; no network needed
  const validated = validateArabicTextInput(input);
  if (!validated.ok) return validated;
  const { text, max_sentences: maxSentences } = validated.input;

  const letters = text.match(/\p{L}/gu) || [];
  const arabicLetters = text.match(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/g) || [];
  const arabicRatio = letters.length ? arabicLetters.length / letters.length : 0;
  if (arabicRatio < 0.2) {
    return fail(
      "NOT_ARABIC_TEXT",
      "Arabic script is under 20% of letters; this product only handles Arabic text. Not charged.",
    );
  }

  const sentences = splitSentences(text);
  const allTokens = tokens(text);
  const stems = allTokens.map(stem);
  const contentStems = stems.filter((s) => s.length >= 3 && !STOP_STEMS.has(s));

  const freq = new Map();
  const displayForm = new Map(); // stem -> most common surface form, for keywords/hits
  allTokens.forEach((token, i) => {
    const s = stems[i];
    let form = token.replace(/^(وال|بال|كال|فال|لل|ال)/, "");
    if (form.length > 4) form = form.replace(/^(و|ف)/, "");
    const forms = displayForm.get(s) || new Map();
    forms.set(form, (forms.get(form) || 0) + 1);
    displayForm.set(s, forms);
  });
  const display = (s) => [...(displayForm.get(s) || [[s, 1]]).entries()]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  for (const s of contentStems) freq.set(s, (freq.get(s) || 0) + 1);
  const maxFreq = Math.max(1, ...freq.values());

  const scored = sentences.map((sentence, index) => {
    const words = tokens(sentence).map(stem)
      .filter((s) => s.length >= 3 && !STOP_STEMS.has(s));
    const tf = words.reduce((sum, s) => sum + (freq.get(s) || 0) / maxFreq, 0);
    let score = words.length ? tf / Math.sqrt(words.length) : 0;
    if (index === 0) score += 0.35; // lead bias
    if (index === sentences.length - 1 && sentences.length > 1) score += 0.15;
    return { sentence, index, score };
  });
  const summarySentences = [...scored]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.min(maxSentences, sentences.length))
    .sort((a, b) => a.index - b.index) // original order, verbatim
    .map((s) => s.sentence);

  const keywords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([word, count]) => ({ word: display(word), count }));

  const scores = {};
  let totalHits = 0;
  for (const [label, lexicon] of Object.entries(CATEGORY_LEXICONS)) {
    const hits = stems.filter((s) => inLexicon(lexicon, s)).length;
    scores[label] = hits;
    totalHits += hits;
  }
  const [topLabel, topHits] = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])[0] || ["غير مصنف", 0];
  const category = topHits > 0
    ? { label: topLabel, confidence: round(topHits / totalHits, 3), scores }
    : { label: "غير مصنف", confidence: 0, scores };

  const positiveHits = [...new Set(stems.filter((s) => inLexicon(POSITIVE_SET, s)))].map(display);
  const negativeHits = [...new Set(stems.filter((s) => inLexicon(NEGATIVE_SET, s)))].map(display);
  const posCount = stems.filter((s) => inLexicon(POSITIVE_SET, s)).length;
  const negCount = stems.filter((s) => inLexicon(NEGATIVE_SET, s)).length;
  const sentimentScore = posCount + negCount
    ? round((posCount - negCount) / (posCount + negCount), 3) : 0;
  const sentiment = {
    label: sentimentScore > 0.1 ? "إيجابي" : sentimentScore < -0.1 ? "سلبي" : "محايد",
    score: sentimentScore,
    positive_hits: positiveHits,
    negative_hits: negativeHits,
  };

  return {
    ok: true,
    summary_sentences: summarySentences,
    summary_text: summarySentences.join(" "),
    keywords,
    category,
    sentiment,
    stats: {
      chars: text.length,
      words: allTokens.length,
      sentences: sentences.length,
      reading_time_min: round(allTokens.length / 150, 2),
      arabic_ratio: round(arabicRatio, 4),
    },
    note: "Extractive, rule-based analysis: summary sentences are copied verbatim from your text. " +
      "This is NOT LLM generation or translation; classification and sentiment use keyword lexicons. " +
      "Inputs are not stored.",
  };
}

export function truncateArabicTextResult(result) {
  if (!result || result.ok !== true) return result;
  const first = result.summary_sentences?.[0] ?? "";
  return {
    ok: true,
    preview: true,
    summary_sentences: first ? [first] : [],
    summary_text: first,
    keywords: (result.keywords || []).slice(0, 5),
    category: { label: result.category?.label ?? "غير مصنف" },
    sentiment: { label: result.sentiment?.label ?? "محايد" },
    note: "Free preview: first summary sentence only. Full summary, category scores, sentiment " +
      "detail and stats are in the paid result (0.002 USDC). Extractive/rule-based, sentences " +
      "copied verbatim, not LLM generation; inputs are not stored.",
  };
}
