// 얼굴 스캔 서비스가 완성되기 전 리허설용 모의 결과. 테스트 세션에서만 쓴다.
// 여기서 점수와 추천을 고르는 방식은 흐름을 확인하기 위한 흉내일 뿐, K-SYNC의 실제 분석 · 추천 로직이 아니다.
import { AXIS_KEYS } from '../public/shared/labels.js';

const W = { hydration: .11, barrier: .11, redness: .09, texture: .08, brightness: .08, pores: .07, oiliness: .07, elasticity: .05, eye: .05, pigmentation: .07, wrinkles: .07, dark_circles: .04, puffiness: .03, blemishes: .04, congestion: .04 };
const HARSH = /vitamin c|retinol|\b(aha|bha)\b/i;

export function mockScan(survey, products, rnd = Math.random) {
  const said = new Set(survey.concerns || []);
  const scores = Object.fromEntries(AXIS_KEYS.map(k => [k, Math.round(said.has(k) ? 42 + rnd() * 20 : 64 + rnd() * 28)]));
  const ranked = AXIS_KEYS.map(k => ({ axis: k, score: scores[k], d: W[k] * (100 - scores[k]) })).sort((a, b) => b.d - a.d);
  const low = ranked.filter(r => r.score < 68).slice(0, 3);
  const targets = low.length ? low : ranked.slice(0, 1);
  const sensitive = ['high', 'very_high'].includes(survey.sensitivity);
  const items = [], excluded = [], used = new Set();
  for (const p of products) if (sensitive && HARSH.test(p.key_ingredients || '')) { excluded.push({ product_code: p.code, reason_text: 'Held back: you told us your skin reacts easily, and this one has stronger actives.' }); used.add(p.code); }
  for (const t of targets) {
    const p = products.find(x => !used.has(x.code) && String(x.role_axes || '').split(',').includes(t.axis));
    if (!p) continue;
    used.add(p.code);
    items.push({ product_code: p.code, rank: items.length + 1, reason_axis: t.axis, reason_score: t.score, reason_text: `${t.axis.replace('_', ' ')} read ${t.score} — mock reason line.` });
  }
  const ages = ['20s', '30s', '40s'];
  return {
    read: { scores, concerns: targets.map((t, i) => ({ axis: t.axis, priority: i + 1 })), ai_age_range: ages[Math.floor(rnd() * ages.length)],
      skin_type: survey.skin_type && survey.skin_type !== 'unsure' ? survey.skin_type : 'combination',
      sync_score: Math.round(AXIS_KEYS.reduce((a, k) => a + scores[k] * W[k], 0)), analyzed_at: new Date().toISOString() },
    recommendations: { items, excluded },
  };
}
