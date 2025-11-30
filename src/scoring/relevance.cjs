// src/scoring/relevance.cjs
// Alap relevancia + extra pontok (lang fit, topic, hype guardrail).

function safeLower(s) { return (s || "").toString().toLowerCase(); }

function urlTypeBonus(url) {
  if (!url) return 0;
  if (/linkedin\.com\/feed\/update/i.test(url)) return 2.0;
  if (/linkedin\.com\/activity/i.test(url))     return 1.5;
  if (/linkedin\.com\/posts/i.test(url))        return 1.0;
  if (/linkedin\.com\/pulse/i.test(url))        return -2.0;
  return 0;
}

function recencyHintBonus(hint) {
  return hint === "maybe_recent" ? 1.0 : 0;
}

function languageBonus(lang, desired = "hu", boost = 0.5) {
  return (lang === desired) ? boost : 0;
}

function keywordBonus(sampleText, profileKeywords = []) {
  const t = safeLower(sampleText);
  let hits = 0;
  for (const k of (profileKeywords || [])) {
    if (t.includes(safeLower(k))) hits++;
  }
  if (hits >= 3) return 1.5;
  if (hits === 2) return 1.0;
  if (hits === 1) return 0.8;
  return 0;
}

function topicScore(sampleText, taxonomy) {
  const t = safeLower(sampleText);
  const topics = ((taxonomy || {}).topics) || [];
  let matched = 0;
  for (const tp of topics) {
    const labels = tp.labels || [];
    if (labels.some(lbl => t.includes(safeLower(lbl)))) matched++;
  }
  if (matched >= 3) return 1.0;
  if (matched === 2) return 0.7;
  if (matched === 1) return 0.4;
  return 0.0;
}

function hypePenalty(det, minPenalty = -0.5) {
  return det ? minPenalty : 0;
}

function computeScores(item, profile, taxonomy) {
  // item: { url, title, description, first_paragraph, lang_hint, hype_detected, recency_hint }
  const text = [item.title, item.description, item.first_paragraph].filter(Boolean).join(" • ");

  const rel =
    urlTypeBonus(item.url) +
    keywordBonus(text, profile.keywords || []) +
    languageBonus(item.lang_hint, (profile.locale || "hu-HU").startsWith("hu") ? "hu" : "unknown", 0.5) +
    recencyHintBonus(item.recency_hint);

  const toneAdjust = hypePenalty(item.hype_detected, ((profile.scoring || {}).guardrails || {}).hype_penalty_min || -0.5);
  const topic = topicScore(text, taxonomy);

  const relevance_score = Math.max(0, rel);
  const virality_score  = 0; // később
  const extras_score    = Math.max(0, topic);

  const weights = ((profile.scoring || {}).weights) || { relevance: 0.55, virality: 0.30, extras: 0.15 };

  let total = weights.relevance * relevance_score +
              weights.virality  * virality_score  +
              weights.extras    * extras_score     +
              toneAdjust;

  const th = ((profile.scoring || {}).thresholds) || { base: 3.0 };
  const review_flag = total >= th.base ? false : true;

  return {
    relevance_score,
    virality_score,
    extras_score,
    total_score: Number(total.toFixed(3)),
    threshold_used: th.base,
    review_flag
  };
}

module.exports = { computeScores };
