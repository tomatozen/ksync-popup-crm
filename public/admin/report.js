// 브랜드별 성과 리포트. 구성은 브랜드에 보낸 샘플 리포트(PDF 3쪽)를 따른다. 여기 나가는 값은 모두 익명 집계다.
import { api, store, scope, esc, $, fmt, bars, funnel, table, toast, fail } from './ui.js';
import { axisLabel, ageLabel, genderLabel, reactionLabel, kindLabel, REACTIONS } from '/shared/labels.js';

const T = {
  ko: {
    anon: '익명 집계', test: 'TEST DATA', testSub: '가상 수치 · 실제 성과 아님', booth: '부스 전체', of: (a, b) => `${a} of ${b}`,
    kVisitors: 'AI 체험 고객', kRec: b => `${b} 추천 고객`, kQr: 'QR 상세 보기', kClick: '구매 링크 클릭', kBuy: '구매', ppl: '명', times: '회', cases: '건',
    linked: n => `연결된 고객 ${n}명`, chan: (a, b) => `공식몰 ${a} · Amazon ${b}`, buySub: (a, b) => `현장 ${a} · 공식몰(확인) ${b}`, unver: n => `미확인 ${n}건은 합계에서 제외`,
    audience: '체험 고객 구성', audienceRec: b => `${b} 추천 고객`, concerns: '주요 피부 고민', rank1: '1순위 항목 기준', ageNote: '연령대는 AI 추정값.', genderNote: (n, s) => `성별은 직접 선택한 고객만 집계 (응답 ${n}명: ${s}).`, genderNone: '성별을 직접 선택한 고객이 5명 미만이라 표시하지 않습니다.',
    products: '제품별 추천 횟수 · 비율', vsAll: n => `전체 체험 ${n}명 대비`, product: '제품', recs: '추천', share: '비율', first: '1순위', multi: '한 고객에게 여러 제품이 함께 추천된 경우가 있어 합계가 추천 고객 수를 넘을 수 있습니다.',
    sampling: '샘플링 · 현장 반응', samples: '샘플', want: '써보고 싶다', later: '보류', no: '관심 없음',
    reasons: '추천 사유', low: a => `${a} 점수 낮음`, noReason: '사유 미기록', avg: (a, s, age) => `'${a}' 사유로 추천받은 고객의 평균 점수 ${s}${age ? ` · 가장 많은 연령대 ${age}` : ''}.`,
    funnel: '관심도 · 전환', fRec: '추천', fQr: 'QR 상세', fClick: '구매 링크 클릭', fBuy: '현장 구매', linkedBasis: '세션이 연결된 고객 수 기준',
    unlinked: p => `세션과 연결되지 않아 위 퍼널에 넣지 않은 기록: QR · 상세 ${p.events.views_unlinked}회, 링크 클릭 ${p.events.clicks_unlinked}회, 현장 구매 ${p.purchases.onsite_unlinked}건, 샘플 ${p.samples.unlinked}건.`,
    online: p => `온라인 구매(브랜드 확인): ${p.purchases.online_confirmed}건${p.purchases.online_unverified ? ` · 미확인 ${p.purchases.online_unverified}건(합계 제외)` : ''}.`,
    reaction: '현장 반응 (1탭 응답)', resp: '응답', sampleLine: p => `샘플 제공 ${p.samples.qty}개 (기록 ${p.samples.count}건).`,
    feedback: '반복된 질문 · 피드백', fbSub: '현장 기록, 건수', none: '기록 없음', small: '표본이 5명 미만이라 표시하지 않습니다.', merged: '세부 구간 통합',
    conv: '온라인 구매 전환 (브랜드사 제공)', convSub: '확인된 데이터만 합계에 반영', channel: '채널', orders: '주문', units: '수량', revenue: '매출', basis: '집계 기준', period: '기간', status: '상태', ok: '✓ 확인', notOk: '△ 미확인 · 합계 제외', all: '브랜드 전체',
    convNone: '아직 전달받은 온라인 구매 데이터가 없습니다. 공식몰 구매는 K-SYNC에서 볼 수 없어, 전용 쿠폰 코드 또는 UTM 기준으로 공유해 주시는 집계만 합산합니다.',
    suggest: '미국 시장 판매 · 마케팅을 위한 제안', suggestNone: '제안을 만들 만큼 표본이 쌓이지 않았습니다.',
    scopeT: '데이터 기준', scopeL: k => [`모든 수치는 개인을 식별할 수 없는 집계입니다. 얼굴 이미지, 이름, 연락처, 개인별 원본 데이터는 포함하지 않습니다.`, `인원이 ${k}명 미만인 세부 구간은 묶어서 표기합니다.`, `연령대는 AI 추정값이며, 성별은 고객이 직접 선택한 경우만 집계합니다.`, `QR · 링크 클릭은 K-SYNC가 발급한 제품별 링크를 거친 건만 집계됩니다.`, `K-SYNC의 피부 읽기는 미용 목적 참고 정보이며 의학적 진단이 아닙니다.`],
    footer: 'K-SYNC Inc. · Brand Partnerships', gen: '생성', allPeriod: '전체 기간',
  },
  en: {
    anon: 'anonymized aggregate', test: 'TEST DATA', testSub: 'simulated · not real results', booth: 'whole booth', of: (a, b) => `${a} of ${b}`,
    kVisitors: 'AI experience visitors', kRec: b => `Recommended ${b}`, kQr: 'QR detail views', kClick: 'Buy-link clicks', kBuy: 'Purchases', ppl: '', times: '', cases: '',
    linked: n => `${n} linked visitors`, chan: (a, b) => `Official ${a} · Amazon ${b}`, buySub: (a, b) => `On-site ${a} · official store (confirmed) ${b}`, unver: n => `${n} unverified, excluded from totals`,
    audience: 'Visitor profile', audienceRec: b => `Visitors recommended ${b}`, concerns: 'Top skin concerns', rank1: 'by rank-1 axis', ageNote: 'Age band is an AI estimate.', genderNote: (n, s) => `Gender counts self-selected answers only (${n} responses: ${s}).`, genderNone: 'Fewer than 5 visitors self-selected a gender, so it is not shown.',
    products: 'Recommendations by product', vsAll: n => `vs. all ${n} visitors`, product: 'Product', recs: 'Recs', share: 'Share', first: 'Rank 1', multi: 'A visitor can be recommended more than one product, so the total can exceed the number of recommended visitors.',
    sampling: 'Sampling · on-site reaction', samples: 'Samples', want: 'Want to try', later: 'Maybe later', no: 'Not interested',
    reasons: 'Why it was recommended', low: a => `Low ${a} score`, noReason: 'Reason not recorded', avg: (a, s, age) => `Average score of visitors recommended for '${a}': ${s}${age ? ` · most common age band ${age}` : ''}.`,
    funnel: 'Interest · conversion', fRec: 'Recommended', fQr: 'QR detail', fClick: 'Buy-link click', fBuy: 'On-site purchase', linkedBasis: 'session-linked visitors',
    unlinked: p => `Not linked to a session, so left out of the funnel above: ${p.events.views_unlinked} QR/detail views, ${p.events.clicks_unlinked} link clicks, ${p.purchases.onsite_unlinked} on-site purchases, ${p.samples.unlinked} samples.`,
    online: p => `Online purchases (brand-confirmed): ${p.purchases.online_confirmed}${p.purchases.online_unverified ? ` · ${p.purchases.online_unverified} unverified (excluded)` : ''}.`,
    reaction: 'On-site reaction (one-tap)', resp: 'Responses', sampleLine: p => `${p.samples.qty} samples given (${p.samples.count} records).`,
    feedback: 'Repeated questions · feedback', fbSub: 'recorded on site, count', none: 'No records', small: 'Fewer than 5 visitors, so this is not shown.', merged: 'groups merged',
    conv: 'Online conversions (supplied by the brand)', convSub: 'only confirmed data counts toward totals', channel: 'Channel', orders: 'Orders', units: 'Units', revenue: 'Revenue', basis: 'Basis', period: 'Period', status: 'Status', ok: '✓ Confirmed', notOk: '△ Unverified · excluded', all: 'Whole brand',
    convNone: 'No online purchase data has been shared yet. K-SYNC cannot see official-store orders, so only counts you share by coupon code or UTM are added.',
    suggest: 'Suggestions for US sales and marketing', suggestNone: 'Not enough data yet to make suggestions.',
    scopeT: 'Data notes', scopeL: k => [`All figures are aggregates that cannot identify a person. No face images, names, contact details or per-person rows are included.`, `Breakdown groups with fewer than ${k} visitors are merged.`, `Age band is an AI estimate; gender is counted only when the visitor selected it.`, `QR and link clicks count only visits through K-SYNC's per-product links.`, `K-SYNC's skin read is cosmetic guidance, not a medical diagnosis.`],
    footer: 'K-SYNC Inc. · Brand Partnerships', gen: 'Generated', allPeriod: 'Whole period',
  },
};
const CH = { official: { ko: '공식몰', en: 'Official store' }, amazon: { ko: 'Amazon', en: 'Amazon' }, other: { ko: '기타', en: 'Other' } };
const R = { brand: '', product: '', lang: 'ko' };

function dist(d, label, t, lang, opts = {}) {
  if (!d || d.total === 0) return `<div class="empty">${t.none}</div>`;
  if (d.suppressed) return `<p class="note" style="margin:0">${t.small}</p>`;
  return bars(d.rows.map(r => ({ ...r, label: r.key === '_all' ? t.merged : label(r.key, lang) })), { accent: d.rows.reduce((m, r, i) => (!r.merged && r.n > (d.rows[m]?.merged ? -1 : d.rows[m].n) ? i : m), 0), right: r => (opts.count ? fmt.n(r.n) : fmt.pct(r.pct ?? 1, 0)), tip: r => `${r.key === '_all' ? t.merged : label(r.key, lang)}: ${r.n} (${fmt.pct(r.pct ?? 1)})` });
}

function sheetHtml(d, lang) {
  const t = T[lang], m = d.meta, k = d.kpi, b = m.brand.name;
  const when = ts => new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: m.event.tz || undefined });
  const head = sub => `<div class="rh"><div><h1>${esc(b)} — ${esc(m.event.name)}${sub ? ` <span style="font-weight:500">· ${esc(sub)}</span>` : ''}</h1></div>${m.env === 'test' ? `<div class="stamp">${t.test}<small>${t.testSub}</small></div>` : ''}</div>
    <div class="rmeta">${esc(m.event.date)} · ${esc(m.event.hours)} · ${esc(m.event.venue)} · ${t.anon}${m.from || m.to ? ` · ${m.from ? when(m.from) : ''} ~ ${m.to ? when(m.to) : ''}` : ''}</div>`;
  const foot = (i, n) => `<div class="foot"><span>${t.footer} · ${t.gen} ${when(m.generated_at)}</span><span>${i} / ${n}</span></div>`;
  const tile = (label, v, unit, sub) => `<div class="kpi"><div class="k">${esc(label)}</div><div class="v">${fmt.n(v)}<small>${unit}</small></div><div class="s">${sub}</div></div>`;
  const g = d.audience.gender, gb = d.booth.gender;
  const genderLine = x => (x.suppressed || !x.rows.length ? t.genderNone : t.genderNote(x.responded, x.rows.map(r => `${r.key === '_all' ? t.merged : genderLabel(r.key, lang)} ${fmt.pct(r.pct ?? 1, 0)}`).join(' · ')));
  const sec = (title, sub, inner, note = '') => `<div class="rsec"><h2>${esc(title)} <small>${esc(sub || '')}</small></h2>${inner}${note ? `<p class="note">${note}</p>` : ''}</div>`;
  const totalSheets = 2 + d.products.length;

  const page1 = `<article class="sheet">${head('')}
    <div class="rk">
      ${tile(t.kVisitors, k.visitors, t.ppl, t.booth)}
      ${tile(t.kRec(b), k.recommended, t.ppl, `${fmt.pct(k.recommended_pct)} of ${fmt.n(k.visitors)}`)}
      ${tile(t.kQr, k.scans, t.times, `${t.linked(k.scan_sessions)} · ${fmt.pct(k.scan_pct)}`)}
      ${tile(t.kClick, k.clicks, t.times, t.chan(k.clicks_official, k.clicks_amazon))}
      ${tile(t.kBuy, k.onsite_orders + k.online_confirmed, t.cases, t.buySub(k.onsite_orders, k.online_confirmed) + (k.online_unverified ? `<br>${t.unver(k.online_unverified)}` : ''))}
    </div>
    <div class="rcols">
      <div style="display:grid;gap:24px;align-content:start">
        ${sec(t.audience, `${t.booth} · n=${fmt.n(d.booth.n)}`, dist(d.booth.age, ageLabel, t, lang), `${t.ageNote} ${genderLine(gb)}`)}
        ${sec(t.concerns, `${t.booth} · ${t.rank1}`, dist(d.booth_concerns, axisLabel, t, lang))}
      </div>
      <div style="display:grid;gap:24px;align-content:start">
        ${sec(t.products, t.vsAll(fmt.n(k.visitors)), table([t.product, { t: t.recs, num: 1 }, { t: t.share, num: 1 }, { t: t.first, num: 1 }], d.products.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${fmt.n(p.recs)}</td><td class="num">${fmt.pct(p.rec_ratio)}</td><td class="num">${fmt.n(p.rank1)}</td></tr>`), { empty: t.none }), t.multi)}
        ${sec(t.audienceRec(b), `n=${fmt.n(d.audience.n)}`, dist(d.audience.age, ageLabel, t, lang), genderLine(g))}
        ${sec(`${t.concerns} — ${t.audienceRec(b)}`, t.rank1, dist(d.concerns, axisLabel, t, lang))}
      </div>
    </div>${foot(1, totalSheets)}</article>`;

  const productPages = d.products.map((p, i) => {
    const fb = d.feedback.filter(f => f.product_id === p.id);
    const f = p.funnel;
    return `<article class="sheet">${head(p.name)}
      <div class="rcols">
        <div style="display:grid;gap:24px;align-content:start">
          ${sec(t.reasons, `${esc(p.name)} · ${fmt.n(p.recs)}${t.cases}`, p.reasons.suppressed ? `<p class="note" style="margin:0">${t.small}</p>` : dist({ ...p.reasons, rows: p.reasons.rows.map(r => r) }, (key, l) => (key === '_none' ? t.noReason : key === '_other' ? axisLabel('_other', l) : t.low(axisLabel(key, l))), t, lang, { count: true }),
            p.top_reason_avg_score != null ? t.avg(axisLabel(p.top_reason, lang), p.top_reason_avg_score, p.top_rec_age ? ageLabel(p.top_rec_age, lang) : '') : '')}
          ${sec(t.feedback, t.fbSub, table([{ t: '' }, { t: '', num: 1 }], fb.map(x => `<tr class="quote"><td><span class="tag ${x.kind === 'usage' ? 'lime' : ''}">${kindLabel(x.kind, lang)}</span> “${esc(lang === 'en' ? (x.text_en || x.text) : x.text)}”</td><td class="num">${fmt.n(x.n)}</td></tr>`), { empty: t.none }))}
        </div>
        <div style="display:grid;gap:24px;align-content:start">
          ${sec(t.funnel, `${esc(p.name)} · ${t.linkedBasis}`, funnel([{ k: t.fRec, v: f.rec, s: '100%' }, { k: t.fQr, v: f.view, s: fmt.ratio(f.view, f.rec) }, { k: t.fClick, v: f.click, s: fmt.ratio(f.click, f.rec) }, { k: t.fBuy, v: f.purchase, s: fmt.ratio(f.purchase, f.rec) }]), `${t.unlinked(p)}<br>${t.online(p)}`)}
          ${sec(t.reaction, '', table([{ t: '' }, { t: t.resp, num: 1 }, { t: t.share, num: 1 }], REACTIONS.map(v => `<tr><td>${reactionLabel(v, lang)}</td><td class="num">${fmt.n(p.reactions[v])}</td><td class="num">${fmt.ratio(p.reactions[v], p.reactions.total)}</td></tr>`)), t.sampleLine(p))}
        </div>
      </div>${foot(i + 2, totalSheets)}</article>`;
  }).join('');

  const brandFb = d.feedback.filter(f => !f.product_id);
  const note = (d.note?.[lang] || '').trim();
  const last = `<article class="sheet">${head(t.suggest)}
    <div class="rcols">
      <div style="display:grid;gap:24px;align-content:start">
        ${sec(t.suggest, '', d.suggestions.length || note ? `<ol class="sug">${d.suggestions.map(s => `<li>${esc(s[lang])}</li>`).join('')}${note ? note.split(/\n+/).map(x => `<li>${esc(x)}</li>`).join('') : ''}</ol>` : `<div class="empty">${t.suggestNone}</div>`)}
        ${brandFb.length ? sec(t.feedback, t.booth, table([{ t: '' }, { t: '', num: 1 }], brandFb.map(x => `<tr class="quote"><td>“${esc(lang === 'en' ? (x.text_en || x.text) : x.text)}”</td><td class="num">${fmt.n(x.n)}</td></tr>`))) : ''}
      </div>
      <div style="display:grid;gap:24px;align-content:start">
        ${sec(t.sampling, '', table([t.product, { t: t.samples, num: 1 }, { t: t.want, num: 1 }, { t: t.later, num: 1 }, { t: t.no, num: 1 }], d.products.map(p => `<tr><td>${esc(p.name)}</td><td class="num">${fmt.n(p.samples.qty)}</td><td class="num">${fmt.n(p.reactions.want)}</td><td class="num">${fmt.n(p.reactions.later)}</td><td class="num">${fmt.n(p.reactions.no)}</td></tr>`), { empty: t.none }))}
        ${sec(t.conv, t.convSub, d.conversions.length ? table([t.product, t.channel, { t: t.orders, num: 1 }, t.basis, t.status], d.conversions.map(c => `<tr><td>${esc(c.product || t.all)}</td><td>${CH[c.channel]?.[lang] || c.channel}</td><td class="num">${fmt.n(c.orders)}</td><td>${esc(c.basis || '–')}</td><td>${c.status === 'confirmed' ? `<span class="tag lime">${t.ok}</span>` : `<span class="tag warn">${t.notOk}</span>`}</td></tr>`)) : `<p class="note" style="margin:0">${t.convNone}</p>`)}
        ${sec(t.scopeT, '', `<ul class="sug" style="font-size:12.5px;color:var(--muted);gap:4px">${t.scopeL(m.k_min).map(x => `<li>${x}</li>`).join('')}</ul>`)}
      </div>
    </div>${foot(totalSheets, totalSheets)}</article>`;
  return page1 + productPages + last;
}

export async function renderReports(el, { quiet, rerender }) {
  const hashBrand = new URLSearchParams(location.hash.split('?')[1] || '').get('brand');
  if (hashBrand) { R.brand = hashBrand; R.product = ''; history.replaceState(null, '', '#/reports'); }
  const env = store.env || store.mode;
  const cat = await api('/api/admin/brands?' + scope());
  const brands = cat.brands.filter(b => env === 'test' || !b.is_test);
  if (!brands.some(b => b.id == R.brand)) { R.brand = brands[0]?.id ?? ''; R.product = ''; }
  const prods = cat.products.filter(p => p.brand_id == R.brand && p.active);
  if (!prods.some(p => p.id == R.product)) R.product = '';
  if (!R.brand) { el.innerHTML = `<div class="card empty">${env === 'test' ? '테스트 브랜드가 없습니다. 설정에서 가상 데이터를 채우면 리포트를 미리 볼 수 있습니다.' : '등록된 브랜드가 없습니다. 브랜드 메뉴에서 참여 브랜드를 먼저 등록해 주세요.'}</div>`; return; }
  const qs = scope({ brand: R.brand, product: R.product });
  const d = await api('/api/admin/report?' + qs);
  el.innerHTML = `<div class="report-tools">
      <label class="f">브랜드<select data-brand>${brands.map(b => `<option value="${b.id}" ${b.id == R.brand ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <label class="f">제품<select data-product><option value="">전체 제품</option>${prods.map(p => `<option value="${p.id}" ${p.id == R.product ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="f">리포트 언어<div class="seg"><button type="button" data-lang="ko" aria-pressed="${R.lang === 'ko'}">한국어</button><button type="button" data-lang="en" aria-pressed="${R.lang === 'en'}">English</button></div></label>
      <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-pdf>PDF로 저장</button><a class="btn" href="/api/admin/report.csv?${qs}&lang=${R.lang}" download>익명 집계 CSV</a></span>
    </div>
    ${d.meta.env === 'test' ? '<div class="banner noprint"><b>테스트 데이터 리포트</b><span>가상 수치입니다. 모든 페이지에 TEST DATA 표시가 찍히며, 브랜드에 보내는 용도가 아닙니다.</span></div>' : ''}
    <details class="card noprint" style="margin-bottom:16px"><summary style="cursor:pointer;font-weight:600">제안에 덧붙일 문장 (${R.lang === 'ko' ? '한국어' : '영어'} 리포트용)</summary>
      <p class="muted small">자동으로 만든 제안 아래에 한 줄씩 붙습니다. 줄을 바꾸면 항목이 나뉩니다.</p>
      <textarea data-note>${esc(d.note?.[R.lang] || '')}</textarea><div style="margin-top:8px"><button class="btn" data-save-note>저장</button></div></details>
    <div id="sheets" lang="${R.lang}">${sheetHtml(d, R.lang)}</div>`;
  $('[data-brand]', el).onchange = e => { R.brand = e.target.value; R.product = ''; rerender(); };
  $('[data-product]', el).onchange = e => { R.product = e.target.value; rerender(); };
  el.querySelectorAll('[data-lang]').forEach(b => b.onclick = () => { R.lang = b.dataset.lang; rerender(); });
  $('[data-save-note]', el).onclick = async () => { try { await api('/api/admin/report-note', { method: 'POST', body: { brand_id: Number(R.brand), lang: R.lang, text: $('[data-note]', el).value } }); toast('저장했습니다.'); rerender(); } catch (e) { fail(e); } };
  $('[data-pdf]', el).onclick = () => {
    const old = document.title;
    document.title = `K-SYNC_Report_${d.meta.brand.name.replace(/[^\w가-힣]+/g, '-')}_${d.meta.event.date}${d.meta.env === 'test' ? '_TEST' : ''}_${R.lang}`;
    window.addEventListener('afterprint', () => { document.title = old; }, { once: true });
    window.print();
  };
}
