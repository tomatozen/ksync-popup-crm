import { api, store, scope, esc, $, $$, fmt, bars, columns, funnel, kpi, table, toast, fail, dialog, confirmBox } from './ui.js';
import { AXES, AGE_GROUPS, axisLabel, ageLabel, genderLabel, reactionLabel, kindLabel, REACTIONS, FEEDBACK_KINDS } from '/shared/labels.js';

const EVENT_KO = { session: '체험 완료', qr_scan: 'QR 스캔', detail_view: '상세 조회', link_click: '구매 링크 클릭', sample: '샘플 제공', purchase: '현장 구매', reaction: '반응', feedback: '질문 · 피드백' };
const CH = { official: '공식몰', amazon: 'Amazon', other: '기타' };
const unlinkedTag = linked => (linked === false ? ' <span class="tag off">미연결</span>' : '');

/* ── 개요 ─────────────────────────────────────────────────────────── */
async function overview(el) {
  const d = await api('/api/admin/overview?' + scope()), k = d.kpi;
  const linkRows = [['QR 스캔', d.linkage.scans], ['구매 링크 클릭', d.linkage.clicks], ['샘플 제공', d.linkage.samples], ['현장 구매', d.linkage.purchases], ['반응', d.linkage.reactions], ['질문 · 피드백', d.linkage.feedback]];
  el.innerHTML = `
  <div class="kpis">
    ${kpi('AI 체험 고객', fmt.n(k.visitors), '명', `동의 거절 ${fmt.n(k.declines)} · 읽기 미완료 ${fmt.n(k.started_no_read)}`, 'hero')}
    ${kpi('제품 추천 받은 고객', fmt.n(k.recommended), '명', `체험 고객의 ${fmt.ratio(k.recommended, k.visitors)}`)}
    ${kpi('QR 상세 보기', fmt.n(k.scans), '회', `연결된 고객 ${fmt.n(k.scan_sessions)}명`)}
    ${kpi('구매 링크 클릭', fmt.n(k.clicks), '회', `공식몰 · Amazon 합계`)}
    ${kpi('샘플 제공', fmt.n(k.samples), '개', `기록 ${fmt.n(k.sample_records)}건`)}
    ${kpi('현장 구매', fmt.n(k.onsite_orders), '건', `${fmt.n(k.onsite_units)}개 · ${fmt.usd(k.onsite_revenue)}`)}
    ${kpi('써보고 싶다', fmt.ratio(k.want, k.reactions, 0), '', `반응 ${fmt.n(k.reactions)}건 중 ${fmt.n(k.want)}건`)}
    ${kpi('온라인 구매 (브랜드 확인)', fmt.n(k.online_confirmed), '건', k.online_unverified ? `<span class="tag warn">미확인 ${fmt.n(k.online_unverified)}건 별도</span>` : '미확인 없음')}
  </div>
  <div class="grid g2">
    <section class="card"><h2>시간대별 체험 고객 <small>행사 현지 시각 · 가장 붐빈 시간 강조</small></h2>
      ${columns(d.hours, { value: h => h.sessions, label: h => h.key.split(' ')[1], tip: h => `${h.key}\n체험 ${h.sessions}명 · QR ${h.views}회\n샘플 ${h.samples}건 · 구매 ${h.purchases}건` })}</section>
    <section class="card"><h2>방금 들어온 기록 <small>5초마다 갱신</small></h2>
      <div class="feed">${d.feed.map(f => `<div><time>${fmt.time(f.ts)}</time><span><b>${EVENT_KO[f.type] || f.type}</b> ${esc(f.product || f.text || (f.code ? `코드 ${f.code}` : ''))}${f.channel ? ` · ${CH[f.channel] || f.channel}` : ''}${f.qty > 1 ? ` × ${f.qty}` : ''}${unlinkedTag(f.linked)}</span></div>`).join('') || '<div class="empty">아직 기록이 없습니다.</div>'}</div></section>
  </div>
  <section class="card" style="margin-top:14px"><h2>브랜드별 성과 <small>추천 고객 많은 순</small></h2>
    ${table(['브랜드', { t: '추천 고객', num: 1 }, { t: 'QR 스캔', num: 1 }, { t: '링크 클릭', num: 1 }, { t: '샘플', num: 1 }, { t: '써보고 싶다', num: 1 }, { t: '현장 구매', num: 1 }, { t: '현장 매출', num: 1 }, ''],
      d.brands.map(b => `<tr><td><b>${esc(b.name)}</b></td><td class="num">${fmt.n(b.rec_sessions)}</td><td class="num">${fmt.n(b.scans)}</td><td class="num">${fmt.n(b.clicks)}</td><td class="num">${fmt.n(b.samples)}</td><td class="num">${fmt.ratio(b.want, b.reactions, 0)}</td><td class="num">${fmt.n(b.onsite_units)}</td><td class="num">${fmt.usd(b.onsite_revenue)}</td><td class="right"><a class="btn small" href="#/reports?brand=${b.id}">리포트</a></td></tr>`),
      { empty: '등록된 브랜드가 없습니다. 브랜드 메뉴에서 참여 브랜드와 제품을 먼저 등록해 주세요.' })}</section>
  <div class="grid g3" style="margin-top:14px">
    <section class="card"><h2>연령대 <small>AI 추정값 · n=${fmt.n(k.visitors)}</small></h2>${bars(d.age.map(r => ({ ...r, label: r.key === '_none' ? '미추정' : ageLabel(r.key) })), { accent: d.age.indexOf([...d.age].sort((a, b) => b.n - a.n)[0]), right: r => fmt.ratio(r.n, k.visitors, 0) })}</section>
    <section class="card"><h2>성별 <small>직접 선택한 ${fmt.n(d.gender.responded)}명만</small></h2>${bars(d.gender.rows.map(r => ({ ...r, label: genderLabel(r.key) })), { right: r => fmt.ratio(r.n, d.gender.responded, 0) })}
      <p class="muted small" style="margin:10px 0 0">성별은 얼굴로 추정하지 않습니다. 고르지 않은 고객 ${fmt.n(k.visitors - d.gender.responded)}명은 빠져 있습니다.</p></section>
    <section class="card"><h2>주요 피부 고민 <small>1순위 항목</small></h2>${bars(d.concerns.slice(0, 8).map(r => ({ ...r, label: axisLabel(r.key) })), { right: r => fmt.ratio(r.n, k.visitors, 0) })}</section>
  </div>
  <section class="card" style="margin-top:14px"><h2>세션 연결 현황 <small>방문객 세션과 이어지지 않은 기록은 '미연결'로 따로 셉니다</small></h2>
    ${table(['기록 종류', { t: '전체', num: 1 }, { t: '미연결', num: 1 }, { t: '연결률', num: 1 }], linkRows.map(([n, s]) => `<tr><td>${n}</td><td class="num">${fmt.n(s.total)}</td><td class="num">${fmt.n(s.unlinked)}</td><td class="num">${fmt.ratio(s.total - s.unlinked, s.total, 0)}</td></tr>`))}</section>`;
}

/* ── 방문객 ───────────────────────────────────────────────────────── */
// 방문객 진행 단계. 괄호 안은 연동 문서 · API에서 쓰는 영문 이름이다.
const STAGE_KO = { onboarding_started: '입력 시작', consent_completed: '동의 완료', profile_completed: '기본 정보 완료', survey_completed: '설문 완료', scan_pending: '스캔 대기', scan_completed: '스캔 완료', recommendation_completed: '추천 완료', experience_completed: '체험 완료' };
const STAGE_EN = { onboarding_started: 'Onboarding Started', consent_completed: 'Consent Completed', profile_completed: 'Profile Completed', survey_completed: 'Survey Completed', scan_pending: 'Scan Pending', scan_completed: 'Scan Completed', recommendation_completed: 'Recommendation Completed', experience_completed: 'Experience Completed' };
const FLAG_KO = { scan_failed: '스캔 실패', declined: '동의 거절', under_age: '나이 기준 미달', left_early: '중간 이탈' };
const CONSENT_KO = { privacy: '개인정보 수집 · 이용', face_analysis: '얼굴 이미지 AI 피부 분석', brand_report: '익명 데이터 브랜드 리포트 활용', marketing_email: '마케팅 이메일 수신 (선택)' };
const MILESTONE_KO = { onb_start: '입력 화면 시작', booth_start: '부스 앱 체험 시작', consent: '동의 완료', profile: '기본 정보 입력', survey: '설문 완료', handoff: '얼굴 스캔으로 이동', scan: '피부 분석 결과 수신', recs: '추천 결과 수신', end: '세션 종료' };
const END_KO = { done: '완료 버튼', idle: '자리 비움 자동 초기화', reset: '처음부터 다시', replaced: '새 방문객 시작', declined: '동의 거절', under_age: '나이 기준 미달' };
const GENDER_SELF_KO = { woman: '여성', man: '남성', nonbinary: '논바이너리', prefer_not: '응답 거부' };
const stageTag = (stage, flag) => `<span class="tag ${stage === 'experience_completed' ? 'lime' : ['scan_completed', 'recommendation_completed'].includes(stage) ? 'pink' : ''}" title="${STAGE_EN[stage] || ''}">${STAGE_KO[stage] || stage}</span>${flag ? ` <span class="tag ${flag === 'scan_failed' ? 'warn' : 'off'}">${FLAG_KO[flag]}</span>` : ''}`;

async function visitors(el) {
  const d = await api('/api/admin/visitors?' + scope());
  const byStage = Object.fromEntries(d.stages.map(k => [k, d.rows.filter(r => r.stage === k).length]));
  el.innerHTML = `<section class="card" style="margin-bottom:16px"><h2>진행 상태 <small>방문객이 지금 어느 단계에 있는지 · 동의 거절 ${fmt.n(d.declines)}건</small></h2>
      <div class="stagebar">${d.stages.map(k => `<div><b>${fmt.n(byStage[k])}</b><span>${STAGE_KO[k]}</span><small>${STAGE_EN[k]}</small></div>`).join('')}</div></section>
    <section class="card"><h2>방문객 기록 <small>${fmt.n(d.rows.length)}명 · 줄을 누르면 한 사람의 전체 여정이 열립니다</small>
      <a class="btn small" style="float:right" href="/api/admin/contacts.csv?${scope()}" title="이메일을 남긴 방문객만 · 관리자 전용">이메일 목록 CSV</a></h2>
    ${table(['코드', '닉네임', '시작', '진행 상태', '연령대', '성별', '1순위 고민', { t: '추천', num: 1 }, { t: 'QR · 상세', num: 1 }, { t: '클릭', num: 1 }, { t: '샘플', num: 1 }, { t: '구매', num: 1 }],
      d.rows.map(s => `<tr class="click" data-id="${s.id}" tabindex="0"><td class="mono"><b>${esc(s.code)}</b></td><td>${s.nickname ? esc(s.nickname) : '<span class="muted">–</span>'}</td><td class="mono nowrap">${fmt.dt(s.started_at)}</td><td class="nowrap">${stageTag(s.stage, s.flag)}</td>
        <td class="nowrap">${s.age_group ? ageLabel(s.age_group) + ' <span class="muted small">AI</span>' : s.self_age_group ? ageLabel(s.self_age_group) + ' <span class="muted small">입력</span>' : '–'}</td><td>${s.gender ? genderLabel(s.gender) : '<span class="muted">–</span>'}</td>
        <td>${s.sample_read ? '<span class="tag warn">샘플 읽기</span>' : s.read ? esc(axisLabel(s.top_axis)) : '<span class="muted">–</span>'}</td><td class="num">${s.recs}</td><td class="num">${s.views}</td><td class="num">${s.clicks}</td><td class="num">${s.samples}</td><td class="num">${s.purchases}</td></tr>`))}
    <p class="muted small" style="margin:10px 0 0">닉네임 · 나이 · 이메일은 관리자 계정에서만 보입니다. 스태프 화면과 브랜드 리포트에는 나가지 않습니다. 얼굴 이미지는 저장하지 않습니다.</p></section>`;
  const open = async id => {
    const v = await api('/api/admin/visitors/' + id), s = v.session, p = v.profile, st = v.stages;
    $('.drawer')?.remove();
    const dr = document.createElement('aside'); dr.className = 'drawer';
    const sc = Object.fromEntries(v.scores.map(x => [x.axis, x.score]));
    const row = (k, val) => `<div><dt>${k}</dt><dd>${val}</dd></div>`;
    const none = '<span class="muted">–</span>';
    const concerns = s.concerns ? JSON.parse(s.concerns) : s.top_axis ? [s.top_axis] : [];
    const acts = v.events.filter(e => ['sample', 'purchase', 'reaction', 'feedback', 'qr_scan', 'detail_view', 'link_click'].includes(e.type));
    dr.innerHTML = `<div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><h2 style="font-size:22px">방문객 <span class="mono">${esc(s.code)}</span></h2><span class="tag ${s.env === 'test' ? 'lime' : ''}">${s.env === 'test' ? '테스트' : '실전'}</span><button class="btn small" style="margin-left:auto" data-x>닫기</button></div>
      <p class="muted small mono" style="margin:0 0 14px;word-break:break-all">session_id ${esc(s.id)}${s.visitor_id ? ` · visitor_id ${esc(s.visitor_id)}` : ''} · ${s.source === 'onboarding' ? '방문객 입력 화면' : '부스 앱'}</p>

      <h3 style="margin-bottom:8px">진행 상태 ${st.flag ? `<span class="tag ${st.flag === 'scan_failed' ? 'warn' : 'off'}">${FLAG_KO[st.flag]}</span>` : ''}</h3>
      <ol class="steps">${Object.keys(STAGE_KO).map(k => `<li class="${st.reached[k] ? 'on' : ''}${st.current === k ? ' now' : ''}"><b>${STAGE_KO[k]}</b><small>${STAGE_EN[k]}</small></li>`).join('')}</ol>
      ${s.scan_error ? `<p class="small" style="margin:8px 0 0;color:#8a4b00">스캔 오류: ${esc(s.scan_error)}</p>` : ''}

      <h3 style="margin:18px 0 8px">기본 정보 <span class="muted small" style="font-weight:400">방문객이 직접 입력 · 관리자만 열람</span></h3>
      ${p ? `<dl class="kv">${p.pii_deleted_at ? row('개인정보', `삭제됨 (${fmt.dt(p.pii_deleted_at)})`) : `${row('닉네임', p.nickname ? esc(p.nickname) : none)}${row('나이', p.age != null ? `${p.age}세 (직접 입력)` : none)}${row('이메일', p.email ? esc(p.email) : none)}`}
        ${row('성별', s.gender_self ? GENDER_SELF_KO[s.gender_self] + ' (직접 선택)' : s.gender ? genderLabel(s.gender) : none)}${row('AI 추정 연령대', s.age_group ? ageLabel(s.age_group) : none)}</dl>
        ${p.pii_deleted_at || (!p.nickname && !p.email) ? '' : '<button class="btn small danger" data-pii style="margin-top:8px">개인정보 삭제</button>'}`
        : `<dl class="kv">${row('입력 정보', '없음 (부스 앱 세션)')}${row('성별', s.gender ? genderLabel(s.gender) + ' (직접 선택)' : none)}${row('AI 추정 연령대', s.age_group ? ageLabel(s.age_group) : none)}</dl>`}

      <h3 style="margin:18px 0 8px">개인정보 동의 <span class="muted small" style="font-weight:400">동의서 버전 ${esc(s.consent_version || '–')}</span></h3>
      ${v.consents.length ? `<dl class="kv">${v.consents.map(c => row(CONSENT_KO[c.item] || c.item, `${c.granted ? '<span class="tag lime">동의</span>' : '<span class="tag off">동의 안 함</span>'} <span class="muted small mono">${fmt.dt(c.ts)}</span>`)).join('')}</dl>` : `<div class="empty">${s.consent ? '부스 앱에서 동의함 (항목별 기록 없음)' : '아직 동의하지 않았습니다.'}</div>`}

      <h3 style="margin:18px 0 8px">피부 설문 응답 <span class="muted small" style="font-weight:400">${v.survey.filter(a => a.answered).length} / ${v.survey.length} 문항</span></h3>
      <dl class="kv">${v.survey.map(a => row(a.label, a.answered ? a.values.map(esc).join(', ') : none)).join('')}</dl>

      <h3 style="margin:18px 0 8px">AI 피부 분석 결과 <span class="muted small" style="font-weight:400">${s.read_at ? `${fmt.dt(s.read_at)} 분석 · 점선 = 추천 기준선 68점` : '아직 받지 못함'}</span></h3>
      ${concerns.length ? `<p class="small" style="margin:0 0 8px">주요 고민 순위: ${concerns.map((k, i) => `<span class="tag ${i ? '' : 'pink'}">${i + 1}. ${esc(axisLabel(k))}</span>`).join(' ')}${s.sync_score != null ? ` · 종합 ${s.sync_score}점` : ''}</p>` : ''}
      <div class="scores bars">${AXES.filter(a => sc[a.key] != null).map(a => `<div class="brow${sc[a.key] < 68 ? ' low' : ''}" data-tip="${a.ko}: ${sc[a.key]}점${sc[a.key] < 68 ? ' (기준선 아래)' : ''}"><span>${a.ko}</span><span class="t"><span class="f" style="display:block;width:${sc[a.key]}%"></span></span><span class="n">${sc[a.key]}</span></div>`).join('') || '<div class="empty">점수 기록이 없습니다.</div>'}</div>

      <h3 style="margin:18px 0 8px">제품 추천 결과</h3>
      ${v.recs.map(r => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><span class="tag pink">${r.rank}순위</span> <b>${esc(r.product)}</b> <span class="muted small">${esc(r.brand)}</span><div class="small" style="margin-top:3px">사유: ${esc(axisLabel(r.reason_axis))}${r.reason_score != null ? ` ${r.reason_score}점` : ''}${r.reason_text ? ` — “${esc(r.reason_text)}”` : ''}${r.reasons && JSON.parse(r.reasons).length > 1 ? `<br><span class="muted">함께 본 항목: ${JSON.parse(r.reasons).slice(1).map(x => `${esc(axisLabel(x.axis))}${x.score != null ? ` ${x.score}점` : ''}`).join(', ')}</span>` : ''}</div></div>`).join('') || `<div class="empty">${s.rec_none_reason ? `추천 없음 — ${esc(s.rec_none_reason)}` : '추천 기록이 없습니다.'}</div>`}
      ${s.scan_model_version || s.rec_algorithm_version ? `<p class="muted small mono" style="margin:6px 0 0">${[s.scan_schema_version && `schema ${esc(s.scan_schema_version)}`, s.scan_model_version && `model ${esc(s.scan_model_version)}`, s.rec_algorithm_version && `reco ${esc(s.rec_algorithm_version)}`].filter(Boolean).join(' · ')}</p>` : ''}
      ${v.exclusions.length ? `<h3 style="margin:18px 0 8px">추천에서 제외된 제품</h3>${v.exclusions.map(r => `<div class="small" style="padding:6px 0;border-bottom:1px solid var(--line)"><b>${esc(r.product)}</b> <span class="muted">${esc(r.brand)}</span> — ${esc(r.reason_text || '사유 미기록')}</div>`).join('')}` : ''}

      <h3 style="margin:18px 0 8px">제품 체험 · 구매 <span class="muted small" style="font-weight:400">${acts.length}건</span></h3>
      <div class="feed" style="max-height:none">${acts.map(e => `<div><time>${fmt.time(e.ts)}</time><span><b>${EVENT_KO[e.type] || e.type}</b> ${esc(e.product || e.text || '')}${e.channel ? ` · ${CH[e.channel]}` : ''}${e.value ? ` · ${reactionLabel(e.value)}` : ''}${e.qty > 1 ? ` × ${e.qty}` : ''}${e.type === 'purchase' && e.unit_price != null ? ` · ${fmt.usd(e.unit_price * (e.qty || 1))}` : ''}</span></div>`).join('') || '<div class="empty">아직 체험 · 구매 기록이 없습니다.</div>'}</div>

      <h3 style="margin:18px 0 8px">전체 타임라인</h3>
      <div class="feed" style="max-height:none">${v.events.map(e => MILESTONE_KO[e.type]
        ? `<div class="ms"><time>${fmt.time(e.ts)}</time><span><b>${MILESTONE_KO[e.type]}</b>${e.type === 'end' && e.text ? ` · ${END_KO[e.text] || esc(e.text)}` : ''}</span></div>`
        : `<div><time>${fmt.time(e.ts)}</time><span><b>${EVENT_KO[e.type] || e.type}</b> ${esc(e.product || e.text || '')}${e.channel ? ` · ${CH[e.channel]}` : ''}${e.value ? ` · ${reactionLabel(e.value)}` : ''}${e.qty > 1 ? ` × ${e.qty}` : ''}</span></div>`).join('')}</div>`;
    document.body.append(dr);
    $('[data-x]', dr).onclick = () => dr.remove();
    $('[data-pii]', dr)?.addEventListener('click', () => confirmBox('개인정보 삭제', '이 방문객의 닉네임 · 나이 · 이메일을 지웁니다. 익명 피부 · 행동 기록은 집계를 위해 남습니다. 되돌릴 수 없습니다.', async () => { await api(`/api/admin/visitors/${id}/pii`, { method: 'DELETE' }); toast('개인정보를 지웠습니다.'); dr.remove(); visitors(el); }, { submit: '삭제', danger: true }));
    $('[data-x]', dr).focus();
  };
  $$('tr.click', el).forEach(tr => { tr.onclick = () => open(tr.dataset.id).catch(fail); tr.onkeydown = e => { if (e.key === 'Enter') tr.click(); }; });
}

/* ── 브랜드 ───────────────────────────────────────────────────────── */
const productFields = (p = {}, brands) => [
  ...(p.id ? [] : [{ name: 'brand_id', label: '브랜드', type: 'select', options: brands.map(b => ({ value: b.id, label: b.name })), value: p.brand_id }]),
  { name: 'name', label: '제품명 (영문, 방문객 화면에 표시)', value: p.name, required: true },
  ...(p.id ? [] : [{ name: 'code', label: '제품 코드', hint: '부스 앱 카탈로그와 같은 코드. 비우면 자동 생성', value: '', placeholder: 'LOLO-VITA-SERUM' }]),
  { row: 'a', name: 'volume', label: '용량', value: p.volume, placeholder: '30 ml' }, { row: 'a', name: 'price_usd', label: '미국 판매가 ($)', type: 'number', step: '0.01', min: 0, value: p.price_usd }, { row: 'a', name: 'shelf_cell', label: '진열 칸', value: p.shelf_cell, placeholder: '04' },
  { name: 'key_ingredients', label: '대표 성분', hint: '3개 이내', value: p.key_ingredients },
  { name: 'role_axes', label: '담당 항목', hint: `쉼표로 구분 · ${AXES.map(a => a.key).join(', ')}`, value: p.role_axes },
  { name: 'official_url', label: '공식몰 구매 링크', type: 'url', value: p.official_url, hint: 'UTM은 자동으로 붙습니다' },
  { name: 'amazon_url', label: 'Amazon 링크', type: 'url', value: p.amazon_url },
  { row: 'b', name: 'coupon_code', label: '전용 쿠폰 코드', value: p.coupon_code }, { row: 'b', name: 'image_url', label: '패키지 이미지 주소', type: 'url', value: p.image_url },
  ...(p.id ? [{ name: 'active', label: '사용 중 (끄면 추천 · QR에서 빠집니다)', type: 'checkbox', value: p.active !== 0 }] : []),
];
async function brands(el, { rerender }) {
  const env = store.env || store.mode;
  const [d, st] = await Promise.all([api('/api/admin/brands?' + scope()), api('/api/admin/products?' + scope())]);
  const list = d.brands.filter(b => env === 'test' || !b.is_test);
  const save = (path, extra = {}) => async data => { await api(path, { method: 'POST', body: { ...data, ...extra } }); toast('저장했습니다.'); rerender(); };
  const convFields = (b, c = {}) => [
    { name: 'product_id', label: '제품', type: 'select', options: [{ value: '', label: '브랜드 전체' }, ...d.products.filter(p => p.brand_id === b.id).map(p => ({ value: p.id, label: p.name }))], value: c.product_id },
    { row: 'a', name: 'channel', label: '채널', type: 'select', options: Object.entries(CH).map(([value, label]) => ({ value, label })), value: c.channel }, { row: 'a', name: 'orders', label: '주문 건수', type: 'number', min: 0, value: c.orders, required: true }, { row: 'a', name: 'units', label: '수량', type: 'number', min: 0, value: c.units },
    { row: 'b', name: 'revenue_usd', label: '매출 ($)', type: 'number', step: '0.01', min: 0, value: c.revenue_usd }, { row: 'b', name: 'basis', label: '집계 기준', value: c.basis, placeholder: '쿠폰 코드 / UTM' },
    { row: 'c', name: 'period_from', label: '기간 시작', type: 'date', value: c.period_from }, { row: 'c', name: 'period_to', label: '기간 끝', type: 'date', value: c.period_to },
    { name: 'status', label: '확인 상태', type: 'select', hint: "'확인'만 리포트 수치에 합산됩니다", options: [{ value: 'unverified', label: '미확인 — 합계에서 제외' }, { value: 'confirmed', label: '확인 — 브랜드사가 근거와 함께 전달' }], value: c.status },
    { name: 'note', label: '메모', value: c.note },
  ];
  el.innerHTML = `<div class="bar" style="margin-top:-6px"><span class="muted small" style="margin-right:auto">브랜드에는 익명 집계 리포트만 전달합니다. 이 화면은 내부용입니다.</span><button class="btn primary" data-add-brand>브랜드 추가</button></div>
  <div class="grid">${list.map(b => {
    const ps = d.products.filter(p => p.brand_id === b.id), conv = d.conversions.filter(c => c.brand_id === b.id);
    const s = id => st.rows.find(r => r.id === id) || {};
    return `<section class="card"><h2>${esc(b.name)} ${b.is_test ? '<span class="tag lime">테스트</span>' : ''}${b.active ? '' : '<span class="tag off">사용 안 함</span>'} <small>${esc(b.name_ko || '')} · 코드 ${esc(b.code)}</small>
      <span class="sp"></span><button class="btn small" data-edit-brand="${b.id}">수정</button><button class="btn small" data-add-product="${b.id}">제품 추가</button><a class="btn small primary" href="#/reports?brand=${b.id}">리포트</a></h2>
      ${table(['제품', '코드', '진열', { t: '가격', num: 1 }, { t: '추천', num: 1 }, { t: 'QR', num: 1 }, { t: '클릭', num: 1 }, { t: '샘플', num: 1 }, { t: '현장 구매', num: 1 }, '링크', ''],
        ps.map(p => `<tr><td><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="tag off">끔</span>'}</td><td class="mono small">${esc(p.code)}</td><td class="mono">${esc(p.shelf_cell || '–')}</td><td class="num">${fmt.usd(p.price_usd)}</td><td class="num">${fmt.n(s(p.id).recs ?? 0)}</td><td class="num">${fmt.n(s(p.id).events?.scans ?? 0)}</td><td class="num">${fmt.n(s(p.id).events?.clicks ?? 0)}</td><td class="num">${fmt.n(s(p.id).samples?.qty ?? 0)}</td><td class="num">${fmt.n(s(p.id).purchases?.onsite_units ?? 0)}</td>
          <td>${p.official_url ? '<span class="tag">공식몰</span>' : ''} ${p.amazon_url ? '<span class="tag">Amazon</span>' : ''}${!p.official_url && !p.amazon_url ? '<span class="tag warn">링크 없음</span>' : ''}</td>
          <td class="right nowrap"><button class="btn small" data-qr="${esc(p.code)}" data-name="${esc(p.name)}">QR</button> <button class="btn small" data-edit-product="${p.id}">수정</button></td></tr>`), { empty: '등록된 제품이 없습니다.' })}
      <h3 style="margin:16px 0 6px;display:flex;align-items:center;gap:8px">브랜드사 제공 온라인 구매 전환 <button class="btn small" data-add-conv="${b.id}" style="margin-left:auto">전환 데이터 입력</button></h3>
      ${table(['제품', '채널', { t: '주문', num: 1 }, { t: '수량', num: 1 }, { t: '매출', num: 1 }, '집계 기준', '기간', '상태', ''],
        conv.map(c => `<tr><td>${esc(ps.find(p => p.id === c.product_id)?.name || '브랜드 전체')}</td><td>${CH[c.channel]}</td><td class="num">${fmt.n(c.orders)}</td><td class="num">${fmt.n(c.units)}</td><td class="num">${fmt.usd(c.revenue_usd)}</td><td>${esc(c.basis || '–')}</td><td class="mono small">${esc(c.period_from || '')}${c.period_to ? ' ~ ' + esc(c.period_to) : ''}</td>
          <td>${c.status === 'confirmed' ? '<span class="tag lime">✓ 확인</span>' : '<span class="tag warn">△ 미확인 · 합계 제외</span>'}</td><td class="right nowrap"><button class="btn small" data-edit-conv="${c.id}">수정</button> <button class="btn small danger" data-del-conv="${c.id}">삭제</button></td></tr>`),
        { empty: '아직 받은 전환 데이터가 없습니다. 공식몰 구매는 K-SYNC에서 볼 수 없어, 브랜드사가 쿠폰 코드나 UTM 기준으로 공유해 준 집계를 여기에 입력합니다.' })}</section>`;
  }).join('') || '<div class="card empty">등록된 브랜드가 없습니다. 오른쪽 위 “브랜드 추가”로 시작해 주세요.</div>'}</div>`;
  const brandFields = (b = {}) => [{ name: 'name', label: '브랜드명 (영문)', value: b.name, required: true }, { name: 'name_ko', label: '브랜드명 (한글)', value: b.name_ko }, ...(b.id ? [{ name: 'active', label: '사용 중', type: 'checkbox', value: b.active !== 0 }] : [{ name: 'code', label: '브랜드 코드', hint: '비우면 자동 생성', value: '' }]), { name: 'note', label: '메모 (내부용)', type: 'textarea', value: b.note }];
  $('[data-add-brand]', el).onclick = () => dialog({ title: '브랜드 추가', fields: brandFields(), onSubmit: save('/api/admin/brands') });
  $$('[data-edit-brand]', el).forEach(b => b.onclick = () => { const x = d.brands.find(r => r.id == b.dataset.editBrand); dialog({ title: '브랜드 수정', fields: brandFields(x), onSubmit: save('/api/admin/brands', { id: x.id }) }); });
  $$('[data-add-product]', el).forEach(b => b.onclick = () => dialog({ title: '제품 추가', fields: productFields({ brand_id: b.dataset.addProduct }, d.brands), onSubmit: save('/api/admin/products') }));
  $$('[data-edit-product]', el).forEach(b => b.onclick = () => { const x = d.products.find(r => r.id == b.dataset.editProduct); dialog({ title: '제품 수정', fields: productFields(x, d.brands), onSubmit: save('/api/admin/products', { id: x.id }) }); });
  $$('[data-add-conv]', el).forEach(b => b.onclick = () => { const x = d.brands.find(r => r.id == b.dataset.addConv); dialog({ title: `${x.name} — 온라인 전환 데이터 입력`, fields: convFields(x), onSubmit: save('/api/admin/conversions', { brand_id: x.id, env }) }); });
  $$('[data-edit-conv]', el).forEach(b => b.onclick = () => { const c = d.conversions.find(r => r.id == b.dataset.editConv), x = d.brands.find(r => r.id === c.brand_id); dialog({ title: '온라인 전환 데이터 수정', fields: convFields(x, c), onSubmit: save('/api/admin/conversions', { id: c.id, brand_id: x.id }) }); });
  $$('[data-del-conv]', el).forEach(b => b.onclick = () => confirmBox('전환 데이터 삭제', '이 전환 데이터를 지웁니다. 되돌릴 수 없습니다.', async () => { await api('/api/admin/conversions/' + b.dataset.delConv, { method: 'DELETE' }); rerender(); }, { submit: '삭제', danger: true }));
  $$('[data-qr]', el).forEach(b => b.onclick = () => dialog({ title: `${b.dataset.name} — 진열대 QR`, submit: '닫기', html: `<div style="text-align:center"><img src="/qr/${encodeURIComponent(b.dataset.qr)}.svg" alt="QR 코드" style="width:240px;height:240px;border:1px solid var(--line);border-radius:12px;background:#fff"><p class="muted small">진열대에 붙이는 QR입니다. 방문객 세션이 담기지 않아, 이 QR로 들어온 조회는 ‘미연결’로 집계됩니다.<br>추천 화면에서는 부스 앱이 세션이 담긴 QR을 띄웁니다.</p><p class="mono small">${esc(location.origin)}/q/${esc(b.dataset.qr)}</p></div>` }));
}

/* ── 제품 ─────────────────────────────────────────────────────────── */
let productSort = 'recs', productOpen = null;
async function products(el, { rerender }) {
  const d = await api('/api/admin/products?' + scope());
  const brandFilter = store.brandFilter || '';
  const val = { recs: r => r.recs, view: r => (r.funnel.rec ? r.funnel.view / r.funnel.rec : -1), clicks: r => r.events.clicks, want: r => (r.reactions.total ? r.reactions.want / r.reactions.total : -1), samples: r => r.samples.qty, sold: r => r.purchases.onsite_units };
  const rows = d.rows.filter(r => !brandFilter || r.brand_id == brandFilter).sort((a, b) => val[productSort](b) - val[productSort](a));
  const open = rows.find(r => r.id === productOpen);
  const detail = p => `<section class="card" style="margin-top:14px"><h2>${esc(p.name)} <small>${esc(p.brand)} · 세션 연결 기준 퍼널</small></h2>
    <div class="grid g2"><div>
      ${funnel([{ k: '추천', v: p.funnel.rec, s: '100%' }, { k: 'QR 상세', v: p.funnel.view, s: fmt.ratio(p.funnel.view, p.funnel.rec), tip: `미연결 조회 ${p.events.views_unlinked}회는 따로 집계` }, { k: '구매 링크 클릭', v: p.funnel.click, s: fmt.ratio(p.funnel.click, p.funnel.rec), tip: `공식몰 ${p.events.clicks_official} · Amazon ${p.events.clicks_amazon}` }, { k: '현장 구매', v: p.funnel.purchase, s: fmt.ratio(p.funnel.purchase, p.funnel.rec) }])}
      <p class="muted small" style="margin:10px 0 0">미연결 — QR · 상세 ${fmt.n(p.events.views_unlinked)}회, 클릭 ${fmt.n(p.events.clicks_unlinked)}회, 현장 구매 ${fmt.n(p.purchases.onsite_unlinked)}건, 샘플 ${fmt.n(p.samples.unlinked)}건.
      온라인 구매 — 브랜드 확인 ${fmt.n(p.purchases.online_confirmed)}건${p.purchases.online_unverified ? `, 미확인 ${fmt.n(p.purchases.online_unverified)}건(합계 제외)` : ''}.</p>
      <h3 style="margin:16px 0 8px">현장 반응</h3>${bars(REACTIONS.map(v => ({ label: reactionLabel(v), n: p.reactions[v] })), { accent: 0, right: r => `${r.n} · ${fmt.ratio(r.n, p.reactions.total, 0)}` })}</div>
    <div><h3 style="margin-bottom:8px">추천 사유 <span class="muted small" style="font-weight:400">${fmt.n(p.recs)}건</span></h3>${bars(p.reasons.map(r => ({ ...r, label: r.key === '_none' ? '사유 미기록' : axisLabel(r.key) + ' 점수 낮음' })), { right: r => fmt.n(r.n) })}
      ${p.top_reason_avg_score != null ? `<p class="muted small" style="margin:10px 0 0">'${axisLabel(p.top_reason)}' 사유로 추천받은 고객의 평균 점수 ${p.top_reason_avg_score}점.</p>` : ''}</div></div></section>`;
  el.innerHTML = `<section class="card"><h2>제품별 추천 · 관심도 · 전환 <small>행을 누르면 퍼널이 열립니다</small><span class="sp"></span>
      <select data-brand aria-label="브랜드"><option value="">모든 브랜드</option>${d.brands.filter(b => (store.env || store.mode) === 'test' || !b.is_test).map(b => `<option value="${b.id}" ${b.id == brandFilter ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      <select data-sort aria-label="정렬">${[['recs', '추천 많은 순'], ['view', 'QR 조회율 높은 순'], ['clicks', '클릭 많은 순'], ['want', '써보고 싶다 비율 순'], ['samples', '샘플 많은 순'], ['sold', '현장 구매 많은 순']].map(([v, l]) => `<option value="${v}" ${v === productSort ? 'selected' : ''}>${l}</option>`).join('')}</select></h2>
    ${table(['제품', '브랜드', { t: '추천', num: 1 }, { t: '1순위', num: 1 }, { t: '추천 고객 비율', num: 1 }, { t: 'QR 조회율', num: 1 }, { t: '링크 클릭', num: 1 }, { t: '샘플', num: 1 }, { t: '써보고 싶다', num: 1 }, { t: '현장 구매', num: 1 }, { t: '온라인(확인)', num: 1 }],
      rows.map(r => `<tr class="click" data-id="${r.id}" tabindex="0" ${r.id === productOpen ? 'style="background:#fff"' : ''}><td><b>${esc(r.name)}</b></td><td>${esc(r.brand)}</td><td class="num">${fmt.n(r.recs)}</td><td class="num">${fmt.n(r.rank1)}</td><td class="num">${fmt.pct(r.rec_ratio)}</td><td class="num">${fmt.ratio(r.funnel.view, r.funnel.rec)}</td><td class="num">${fmt.n(r.events.clicks)}</td><td class="num">${fmt.n(r.samples.qty)}</td><td class="num">${fmt.ratio(r.reactions.want, r.reactions.total, 0)}</td><td class="num">${fmt.n(r.purchases.onsite_units)}</td><td class="num">${fmt.n(r.purchases.online_confirmed)}${r.purchases.online_unverified ? ` <span class="tag warn" data-tip="미확인 ${r.purchases.online_unverified}건은 합계에서 제외">+${r.purchases.online_unverified}?</span>` : ''}</td></tr>`),
      { empty: '등록된 제품이 없습니다.' })}</section>${open ? detail(open) : ''}`;
  $('[data-brand]', el).onchange = e => { store.brandFilter = e.target.value; rerender(); };
  $('[data-sort]', el).onchange = e => { productSort = e.target.value; rerender(); };
  $$('tr.click', el).forEach(tr => { tr.onclick = () => { productOpen = productOpen === +tr.dataset.id ? null : +tr.dataset.id; rerender(); }; tr.onkeydown = e => { if (e.key === 'Enter') tr.click(); }; });
}

/* ── 재고 ─────────────────────────────────────────────────────────── */
const KIND = { display: '전시', sample: '샘플', sale: '판매' };
async function inventory(el, { rerender }) {
  const d = await api('/api/admin/inventory?' + scope());
  const cell = (r, k) => {
    const v = r.kinds[k];
    if (v.initial == null) return '<td class="num muted">미입력</td>';
    const low = v.initial > 0 && v.left / v.initial <= 0.2;
    return `<td class="num">${v.left <= 0 ? `<span class="tag pink">✕ 소진</span> ` : low ? `<span class="tag warn">⚠ 부족</span> ` : ''}<b>${fmt.n(v.left)}</b> <span class="muted">/ ${fmt.n(v.initial)}</span></td>`;
  };
  el.innerHTML = `<section class="card"><h2>제품별 재고 <small>남은 수량 / 처음 수량 · 샘플 제공과 현장 구매 기록에 따라 자동으로 줄어듭니다</small></h2>
    ${table(['제품', '브랜드', '진열', { t: '전시', num: 1 }, { t: '샘플', num: 1 }, { t: '판매', num: 1 }, { t: '샘플 나감', num: 1 }, { t: '판매됨', num: 1 }, ''],
      d.rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.brand)}</td><td class="mono">${esc(r.shelf_cell || '–')}</td>${cell(r, 'display')}${cell(r, 'sample')}${cell(r, 'sale')}<td class="num">${fmt.n(r.samples_out)}</td><td class="num">${fmt.n(r.sold)}</td>
        <td class="right nowrap"><button class="btn small" data-init="${r.id}">처음 수량</button> <button class="btn small" data-move="${r.id}">입고 · 조정</button></td></tr>`), { empty: '등록된 제품이 없습니다.' })}</section>
  <section class="card" style="margin-top:14px"><h2>입고 · 조정 내역 <small>최근 30건</small></h2>
    ${table(['시각', '제품', '종류', { t: '변동', num: 1 }, '메모', '기록자'], d.moves.map(m => `<tr><td class="mono nowrap">${fmt.dt(m.ts)}</td><td>${esc(m.product)}</td><td>${KIND[m.kind]}</td><td class="num">${m.delta > 0 ? '+' : ''}${m.delta}</td><td>${esc(m.note || '')}</td><td>${esc(m.staff || '')}</td></tr>`))}</section>`;
  $$('[data-init]', el).forEach(b => b.onclick = () => { const r = d.rows.find(x => x.id == b.dataset.init); dialog({ title: `${r.name} — 처음 수량`, fields: Object.keys(KIND).map(k => ({ row: 'a', name: k, label: `${KIND[k]} 수량`, type: 'number', min: 0, value: r.kinds[k].initial ?? '' })), onSubmit: async data => { await api('/api/admin/inventory', { method: 'POST', body: { product_id: r.id, ...data } }); rerender(); } }); });
  $$('[data-move]', el).forEach(b => b.onclick = () => { const r = d.rows.find(x => x.id == b.dataset.move); dialog({ title: `${r.name} — 입고 · 조정`, fields: [{ row: 'a', name: 'kind', label: '종류', type: 'select', options: Object.entries(KIND).map(([value, label]) => ({ value, label })) }, { row: 'a', name: 'delta', label: '변동 수량', hint: '줄일 때는 -5처럼', type: 'number', required: true }, { name: 'note', label: '메모', placeholder: '추가 입고, 파손 등' }], onSubmit: async data => { await api('/api/staff/inventory-move', { method: 'POST', body: { product_id: r.id, ...data } }); rerender(); } }); });
}

/* ── 피드백 ───────────────────────────────────────────────────────── */
async function feedback(el, { rerender }) {
  const d = await api('/api/admin/feedback?' + scope());
  const kind = store.kindFilter || '';
  const rows = d.rows.filter(r => !kind || r.kind === kind);
  el.innerHTML = `<section class="card"><h2>고객 질문 · 현장 반응 <small>스태프가 현장 기록 화면에서 누른 횟수</small><span class="sp"></span>
    <div class="seg">${[['', '전체'], ...FEEDBACK_KINDS.map(k => [k, kindLabel(k)])].map(([v, l]) => `<button type="button" data-kind="${v}" aria-pressed="${v === kind}">${l}</button>`).join('')}</div></h2>
    ${table(['구분', '내용', '영문 (리포트용)', '브랜드 · 제품', { t: '건수', num: 1 }, '마지막 기록', ''],
      rows.map(r => `<tr><td><span class="tag ${r.kind === 'usage' ? 'lime' : ''}">${kindLabel(r.kind)}</span></td><td>“${esc(r.text)}”</td><td class="${r.text_en ? '' : 'muted'}">${esc(r.text_en || '번역 없음')}</td><td>${esc([r.brand, r.product].filter(Boolean).join(' · ') || '부스 공통')}</td><td class="num"><b>${fmt.n(r.n)}</b></td><td class="mono nowrap">${fmt.dt(r.last)}</td><td class="right"><button class="btn small" data-edit="${r.id}">수정</button></td></tr>`),
      { empty: '아직 기록된 질문이나 피드백이 없습니다. 현장 기록 화면의 “질문 · 피드백”에서 추가합니다.' })}
    <p class="muted small" style="margin:12px 0 0">고객 이름이나 연락처 같은 개인정보는 적지 않습니다. 영문 칸을 채우면 영어 리포트에 그 문장이 나갑니다.</p></section>`;
  $$('[data-kind]', el).forEach(b => b.onclick = () => { store.kindFilter = b.dataset.kind; rerender(); });
  $$('[data-edit]', el).forEach(b => b.onclick = () => { const r = d.rows.find(x => x.id == b.dataset.edit); dialog({ title: '질문 · 피드백 수정', fields: [{ name: 'kind', label: '구분', type: 'select', options: FEEDBACK_KINDS.map(k => ({ value: k, label: kindLabel(k) })), value: r.kind }, { name: 'text', label: '내용', value: r.text, required: true }, { name: 'text_en', label: '영문 (리포트용)', value: r.text_en }], onSubmit: async data => { await api('/api/admin/feedback-topic', { method: 'POST', body: { id: r.id, ...data } }); rerender(); } }); });
}

/* ── 설정 ─────────────────────────────────────────────────────────── */
async function settings(el, { rerender }) {
  const d = await api('/api/admin/settings'), s = d.settings;
  store.settings = s; store.mode = s.mode;
  const snippet = `<script src="${d.public_url}/sdk/ksync-track.js"></script>
<script>
  KSync.init({ endpoint: '${d.public_url}', key: '${s.ingest_key}' });

  // 1) 동의 화면 직후 — 성별은 고객이 고른 값만 (안 골랐으면 null)
  await KSync.start({ consent: true, gender: 'female' });
  // 2) 얼굴 읽기 응답을 그대로
  KSync.read({ scores, age_range, skin_type, sample: false });
  // 3) 기존 추천 로직이 낸 결과를 그대로
  KSync.recommend(
    [{ product_code: 'LOLO-VITA-SERUM', rank: 1, reason_axis: 'brightness', reason_score: 52, reason_text: 'Brightness 52 — tone, not texture.' }],
    [{ product_code: 'SOME-RETINOL', reason_text: 'Barrier 50 — a retinoid makes that worse.' }]);
  // 4) 추천 화면: 세션이 담긴 QR과 스태프용 4자리 코드
  img.src = KSync.qrImage('LOLO-VITA-SERUM');   codeEl.textContent = KSync.code;
  // 5) 화면의 1탭 응답
  KSync.reaction('LOLO-VITA-SERUM', 'want');     // want | later | no
</script>`;
  const ev = [['event_name', '행사 이름'], ['event_date', '행사 날짜'], ['event_hours', '운영 시간'], ['event_venue', '장소'], ['event_tz', '시간대'], ['utm_source', 'utm_source'], ['utm_medium', 'utm_medium'], ['utm_campaign', 'utm_campaign'], ['consent_version', '동의 문구 버전']];
  el.innerHTML = `<div class="grid g2">
  <section class="card"><h2>기록 모드 <small>새로 들어오는 기록이 쌓이는 곳</small></h2>
    <div class="seg" style="margin-bottom:10px"><button type="button" data-mode="live" aria-pressed="${s.mode === 'live'}">실전</button><button type="button" data-mode="test" aria-pressed="${s.mode === 'test'}">테스트</button></div>
    <p class="small" style="margin:0 0 6px">지금까지 쌓인 방문객 — 실전 <b>${fmt.n(d.counts.live)}</b>명 · 테스트 <b>${fmt.n(d.counts.test)}</b>명</p>
    <p class="muted small" style="margin:0">리허설은 ‘테스트’에서 합니다. 테스트 기록과 가상 브랜드는 실전 집계 · 리포트에 절대 섞이지 않습니다. 행사 시작 전에 ‘실전’으로 바꿔 주세요.</p>
    <h3 style="margin:18px 0 8px">리허설용 가상 데이터</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-seed>가상 방문객 140명 채우기</button><button class="btn danger" data-clear>테스트 데이터 모두 지우기</button></div>
    <p class="muted small" style="margin:8px 0 0">가상 브랜드 2곳([TEST] 표시)과 가상 방문객을 테스트 쪽에만 만듭니다. 실전 데이터는 건드리지 않습니다.</p></section>
  <section class="card"><h2>행사 정보 · UTM</h2><form class="form" data-event><div class="row">${ev.map(([k, l]) => `<label class="f">${l}<input name="${k}" value="${esc(s[k] || '')}"></label>`).join('')}</div><div><button class="btn primary">저장</button></div></form></section>
  <section class="card" style="grid-column:1/-1"><h2>방문객 입력 화면 · 얼굴 스캔 연결 <small>Welcome → 동의 → 기본 정보 → 설문 5단계 → 얼굴 스캔</small></h2>
    <p class="small" style="margin:0 0 10px">방문객 화면 주소: <a class="mono" href="/start/" target="_blank" rel="noopener">${esc(d.public_url)}/start/</a> — 부스 태블릿에 띄우거나 입구 QR로 안내합니다. 지금 기록 모드(<b>${s.mode === 'live' ? '실전' : '테스트'}</b>)로 쌓입니다.</p>
    <form class="form" data-onb><div class="row">
      <label class="f" style="flex:2 1 360px">얼굴 스캔 서비스 주소<input name="scan_url" value="${esc(s.scan_url || '')}" placeholder="https://scan.example.com/start"><span class="h">설문이 끝나면 이 주소로 session_id · visitor_id · code · env · return_url을 붙여 보냅니다. 비워 두면 테스트 모드에서는 모의 스캔 화면으로, 실전 모드에서는 ‘스태프에게 코드 보여 주기’ 안내로 넘어갑니다.</span></label>
      <label class="f">이메일 필수 여부<select name="email_required"><option value="0"${s.email_required === '1' ? '' : ' selected'}>선택 입력</option><option value="1"${s.email_required === '1' ? ' selected' : ''}>필수 입력</option></select></label>
      <label class="f">참여 가능 최소 나이<input name="min_age" inputmode="numeric" value="${esc(s.min_age || '18')}"></label>
      <label class="f">자동 초기화까지(초)<input name="idle_seconds" inputmode="numeric" value="${esc(s.idle_seconds || '120')}"></label>
    </div><div><button class="btn primary">저장</button></div></form>
    <p class="muted small" style="margin:8px 0 0">스캔 서비스 개발자용 연동 문서는 저장소의 <code>docs/INTEGRATION_GUIDE.md</code>에 있습니다. 아래 연동 키와 주소를 함께 전달해 주세요.</p></section>
  <section class="card" style="grid-column:1/-1"><h2>부스 앱 연동 <small>기존 추천 로직은 그대로 두고, 결과만 보내는 방식</small></h2>
    <p class="small" style="margin:0 0 8px">연동 키: <code class="mono">${esc(s.ingest_key)}</code> <button class="btn small" data-rotate>새 키 발급</button> · 주소: <code class="mono">${esc(d.public_url)}</code></p>
    <pre class="mono small" style="background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;overflow:auto;margin:0">${esc(snippet)}</pre>
    <p class="muted small" style="margin:8px 0 0">얼굴 이미지는 보내지 않습니다(스크립트가 이미지 항목을 빼고 보냅니다). 제품 코드는 브랜드 메뉴에 등록한 코드와 같아야 하며, 다르면 응답의 <code>unknown_products</code>에 나옵니다.</p></section>
  <section class="card"><h2>사용자 <small>관리자는 모든 메뉴, 스태프는 현장 기록만</small></h2>
    ${table(['아이디', '이름', '권한', ''], d.users.map(u => `<tr><td class="mono">${esc(u.username)}</td><td>${esc(u.name || '')}</td><td>${u.role === 'admin' ? '<span class="tag pink">관리자</span>' : '<span class="tag">스태프</span>'}</td><td class="right">${u.id === store.user.id ? '<span class="muted small">나</span>' : `<button class="btn small danger" data-del-user="${u.id}">삭제</button>`}</td></tr>`))}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn" data-add-user>사용자 추가</button><button class="btn" data-pw>내 비밀번호 변경</button></div></section>
  <section class="card"><h2>개인정보 처리 기준</h2><ul class="small" style="margin:0;padding-left:18px;line-height:1.8">
    <li>필수 동의를 하지 않은 방문객은 기본 정보 · 설문을 받지 않고 거절 횟수만 셉니다.</li><li>얼굴 이미지와 실명 · 전화번호는 저장하지 않습니다.</li><li>닉네임 · 나이 · 이메일은 행동 기록과 다른 표에 두고 관리자만 볼 수 있습니다.</li><li>성별은 고객이 직접 고른 값만 저장합니다.</li>
    <li>브랜드 리포트 · CSV에는 집계만 나가고, 5명 미만 구간은 묶습니다.</li><li>구매 링크에는 UTM만 붙이고 세션 ID는 넘기지 않습니다.</li></ul></section></div>`;
  $$('[data-mode]', el).forEach(b => b.onclick = () => {
    if (b.dataset.mode === s.mode) return;
    confirmBox(b.dataset.mode === 'live' ? '실전 모드로 전환' : '테스트 모드로 전환', b.dataset.mode === 'live' ? '지금부터 들어오는 기록이 실제 행사 데이터로 쌓입니다. 리허설이 끝났을 때만 바꿔 주세요.' : '지금부터 들어오는 기록은 테스트로 쌓이고 실전 집계에서 빠집니다. 행사 중이라면 바꾸지 마세요.',
      async () => { await api('/api/admin/settings', { method: 'POST', body: { mode: b.dataset.mode } }); store.mode = b.dataset.mode; store.env = null; rerender(); }, { submit: '전환' });
  });
  $('[data-event]', el).onsubmit = async e => { e.preventDefault(); try { await api('/api/admin/settings', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('저장했습니다.'); rerender(); } catch (err) { fail(err); } };
  $('[data-onb]', el).onsubmit = async e => { e.preventDefault(); try { await api('/api/admin/settings', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('저장했습니다.'); rerender(); } catch (err) { fail(err); } };
  $('[data-seed]', el).onclick = () => confirmBox('가상 데이터 채우기', '기존 테스트 데이터를 지우고 가상 방문객 140명을 새로 만듭니다. 실전 데이터는 그대로입니다.', async () => { await api('/api/admin/test/seed', { method: 'POST', body: { visitors: 140 } }); store.env = 'test'; toast('테스트 데이터를 채웠습니다. 개요에서 ‘테스트’로 보고 있습니다.'); location.hash = '#/overview'; }, { submit: '채우기' });
  $('[data-clear]', el).onclick = () => confirmBox('테스트 데이터 지우기', '테스트 기록과 [TEST] 가상 브랜드를 모두 지웁니다. 실전 데이터는 그대로입니다.', async () => { await api('/api/admin/test/clear', { method: 'POST' }); toast('테스트 데이터를 지웠습니다.'); rerender(); }, { submit: '지우기', danger: true });
  $('[data-rotate]', el).onclick = () => confirmBox('연동 키 새로 발급', '기존 키는 바로 쓸 수 없게 됩니다. 부스 앱의 키도 함께 바꿔야 합니다.', async () => { await api('/api/admin/settings', { method: 'POST', body: { rotate_ingest_key: true } }); rerender(); }, { submit: '새 키 발급', danger: true });
  $('[data-add-user]', el).onclick = () => dialog({ title: '사용자 추가', fields: [{ row: 'a', name: 'username', label: '아이디', hint: '영문 소문자 · 숫자', required: true }, { row: 'a', name: 'name', label: '이름' }, { row: 'b', name: 'password', label: '비밀번호', hint: '8자 이상', type: 'password', required: true }, { row: 'b', name: 'role', label: '권한', type: 'select', options: [{ value: 'staff', label: '스태프 — 현장 기록만' }, { value: 'admin', label: '관리자 — 모든 메뉴' }] }], onSubmit: async data => { await api('/api/admin/users', { method: 'POST', body: data }); rerender(); } });
  $('[data-pw]', el).onclick = () => dialog({ title: '내 비밀번호 변경', fields: [{ name: 'password', label: '새 비밀번호', hint: '8자 이상', type: 'password', required: true }], onSubmit: async data => { await api('/api/auth/password', { method: 'POST', body: data }); toast('비밀번호를 바꿨습니다.'); } });
  $$('[data-del-user]', el).forEach(b => b.onclick = () => confirmBox('사용자 삭제', '이 계정을 지웁니다. 이 계정이 남긴 기록은 그대로 남습니다.', async () => { await api('/api/admin/users/' + b.dataset.delUser, { method: 'DELETE' }); rerender(); }, { submit: '삭제', danger: true }));
}

export const pages = {
  overview: { render: overview }, visitors: { render: visitors }, brands: { render: brands }, products: { render: products },
  inventory: { render: inventory }, feedback: { render: feedback }, settings: { render: settings },
};
export { AGE_GROUPS };
