// 집계. 행사 규모(수백 세션)에서는 범위 안의 행을 읽어 메모리에서 세는 편이 단순하고 정확하다.
import { AXIS_KEYS, AGE_GROUPS, GENDERS, REACTIONS, axisLabel, ageLabel, genderLabel, reactionLabel, kindLabel } from '../public/shared/labels.js';

export const K_MIN = 5;   // 이 인원 미만의 세부 구간은 묶는다

// 5명 미만 구간 통합. 묶은 뒤에도 5명 미만이면 가장 작은 구간을 하나 더 합친다.
export function kanon(rows, k = K_MIN) {
  const total = rows.reduce((a, r) => a + r.n, 0);
  if (total === 0) return { total: 0, rows: [], suppressed: false };
  if (total < k) return { total, rows: [], suppressed: true };
  // 들어온 순서를 지킨다(연령대는 나이 순, 고민·사유는 호출하는 쪽에서 많은 순으로 넘긴다)
  let big = rows.filter(r => r.n >= k);
  let other = rows.filter(r => r.n > 0 && r.n < k).reduce((a, r) => a + r.n, 0);
  if (other > 0 && other < k) {
    if (big.length < 2) return { total, rows: [{ key: '_all', n: total, merged: true }], suppressed: false };
    const smallest = big.reduce((m, r) => (r.n <= m.n ? r : m));
    other += smallest.n; big = big.filter(r => r !== smallest);
  }
  const out = big.map(r => ({ ...r, pct: r.n / total }));
  if (other > 0) out.push({ key: '_other', n: other, pct: other / total, merged: true });
  return { total, rows: out, suppressed: false };
}

const countBy = (items, keyFn) => { const m = new Map(); for (const it of items) { const k = keyFn(it); if (k == null) continue; m.set(k, (m.get(k) || 0) + 1); } return m; };
const toRows = (m, order) => (order || [...m.keys()]).filter(k => m.has(k)).map(k => ({ key: k, n: m.get(k) }));
const sum = (items, f) => items.reduce((a, x) => a + (f(x) || 0), 0);
const pct = (a, b) => (b ? a / b : null);
const inRange = (ts, from, to) => (!from || ts >= from) && (!to || ts <= to);

export function loadFacts(q, { env, from, to }) {
  const brands = q.all('SELECT * FROM brands');
  const products = q.all('SELECT * FROM products');
  const pById = new Map(products.map(p => [p.id, p]));
  const allSessions = q.all('SELECT * FROM sessions WHERE env = ? AND consent = 1', env).filter(s => inRange(s.started_at, from, to));
  const sessions = allSessions.filter(s => s.read_at && !s.is_sample_read);   // AI 체험 고객 = 실제 읽기가 끝난 세션
  const sIds = new Set(sessions.map(s => s.id));
  const sById = new Map(sessions.map(s => [s.id, s]));
  const recs = q.all('SELECT * FROM recommendations WHERE env = ?', env).filter(r => sIds.has(r.session_id));
  const live = (t, tsCol = 'ts') => q.all(`SELECT * FROM ${t} WHERE env = ?${['samples', 'reactions', 'purchases', 'feedback'].includes(t) ? ' AND voided = 0' : ''}`, env).filter(r => inRange(r[tsCol], from, to));
  const link = rows => rows.map(r => ({ ...r, linked: !!(r.session_id && sIds.has(r.session_id)) }));
  const topics = new Map(q.all('SELECT * FROM feedback_topics WHERE env = ?', env).map(t => [t.id, t]));
  return {
    env, from, to, brands, products, pById, sessions, sById, recs,
    startedNoRead: allSessions.length - sessions.length,
    declines: q.all('SELECT * FROM declines WHERE env = ?', env).filter(r => inRange(r.ts, from, to)).length,
    track: link(live('track')), samples: link(live('samples')), reactions: link(live('reactions')), purchases: link(live('purchases')),
    feedback: link(live('feedback')).map(f => ({ ...f, topic: topics.get(f.topic_id) })).filter(f => f.topic),
    conversions: q.all('SELECT * FROM conversions WHERE env = ?', env),
  };
}

const viewTypes = new Set(['qr_scan', 'detail_view']);
const brandOf = (F, productId) => F.pById.get(productId)?.brand_id;

function productStats(F, p) {
  const recs = F.recs.filter(r => r.product_id === p.id);
  const recSessions = new Set(recs.map(r => r.session_id));
  const tr = F.track.filter(t => t.product_id === p.id);
  const views = tr.filter(t => viewTypes.has(t.type)), scans = tr.filter(t => t.type === 'qr_scan'), clicks = tr.filter(t => t.type === 'link_click');
  const samples = F.samples.filter(x => x.product_id === p.id), purchases = F.purchases.filter(x => x.product_id === p.id);
  // 같은 세션·제품의 반응은 마지막 응답만 센다. 세션 없는 반응은 건별로 센다.
  const reactRows = F.reactions.filter(x => x.product_id === p.id);
  const lastBySession = new Map();
  for (const r of reactRows.filter(r => r.linked).sort((a, b) => a.ts.localeCompare(b.ts))) lastBySession.set(r.session_id, r);
  const reactions = [...lastBySession.values(), ...reactRows.filter(r => !r.linked)];
  const inRec = rows => new Set(rows.filter(r => r.linked && recSessions.has(r.session_id)).map(r => r.session_id)).size;
  const conv = F.conversions.filter(c => c.product_id === p.id);
  const reasonScores = recs.filter(r => r.reason_score != null);
  const topReason = [...countBy(recs, r => r.reason_axis)].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topReasonScores = reasonScores.filter(r => r.reason_axis === topReason);
  return {
    id: p.id, code: p.code, name: p.name, name_ko: p.name_ko, brand_id: p.brand_id, price_usd: p.price_usd,
    recs: recs.length, rec_sessions: recSessions.size, rank1: recs.filter(r => r.rank === 1).length,
    rec_ratio: pct(recSessions.size, F.sessions.length),
    reasons: toRows(countBy(recs, r => r.reason_axis || '_none'), null).sort((a, b) => b.n - a.n),
    top_reason: topReason || null,
    top_reason_avg_score: topReasonScores.length ? Math.round(sum(topReasonScores, r => r.reason_score) / topReasonScores.length) : null,
    rec_age: toRows(countBy([...recSessions].map(id => F.sById.get(id)), s => s?.age_group), AGE_GROUPS),
    funnel: { rec: recSessions.size, view: inRec(views), click: inRec(clicks), purchase: inRec(purchases) },
    events: {
      scans: scans.length, views: views.length, clicks: clicks.length,
      clicks_official: clicks.filter(c => c.channel === 'official').length, clicks_amazon: clicks.filter(c => c.channel === 'amazon').length,
      views_unlinked: views.filter(v => !v.linked).length, clicks_unlinked: clicks.filter(v => !v.linked).length,
      view_sessions: new Set(views.filter(v => v.linked).map(v => v.session_id)).size,
      click_sessions: new Set(clicks.filter(v => v.linked).map(v => v.session_id)).size,
    },
    samples: { count: samples.length, qty: sum(samples, s => s.qty), unlinked: samples.filter(s => !s.linked).length },
    reactions: Object.fromEntries([...REACTIONS.map(v => [v, reactions.filter(r => r.value === v).length]), ['total', reactions.length], ['unlinked', reactions.filter(r => !r.linked).length]]),
    purchases: {
      onsite_orders: purchases.length, onsite_units: sum(purchases, x => x.qty), onsite_revenue: sum(purchases, x => x.qty * (x.unit_price ?? 0)),
      onsite_unlinked: purchases.filter(x => !x.linked).length,
      online_confirmed: sum(conv.filter(c => c.status === 'confirmed'), c => c.orders),
      online_unverified: sum(conv.filter(c => c.status !== 'confirmed'), c => c.orders),
    },
  };
}

function feedbackRows(list) {
  const m = new Map();
  for (const f of list) { const t = f.topic; const e = m.get(t.id) || { topic_id: t.id, kind: t.kind, text: t.text, text_en: t.text_en, product_id: t.product_id, brand_id: t.brand_id, n: 0 }; e.n++; m.set(t.id, e); }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export function overview(q, opts) {
  const F = loadFacts(q, opts);
  const tz = q.setting('event_tz') || 'America/Los_Angeles';
  const visible = F.brands.filter(b => (opts.env === 'test' ? true : !b.is_test) && b.active);
  const vIds = new Set(visible.map(b => b.id));
  const prods = F.products.filter(p => vIds.has(p.brand_id)).map(p => productStats(F, p));
  const hourFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false });
  const hourKey = ts => { const o = Object.fromEntries(hourFmt.formatToParts(new Date(ts)).map(x => [x.type, x.value])); return `${o.month}/${o.day} ${o.hour === '24' ? '00' : o.hour}시`; };
  const hours = new Map();
  const bump = (ts, f) => { const k = hourKey(ts); const e = hours.get(k) || { key: k, sessions: 0, views: 0, samples: 0, purchases: 0, first: ts }; e[f]++; if (ts < e.first) e.first = ts; hours.set(k, e); };
  F.sessions.forEach(s => bump(s.started_at, 'sessions'));
  F.track.filter(t => viewTypes.has(t.type)).forEach(t => bump(t.ts, 'views'));
  F.samples.forEach(s => bump(s.ts, 'samples'));
  F.purchases.forEach(s => bump(s.ts, 'purchases'));
  const views = F.track.filter(t => t.type === 'qr_scan'), clicks = F.track.filter(t => t.type === 'link_click');
  const recSessionIds = new Set(F.recs.map(r => r.session_id));
  const linkStat = rows => ({ total: rows.length, unlinked: rows.filter(r => !r.linked).length });
  const brands = visible.map(b => {
    const ps = prods.filter(p => p.brand_id === b.id);
    const ids = new Set(ps.map(p => p.id));
    return {
      id: b.id, name: b.name, is_test: b.is_test, products: ps.length,
      rec_sessions: new Set(F.recs.filter(r => ids.has(r.product_id)).map(r => r.session_id)).size,
      scans: sum(ps, p => p.events.scans), clicks: sum(ps, p => p.events.clicks), samples: sum(ps, p => p.samples.qty),
      want: sum(ps, p => p.reactions.want), reactions: sum(ps, p => p.reactions.total),
      onsite_units: sum(ps, p => p.purchases.onsite_units), onsite_revenue: sum(ps, p => p.purchases.onsite_revenue),
    };
  }).sort((a, b) => b.rec_sessions - a.rec_sessions);
  const feed = [
    ...F.sessions.map(s => ({ ts: s.read_at || s.started_at, type: 'session', code: s.code })),
    ...F.track.map(t => ({ ts: t.ts, type: t.type, product: F.pById.get(t.product_id)?.name, channel: t.channel, linked: t.linked })),
    ...F.samples.map(t => ({ ts: t.ts, type: 'sample', product: F.pById.get(t.product_id)?.name, qty: t.qty, linked: t.linked })),
    ...F.purchases.map(t => ({ ts: t.ts, type: 'purchase', product: F.pById.get(t.product_id)?.name, qty: t.qty, linked: t.linked })),
    ...F.feedback.map(t => ({ ts: t.ts, type: 'feedback', text: t.topic.text, linked: t.linked })),
  ].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 14);
  return {
    env: opts.env, generated_at: new Date().toISOString(),
    kpi: {
      visitors: F.sessions.length, recommended: recSessionIds.size, started_no_read: F.startedNoRead, declines: F.declines,
      scans: views.length, scan_sessions: new Set(views.filter(v => v.linked).map(v => v.session_id)).size,
      clicks: clicks.length, samples: sum(F.samples, s => s.qty), sample_records: F.samples.length,
      onsite_orders: F.purchases.length, onsite_units: sum(F.purchases, p => p.qty), onsite_revenue: sum(F.purchases, p => p.qty * (p.unit_price ?? 0)),
      reactions: F.reactions.length, want: F.reactions.filter(r => r.value === 'want').length, feedback: F.feedback.length,
      online_confirmed: sum(F.conversions.filter(c => c.status === 'confirmed'), c => c.orders),
      online_unverified: sum(F.conversions.filter(c => c.status !== 'confirmed'), c => c.orders),
    },
    linkage: { scans: linkStat(views), clicks: linkStat(clicks), samples: linkStat(F.samples), purchases: linkStat(F.purchases), reactions: linkStat(F.reactions), feedback: linkStat(F.feedback) },
    hours: [...hours.values()].sort((a, b) => a.first.localeCompare(b.first)).map(({ first, ...h }) => h),
    age: toRows(countBy(F.sessions, s => s.age_group || '_none'), [...AGE_GROUPS, '_none']),
    gender: { responded: F.sessions.filter(s => s.gender).length, rows: toRows(countBy(F.sessions, s => s.gender), GENDERS) },
    concerns: toRows(countBy(F.sessions, s => s.top_axis), null).sort((a, b) => b.n - a.n),
    brands, products: prods.sort((a, b) => b.recs - a.recs), feed,
  };
}

export function productsTable(q, opts) {
  const F = loadFacts(q, opts);
  const bById = new Map(F.brands.map(b => [b.id, b]));
  return F.products.filter(p => opts.env === 'test' || !bById.get(p.brand_id)?.is_test)
    .map(p => ({ ...productStats(F, p), brand: bById.get(p.brand_id)?.name, product: p }));
}

// 향후 제안 초안. 표본이 충분할 때만 문장을 만든다. 수치는 모두 이 리포트 범위의 집계다.
function suggest(R) {
  const out = [];
  const top = R.products.filter(p => p.rec_sessions >= K_MIN).sort((a, b) => b.rec_sessions - a.rec_sessions)[0];
  if (top?.top_reason) out.push({
    ko: `${top.name}은(는) '${axisLabel(top.top_reason, 'ko')}' 항목이 낮은 고객에게 가장 많이 추천됐습니다(${top.rec_sessions}명). 미국 상세페이지와 광고 문구에서 이 고민을 앞에 두는 구성을 검토해 볼 만합니다.`,
    en: `${top.name} was recommended most often to visitors with a low '${axisLabel(top.top_reason, 'en')}' score (${top.rec_sessions} visitors). Consider leading with this concern on the US product page and in ad copy.`,
  });
  const age = R.audience.age.rows.filter(r => !r.merged).sort((a, b) => b.n - a.n)[0];
  if (age && age.pct >= 0.3) out.push({
    ko: `추천받은 고객 중 ${ageLabel(age.key, 'ko')}가 ${Math.round(age.pct * 100)}%로 가장 많았습니다(연령대는 AI 추정값). 이 연령대를 1차 타깃으로 놓고 크리에이티브를 테스트해 보실 수 있습니다.`,
    en: `${ageLabel(age.key, 'en')} made up ${Math.round(age.pct * 100)}% of recommended visitors (age band is an AI estimate). This band is a reasonable first target for creative tests.`,
  });
  for (const p of R.products.filter(p => p.funnel.rec >= 10)) {
    const rate = p.funnel.view / p.funnel.rec;
    if (rate >= 0.4) out.push({ ko: `${p.name}: 추천받은 고객의 ${Math.round(rate * 100)}%가 QR로 상세를 열었습니다. 관심이 확인된 제품이므로 샘플·체험 물량을 우선 배정할 만합니다.`, en: `${p.name}: ${Math.round(rate * 100)}% of recommended visitors opened the detail page by QR. Interest is confirmed, so it is a good candidate for priority sampling.` });
    else if (rate < 0.15) out.push({ ko: `${p.name}: 추천 대비 QR 상세 조회가 ${Math.round(rate * 100)}%로 낮았습니다. 패키지 첫인상이나 추천 화면의 한 줄 설명을 점검해 보시길 권합니다.`, en: `${p.name}: only ${Math.round(rate * 100)}% of recommended visitors opened the detail page. The pack first impression and the one-line pitch are worth reviewing.` });
    if (p.funnel.view >= 10 && p.funnel.click / p.funnel.view < 0.2) out.push({ ko: `${p.name}: 상세를 본 고객 중 구매 링크 클릭이 적었습니다. 미국 가격, 배송 조건, 구매처 안내를 상세 상단에 두는 방안을 검토해 보세요.`, en: `${p.name}: few detail viewers clicked through to buy. Consider placing US price, shipping terms and where-to-buy at the top of the page.` });
    if (p.reactions.total >= 10 && p.reactions.want / p.reactions.total >= 0.6) out.push({ ko: `${p.name}: 현장 반응의 ${Math.round(p.reactions.want / p.reactions.total * 100)}%가 '써보고 싶다'였습니다. 미니 사이즈나 트라이얼 키트 구성이 전환에 도움이 될 수 있습니다.`, en: `${p.name}: ${Math.round(p.reactions.want / p.reactions.total * 100)}% of on-site reactions were 'want to try'. A mini size or trial kit may help conversion.` });
  }
  const fq = R.feedback.filter(f => f.kind === 'question' && f.n >= 3)[0];
  if (fq) out.push({ ko: `가장 많이 반복된 질문은 “${fq.text}”(${fq.n}건)였습니다. 상세페이지 FAQ와 광고 소재에서 먼저 답해 두면 구매 전 망설임을 줄일 수 있습니다.`, en: `The most repeated question was “${fq.text_en || fq.text}” (${fq.n} times). Answering it up front in the FAQ and ads can reduce hesitation.` });
  if (R.kpi.online_unverified > 0 || R.kpi.online_confirmed === 0) out.push({ ko: `공식몰 구매 전환은 귀사가 공유해 주신 확인 데이터만 합산합니다. 전용 쿠폰 코드 또는 UTM(${R.meta.utm}) 기준 주문 집계를 보내 주시면 리포트에 반영하겠습니다.`, en: `Official-store conversions include only data confirmed by your team. Please share order counts by coupon code or UTM (${R.meta.utm}) and we will add them.` });
  return out;
}

export function brandReport(q, { env, from, to, brandId, productId }) {
  const F = loadFacts(q, { env, from, to });
  const brand = F.brands.find(b => b.id === brandId);
  if (!brand) return null;
  const S = q.settings();
  let prods = F.products.filter(p => p.brand_id === brandId && p.active);
  if (productId) prods = prods.filter(p => p.id === productId);
  const pIds = new Set(prods.map(p => p.id));
  const stats = prods.map(p => productStats(F, p)).sort((a, b) => b.recs - a.recs);
  const recs = F.recs.filter(r => pIds.has(r.product_id));
  const recSessionIds = new Set(recs.map(r => r.session_id));
  const recSessions = [...recSessionIds].map(id => F.sById.get(id));
  const tr = F.track.filter(t => pIds.has(t.product_id));
  const views = tr.filter(t => t.type === 'qr_scan'), clicks = tr.filter(t => t.type === 'link_click');
  const purchases = F.purchases.filter(x => pIds.has(x.product_id));
  const conv = F.conversions.filter(c => c.brand_id === brandId && (!productId || c.product_id === productId));
  const fb = feedbackRows(F.feedback.filter(f => (f.topic.product_id ? pIds.has(f.topic.product_id) : (!productId && f.topic.brand_id === brandId))));
  const genderResp = recSessions.filter(s => s.gender);
  const linkedSet = rows => new Set(rows.filter(r => r.linked && recSessionIds.has(r.session_id)).map(r => r.session_id)).size;
  const audienceOf = list => ({
    n: list.length,
    age: kanon(toRows(countBy(list, s => s.age_group), AGE_GROUPS)),
    gender: { responded: list.filter(s => s.gender).length, ...kanon(toRows(countBy(list, s => s.gender), GENDERS)) },
  });
  const R = {
    meta: {
      brand: { id: brand.id, name: brand.name, name_ko: brand.name_ko, is_test: !!brand.is_test },
      product: productId ? prods[0] && { id: prods[0].id, name: prods[0].name } : null,
      env, from: from || null, to: to || null, generated_at: new Date().toISOString(), k_min: K_MIN,
      event: { name: S.event_name, date: S.event_date, hours: S.event_hours, venue: S.event_venue, tz: S.event_tz },
      utm: `utm_source=${S.utm_source}&utm_campaign=${S.utm_campaign}`,
    },
    kpi: {
      visitors: F.sessions.length,
      recommended: recSessionIds.size, recommended_pct: pct(recSessionIds.size, F.sessions.length),
      scans: views.length, scan_sessions: linkedSet(views), scan_pct: pct(linkedSet(views), recSessionIds.size), scans_unlinked: views.filter(v => !v.linked).length,
      clicks: clicks.length, click_sessions: linkedSet(clicks), click_pct: pct(linkedSet(clicks), recSessionIds.size),
      clicks_official: clicks.filter(c => c.channel === 'official').length, clicks_amazon: clicks.filter(c => c.channel === 'amazon').length,
      onsite_orders: purchases.length, onsite_units: sum(purchases, p => p.qty), onsite_revenue: sum(purchases, p => p.qty * (p.unit_price ?? 0)),
      online_confirmed: sum(conv.filter(c => c.status === 'confirmed'), c => c.orders),
      online_unverified: sum(conv.filter(c => c.status !== 'confirmed'), c => c.orders),
      samples: sum(F.samples.filter(s => pIds.has(s.product_id)), s => s.qty),
    },
    audience: audienceOf(recSessions),
    booth: audienceOf(F.sessions),
    concerns: kanon(toRows(countBy(recSessions, s => s.top_axis), null).sort((a, b) => b.n - a.n)),
    booth_concerns: kanon(toRows(countBy(F.sessions, s => s.top_axis), null).sort((a, b) => b.n - a.n)),
    products: stats.map(p => {
      const reasons = kanon(p.reasons), recAge = kanon(p.rec_age);
      const small = p.rec_sessions < K_MIN;   // 추천 인원 5명 미만 제품은 세부 분포를 내지 않는다
      return { ...p, reasons: small ? { total: p.recs, rows: [], suppressed: true } : reasons, rec_age: small ? { total: p.rec_sessions, rows: [], suppressed: true } : recAge, top_rec_age: small ? null : recAge.rows.filter(r => !r.merged).sort((a, b) => b.n - a.n)[0]?.key || null, top_reason_avg_score: small ? null : p.top_reason_avg_score };
    }),
    conversions: conv.map(c => ({ id: c.id, product: c.product_id ? F.pById.get(c.product_id)?.name : null, channel: c.channel, orders: c.orders, units: c.units, revenue_usd: c.revenue_usd, basis: c.basis, period_from: c.period_from, period_to: c.period_to, status: c.status, received_at: c.received_at })),
    feedback: fb.map(f => ({ ...f, product: f.product_id ? F.pById.get(f.product_id)?.name : null })),
    note: Object.fromEntries(q.all('SELECT lang, text FROM report_notes WHERE brand_id = ?', brandId).map(r => [r.lang, r.text])),
  };
  R.kpi.gender_responded = genderResp.length;
  R.suggestions = suggest(R);
  return R;
}

const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const p1 = v => (v == null ? '' : (v * 100).toFixed(1) + '%');

// 익명 집계 CSV. 개인 단위 행은 없고, 리포트에 실리는 집계와 같은 값만 나간다.
export function reportCsv(R, lang = 'ko') {
  const ko = lang === 'ko', L = (a, b) => (ko ? a : b);
  const rows = [[L('구분', 'section'), L('항목', 'item'), L('지표', 'metric'), L('값', 'value'), L('비율', 'share'), L('비고', 'note')]];
  const add = (...r) => rows.push(r);
  const m = R.meta, k = R.kpi;
  add('meta', m.brand.name, L('행사', 'event'), `${m.event.name} · ${m.event.date} · ${m.event.venue}`, '', m.env === 'test' ? L('테스트 데이터 — 실제 성과 아님', 'TEST DATA — not real results') : L('익명 집계', 'anonymized aggregate'));
  add('meta', m.brand.name, L('집계 기간', 'period'), `${m.from || L('전체', 'all')} ~ ${m.to || ''}`, '', L(`${m.k_min}명 미만 구간은 통합`, `groups under ${m.k_min} merged`));
  add('kpi', '', L('AI 체험 고객(부스 전체)', 'AI experience visitors (booth)'), k.visitors, '', '');
  add('kpi', '', L('브랜드 추천 고객', 'visitors recommended this brand'), k.recommended, p1(k.recommended_pct), L('체험 고객 대비', 'of visitors'));
  add('kpi', '', L('QR 상세 보기(회)', 'QR detail views'), k.scans, p1(k.scan_pct), L(`추천 고객 중 연결 ${k.scan_sessions}명 · 미연결 ${k.scans_unlinked}회`, `${k.scan_sessions} linked recommended visitors · ${k.scans_unlinked} unlinked`));
  add('kpi', '', L('구매 링크 클릭(회)', 'buy-link clicks'), k.clicks, p1(k.click_pct), L(`공식몰 ${k.clicks_official} · Amazon ${k.clicks_amazon}`, `official ${k.clicks_official} · Amazon ${k.clicks_amazon}`));
  add('kpi', '', L('현장 구매(건)', 'on-site orders'), k.onsite_orders, '', L(`수량 ${k.onsite_units}`, `units ${k.onsite_units}`));
  add('kpi', '', L('온라인 구매 — 브랜드 확인', 'online orders — brand-confirmed'), k.online_confirmed, '', '');
  add('kpi', '', L('온라인 구매 — 미확인(합계 제외)', 'online orders — unverified (excluded)'), k.online_unverified, '', '');
  add('kpi', '', L('샘플 제공(개)', 'samples given'), k.samples, '', '');
  const dist = (sec, d, label, note = '') => {
    if (d.suppressed) return add(sec, '', L('표본 부족', 'insufficient sample'), '', '', L(`${m.k_min}명 미만이라 표시하지 않음`, `under ${m.k_min}, not shown`));
    for (const r of d.rows) add(sec, '', r.key === '_all' ? L('전체(세부 구간 통합)', 'all (merged)') : label(r.key, lang), r.n, p1(r.pct ?? 1), note);
  };
  dist(L('연령대(추천 고객)', 'age band (recommended)'), R.audience.age, ageLabel, L('AI 추정값', 'AI estimate'));
  dist(L('성별(추천 고객)', 'gender (recommended)'), R.audience.gender, genderLabel, L(`직접 선택한 ${R.audience.gender.responded}명만`, `self-selected only, n=${R.audience.gender.responded}`));
  dist(L('주요 피부 고민(추천 고객)', 'top concern (recommended)'), R.concerns, axisLabel, L('1순위 항목', 'rank-1 axis'));
  for (const p of R.products) {
    const s = L('제품', 'product');
    add(s, p.name, L('추천 횟수', 'recommendations'), p.recs, p1(p.rec_ratio), L('체험 고객 대비 추천 인원 비율', 'recommended visitors / all visitors'));
    add(s, p.name, L('1순위 추천', 'rank-1 recommendations'), p.rank1, '', '');
    if (p.reasons.suppressed) add(L('추천 사유', 'reason'), p.name, L('표본 부족', 'insufficient sample'), '', '', '');
    else for (const r of p.reasons.rows) add(L('추천 사유', 'reason'), p.name, r.key === '_all' ? L('전체', 'all') : axisLabel(r.key === '_none' ? null : r.key, lang) , r.n, p1(r.pct ?? 1), '');
    const f = p.funnel;
    add(L('퍼널', 'funnel'), p.name, L('추천(명)', 'recommended'), f.rec, '100%', L('세션 연결 기준', 'session-linked'));
    add(L('퍼널', 'funnel'), p.name, L('QR 상세(명)', 'QR detail'), f.view, p1(pct(f.view, f.rec)), L(`미연결 조회 ${p.events.views_unlinked}회 별도`, `${p.events.views_unlinked} unlinked views separate`));
    add(L('퍼널', 'funnel'), p.name, L('구매 링크 클릭(명)', 'buy-link click'), f.click, p1(pct(f.click, f.rec)), L(`미연결 클릭 ${p.events.clicks_unlinked}회 별도`, `${p.events.clicks_unlinked} unlinked clicks separate`));
    add(L('퍼널', 'funnel'), p.name, L('현장 구매(명)', 'on-site purchase'), f.purchase, p1(pct(f.purchase, f.rec)), L(`미연결 현장 구매 ${p.purchases.onsite_unlinked}건 · 온라인 확인 ${p.purchases.online_confirmed}건 별도`, `${p.purchases.onsite_unlinked} unlinked on-site · ${p.purchases.online_confirmed} confirmed online, separate`));
    for (const v of REACTIONS) add(L('현장 반응', 'reaction'), p.name, reactionLabel(v, lang), p.reactions[v], p1(pct(p.reactions[v], p.reactions.total)), '');
    add(L('샘플', 'samples'), p.name, L('제공 수량', 'units given'), p.samples.qty, '', L(`기록 ${p.samples.count}건 · 미연결 ${p.samples.unlinked}건`, `${p.samples.count} records · ${p.samples.unlinked} unlinked`));
  }
  for (const f of R.feedback) add(L('질문 · 피드백', 'feedback'), f.product || '', `${kindLabel(f.kind, lang)}: ${ko ? f.text : (f.text_en || f.text)}`, f.n, '', '');
  for (const c of R.conversions) add(L('온라인 전환(브랜드 제공)', 'online conversion (brand-supplied)'), c.product || '', `${c.channel} · ${c.basis || ''}`, c.orders, '', c.status === 'confirmed' ? L('확인', 'confirmed') : L('미확인 — 합계 제외', 'unverified — excluded'));
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}

export { AXIS_KEYS };
