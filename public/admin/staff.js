// 현장 기록: 종류를 한 번 골라 두면 제품 한 번 누를 때마다 한 건이 기록된다.
import { api, store, esc, $, $$, fmt, toast, fail, dialog } from './ui.js';
import { axisLabel, ageLabel, reactionLabel, kindLabel, REACTIONS, FEEDBACK_KINDS } from '/shared/labels.js';

const MODES = [['sample', '샘플'], ['purchase', '구매'], ['reaction', '반응'], ['feedback', '질문·피드백']];
const DONE = { sample: '샘플 제공', purchase: '현장 구매', reaction: '반응', feedback: '질문 · 피드백' };
const HOLD_MS = 4 * 60000;   // 고른 방문객을 이 시간 동안 아무 기록이 없으면 자동 해제 (다음 손님에게 잘못 붙는 것을 막는다)
const S = { mode: 'sample', session: null, qty: 1, pick: null, ctx: null, holdTimer: null, poll: null };

export async function renderStaff(el, { back }) {
  clearInterval(S.poll);
  const load = async () => { S.ctx = await api('/api/staff/context'); store.mode = S.ctx.mode; };
  await load();

  const hold = () => { clearTimeout(S.holdTimer); if (S.session) S.holdTimer = setTimeout(() => { S.session = null; draw(); toast('방문객 선택을 해제했습니다. (4분 동안 기록 없음)'); }, HOLD_MS); };
  const select = async code => {
    try { S.session = await api('/api/staff/session/' + encodeURIComponent(code)); hold(); draw(); }
    catch (e) { fail(e); const i = $('[data-code]', el); if (i) { i.value = ''; i.focus(); } }
  };
  const record = async (body, label) => {
    try {
      const r = await api('/api/staff/record', { method: 'POST', body: { ...body, session_code: S.session?.code } });
      toast(`${label} 기록${S.session ? ` · 방문객 ${S.session.code}` : ' · 미연결'}`, { undo: async () => { try { await api('/api/staff/undo', { method: 'POST', body: { type: r.type, id: r.id } }); toast('되돌렸습니다.'); await load(); draw(); } catch (e) { fail(e); } } });
      S.qty = 1; S.pick = null; hold();
      await load(); draw();
    } catch (e) { fail(e); }
  };

  function draw() {
    const c = S.ctx, recIds = new Map((S.session?.recs || []).map(r => [r.product_id, r.rank]));
    const prods = [...c.products].sort((a, b) => (recIds.get(a.id) ?? 99) - (recIds.get(b.id) ?? 99));
    const left = p => (S.mode === 'sample' ? p.sample_left : S.mode === 'purchase' ? p.sale_left : null);
    const grid = `<div class="pgrid">${prods.map(p => `<button type="button" class="pbtn${recIds.has(p.id) ? ' rec' : ''}" data-p="${p.id}">
        ${recIds.has(p.id) ? `<span class="tag pink">추천 ${recIds.get(p.id)}순위</span>` : ''}<span class="b">${esc(p.brand)}</span><span class="n">${esc(p.name)}</span>
        <span class="m">${p.shelf_cell ? `칸 ${esc(p.shelf_cell)} · ` : ''}${S.mode === 'purchase' ? fmt.usd(p.price_usd) + ' · ' : ''}${left(p) == null ? '' : left(p) <= 0 ? '재고 없음' : `남은 ${left(p)}`}</span></button>`).join('') || '<div class="empty">등록된 제품이 없습니다. 관리자 화면의 브랜드 메뉴에서 제품을 등록해 주세요.</div>'}</div>`;
    let body;
    if (S.mode === 'feedback') {
      body = `<button type="button" class="btn primary" data-new style="width:100%;min-height:52px;justify-content:center;margin-bottom:10px">새 질문 · 소감 추가</button>
        <p class="muted small" style="margin:0 0 8px">같은 질문이 또 나오면 아래에서 눌러 횟수만 올립니다.</p>
        ${c.topics.map(t => `<button type="button" class="topic" data-t="${t.id}"><span class="tag ${t.kind === 'usage' ? 'lime' : ''}">${kindLabel(t.kind)}</span><span>${esc(t.text)}<br><span class="muted small">${esc(c.products.find(p => p.id === t.product_id)?.name || '부스 공통')}</span></span><b>${t.n}</b></button>`).join('') || '<div class="empty">아직 기록된 질문이 없습니다.</div>'}`;
    } else if (S.mode === 'reaction' && S.pick) {
      const p = c.products.find(x => x.id === S.pick);
      body = `<div class="who-box"><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><b style="font-size:17px">${esc(p.name)}</b><span class="muted small">${esc(p.brand)}</span><button type="button" class="btn small" data-unpick style="margin-left:auto">다른 제품</button></div>
        <div class="sheet3">${REACTIONS.map(v => `<button type="button" data-v="${v}">${v === 'want' ? '써보고 싶다' : v === 'later' ? '보류' : '관심 없음'}</button>`).join('')}</div></div>`;
    } else {
      body = `${S.mode === 'reaction' ? '<p class="muted small" style="margin:0 0 8px">제품을 누른 뒤 고객 반응을 고릅니다.</p>' : `<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><span class="small"><b>수량</b></span><span class="qty"><button type="button" data-q="-1" aria-label="수량 줄이기">−</button><span>${S.qty}</span><button type="button" data-q="1" aria-label="수량 늘리기">+</button></span><span class="muted small">제품을 누르면 바로 기록됩니다.</span></div>`}${grid}`;
    }
    el.innerHTML = `<header><h1>현장 기록</h1><span class="tag ${c.mode === 'test' ? 'lime' : 'pink'}">${c.mode === 'test' ? '테스트 모드' : '실전'}</span>${back ? '<a class="btn small" href="#/overview">관리자 화면</a>' : '<button type="button" class="btn small" data-logout>로그아웃</button>'}</header>
      ${c.mode === 'test' ? '<div class="banner"><b>테스트 모드</b><span>지금 기록은 리허설용입니다. 실제 행사 집계에 들어가지 않습니다.</span></div>' : ''}
      <div class="who-box${S.session ? ' on' : ''}">${S.session
        ? `<div class="codeline"><span class="mono" style="font-size:24px;font-weight:700;letter-spacing:.14em">${esc(S.session.code)}</span><span class="small">${S.session.age_group ? ageLabel(S.session.age_group) : ''}${S.session.top_axis ? ` · ${axisLabel(S.session.top_axis)} 고민` : ''} · ${fmt.time(S.session.started_at)} 체험</span><button type="button" class="btn small" data-clear style="margin-left:auto">해제</button></div>`
        : `<div class="codeline"><input data-code maxlength="4" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="코드" aria-label="방문객 4자리 코드"><span class="small"><b>방문객 코드</b>를 넣으면 이 손님의 체험 기록과 이어집니다.<br><span class="muted">코드 없이 눌러도 ‘미연결’로 기록됩니다.</span></span></div>
          <div class="chips" aria-label="방금 체험한 방문객">${c.recent.map(s => `<button type="button" class="chip" data-s="${esc(s.code)}">${esc(s.code)}<small>${fmt.time(s.started_at)}</small></button>`).join('')}</div>`}</div>
      <div class="modes" role="group" aria-label="기록 종류">${MODES.map(([v, l]) => `<button type="button" data-m="${v}" aria-pressed="${v === S.mode}">${l}</button>`).join('')}</div>
      ${body}`;

    $('[data-logout]', el)?.addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); location.reload(); });
    $('[data-code]', el)?.addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (e.target.value.length === 4) select(e.target.value); });
    $$('[data-s]', el).forEach(b => b.onclick = () => select(b.dataset.s));
    $('[data-clear]', el)?.addEventListener('click', () => { S.session = null; clearTimeout(S.holdTimer); draw(); });
    $$('[data-m]', el).forEach(b => b.onclick = () => { S.mode = b.dataset.m; S.pick = null; S.qty = 1; draw(); });
    $$('[data-q]', el).forEach(b => b.onclick = () => { S.qty = Math.max(1, Math.min(20, S.qty + Number(b.dataset.q))); draw(); });
    $$('[data-p]', el).forEach(b => b.onclick = () => {
      const id = Number(b.dataset.p);
      if (S.mode === 'reaction') { S.pick = id; return draw(); }
      b.classList.add('flash');
      record({ type: S.mode, product_id: id, qty: S.qty }, `${DONE[S.mode]}${S.qty > 1 ? ` × ${S.qty}` : ''} — ${c.products.find(p => p.id === id).name}`);
    });
    $('[data-unpick]', el)?.addEventListener('click', () => { S.pick = null; draw(); });
    $$('[data-v]', el).forEach(b => b.onclick = () => record({ type: 'reaction', product_id: S.pick, value: b.dataset.v }, `${reactionLabel(b.dataset.v)} — ${c.products.find(p => p.id === S.pick).name}`));
    $$('[data-t]', el).forEach(b => b.onclick = () => record({ type: 'feedback', topic_id: Number(b.dataset.t) }, '질문 · 피드백 +1'));
    $('[data-new]', el)?.addEventListener('click', () => dialog({
      title: '새 질문 · 소감', submit: '기록',
      fields: [
        { row: 'a', name: 'kind', label: '구분', type: 'select', options: FEEDBACK_KINDS.map(k => ({ value: k, label: kindLabel(k) })) },
        { row: 'a', name: 'product_id', label: '제품', type: 'select', options: [{ value: '', label: '부스 공통' }, ...c.products.map(p => ({ value: p.id, label: `${p.brand} — ${p.name}` }))], value: S.session?.recs?.[0]?.product_id ?? '' },
        { name: 'text', label: '내용', hint: '고객 이름 · 연락처는 적지 않습니다', required: true, placeholder: '예: 아침에 써도 되나요?' },
      ],
      onSubmit: async data => { await record({ type: 'feedback', ...data, product_id: data.product_id ? Number(data.product_id) : null }, '질문 · 피드백'); },
    }));
  }
  draw();
  // 다른 기기에서 생긴 방문객 · 재고 변화를 가져온다. 입력 중일 때는 건드리지 않는다.
  S.poll = setInterval(async () => {
    if (!el.isConnected) return clearInterval(S.poll);
    if (document.hidden || document.querySelector('dialog[open]') || document.activeElement?.matches?.('[data-code]') || S.pick) return;
    try { await load(); draw(); } catch { /* 다음 주기에 다시 */ }
  }, 10000);
}
