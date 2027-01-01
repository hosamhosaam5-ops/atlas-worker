import test from "node:test";
import assert from "node:assert/strict";
import {
  validateArabicTextInput,
  arabicText,
  truncateArabicTextResult,
} from "../src/verify/arabictext.js";

const TECH =
  "أطلقت الشركة منصة تقنية جديدة تعتمد على الذكاء الاصطناعي وتحليل البيانات الضخمة عبر الإنترنت. " +
  "يستخدم التطبيق خوارزمية ذكية لمعالجة البيانات بسرعة كبيرة ويقدم تجربة ممتازة ورائعة للمستخدمين. " +
  "قال المطورون إن البرمجيات الجديدة تعمل على الحاسوب والهاتف الذكي وتتصل بالشبكة السحابية بأمان. " +
  "حقق المشروع نجاحا كبيرا وأصبحت المنصة الرقمية مفيدة وقوية وتلقى سعادة وفرحا من العملاء. " +
  "تخطط الشركة لتطوير روبوت جديد وتحسين الأمن السيبراني في النظام الإلكتروني خلال العام القادم. " +
  "هذا تقدم مذهل وإنجاز عظيم يجعل مستقبل التقنية أكثر ازدهارا وأملا للجميع.";

const BUSINESS =
  "حققت الشركة أرباحا كبيرة في السوق بعد نمو المبيعات وزيادة الاستثمار في التجارة الإلكترونية. " +
  "قال البنك إن أسعار الأسهم في البورصة ارتفعت بسبب تحسن الاقتصاد وزيادة إيرادات الشركات. " +
  "يبحث المستثمرون عن فرص تمويل جديدة في سوق الأعمال لتحقيق ربح أكبر وتوسيع المنتجات.";

test("validates input and rejects unknown/short fields", () => {
  assert.equal(validateArabicTextInput({ text: TECH }).ok, true);
  assert.equal(validateArabicTextInput({ text: TECH }).input.max_sentences, 3);
  assert.equal(validateArabicTextInput({ text: "قصير" }).ok, false);
  assert.equal(validateArabicTextInput({ text: TECH, extra: 1 }).error, "UNKNOWN_FIELD");
  assert.equal(validateArabicTextInput({ text: TECH, max_sentences: 11 }).ok, false);
  assert.equal(validateArabicTextInput({ text: TECH, max_sentences: 2 }).input.max_sentences, 2);
});

test("summarizes Arabic tech text verbatim, classifies and scores sentiment", async () => {
  const result = await arabicText(null, { text: TECH, max_sentences: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.summary_sentences.length, 3);
  for (const sentence of result.summary_sentences) {
    assert.ok(TECH.includes(sentence), `not verbatim: ${sentence}`);
  }
  // original order preserved
  const positions = result.summary_sentences.map((s) => TECH.indexOf(s));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  assert.equal(result.summary_text, result.summary_sentences.join(" "));
  assert.equal(result.category.label, "تقنية");
  assert.ok(result.category.confidence > 0);
  assert.ok(result.category.scores["تقنية"] > 0);
  assert.equal(result.sentiment.label, "إيجابي");
  assert.ok(result.sentiment.score > 0);
  assert.ok(result.sentiment.positive_hits.length >= 3);
  assert.ok(result.keywords.length > 0 && result.keywords.length <= 10);
  assert.ok(result.stats.arabic_ratio > 0.8);
  assert.equal(result.stats.sentences, 6);
  assert.ok(result.stats.words > 40 && result.stats.reading_time_min > 0);
  assert.match(result.note, /verbatim/);
  assert.match(result.note, /NOT LLM/);
  assert.match(result.note, /not stored/);
});

test("classifies Arabic business text as economy/business", async () => {
  const result = await arabicText(null, { text: BUSINESS });
  assert.equal(result.ok, true);
  assert.equal(result.category.label, "اقتصاد وأعمال");
});

test("negative sentiment is detected", async () => {
  const text =
    "كان اليوم سيئا وحزينا ومؤلما بسبب الأزمة والخسارة والفشل الكبير في المشروع. " +
    "شعر الجميع بالخوف والقلق والغضب من المشكلة الصعبة وتدهور الوضع بشكل خطير ومخيف. " +
    "هذا وضع سلبي ومحبط ومؤسف يجعل الناس متعبين ويائسين من المستقبل القريب.";
  const result = await arabicText(null, { text });
  assert.equal(result.ok, true);
  assert.equal(result.sentiment.label, "سلبي");
  assert.ok(result.sentiment.score < 0);
  assert.ok(result.sentiment.negative_hits.length >= 3);
});

test("non-Arabic text is rejected free of charge", async () => {
  const english =
    "This is a long English paragraph about technology and business growth in modern markets today. " +
    "It contains no Arabic script at all and should therefore be rejected without any charge.";
  const result = await arabicText(null, { text: english });
  assert.equal(result.ok, false);
  assert.equal(result.error, "NOT_ARABIC_TEXT");
  assert.equal(result.charged, false);
});

test("truncate returns a one-sentence preview naming the paid price", async () => {
  const full = await arabicText(null, { text: TECH });
  const preview = truncateArabicTextResult(full);
  assert.equal(preview.ok, true);
  assert.equal(preview.summary_sentences.length, 1);
  assert.equal(preview.summary_sentences[0], full.summary_sentences[0]);
  assert.equal(preview.category.label, full.category.label);
  assert.equal(preview.sentiment.label, full.sentiment.label);
  assert.ok(preview.keywords.length <= 5);
  assert.match(preview.note, /0\.002 USDC/);
});
