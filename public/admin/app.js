import { api, store, esc, $, $$, fail } from './ui.js';
import { pages } from './pages.js';
import { renderStaff } from './staff.js';
import { renderReports } from './report.js';

const NAV = [
  { id: 'overview', label: '개요', en: 'Overview' },
  { id: 'visitors', label: '방문객', en: 'Visitors' },
  { id: 'brands', label: '브랜드', en: 'Brands' },
  { id: 'products', label: '제품', en: 'Products' },
  { id: 'inventory', label: '재고', en: 'Inventory' },
  { id: 'feedback', label: '피드백', en: 'Feedback' },
  { id: 'reports', label: '리포트', en: 'Reports' },
];
const TITLES = { ...Object.fromEntries(NAV.map(n => [n.id, n.label])), settings: '설정', staff: '현장 기록' };
const LIVE_PAGES = new Set(['overview', 'inventory', 'visitors']);   // 5초마다 새로 읽는 화면
const app = $('#app');
let timer = null, renderSeq = 0;

function loginScreen(msg = '') {
  clearInterval(timer);
  app.innerHTML = `<div class="login"><form>
    <div class="logo" style="padding:0;color:var(--ink)"><i>S</i> K-SYNC Pop-up CRM</div>
    <label class="f">아이디<input name="username" autocomplete="username" required autofocus></label>
    <label class="f">비밀번호<input name="password" type="password" autocomplete="current-password" required></label>
    <div class="err" role="alert">${esc(msg)}</div>
    <button class="btn primary">로그인</button></form></div>`;
  $('form', app).addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('/api/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); await boot(); }
    catch (err) { $('.err', app).textContent = err.message; }
  });
}
store.onAuthLost = () => loginScreen('다시 로그인해 주세요.');

const route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || (store.user?.role === 'staff' ? 'staff' : 'overview'));

function controls() {
  const env = store.env || store.mode;
  const seg = (name, items, cur) => `<div class="seg" role="group" aria-label="${name}">${items.map(([v, l]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
  return `${seg('env', [['live', '실전'], ['test', '테스트']], env)}
    <select data-preset aria-label="기간">${[['all', '전체 기간'], ['event', '행사 당일'], ['3h', '최근 3시간'], ['1h', '최근 1시간'], ['custom', '직접 지정']].map(([v, l]) => `<option value="${v}" ${store.preset === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${store.preset === 'custom' ? `<input type="datetime-local" data-from value="${esc(store.from)}" aria-label="시작"><input type="datetime-local" data-to value="${esc(store.to)}" aria-label="끝">` : ''}`;
}
function banners() {
  const env = store.env || store.mode, out = [];
  if (store.mode === 'test') out.push(`<div class="banner"><b>기록 모드: 테스트</b><span>지금 들어오는 기록은 리허설용으로 따로 쌓이며 실전 집계에 섞이지 않습니다. 행사 시작 전에 설정에서 '실전'으로 바꿔 주세요.</span></div>`);
  if (env !== store.mode) out.push(`<div class="banner warn"><b>보는 중: ${env === 'test' ? '테스트 데이터' : '실전 데이터'}</b><span>새 기록은 '${store.mode === 'test' ? '테스트' : '실전'}' 쪽에 쌓이고 있습니다.</span></div>`);
  else if (env === 'test') out.push('');
  return out.join('');
}

async function render() {
  const id = route(), seq = ++renderSeq;
  clearInterval(timer);
  if (store.user.role === 'staff' && id !== 'staff') { location.hash = '#/staff'; return; }
  if (id === 'staff') { app.innerHTML = '<div class="staff" id="page"></div>'; return renderStaff($('#page'), { back: store.user.role === 'admin' }).catch(fail); }
  const page = id === 'reports' ? { render: renderReports } : pages[id];
  if (!page) { location.hash = '#/overview'; return; }
  app.innerHTML = `<div class="shell">
    <nav class="side" aria-label="메뉴"><div class="logo"><i>S</i> K-SYNC</div>
      ${NAV.map(n => `<a href="#/${n.id}" ${n.id === id ? 'aria-current="page"' : ''}>${n.label}<small>${n.en}</small></a>`).join('')}
      <div class="sep"></div>
      <a href="#/staff">현장 기록<small>Staff</small></a>
      <a href="#/settings" ${id === 'settings' ? 'aria-current="page"' : ''}>설정<small>Settings</small></a>
      <div class="who"><span>${esc(store.user.name || store.user.username)} · </span><button type="button" data-logout>로그아웃</button></div></nav>
    <main class="main">${banners()}<div class="bar"><h1>${TITLES[id]}</h1>${id === 'settings' ? '' : controls()}</div><div id="page"><div class="empty">불러오는 중…</div></div></main></div>`;
  $('[data-logout]').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); store.user = null; loginScreen(); };
  $$('[data-env]').forEach(b => b.onclick = () => { store.env = b.dataset.env; render(); });
  const preset = $('[data-preset]');
  if (preset) preset.onchange = () => { store.preset = preset.value; render(); };
  $('[data-from]')?.addEventListener('change', e => { store.from = e.target.value; render(); });
  $('[data-to]')?.addEventListener('change', e => { store.to = e.target.value; render(); });
  const el = $('#page');
  const draw = async quiet => {
    try { await page.render(el, { quiet, rerender: render }); }
    catch (e) { if (seq === renderSeq && !quiet) el.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><button class="btn" id="retry">다시 시도</button></div>`, $('#retry').onclick = render; }
  };
  await draw(false);
  // 열려 있는 입력창이나 서랍이 있으면 건너뛴다. 화면을 보고 있을 때만 새로 읽는다.
  if (LIVE_PAGES.has(id)) timer = setInterval(() => { if (seq === renderSeq && !document.hidden && !document.querySelector('dialog[open], .drawer')) draw(true); }, 5000);
}

async function boot() {
  try {
    const me = await api('/api/auth/me');
    store.user = me.user; store.mode = me.mode;
    if (me.user.role === 'admin') store.settings = (await api('/api/admin/settings')).settings;
  } catch { return loginScreen(); }
  if (!location.hash) location.hash = store.user.role === 'staff' ? '#/staff' : '#/overview';
  render();
}
window.addEventListener('hashchange', () => store.user && render());
boot();
