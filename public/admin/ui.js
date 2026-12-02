// 화면 공통 도구: 서버 호출, 숫자 표기, 막대 목록, 툴팁, 토스트, 대화상자.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const store = { user: null, mode: 'test', env: null, preset: 'all', from: '', to: '', settings: {}, onAuthLost: null };

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  if (res.status === 401 && !path.startsWith('/api/auth/login')) { store.onAuthLost?.(); throw new Error('로그인이 필요합니다.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청을 처리하지 못했습니다. (${res.status})`);
  return data;
}

// 조회 범위(실전/테스트 + 기간)를 주소 뒤에 붙인다
export function scope(extra = {}) {
  const p = new URLSearchParams({ env: store.env || store.mode });
  const r = rangeOf();
  if (r.from) p.set('from', r.from);
  if (r.to) p.set('to', r.to);
  for (const [k, v] of Object.entries(extra)) if (v != null && v !== '') p.set(k, v);
  return p.toString();
}
// 행사 시간대 기준 하루의 시작·끝(UTC)
export function tzDay(dateStr, tz) {
  const guess = new Date(dateStr + 'T00:00:00Z');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(guess).map(p => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, parts.hour === '24' ? 0 : +parts.hour, +parts.minute);
  const start = new Date(guess.getTime() - (asUtc - guess.getTime()));
  return { from: start.toISOString(), to: new Date(start.getTime() + 864e5 - 1).toISOString() };
}
export function rangeOf() {
  const now = Date.now();
  if (store.preset === '1h') return { from: new Date(now - 3600e3).toISOString(), to: '' };
  if (store.preset === '3h') return { from: new Date(now - 3 * 3600e3).toISOString(), to: '' };
  if (store.preset === 'event' && store.settings.event_date) return tzDay(store.settings.event_date, store.settings.event_tz || 'America/Los_Angeles');
  if (store.preset === 'custom') return { from: store.from ? new Date(store.from).toISOString() : '', to: store.to ? new Date(store.to).toISOString() : '' };
  return { from: '', to: '' };
}

export const fmt = {
  n: v => (v == null ? '–' : Number(v).toLocaleString('ko-KR')),
  pct: (v, d = 1) => (v == null || Number.isNaN(v) ? '–' : (v * 100).toFixed(d) + '%'),
  ratio: (a, b, d = 1) => (b ? (a / b * 100).toFixed(d) + '%' : '–'),
  usd: v => (v == null ? '–' : '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })),
  time: ts => new Date(ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: store.settings.event_tz || undefined }),
  dt: ts => new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: store.settings.event_tz || undefined }),
};

// 가로 막대 목록. 한 계열만 그리며, 강조할 한 줄만 분홍으로 둔다. 값은 항상 숫자로 함께 적는다.
export function bars(rows, { accent = 0, value = r => r.n, label = r => r.label, right, tip, max } = {}) {
  if (!rows.length) return '<div class="empty">아직 기록이 없습니다.</div>';
  const top = max ?? Math.max(...rows.map(value), 1);
  return `<div class="bars">${rows.map((r, i) => `<div class="brow${i === accent ? ' accent' : ''}" data-tip="${esc(tip ? tip(r) : `${label(r)}: ${fmt.n(value(r))}`)}">
    <span>${esc(label(r))}</span><span class="t"><span class="f" style="display:block;width:${Math.max(0, Math.min(100, value(r) / top * 100)).toFixed(1)}%"></span></span><span class="n">${esc(right ? right(r) : fmt.n(value(r)))}</span></div>`).join('')}</div>`;
}
export function columns(rows, { value = r => r.n, label = r => r.label, tip } = {}) {
  if (!rows.length) return '<div class="empty">아직 기록이 없습니다.</div>';
  const top = Math.max(...rows.map(value), 1), peak = rows.findIndex(r => value(r) === top);
  return `<div class="cols">${rows.map((r, i) => `<div class="col${i === peak ? ' accent' : ''}" data-tip="${esc(tip ? tip(r) : `${label(r)}: ${fmt.n(value(r))}`)}">${i === peak || rows.length <= 8 ? `<b>${fmt.n(value(r))}</b>` : ''}<i style="height:${(value(r) / top * 100).toFixed(1)}%"></i></div>`).join('')}</div>
    <div class="colx">${rows.map(r => `<span>${esc(label(r))}</span>`).join('')}</div>`;
}
export const funnel = steps => `<div class="funnel">${steps.map(s => `<div data-tip="${esc(s.tip || '')}"><div class="k">${esc(s.k)}</div><div class="v">${fmt.n(s.v)}</div><div class="s">${esc(s.s ?? '')}</div></div>`).join('')}</div>`;
export const kpi = (k, v, unit = '', s = '', cls = '') => `<div class="kpi ${cls}"><div class="k">${esc(k)}</div><div class="v">${v}<small>${esc(unit)}</small></div><div class="s">${s}</div></div>`;
export const table = (heads, rows, { empty = '아직 기록이 없습니다.' } = {}) => (rows.length
  ? `<div class="tablewrap"><table><thead><tr>${heads.map(h => `<th${h.num ? ' class="num"' : ''} scope="col">${esc(h.t ?? h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
  : `<div class="empty">${esc(empty)}</div>`);

// 툴팁: data-tip 이 있는 곳 어디서나
const tipEl = () => document.getElementById('tip');
document.addEventListener('pointermove', e => {
  const t = e.target.closest?.('[data-tip]'), el = tipEl();
  if (!t || !t.dataset.tip) { el.hidden = true; return; }
  el.textContent = t.dataset.tip; el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, e.clientX + 12)) + 'px';
  el.style.top = (e.clientY + h + 24 > window.innerHeight ? e.clientY - h - 10 : e.clientY + 16) + 'px';
});
document.addEventListener('pointerleave', () => { tipEl().hidden = true; }, true);

let toastTimer;
export function toast(msg, { undo, error = false, ms = 5000 } = {}) {
  const el = document.getElementById('toast');
  el.className = error ? 'err' : '';
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">되돌리기</button>' : ''}`;
  el.hidden = false;
  if (undo) el.querySelector('button').onclick = async () => { el.hidden = true; await undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, error ? 7000 : ms);
}
export const fail = e => toast(e.message || String(e), { error: true });

// 입력 대화상자. fields: [{ name, label, type, value, options, hint, required }]
export function dialog({ title, fields = [], html = '', submit = '저장', onSubmit, danger }) {
  const d = document.createElement('dialog');
  const field = f => {
    const common = `name="${esc(f.name)}" ${f.required ? 'required' : ''}`;
    const input = f.type === 'select' ? `<select ${common}>${f.options.map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
      : f.type === 'textarea' ? `<textarea ${common}>${esc(f.value ?? '')}</textarea>`
      : f.type === 'checkbox' ? `<input type="checkbox" name="${esc(f.name)}" ${f.value ? 'checked' : ''} style="width:20px;height:20px;min-height:0">`
      : `<input type="${f.type || 'text'}" ${common} value="${esc(f.value ?? '')}" ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} placeholder="${esc(f.placeholder ?? '')}" autocomplete="off">`;
    return `<label class="f">${esc(f.label)} ${f.hint ? `<span class="h">${esc(f.hint)}</span>` : ''}${input}</label>`;
  };
  const rows = [];
  for (const f of fields) { if (f.row && rows.length && rows.at(-1).row === f.row) rows.at(-1).items.push(f); else rows.push({ row: f.row, items: [f] }); }
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${html}<div class="form">${rows.map(r => (r.row ? `<div class="row">${r.items.map(field).join('')}</div>` : field(r.items[0]))).join('')}</div>
    <div class="err" role="alert"></div><div class="acts"><button type="button" class="btn" data-x>취소</button><button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(submit)}</button></div></form>`;
  document.body.append(d);
  d.querySelector('[data-x]').onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    for (const f of fields) if (f.type === 'checkbox') data[f.name] = !!e.target.elements[f.name].checked;
    try { await onSubmit?.(data); d.close(); } catch (err) { d.querySelector('.err').textContent = err.message; }
  });
  d.showModal();
  return d;
}
export const confirmBox = (title, text, onYes, { submit = '확인', danger = false } = {}) => dialog({ title, html: `<p style="margin:0">${esc(text)}</p>`, submit, danger, onSubmit: onYes });
