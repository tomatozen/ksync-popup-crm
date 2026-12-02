// 방문객 입력 화면: Welcome → 동의 → 기본 정보 → 설문 5단계 → 얼굴 스캔으로 넘기기.
// 단계가 끝날 때마다 서버에 저장한다. 입력값은 이 탭의 메모리에만 두고(저장소 · 주소에 남기지 않는다) 초기화할 때 함께 사라진다.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const app = $('#app');
const CHECK = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

let cfg = null, S = null, pollTimer = null, lastTouch = Date.now(), idleSheet = null;
const fresh = () => ({ screen: 'welcome', sess: null, q: 0, busy: false, err: '', note: '',
  consent: { privacy: false, face_analysis: false, brand_report: false, marketing_email: false },
  profile: { nickname: '', age: '', gender: '', email: '' }, answers: {}, handoff: null, scan: null });

// 저장 요청. 연결이 잠깐 끊겨도 입력을 잃지 않도록 세 번까지 다시 보낸다.
async function call(path, body, method = 'POST') {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
      if (r.status >= 500) throw new Error('server');
      return { ...(await r.json().catch(() => ({}))), ok: r.ok, status: r.status };
    } catch { await sleep(500 * (i + 1)); }
  }
  return { ok: false, status: 0, error: 'network' };
}
const OFFLINE = 'That didn’t save. Check the connection and tap again.';
const sessionLost = r => r.error === 'no_session';

const CONSENTS = [
  ['privacy', 'Collect and use my info', 'Your nickname, age, gender, survey answers and what you try at the booth, so we can run today’s experience.'],
  ['face_analysis', 'Analyze a photo of my face with AI', 'The scan scores 15 skin areas. Your photo is used for the analysis only and isn’t saved.'],
  ['brand_report', 'Share anonymous stats with brands', 'Brands see totals only, like “38% of visitors picked dryness.” Never your nickname, email, photo or individual answers.'],
];
const GENDERS = [['woman', 'Woman'], ['man', 'Man'], ['nonbinary', 'Non-binary'], ['prefer_not', 'Prefer not to say']];
const TOTAL = () => 3 + cfg.survey.length;   // 동의 · 기본 정보 · 설문 n개 · 스캔
const stepNo = () => ({ consent: 1, profile: 2, survey: 3 + S.q, handoff: TOTAL(), done: TOTAL() }[S.screen] || 0);

function frame(inner, { hero = false } = {}) {
  const n = stepNo();
  return `<header class="bar"><span class="pill">K-SYNC</span><span class="ev">${esc(cfg.event_name || '')}</span>${S.screen !== 'welcome' && S.screen !== 'bye' ? '<button type="button" class="link" data-restart>Start over</button>' : ''}</header>
    ${cfg.mode === 'test' ? '<div class="testbar">Test mode · practice run, not event data</div>' : ''}
    ${n ? `<div class="prog" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="${TOTAL()}" aria-valuenow="${n}"><i style="width:${(n / TOTAL() * 100).toFixed(0)}%"></i></div>` : ''}
    <main class="${hero ? 'hero' : ''}">${inner}</main>`;
}

const screens = {
  welcome: () => frame(`
    <p class="eyebrow">Free skin read · about 3 minutes</p>
    <h1 tabindex="-1">Meet your <em>K-beauty</em> match.</h1>
    <p class="lede">Answer a few quick questions, take a face scan, and we’ll point you to the products on our shelf that fit your skin.</p>
    <ol class="how">
      <li><b>1</b><span>Five quick questions<small>Tap to answer, no typing</small></span></li>
      <li><b>2</b><span>AI face scan<small>Scores 15 skin areas in seconds</small></span></li>
      <li><b>3</b><span>Your picks<small>Try them at the shelf, samples on us</small></span></li>
    </ol>
    <div class="actions"><button type="button" class="btn" data-go>Let’s go</button></div>
    <p class="err" role="alert">${esc(S.err)}</p>
    <p class="fine">Cosmetic guidance only, not medical advice.</p>`, { hero: true }),

  consent: () => {
    const ready = CONSENTS.every(([k]) => S.consent[k]);
    const item = ([k, t, d], opt) => `<button type="button" class="check${opt ? ' opt' : ''}" role="checkbox" aria-checked="${S.consent[k]}" data-c="${k}"><span class="box">${CHECK}</span><span><b>${t}</b><span class="d">${d}</span></span></button>`;
    return frame(`
      <h1 tabindex="-1">First, your okay.</h1>
      <p class="lede">Here’s what we collect and why. Check each box to continue.</p>
      <div class="checks">${CONSENTS.map(c => item(c)).join('')}</div>
      <p class="tagline">Optional</p>
      <div class="checks">${item(['marketing_email', 'Email me K-beauty news and offers', 'From K-SYNC only. Unsubscribe anytime.'], true)}</div>
      <details><summary>How we handle your data</summary><ul>
        <li>You go by a nickname. We don’t ask for your real name or phone number.</li>
        <li>Your face photo is used for the skin analysis and isn’t kept afterward.</li>
        <li>Your nickname, age and email are stored separately from your skin and product activity.</li>
        <li>Brand reports only include totals, and groups smaller than 5 people are merged.</li>
        <li>Want your info deleted? Tell any K-SYNC staff member and we’ll remove it.</li>
        <li>Notice version ${esc(cfg.consent_version)}</li></ul></details>
      <div class="actions">
        ${ready ? '' : '<button type="button" class="btn ghost" data-all>Check all three required</button>'}
        <button type="button" class="btn" data-agree ${ready && !S.busy ? '' : 'disabled'}>Agree and continue</button>
        <button type="button" class="link" data-decline>No thanks, I’ll skip the scan</button>
      </div><p class="err" role="alert">${esc(S.err)}</p>`);
  },

  profile: () => frame(`
    <h1 tabindex="-1">Nice to meet you.</h1>
    <p class="lede">Just the basics, so your results make sense.</p>
    <form novalidate autocomplete="off">
      <label class="field"><span>What should we call you?</span><input name="nickname" maxlength="30" autocomplete="off" autocapitalize="words" placeholder="A nickname is perfect" value="${esc(S.profile.nickname)}"><small>No real name needed.</small></label>
      <label class="field"><span>Your age</span><input name="age" class="short" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" placeholder="e.g. 29" value="${esc(S.profile.age)}"></label>
      <div class="field"><span id="g-label">Gender</span><div class="opts g2" role="group" aria-labelledby="g-label">${GENDERS.map(([v, l]) => `<button type="button" class="o" data-g="${v}" aria-pressed="${S.profile.gender === v}">${l}</button>`).join('')}</div></div>
      <label class="field"><span>Email ${cfg.email_required ? '' : '<span style="font-weight:400;color:var(--muted)">(optional)</span>'}</span><input name="email" type="email" inputmode="email" maxlength="160" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="you@example.com" value="${esc(S.profile.email)}">
        <small>We’ll use it to send your skin results and picks after the pop-up${S.consent.marketing_email ? ', plus the K-beauty updates you signed up for' : '. No marketing emails unless you opted in'}. ${cfg.email_required ? '' : 'Leave it blank to skip.'}</small></label>
      <div class="actions two"><button type="button" class="btn ghost" data-back>Back</button><button class="btn" ${S.busy ? 'disabled' : ''}>Continue</button></div>
      <p class="err" role="alert">${esc(S.err)}</p>
    </form>`),

  survey: () => {
    const Q = cfg.survey[S.q], multi = Q.type === 'multi', v = S.answers[Q.key], picked = multi ? v || [] : v ? [v] : [];
    const full = multi && picked.length >= Q.max && !picked.includes(Q.exclusive);
    return frame(`
      <p class="step">Question ${S.q + 1} of ${cfg.survey.length}</p>
      <h1 tabindex="-1">${esc(Q.title)}</h1>
      <p class="lede">${esc(Q.hint || '')}</p>
      <div class="opts ${Q.options.length > 5 ? 'g2 wide' : ''}" role="group" aria-label="${esc(Q.title)}">${Q.options.map(o => `<button type="button" class="o${full && !picked.includes(o.value) && o.value !== Q.exclusive ? ' dim' : ''}" data-v="${o.value}" aria-pressed="${picked.includes(o.value)}">${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</button>`).join('')}</div>
      <p class="count">${esc(S.note || (multi && Q.max > 1 && !Q.exclusive ? `${picked.length} of ${Q.max} picked` : ''))}</p>
      <div class="actions two"><button type="button" class="btn ghost" data-back>Back</button><button type="button" class="btn" data-next ${picked.length && !S.busy ? '' : 'disabled'}>${S.q === cfg.survey.length - 1 ? 'Finish' : 'Next'}</button></div>
      <p class="err" role="alert">${esc(S.err)}</p>`);
  },

  handoff: () => frame(`
    <p class="step">Last step</p>
    <h1 tabindex="-1">Questions done. <em>Scan time.</em></h1>
    <p class="lede">${S.handoff?.mode === 'staff' ? 'Show this code to our staff and they’ll get your face scan started.' : 'Next, a quick face scan reads 15 areas of your skin. It takes a few seconds.'}</p>
    <div class="code"><span>Your code</span><b>${esc(S.sess.code)}</b><small>Our staff uses this for your samples. No name needed.</small></div>
    <div class="actions">${S.handoff?.mode === 'staff' ? '<button type="button" class="btn" data-finish>I’m all set</button>' : `<button type="button" class="btn" data-scan ${S.busy ? 'disabled' : ''}>Start my face scan</button>`}</div>
    <p class="err" role="alert">${esc(S.err)}</p>`),

  done: () => {
    const st = S.scan?.scan_status, ok = st === 'completed', failed = st === 'failed';
    return frame(`
      <h1 tabindex="-1">${ok ? 'You’re <em>all set.</em>' : failed ? 'That scan didn’t go through.' : 'Getting your results…'}</h1>
      <p class="lede">${ok ? (S.scan.recommended ? 'Your skin read and picks are ready. Show this code at the shelf to try them.' : 'Your skin read is in. Show this code to our staff for your picks.')
        : failed ? 'Your answers are saved, so you won’t have to start over. Let’s try the scan again.' : 'Hang tight, this usually takes a few seconds.'}</p>
      <div class="code"><span>Your code</span><b>${esc(S.sess.code)}</b><small>Show this to our staff for samples.</small></div>
      ${ok || failed ? '' : '<p class="wait"><span class="dot"></span>Waiting for the scan to finish</p>'}
      <div class="actions">${ok ? '<button type="button" class="btn" data-finish>Done</button>' : `<button type="button" class="btn${failed ? '' : ' ghost'}" data-rescan>${failed ? 'Try the scan again' : 'Open the scan again'}</button><button type="button" class="link" data-finish>Finish without a scan</button>`}</div>
      <p class="err" role="alert">${esc(S.err)}</p>`);
  },

  bye: () => frame(`<h1 tabindex="-1">${esc(S.bye.title)}</h1><p class="lede">${esc(S.bye.text)}</p><div class="actions"><button type="button" class="btn" data-home>Back to start</button></div>`, { hero: true }),
};

function render({ focus = false } = {}) {
  app.innerHTML = screens[S.screen]();
  bind();
  if (focus) { window.scrollTo(0, 0); $('h1', app)?.focus({ preventScroll: true }); }
}
function show(screen) { clearInterval(pollTimer); S.screen = screen; S.err = ''; S.note = ''; S.busy = false; render({ focus: true }); if (screen === 'done') poll(); }
const fail = msg => { S.busy = false; S.err = msg; render(); };

// 다음 방문객을 위해 화면 · 쿠키 · 메모리의 입력값을 모두 지운다
async function reset(reason = 'reset', bye = null) {
  clearInterval(pollTimer); idleSheet?.remove(); idleSheet = null;
  if (reason) await call('/v/onboarding/reset', { reason });
  S = fresh();
  history.replaceState(null, '', location.pathname);
  if (bye) { S.bye = bye; show('bye'); setTimeout(() => S.screen === 'bye' && show('welcome'), 9000); } else show('welcome');
}
const expired = () => reset(null, { title: 'Let’s start fresh.', text: 'That session timed out. Tap below to begin again.' });

async function goScan() {
  S.busy = true; render();
  const r = await call('/v/onboarding/handoff', {});
  if (sessionLost(r)) return expired();
  if (!r.ok) return fail(OFFLINE);
  S.handoff = r;
  if (r.url) { location.href = r.url; return; }
  show('handoff');
}

function poll() {
  const tick = async () => {
    const st = await call('/v/onboarding/state', null, 'GET');
    if (S.screen !== 'done') return;
    if (st.ok && !st.active) return expired();
    if (!st.ok) return;
    const changed = st.scan_status !== S.scan?.scan_status || st.recommended !== S.scan?.recommended;
    S.scan = st;
    if (changed) render();
    if (st.scan_status === 'completed' && st.recommended) clearInterval(pollTimer);
  };
  tick(); pollTimer = setInterval(tick, 2500);
}

function bind() {
  const on = (sel, fn, ev = 'click') => $$(sel, app).forEach(el => el.addEventListener(ev, e => fn(el, e)));
  on('[data-restart]', () => reset('reset'));
  on('[data-home]', () => show('welcome'));
  on('[data-finish]', () => reset('done', { title: 'Thanks for stopping by!', text: 'Enjoy the pop-up. This screen is clearing for the next guest.' }));

  on('[data-go]', async () => {
    const r = await call('/v/onboarding/start', {});
    if (!r.ok) return fail('We couldn’t get started. Check the connection and tap again.');
    S.sess = r; show('consent');
  });

  on('[data-c]', el => { S.consent[el.dataset.c] = !S.consent[el.dataset.c]; S.err = ''; render(); });
  on('[data-all]', () => { CONSENTS.forEach(([k]) => { S.consent[k] = true; }); render(); });
  on('[data-agree]', async () => {
    S.busy = true; render();
    const r = await call('/v/onboarding/consent', S.consent);
    if (sessionLost(r)) return expired();
    if (!r.ok) return fail(OFFLINE);
    show('profile');
  });
  on('[data-decline]', async () => {
    await call('/v/onboarding/decline', {});
    reset(null, { title: 'No problem at all.', text: 'Nothing was saved. You’re welcome to browse the shelf, and our staff is happy to help.' });
  });

  const keep = () => { const f = $('form', app); if (f) for (const k of ['nickname', 'age', 'email']) S.profile[k] = f.elements[k].value; };
  on('[data-g]', el => { keep(); S.profile.gender = el.dataset.g; S.err = ''; render(); });
  on('form', async (el, e) => {
    e.preventDefault(); keep();
    const p = S.profile, age = Number.parseInt(p.age, 10);
    if (!p.nickname.trim()) return fail('Add a nickname so we know what to call you.');
    if (!/^\d{1,3}$/.test(p.age.trim()) || age < 1 || age > 120) return fail('Enter your age as a number.');
    if (!p.gender) return fail('Pick a gender option. “Prefer not to say” works too.');
    if (!p.email.trim() && cfg.email_required) return fail('Add your email so we can send your results.');
    if (p.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.email.trim())) return fail(cfg.email_required ? 'That email doesn’t look right. Give it another look.' : 'That email doesn’t look right. Fix it or leave it blank.');
    S.busy = true; S.err = ''; render();
    const r = await call('/v/onboarding/profile', p);
    if (sessionLost(r)) return expired();
    if (r.error === 'under_age') return reset(null, { title: 'Thanks for stopping by!', text: `The face scan is for guests ${r.min_age} and older, and nothing you entered was saved. Our staff would love to walk you through the shelf instead.` });
    if (!r.ok) return fail(r.status ? 'Please check your answers and try again.' : OFFLINE);
    S.q = Math.max(0, cfg.survey.findIndex(Q => S.answers[Q.key] == null)); show('survey');
  }, 'submit');

  on('[data-back]', () => {
    if (S.screen === 'profile') { keep(); return show('consent'); }
    if (S.q === 0) return show('profile');
    S.q--; show('survey');
  });

  const saveAnswer = async () => {
    const Q = cfg.survey[S.q];
    S.busy = true; S.err = ''; render();
    const r = await call('/v/onboarding/survey', { question: Q.key, answer: S.answers[Q.key] });
    if (sessionLost(r)) return expired();
    if (!r.ok) return fail(OFFLINE);
    if (S.q < cfg.survey.length - 1) { S.q++; return show('survey'); }
    if (!r.complete) { S.q = cfg.survey.findIndex(x => !r.answered.includes(x.key)); return show('survey'); }
    S.handoff = null; show('handoff');
  };
  on('[data-v]', el => {
    const Q = cfg.survey[S.q], v = el.dataset.v;
    S.note = '';
    if (Q.type === 'single') { S.answers[Q.key] = v; return saveAnswer(); }   // 하나만 고르는 질문은 누르면 바로 다음으로
    let list = S.answers[Q.key] || [];
    if (list.includes(v)) list = list.filter(x => x !== v);
    else if (v === Q.exclusive) list = [v];
    else { list = list.filter(x => x !== Q.exclusive); if (list.length >= Q.max) S.note = `Up to ${Q.max}. Tap one you picked to swap it out.`; else list = [...list, v]; }
    S.answers[Q.key] = list; S.err = ''; render();
  });
  on('[data-next]', saveAnswer);

  on('[data-scan]', goScan);
  on('[data-rescan]', goScan);
}

// 자리를 비우면 다음 방문객에게 앞사람 화면이 보이지 않도록 초기화한다
function watchIdle() {
  const touch = () => { lastTouch = Date.now(); };
  for (const ev of ['pointerdown', 'keydown', 'input']) document.addEventListener(ev, touch, { passive: true });
  setInterval(() => {
    if (['welcome', 'bye'].includes(S.screen) || document.hidden) { lastTouch = Date.now(); return; }
    const idle = (Date.now() - lastTouch) / 1000, left = Math.ceil(cfg.idle_seconds + 20 - idle);
    if (idle < cfg.idle_seconds) { if (idleSheet) { idleSheet.remove(); idleSheet = null; } return; }
    if (left <= 0) return reset('idle');
    if (!idleSheet) {
      idleSheet = document.createElement('div'); idleSheet.className = 'sheet'; idleSheet.setAttribute('role', 'alertdialog');
      idleSheet.innerHTML = '<div><h2>Still there?</h2><p>This screen will clear in <b data-left></b> seconds to keep your info private.</p><button type="button" class="btn">I’m still here</button></div>';
      document.body.append(idleSheet);
      $('button', idleSheet).onclick = () => { touch(); idleSheet.remove(); idleSheet = null; };
    }
    $('[data-left]', idleSheet).textContent = left;
  }, 1000);
}

async function init() {
  S = fresh();
  try { cfg = await (await fetch('/v/onboarding/config')).json(); }
  catch { app.innerHTML = '<main class="hero" style="padding:24px"><h1>We’re offline for a moment.</h1><p class="lede">Please ask our booth staff for help.</p></main>'; return setTimeout(init, 4000); }
  const back = new URLSearchParams(location.search).has('done');
  history.replaceState(null, '', location.pathname);   // 주소에 남은 값은 지운다
  const st = await call('/v/onboarding/state', null, 'GET');
  watchIdle();
  if (!st.ok || !st.active) return show('welcome');
  // 새로고침했거나 스캔에서 돌아온 경우: 끝낸 단계 다음부터 잇는다. 이미 입력한 개인정보는 다시 불러오지 않는다.
  S.sess = st;
  if (back || st.scan_status === 'completed' || st.scan_status === 'failed') { S.scan = st; return show('done'); }
  if (!st.consent) return show('consent');
  if (!st.profile) return show('profile');
  if (!st.survey) { S.q = Math.max(0, cfg.survey.findIndex(Q => !st.answered.includes(Q.key))); return show('survey'); }
  show('handoff');
}
// 뒤로 가기로 예전 화면이 그대로 되살아나는 것을 막는다
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
init();
