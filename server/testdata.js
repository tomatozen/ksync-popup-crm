// 리허설용 가상 데이터. 전부 env='test'와 테스트 브랜드(is_test=1)에만 쌓이며 실전 집계에 섞이지 않는다.
// 여기서 추천을 고르는 방식은 화면을 채우기 위한 흉내일 뿐, K-SYNC의 실제 추천 로직이 아니다.
import { randomBytes } from 'node:crypto';
import { AXIS_KEYS } from '../public/shared/labels.js';

const W = { hydration: .11, barrier: .11, redness: .09, texture: .08, brightness: .08, pores: .07, oiliness: .07, elasticity: .05, eye: .05, pigmentation: .07, wrinkles: .07, dark_circles: .04, puffiness: .03, blemishes: .04, congestion: .04 };
const BRANDS = [
  { code: 'TEST-DALBIT', name: '[TEST] Dalbit Lab', name_ko: '[테스트] 달빛랩', products: [
    { code: 'TEST-DALBIT-GLOW', name: 'Moon Glow Serum', volume: '30 ml', price: 34, roles: 'brightness,pigmentation', key: 'Vitamin C · niacinamide', cell: '01' },
    { code: 'TEST-DALBIT-CREAM', name: 'Moon Seal Cream', volume: '50 ml', price: 38, roles: 'barrier,hydration', key: 'Ceramide · panthenol', cell: '02' },
    { code: 'TEST-DALBIT-FIRM', name: 'Night Firm Serum', volume: '30 ml', price: 42, roles: 'wrinkles,elasticity,pores', key: 'Bakuchiol · peptide', cell: '03' },
  ] },
  { code: 'TEST-SODAM', name: '[TEST] Sodam Skin', name_ko: '[테스트] 소담스킨', products: [
    { code: 'TEST-SODAM-ESSENCE', name: 'First Water Essence', volume: '150 ml', price: 28, roles: 'hydration,texture', key: 'Hyaluronic acid · betaine', cell: '04' },
    { code: 'TEST-SODAM-CALM', name: 'Calm Down Gel', volume: '80 ml', price: 24, roles: 'redness,barrier,blemishes', key: 'Centella · madecassoside', cell: '05' },
    { code: 'TEST-SODAM-CLEAR', name: 'Clear Pore Toner', volume: '200 ml', price: 22, roles: 'pores,oiliness,congestion', key: 'PHA · willow bark', cell: '06' },
  ] },
];
const TOPICS = [
  ['TEST-DALBIT-GLOW', 'question', '비타민 C인데 민감한 피부에 따갑지 않나요?', 'Will vitamin C sting sensitive skin?', 14],
  ['TEST-DALBIT-GLOW', 'question', '아침에 써도 되나요? 선크림과 같이?', 'Can I use it in the morning with sunscreen?', 11],
  ['TEST-DALBIT-GLOW', 'usage', '끈적임 없이 흡수가 빠르다', 'Absorbs fast, not sticky', 12],
  ['TEST-DALBIT-FIRM', 'question', '바쿠치올이 레티놀과 뭐가 다른가요?', 'How is bakuchiol different from retinol?', 7],
  ['TEST-SODAM-ESSENCE', 'question', '미국에서 어디서 살 수 있나요? 배송은?', 'Where can I buy it in the US? Shipping?', 9],
  ['TEST-SODAM-CALM', 'usage', '바르자마자 시원하다', 'Feels cooling right away', 6],
  ['TEST-SODAM-CLEAR', 'question', '매일 써도 되나요?', 'Is it OK to use every day?', 3],
];

export function clearTest(q) {
  return q.tx(() => {
    const ids = q.all("SELECT id FROM sessions WHERE env = 'test'").map(r => r.id);
    for (const id of ids) q.run('DELETE FROM session_scores WHERE session_id = ?', id);
    let removed = ids.length;
    for (const t of ['sessions', 'declines', 'recommendations', 'exclusions', 'track', 'samples', 'reactions', 'purchases', 'feedback', 'feedback_topics', 'conversions', 'inventory_moves', 'visitors', 'consents', 'survey_answers']) removed += q.run(`DELETE FROM ${t} WHERE env = 'test'`).changes;
    const tb = q.all('SELECT id FROM brands WHERE is_test = 1').map(r => r.id);
    for (const b of tb) {
      for (const p of q.all('SELECT id FROM products WHERE brand_id = ?', b)) q.run('DELETE FROM inventory WHERE product_id = ?', p.id);
      q.run('DELETE FROM report_notes WHERE brand_id = ?', b);
      q.run('DELETE FROM products WHERE brand_id = ?', b);
      q.run('DELETE FROM brands WHERE id = ?', b);
    }
    return { removed };
  });
}

export function seedTest(q, visitors = 140) {
  visitors = Math.max(10, Math.min(600, visitors));
  let seed = 20261205;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) / 0.58;
  const weighted = pairs => { let r = rnd() * pairs.reduce((a, p) => a + p[1], 0); for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };
  const end = Date.now(), span = 6 * 3600e3;
  const at = (base, plusMin = 0) => new Date(Math.min(end, base + plusMin * 60000)).toISOString();

  return q.tx(() => {
    const prod = new Map();
    for (const b of BRANDS) {
      let brand = q.get('SELECT id FROM brands WHERE code = ?', b.code);
      if (!brand) brand = { id: q.run('INSERT INTO brands(code, name, name_ko, is_test, note, created_at) VALUES(?,?,?,1,?,?)', b.code, b.name, b.name_ko, '리허설용 가상 브랜드', at(end)).id };
      for (const p of b.products) {
        let row = q.get('SELECT id FROM products WHERE code = ?', p.code);
        if (!row) {
          row = { id: q.run('INSERT INTO products(brand_id, code, name, volume, price_usd, role_axes, key_ingredients, shelf_cell, official_url, amazon_url, coupon_code, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
            brand.id, p.code, p.name, p.volume, p.price, p.roles, p.key, p.cell, 'https://example.com/shop/' + p.code.toLowerCase(), 'https://example.com/amazon/' + p.code.toLowerCase(), 'KSYNC-TEST', at(end)).id };
          for (const [k, n] of [['display', 2], ['sample', 120], ['sale', 30]]) q.run('INSERT OR IGNORE INTO inventory(product_id, kind, initial_qty) VALUES(?,?,?)', row.id, k, n);
        }
        prod.set(p.code, { id: row.id, brand_id: brand.id, roles: p.roles.split(','), price: p.price });
      }
    }
    const plist = [...prod.values()];
    let recCount = 0;
    for (let i = 0; i < visitors; i++) {
      const t0 = end - span + Math.floor(rnd() * (span - 20 * 60000));
      if (rnd() < 0.06) { q.run("INSERT INTO declines(ts, env) VALUES(?, 'test')", at(t0)); continue; }
      const id = randomBytes(9).toString('hex'), code = 'T' + String(1000 + i).slice(1);
      const gender = rnd() < 0.66 ? weighted([['female', 71], ['male', 24], ['other', 5]]) : null;
      const age = weighted([['10s', 4], ['20s', 19], ['30s', 38], ['40s', 27], ['50+', 12]]);
      const scores = Object.fromEntries(AXIS_KEYS.map(k => [k, Math.max(28, Math.min(95, Math.round(70 + gauss() * 13)))]));
      const ranked = AXIS_KEYS.map(k => ({ k, v: scores[k], d: W[k] * (100 - scores[k]) })).sort((a, b) => b.d - a.d);
      q.run("INSERT INTO sessions(id, code, env, started_at, device, consent, consent_version, gender, age_group, skin_type, top_axis, sync_score, read_at) VALUES(?,?,'test',?,?,1,'test',?,?,?,?,?,?)",
        id, code, at(t0), 'mirror-test', gender, age, pick(['dry', 'combination', 'oily', 'normal']), ranked[0].k, Math.round(AXIS_KEYS.reduce((a, k) => a + scores[k] * W[k], 0)), at(t0, 1));
      for (const k of AXIS_KEYS) q.run('INSERT INTO session_scores(session_id, axis, score) VALUES(?,?,?)', id, k, scores[k]);
      const targets = ranked.filter(r => r.v < 68).slice(0, 2);
      if (!targets.length) targets.push(ranked[0]);
      const chosen = [];
      targets.forEach(tg => {
        const c = plist.filter(p => p.roles.includes(tg.k) && !chosen.includes(p));
        if (!c.length) return;
        const p = pick(c); chosen.push(p); recCount++;
        q.run("INSERT INTO recommendations(session_id, env, product_id, rank, reason_axis, reason_score, reason_text, created_at) VALUES(?,'test',?,?,?,?,?,?)", id, p.id, chosen.length, tg.k, tg.v, `${tg.k} ${tg.v} — test reason line.`, at(t0, 1));
        if (rnd() < 0.42) {
          q.run("INSERT INTO track(ts, env, type, session_id, product_id) VALUES(?, 'test', 'qr_scan', ?, ?)", at(t0, 2), id, p.id);
          q.run("INSERT INTO track(ts, env, type, session_id, product_id) VALUES(?, 'test', 'detail_view', ?, ?)", at(t0, 2), id, p.id);
          if (rnd() < 0.42) q.run("INSERT INTO track(ts, env, type, session_id, product_id, channel) VALUES(?, 'test', 'link_click', ?, ?, ?)", at(t0, 3), id, p.id, rnd() < 0.75 ? 'official' : 'amazon');
        }
        const linked = rnd() < 0.85 ? id : null;   // 스태프가 코드를 못 받은 경우
        if (rnd() < 0.7) q.run("INSERT INTO reactions(ts, env, session_id, product_id, value, source) VALUES(?, 'test', ?, ?, ?, 'screen')", at(t0, 2), id, p.id, weighted([['want', 66], ['later', 24], ['no', 10]]));
        if (rnd() < 0.5) q.run("INSERT INTO samples(ts, env, session_id, product_id, qty) VALUES(?, 'test', ?, ?, 1)", at(t0, 4), linked, p.id);
        if (rnd() < 0.07) q.run("INSERT INTO purchases(ts, env, session_id, product_id, qty, unit_price) VALUES(?, 'test', ?, ?, 1, ?)", at(t0, 6), linked, p.id, p.price);
      });
    }
    // 세션 없이 진열대 QR만 찍은 경우
    for (let i = 0; i < Math.round(visitors * 0.12); i++) q.run("INSERT INTO track(ts, env, type, session_id, product_id) VALUES(?, 'test', 'qr_scan', NULL, ?)", at(end - Math.floor(rnd() * span)), pick(plist).id);
    for (const [pcode, kind, text, en, n] of TOPICS) {
      const p = prod.get(pcode);
      const tid = q.run("INSERT INTO feedback_topics(env, brand_id, product_id, kind, text, text_en, created_at) VALUES('test',?,?,?,?,?,?)", p.brand_id, p.id, kind, text, en, at(end - span)).id;
      for (let i = 0; i < Math.max(1, Math.round(n * visitors / 312)); i++) q.run("INSERT INTO feedback(ts, env, session_id, topic_id) VALUES(?, 'test', NULL, ?)", at(end - Math.floor(rnd() * span)), tid);
    }
    const glow = prod.get('TEST-DALBIT-GLOW');
    q.run("INSERT INTO conversions(env, brand_id, product_id, channel, orders, units, basis, status, note, received_at) VALUES('test',?,?,'official',3,3,'쿠폰 KSYNC-TEST','confirmed','가상 데이터',?)", glow.brand_id, glow.id, at(end));
    q.run("INSERT INTO conversions(env, brand_id, product_id, channel, orders, units, basis, status, note, received_at) VALUES('test',?,?,'amazon',2,2,'브랜드 구두 전달','unverified','가상 데이터',?)", glow.brand_id, glow.id, at(end));
    return { visitors, recommendations: recCount };
  });
}
