// 방문객 입력 화면(/start/)의 API. 단계가 끝날 때마다 저장하므로 중간에 나가도 앞 단계는 남는다.
// 브라우저에는 세션을 가리키는 쿠키만 두고, 이미 입력한 개인정보는 다시 내려보내지 않는다(다음 방문객에게 보이지 않게).
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { randomBytes } from 'node:crypto';
import { now } from './db.js';
import { SURVEY, SURVEY_VERSION, validAnswer } from './survey.js';
import { mockScan } from './mockscan.js';

export const STAGES = ['onboarding_started', 'consent_completed', 'profile_completed', 'survey_completed', 'scan_pending', 'scan_completed', 'recommendation_completed', 'experience_completed'];
export const CONSENT_ITEMS = ['privacy', 'face_analysis', 'brand_report', 'marketing_email'];
const REQUIRED = CONSENT_ITEMS.slice(0, 3);
const GENDER_MAP = { woman: 'female', man: 'male', nonbinary: 'other', prefer_not: null };
const ageBand = n => (n < 20 ? '10s' : n < 30 ? '20s' : n < 40 ? '30s' : n < 50 ? '40s' : '50+');

// 세션이 어디까지 왔는지. 부스 앱이 만든 세션은 입력 단계 없이 스캔부터 채워진다.
export function stagesOf(s, n = {}) {
  const hasRecs = !!s.rec_at || n.recs > 0;
  const reached = {
    onboarding_started: true, consent_completed: !!s.consent, profile_completed: !!s.profile_at, survey_completed: !!s.survey_at,
    scan_pending: !!(s.handoff_at || s.read_at), scan_completed: !!s.read_at, recommendation_completed: !!s.read_at && hasRecs,
    // 체험 완료 = 추천까지 받고, 샘플 · 구매 · 반응 기록이 있거나 방문객이 마지막 화면에서 Done을 누른 경우
    experience_completed: !!s.read_at && hasRecs && (n.acts > 0 || s.end_reason === 'done'),
  };
  const current = [...STAGES].reverse().find(k => reached[k]);
  const flag = !s.read_at && s.scan_status === 'failed' ? 'scan_failed' : s.end_reason === 'declined' ? 'declined' : s.end_reason === 'under_age' ? 'under_age'
    : s.ended_at && current !== 'experience_completed' ? 'left_early' : null;
  return { current, reached, flag };
}

export function registerOnboarding(app, { q, mode, publicUrl, body, bad, isHttps, newCode, liveSession, saveRead, saveRecs, visibleProducts }) {
  const cookie = c => ({ httpOnly: true, sameSite: 'Lax', maxAge: 6 * 3600, path: '/', secure: isHttps(c) });
  const current = c => { const id = getCookie(c, 'ks_onb'); return id ? q.get("SELECT * FROM sessions WHERE id = ? AND source = 'onboarding' AND ended_at IS NULL", id) : null; };
  const end = (s, reason) => q.run('UPDATE sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', now(), reason, s.id);
  const forget = c => { deleteCookie(c, 'ks_onb', { path: '/' }); deleteCookie(c, 'ks_sid', { path: '/' }); };
  const answersOf = id => Object.fromEntries(q.all('SELECT question, answer FROM survey_answers WHERE session_id = ?', id).map(r => [r.question, JSON.parse(r.answer)]));
  const noSession = c => bad(c, 'no_session', 409);

  // 스캔 서비스로 넘길 주소. 세션 ID · 방문객 ID · 코드 · 돌아올 주소를 붙인다.
  const scanTarget = (c, s) => {
    const params = { session_id: s.id, visitor_id: s.visitor_id, code: s.code, env: s.env, return_url: `${publicUrl(c)}/start/?done=1` };
    const base = (q.setting('scan_url') || '').trim();
    if (base) {
      try {
        if (/\{\w+\}/.test(base)) return { mode: 'external', url: new URL(base.replace(/\{(\w+)\}/g, (m, k) => encodeURIComponent(params[k] ?? ''))).toString() };
        const u = new URL(base);
        for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
        return { mode: 'external', url: u.toString() };
      } catch { /* 주소가 잘못 적혀 있으면 아래 기본 동작으로 */ }
    }
    return s.env === 'test' ? { mode: 'mock', url: '/start/mock-scan.html?' + new URLSearchParams(params) } : { mode: 'staff', url: null };
  };

  app.get('/v/onboarding/config', c => {
    const S = q.settings();
    return c.json({ event_name: S.event_name, mode: mode(), consent_version: S.consent_version, survey_version: SURVEY_VERSION, min_age: Number(S.min_age) || 18,
      email_required: S.email_required === '1', idle_seconds: Math.max(30, Number(S.idle_seconds) || 120),
      survey: SURVEY.map(({ ko, ...Q }) => ({ ...Q, options: Q.options.map(({ ko, ...o }) => o) })) });
  });

  // 지금 이 기기에서 진행 중인 세션의 단계만 알려 준다. 닉네임 · 이메일 같은 입력값은 돌려주지 않는다.
  app.get('/v/onboarding/state', c => {
    const s = current(c);
    if (!s) return c.json({ active: false });
    const recs = q.get('SELECT count(*) AS n FROM recommendations WHERE session_id = ?', s.id).n;
    return c.json({ active: true, session_id: s.id, visitor_id: s.visitor_id, code: s.code, env: s.env, consent: !!s.consent, profile: !!s.profile_at,
      answered: Object.keys(answersOf(s.id)), survey: !!s.survey_at, handoff: !!s.handoff_at, scan_status: s.read_at ? 'completed' : s.scan_status, recommended: recs > 0 });
  });

  app.post('/v/onboarding/start', async c => {
    const prev = current(c);
    if (prev) end(prev, 'replaced');
    const env = mode(), id = randomBytes(9).toString('hex'), vid = 'v_' + randomBytes(8).toString('hex'), code = newCode(env), ts = now();
    q.tx(() => {
      q.run('INSERT INTO visitors(id, env, created_at) VALUES(?,?,?)', vid, env, ts);
      q.run("INSERT INTO sessions(id, code, env, started_at, device, consent, consent_version, visitor_id, source, survey_version) VALUES(?,?,?,?,?,0,?,?,'onboarding',?)", id, code, env, ts, 'onboarding-web', q.setting('consent_version'), vid, SURVEY_VERSION);
    });
    deleteCookie(c, 'ks_sid', { path: '/' });
    setCookie(c, 'ks_onb', id, cookie(c));
    return c.json({ ok: true, visitor_id: vid, session_id: id, code, env });
  });

  app.post('/v/onboarding/consent', async c => {
    const s = current(c), b = await body(c);
    if (!s) return noSession(c);
    if (!REQUIRED.every(k => b[k] === true)) return bad(c, 'required_consents_missing');
    const version = q.setting('consent_version'), ts = now();
    q.tx(() => {
      q.run('DELETE FROM consents WHERE session_id = ?', s.id);
      for (const k of CONSENT_ITEMS) q.run('INSERT INTO consents(session_id, visitor_id, env, item, granted, version, ts) VALUES(?,?,?,?,?,?,?)', s.id, s.visitor_id, s.env, k, b[k] === true ? 1 : 0, version, ts);
      q.run('UPDATE sessions SET consent = 1, consent_at = ?, consent_version = ? WHERE id = ?', ts, version, s.id);
      q.run('UPDATE visitors SET marketing_opt_in = ?, updated_at = ? WHERE id = ?', b.marketing_email === true ? 1 : 0, ts, s.visitor_id);
    });
    setCookie(c, 'ks_sid', s.id, { ...cookie(c), maxAge: 86400 });   // 이후 제품 QR 스캔 · 상세 조회가 이 방문객과 이어진다
    return c.json({ ok: true, consent_version: version, consent_at: ts });
  });

  app.post('/v/onboarding/decline', c => {
    const s = current(c);
    if (s) { end(s, 'declined'); q.run('INSERT INTO declines(ts, env) VALUES(?, ?)', now(), s.env); }
    forget(c);
    return c.json({ ok: true });
  });

  app.post('/v/onboarding/profile', async c => {
    const s = current(c), b = await body(c);
    if (!s) return noSession(c);
    if (!s.consent) return bad(c, 'consent_required', 409);
    const nickname = String(b.nickname ?? '').trim().slice(0, 30), age = Number.parseInt(b.age, 10), email = String(b.email ?? '').trim().toLowerCase().slice(0, 160);
    const minAge = Number(q.setting('min_age')) || 18;
    if (!nickname) return bad(c, 'nickname_required');
    if (!Number.isInteger(age) || age < 1 || age > 120) return bad(c, 'age_invalid');
    if (!(b.gender in GENDER_MAP)) return bad(c, 'gender_required');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad(c, 'email_invalid');
    if (!email && q.setting('email_required') === '1') return bad(c, 'email_required');
    if (age < minAge) {   // 기준 나이 미만이면 입력값을 저장하지 않고 체험을 끝낸다
      end(s, 'under_age'); forget(c);
      return c.json({ error: 'under_age', min_age: minAge }, 403);
    }
    const ts = now();
    q.tx(() => {
      // 이메일이 없으면 수신 동의는 쓸 수 없으므로 꺼 둔다
      q.run('UPDATE visitors SET nickname = ?, age = ?, email = ?, marketing_opt_in = CASE WHEN ? THEN marketing_opt_in ELSE 0 END, updated_at = ? WHERE id = ?', nickname, age, email || null, email ? 1 : 0, ts, s.visitor_id);
      q.run('UPDATE sessions SET gender = ?, gender_self = ?, self_age_group = ?, profile_at = ? WHERE id = ?', GENDER_MAP[b.gender], b.gender, ageBand(age), ts, s.id);
    });
    return c.json({ ok: true });
  });

  app.post('/v/onboarding/survey', async c => {
    const s = current(c), b = await body(c);
    if (!s) return noSession(c);
    if (!s.consent) return bad(c, 'consent_required', 409);
    const answer = validAnswer(b.question, b.answer);
    if (answer == null) return bad(c, 'answer_invalid');
    const ts = now();
    q.run('INSERT INTO survey_answers(session_id, env, question, answer, ts) VALUES(?,?,?,?,?) ON CONFLICT(session_id, question) DO UPDATE SET answer = excluded.answer, ts = excluded.ts', s.id, s.env, b.question, JSON.stringify(answer), ts);
    const answered = Object.keys(answersOf(s.id)), complete = SURVEY.every(Q => answered.includes(Q.key));
    if (complete && !s.survey_at) q.run('UPDATE sessions SET survey_at = ? WHERE id = ?', ts, s.id);
    return c.json({ ok: true, answered, complete });
  });

  app.post('/v/onboarding/handoff', c => {
    const s = current(c);
    if (!s) return noSession(c);
    if (!s.survey_at) return bad(c, 'survey_required', 409);
    if (!s.read_at) q.run("UPDATE sessions SET handoff_at = ifnull(handoff_at, ?), scan_status = 'pending', scan_error = NULL WHERE id = ?", now(), s.id);
    return c.json({ ok: true, code: s.code, session_id: s.id, visitor_id: s.visitor_id, ...scanTarget(c, s) });
  });

  app.post('/v/onboarding/reset', async c => {
    const s = current(c), b = await body(c);
    if (s) end(s, ['done', 'idle'].includes(b.reason) ? b.reason : 'reset');
    forget(c);
    return c.json({ ok: true });
  });

  // 모의 스캔(리허설 전용). 실제 스캔 서비스가 부르는 것과 같은 저장 함수를 타므로 방문객 기록 · 리포트에 같은 방식으로 반영된다.
  app.post('/v/mock-scan', async c => {
    const b = await body(c), s = liveSession(b.session_id);
    if (!s) return bad(c, 'unknown session', 404);
    if (s.env !== 'test') return bad(c, 'mock scan is only available for test sessions', 403);
    if (b.outcome === 'fail') {
      if (!s.read_at) q.run("UPDATE sessions SET scan_status = 'failed', scan_error = 'MOCK: simulated failure' WHERE id = ?", s.id);
      return c.json({ ok: true, scan_status: 'failed' });
    }
    const m = mockScan(answersOf(s.id), visibleProducts());
    const read = saveRead(s, m.read), recs = saveRecs(q.get('SELECT * FROM sessions WHERE id = ?', s.id), m.recommendations, c);
    return c.json({ ok: true, scan_status: 'completed', top_axis: read.top_axis, saved: recs.saved, payload: m });
  });
}
