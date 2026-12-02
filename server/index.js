import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { cors } from 'hono/cors';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { openDb, now, hashPassword, checkPassword } from './db.js';
import { overview, productsTable, brandReport, reportCsv, loadFacts } from './metrics.js';
import { seedTest, clearTest } from './testdata.js';
import { productPage, notFoundPage } from './visitor.js';
import { registerOnboarding, stagesOf, STAGES } from './onboarding.js';
import { SURVEY, surveyLabel } from './survey.js';
import { AXIS_KEYS, AGE_GROUPS, GENDERS, REACTIONS, FEEDBACK_KINDS } from '../public/shared/labels.js';

// 기존 K-SYNC 읽기의 항목 가중치. 부스 앱이 1순위 항목을 보내지 않았을 때만, 같은 규칙(가중치 × 부족분)으로 채운다.
const AXIS_WEIGHT = { hydration: .11, barrier: .11, redness: .09, texture: .08, brightness: .08, pores: .07, oiliness: .07, elasticity: .05, eye: .05, pigmentation: .07, wrinkles: .07, dark_circles: .04, puffiness: .03, blemishes: .04, congestion: .04 };
const topAxisOf = s => Object.keys(AXIS_WEIGHT).filter(k => s[k] != null).map(k => [k, AXIS_WEIGHT[k] * (100 - s[k])]).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ageGroupOf = v => {
  if (v == null || v === '') return null;
  const n = parseInt(String(v).match(/\d+/)?.[0] ?? '', 10);
  if (Number.isNaN(n)) return /teen/i.test(String(v)) ? '10s' : null;
  return n < 20 ? '10s' : n < 30 ? '20s' : n < 40 ? '30s' : n < 50 ? '40s' : '50+';
};
const clean = (v, max = 300) => (v == null ? null : String(v).trim().slice(0, max) || null);
const int = (v, d = null) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.trunc(Number(v)) : d);
const num = (v, d = null) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
const isoOrNow = v => { const t = Date.parse(v); return typeof v === 'string' && Number.isFinite(t) && t <= Date.now() + 300000 ? new Date(t).toISOString() : now(); };
const slug = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export function createApp(q = openDb()) {
  const app = new Hono();
  const mode = () => q.setting('mode') === 'live' ? 'live' : 'test';
  const publicUrl = c => (process.env.PUBLIC_URL || new URL(c.req.url).origin).replace(/\/$/, '');
  const productByCode = code => q.get('SELECT p.*, b.name AS brand_name, b.code AS brand_code, b.is_test AS brand_test FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.code = ? AND p.active = 1 AND b.active = 1', slug(code));
  const productById = id => q.get('SELECT p.*, b.name AS brand_name, b.code AS brand_code, b.is_test AS brand_test FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.id = ?', int(id, -1));
  // 테스트 브랜드의 제품 기록은 항상 테스트 쪽에 쌓여 실전 집계에 섞이지 않는다
  const envFor = (product, session) => (product?.brand_test ? 'test' : session?.env || mode());
  const body = async c => { try { return await c.req.json(); } catch { return {}; } };
  // 영문 사유(연동 API)에는 기계가 읽을 code와 재시도 가능 여부를 함께 준다
  const bad = (c, msg, status = 400) => c.json(/^[\x20-\x7e]+$/.test(msg) ? { error: msg, code: msg.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''), retryable: status >= 500 || status === 429 } : { error: msg }, status);
  const isHttps = c => new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';

  app.onError((err, c) => { console.error(err); return c.json({ error: '서버 오류가 발생했습니다.' }, 500); });

  /* ── 부스 앱 → 수집 API (연동 키 필요) ─────────────────────────────── */
  app.use('/api/ingest/*', cors({ origin: '*', allowHeaders: ['content-type', 'x-ksync-key'], allowMethods: ['GET', 'POST', 'OPTIONS'] }));
  app.use('/api/ingest/*', async (c, next) => {
    if (c.req.header('x-ksync-key') !== q.setting('ingest_key')) return bad(c, 'invalid ingest key', 401);
    await next();
  });
  // 같은 Idempotency-Key로 다시 온 요청은 처리하지 않고 처음 응답을 그대로 돌려준다
  app.use('/api/ingest/*', async (c, next) => {
    const key = c.req.method === 'POST' ? clean(c.req.header('idempotency-key'), 120) : null;
    if (!key) return next();
    const path = new URL(c.req.url).pathname;
    const hash = createHash('sha256').update(await c.req.text()).digest('hex');
    const hit = q.get('SELECT status, response, body_hash FROM idempotency WHERE key = ? AND path = ?', key, path);
    if (hit && hit.body_hash && hit.body_hash !== hash) return bad(c, 'idempotency key reused with a different payload', 409);
    if (hit) return c.body(hit.response, hit.status, { 'content-type': 'application/json', 'idempotent-replay': 'true' });
    await next();
    if (c.res.status < 500) {
      q.run('INSERT OR IGNORE INTO idempotency(key, path, body_hash, status, response, created_at) VALUES(?,?,?,?,?,?)', key, path, hash, c.res.status, await c.res.clone().text(), now());
      q.run('DELETE FROM idempotency WHERE created_at < ?', new Date(Date.now() - 2 * 864e5).toISOString());
    }
  });

  app.get('/api/ingest/catalog', c => c.json({
    mode: mode(),
    products: q.all('SELECT p.id, p.code, p.name, p.volume, p.price_usd, p.shelf_cell, p.role_axes, p.key_ingredients, p.brand_id, b.code AS brand_code, b.name AS brand, b.is_test FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.active = 1 AND b.active = 1')
      .filter(p => mode() === 'test' || !p.is_test).map(p => ({ ...p, qr_url: `${publicUrl(c)}/q/${p.code}` })),
  }));

  const newCode = env => {
    let code;
    do { code = Array.from(randomBytes(4), x => CODE_ALPHABET[x % CODE_ALPHABET.length]).join(''); }
    while (q.get('SELECT 1 FROM sessions WHERE code = ? AND env = ?', code, env));
    return code;
  };
  app.post('/api/ingest/session', async c => {
    const b = await body(c);
    const env = b.test ? 'test' : mode();
    if (b.consent !== true) { q.run('INSERT INTO declines(ts, env) VALUES(?, ?)', now(), env); return c.json({ ok: true, session_id: null, code: null }); }
    const id = randomBytes(9).toString('hex'), code = newCode(env);
    const gender = GENDERS.includes(b.gender) ? b.gender : null;   // 성별은 고객이 직접 고른 값만 받는다
    q.run('INSERT INTO sessions(id, code, env, started_at, device, consent, consent_version, gender) VALUES(?,?,?,?,?,1,?,?)', id, code, env, now(), clean(b.device, 40), q.setting('consent_version'), gender);
    return c.json({ ok: true, session_id: id, code, env });
  });

  const liveSession = id => (typeof id === 'string' ? q.get('SELECT * FROM sessions WHERE id = ? AND consent = 1', id) : null);

  // 실전 세션에는 모의(mock) 결과를 받지 않는다
  const mockInLive = (s, b) => s.env === 'live' && [b.schema_version, b.model_version, b.algorithm_version].some(v => /^mock/i.test(String(v ?? '')));
  // 얼굴 분석 결과 저장. 같은 세션으로 다시 보내면 덮어쓰므로 재시도해도 결과가 같다. 이미지 항목은 받아도 저장하지 않는다.
  const saveRead = (s, b) => {
    const scores = {};
    for (const k of AXIS_KEYS) { const v = b.scores?.[k]?.value ?? b.scores?.[k]; if (Number.isFinite(Number(v)) && v != null) scores[k] = Math.max(0, Math.min(100, Math.round(Number(v)))); }
    if (!Object.keys(scores).length) return null;
    const seen = new Set();
    const concerns = [b.concerns, b.priority_concerns].find(Array.isArray)?.map((x, i) => ({ axis: typeof x === 'string' ? x : x?.axis ?? x?.metric, priority: int(x?.priority ?? x?.rank, i + 1) })) ?? [];
    const ranked = concerns
      .filter(x => AXIS_KEYS.includes(x.axis) && !seen.has(x.axis) && seen.add(x.axis)).sort((x, y) => x.priority - y.priority).map(x => x.axis);
    const top = AXIS_KEYS.includes(b.top_axis) ? b.top_axis : ranked[0] || topAxisOf(scores);
    // 성별은 고객이 직접 고른 값만 쓴다. 방문객 입력 화면에서 받은 값은 분석 서비스가 바꾸지 못한다.
    const gender = s.source === 'onboarding' ? s.gender : GENDERS.includes(b.gender) ? b.gender : s.gender;
    q.tx(() => {
      q.run('DELETE FROM session_scores WHERE session_id = ?', s.id);
      for (const [k, v] of Object.entries(scores)) q.run('INSERT INTO session_scores(session_id, axis, score) VALUES(?,?,?)', s.id, k, v);
      q.run("UPDATE sessions SET age_group = ?, skin_type = ?, top_axis = ?, sync_score = ?, is_sample_read = ?, gender = ?, read_at = ?, concerns = ?, scan_schema_version = ?, scan_model_version = ?, scan_status = 'completed', scan_error = NULL WHERE id = ?",
        ageGroupOf(b.ai_age_range ?? b.estimated_age_band ?? b.age_range), clean(b.skin_type, 30), top, int(b.sync_score), b.sample ? 1 : 0, gender, isoOrNow(b.analyzed_at), ranked.length ? JSON.stringify(ranked) : null, clean(b.schema_version, 40), clean(b.model_version, 60), s.id);
    });
    return { ok: true, session_id: s.id, top_axis: top, concerns: ranked.length ? ranked : [top], scores_saved: Object.keys(scores).length };
  };
  app.post('/api/ingest/read', async c => {
    const b = await body(c), s = liveSession(b.session_id);
    if (!s) return bad(c, 'unknown session', 404);
    if (mockInLive(s, b)) return bad(c, 'mock data is not accepted for live sessions', 422);
    const r = saveRead(s, b);
    return r ? c.json(r) : bad(c, 'scores required');
  });

  // 추천 결과 저장. 제품은 CRM에 등록된 코드(또는 id)로만 받는다. 모르는 제품은 건너뛰고 응답에 알려 준다.
  const saveRecs = (s, b, c) => {
    const unknown = [], ts = isoOrNow(b.recommended_at);
    const find = it => {
      // product_id가 숫자면 CRM 제품 id, 아니면 제품 코드로 본다
      const p = it?.product_id != null && /^\d+$/.test(String(it.product_id)) ? productById(it.product_id) : productByCode(it?.product_code ?? it?.product_id);
      const brandOff = (it?.brand_code && slug(it.brand_code) !== p?.brand_code) || (it?.brand_id != null && (/^\d+$/.test(String(it.brand_id)) ? Number(it.brand_id) !== p?.brand_id : slug(it.brand_id) !== p?.brand_code));
      const why = !p || !p.active ? 'not_registered' : brandOff ? 'brand_mismatch' : s.env === 'live' && p.brand_test ? 'test_product_in_live' : null;
      if (why) unknown.push({ product_code: it?.product_code ?? null, product_id: it?.product_id ?? null, reason: why });
      return why ? null : p;
    };
    let saved = 0, savedEx = 0;
    q.tx(() => {
      q.run('DELETE FROM recommendations WHERE session_id = ?', s.id);
      q.run('DELETE FROM exclusions WHERE session_id = ?', s.id);
      const done = new Set();
      (Array.isArray(b.items) ? b.items : []).slice(0, 12).forEach((it, i) => {
        const p = find(it);
        if (!p || done.has(p.id)) return;
        done.add(p.id); saved++;
        // 사유가 여러 개면 첫 번째를 대표 사유(리포트의 추천 사유 분포)로 쓰고, 전체는 그대로 보관한다
        const reasons = (Array.isArray(it.reasons) ? it.reasons : []).slice(0, 6).map(r => ({ axis: r?.axis ?? r?.metric, score: int(r?.score), reason_code: clean(r?.reason_code, 40) })).filter(r => AXIS_KEYS.includes(r.axis));
        const axis = AXIS_KEYS.includes(it.reason_axis) ? it.reason_axis : reasons[0]?.axis ?? null;
        q.run('INSERT INTO recommendations(session_id, env, product_id, rank, reason_axis, reason_score, reason_text, reasons, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          s.id, s.env, p.id, int(it.rank, i + 1), axis, int(it.reason_score) ?? reasons.find(r => r.axis === axis)?.score ?? null, clean(it.reason_text, 400), reasons.length ? JSON.stringify(reasons) : null, ts);
      });
      (Array.isArray(b.excluded) ? b.excluded : Array.isArray(b.excluded_items) ? b.excluded_items : []).slice(0, 12).forEach(it => {
        const p = find(it);
        if (p) { savedEx++; q.run('INSERT INTO exclusions(session_id, env, product_id, reason_text, created_at) VALUES(?,?,?,?,?)', s.id, s.env, p.id, clean(it.reason_text, 400), ts); }
      });
      q.run('UPDATE sessions SET rec_at = ?, rec_algorithm_version = ?, rec_none_reason = ? WHERE id = ?', ts, clean(b.algorithm_version, 60), saved ? null : clean(b.no_recommendation_reason, 200), s.id);
    });
    return { ok: true, session_id: s.id, saved, excluded_saved: savedEx, unknown_products: unknown.map(u => u.product_code ?? String(u.product_id)), rejected: unknown, qr_base: `${publicUrl(c)}/q/`, session_code: s.code };
  };
  app.post('/api/ingest/recommendations', async c => {
    const b = await body(c), s = liveSession(b.session_id);
    if (!s) return bad(c, 'unknown session', 404);
    if (mockInLive(s, b)) return bad(c, 'mock data is not accepted for live sessions', 422);
    return c.json(saveRecs(s, b, c));
  });

  // 스캔 시작 · 실패 알림. 실패해도 앞에서 받은 동의 · 기본 정보 · 설문은 그대로 남는다.
  app.post('/api/ingest/scan-status', async c => {
    const b = await body(c), s = liveSession(b.session_id);
    if (!s) return bad(c, 'unknown session', 404);
    if (!['started', 'failed'].includes(b.status)) return bad(c, 'status must be started | failed');
    if (!s.read_at) q.run('UPDATE sessions SET scan_status = ?, scan_error = ?, handoff_at = ifnull(handoff_at, ?) WHERE id = ?', b.status, b.status === 'failed' ? clean([[b.stage, b.error_code ?? b.code].filter(Boolean).join('/'), b.message].filter(Boolean).join(': ') + (b.retryable === false ? ' (not retryable)' : ''), 200) : null, now(), s.id);
    return c.json({ ok: true, session_id: s.id, scan_status: s.read_at ? 'completed' : b.status });
  });

  // 스캔 서비스가 방문객의 설문 응답을 참고할 수 있게 돌려준다. 닉네임 · 이메일 · 정확한 나이는 넘기지 않는다.
  app.get('/api/ingest/session/:id', c => {
    const s = liveSession(c.req.param('id'));
    if (!s) return bad(c, 'unknown session', 404);
    return c.json({ session_id: s.id, visitor_id: s.visitor_id, code: s.code, env: s.env, source: s.source, stage: stagesOf(s).current,
      scan_status: s.scan_status, self_reported: { age_group: s.self_age_group, gender: s.gender },
      survey: Object.fromEntries(q.all('SELECT question, answer FROM survey_answers WHERE session_id = ?', s.id).map(r => [r.question, JSON.parse(r.answer)])), survey_version: s.survey_version });
  });

  const saveReaction = (session, product, value, source, staffId = null) =>
    q.run('INSERT INTO reactions(ts, env, session_id, product_id, value, source, staff_id) VALUES(?,?,?,?,?,?,?)', now(), envFor(product, session), session?.id ?? null, product.id, value, source, staffId);

  app.post('/api/ingest/reaction', async c => {
    const b = await body(c), s = liveSession(b.session_id), p = productByCode(b.product_code);
    if (!s || !p) return bad(c, 'unknown session or product', 404);
    if (!REACTIONS.includes(b.value)) return bad(c, 'value must be want | later | no');
    return c.json({ ok: true, id: saveReaction(s, p, b.value, 'screen').id });
  });

  /* ── 방문객 화면 (영어): QR → 제품 상세 → 구매 링크 ───────────────── */
  const track = (type, product, session, channel = null) => {
    const env = envFor(product, session);
    const since = new Date(Date.now() - 15000).toISOString();   // 새로고침·연타 중복 방지
    if (session && q.get('SELECT 1 FROM track WHERE type = ? AND product_id = ? AND session_id = ? AND ts > ? AND ifnull(channel, \'\') = ?', type, product.id, session.id, since, channel || '')) return;
    q.run('INSERT INTO track(ts, env, type, session_id, product_id, channel) VALUES(?,?,?,?,?,?)', now(), env, type, session?.id ?? null, product.id, channel);
  };
  const visitorSession = c => liveSession(getCookie(c, 'ks_sid'));

  app.get('/q/:code', c => {
    const p = productByCode(c.req.param('code'));
    if (!p) return c.html(notFoundPage(), 404);
    const fromQr = liveSession(c.req.query('s'));
    if (fromQr) setCookie(c, 'ks_sid', fromQr.id, { httpOnly: true, sameSite: 'Lax', maxAge: 86400, path: '/' });
    track('qr_scan', p, fromQr || visitorSession(c));
    return c.redirect(`/p/${p.code}`, 302);
  });

  app.get('/p/:code', c => {
    const p = productByCode(c.req.param('code'));
    if (!p) return c.html(notFoundPage(), 404);
    track('detail_view', p, visitorSession(c));
    return c.html(productPage(p, q.settings()));
  });

  app.get('/go/:code/:channel', c => {
    const p = productByCode(c.req.param('code')), ch = c.req.param('channel');
    const target = p && (ch === 'official' ? p.official_url : ch === 'amazon' ? p.amazon_url : null);
    if (!target) return c.html(notFoundPage(), 404);
    track('link_click', p, visitorSession(c), ch);
    let url;
    try { url = new URL(target); } catch { return c.html(notFoundPage(), 404); }
    const S = q.settings();
    // 브랜드 쪽에는 유입 구분값만 넘긴다. 세션 ID는 넘기지 않는다.
    for (const [k, v] of [['utm_source', S.utm_source], ['utm_medium', S.utm_medium], ['utm_campaign', S.utm_campaign], ['utm_content', p.code.toLowerCase()]]) url.searchParams.set(k, v);
    return c.redirect(url.toString(), 302);
  });

  app.post('/v/reaction', async c => {
    const b = await body(c), p = productByCode(b.code);
    if (!p || !REACTIONS.includes(b.value)) return bad(c, 'invalid');
    saveReaction(visitorSession(c), p, b.value, 'phone');
    return c.json({ ok: true });
  });

  app.get('/qr/:code', async c => {
    const p = productByCode(c.req.param('code').replace(/\.svg$/, ''));
    if (!p) return c.text('not found', 404);
    const s = c.req.query('s');
    const svg = await QRCode.toString(`${publicUrl(c)}/q/${p.code}${s ? `?s=${encodeURIComponent(s)}` : ''}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return c.body(svg, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
  });

  /* ── 로그인 ──────────────────────────────────────────────────────── */
  const currentUser = c => {
    const t = getCookie(c, 'ks_admin');
    return t ? q.get('SELECT u.id, u.username, u.name, u.role FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ? AND t.expires_at > ?', t, now()) : null;
  };
  const need = (...roles) => async (c, next) => {
    const u = currentUser(c);
    if (!u) return bad(c, '로그인이 필요합니다.', 401);
    if (!roles.includes(u.role)) return bad(c, '이 기능을 쓸 권한이 없습니다.', 403);
    c.set('user', u);
    await next();
  };
  const attempts = new Map();

  app.post('/api/auth/login', async c => {
    const b = await body(c), key = String(b.username || '').toLowerCase();
    const a = attempts.get(key) || { n: 0, until: 0 };
    if (a.until > Date.now()) return bad(c, '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.', 429);
    const u = q.get('SELECT * FROM users WHERE username = ?', key);
    if (!u || !checkPassword(String(b.password || ''), u.salt, u.pass_hash)) {
      a.n++; if (a.n >= 8) { a.until = Date.now() + 60000; a.n = 0; } attempts.set(key, a);
      return bad(c, '아이디 또는 비밀번호가 맞지 않습니다.', 401);
    }
    attempts.delete(key);
    const token = randomBytes(24).toString('hex');
    q.run('DELETE FROM auth_tokens WHERE expires_at < ?', now());
    q.run('INSERT INTO auth_tokens(token, user_id, expires_at) VALUES(?,?,?)', token, u.id, new Date(Date.now() + 14 * 864e5).toISOString());
    setCookie(c, 'ks_admin', token, { httpOnly: true, sameSite: 'Lax', maxAge: 14 * 86400, path: '/', secure: isHttps(c) });
    return c.json({ ok: true, user: { username: u.username, name: u.name, role: u.role } });
  });
  app.post('/api/auth/logout', c => { const t = getCookie(c, 'ks_admin'); if (t) q.run('DELETE FROM auth_tokens WHERE token = ?', t); deleteCookie(c, 'ks_admin', { path: '/' }); return c.json({ ok: true }); });
  app.get('/api/auth/me', c => { const u = currentUser(c); return u ? c.json({ user: u, mode: mode() }) : bad(c, '로그인이 필요합니다.', 401); });
  app.post('/api/auth/password', need('admin', 'staff'), async c => {
    const b = await body(c);
    if (String(b.password || '').length < 8) return bad(c, '비밀번호는 8자 이상이어야 합니다.');
    const { salt, hash } = hashPassword(String(b.password));
    q.run('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?', hash, salt, c.get('user').id);
    return c.json({ ok: true });
  });

  /* ── 스태프 현장 기록 ─────────────────────────────────────────────── */
  app.use('/api/staff/*', need('admin', 'staff'));
  const visibleProducts = () => q.all('SELECT p.*, b.name AS brand_name, b.is_test AS brand_test FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.active = 1 AND b.active = 1 ORDER BY b.name, p.name')
    .filter(p => mode() === 'test' || !p.brand_test);
  const stockOf = env => {
    const m = new Map();
    const add = (pid, kind, d) => m.set(`${pid}:${kind}`, (m.get(`${pid}:${kind}`) || 0) + d);
    q.all('SELECT * FROM inventory').forEach(r => add(r.product_id, r.kind, r.initial_qty));
    q.all('SELECT product_id, kind, sum(delta) AS d FROM inventory_moves WHERE env = ? GROUP BY 1, 2', env).forEach(r => add(r.product_id, r.kind, r.d));
    q.all('SELECT product_id, sum(qty) AS n FROM samples WHERE env = ? AND voided = 0 GROUP BY 1', env).forEach(r => add(r.product_id, 'sample', -r.n));
    q.all('SELECT product_id, sum(qty) AS n FROM purchases WHERE env = ? AND voided = 0 GROUP BY 1', env).forEach(r => add(r.product_id, 'sale', -r.n));
    return m;
  };
  const sessionCard = s => ({
    code: s.code, started_at: s.started_at, age_group: s.age_group, top_axis: s.top_axis,
    recs: q.all('SELECT r.product_id, r.rank, p.name FROM recommendations r JOIN products p ON p.id = r.product_id WHERE r.session_id = ? ORDER BY r.rank', s.id),
  });

  app.get('/api/staff/context', c => {
    const env = mode(), stock = stockOf(env);
    return c.json({
      mode: env,
      products: visibleProducts().map(p => ({ id: p.id, code: p.code, name: p.name, brand: p.brand_name, brand_id: p.brand_id, price_usd: p.price_usd, shelf_cell: p.shelf_cell, sample_left: stock.get(`${p.id}:sample`) ?? null, sale_left: stock.get(`${p.id}:sale`) ?? null })),
      recent: q.all('SELECT * FROM sessions WHERE env = ? AND consent = 1 AND read_at IS NOT NULL ORDER BY started_at DESC LIMIT 8', env).map(sessionCard),
      topics: q.all('SELECT t.*, (SELECT count(*) FROM feedback f WHERE f.topic_id = t.id AND f.voided = 0) AS n FROM feedback_topics t WHERE t.env = ? ORDER BY n DESC, t.id DESC', env),
    });
  });
  app.get('/api/staff/session/:code', c => {
    const s = q.get('SELECT * FROM sessions WHERE code = ? AND env = ? AND consent = 1 ORDER BY started_at DESC', slug(c.req.param('code')), mode());
    return s ? c.json(sessionCard(s)) : bad(c, '이 코드의 방문객을 찾지 못했습니다.', 404);
  });

  app.post('/api/staff/record', async c => {
    const b = await body(c), u = c.get('user'), env0 = mode();
    let session = null;
    if (b.session_code) {
      session = q.get('SELECT * FROM sessions WHERE code = ? AND env = ? AND consent = 1 ORDER BY started_at DESC', slug(b.session_code), env0);
      if (!session) return bad(c, '이 코드의 방문객을 찾지 못했습니다. 코드를 확인하거나 "코드 없이 기록"을 눌러 주세요.', 404);
    }
    const p = b.product_id ? productById(b.product_id) : null;
    const env = envFor(p, session), sid = session?.id ?? null, qty = Math.max(1, Math.min(99, int(b.qty, 1)));
    if (b.type === 'sample') { if (!p) return bad(c, '제품을 골라 주세요.'); return c.json({ ok: true, type: 'sample', id: q.run('INSERT INTO samples(ts, env, session_id, product_id, qty, staff_id) VALUES(?,?,?,?,?,?)', now(), env, sid, p.id, qty, u.id).id }); }
    if (b.type === 'purchase') { if (!p) return bad(c, '제품을 골라 주세요.'); return c.json({ ok: true, type: 'purchase', id: q.run('INSERT INTO purchases(ts, env, session_id, product_id, qty, unit_price, staff_id) VALUES(?,?,?,?,?,?,?)', now(), env, sid, p.id, qty, num(b.unit_price, p.price_usd), u.id).id }); }
    if (b.type === 'reaction') { if (!p || !REACTIONS.includes(b.value)) return bad(c, '제품과 반응을 골라 주세요.'); return c.json({ ok: true, type: 'reaction', id: saveReaction(session, p, b.value, 'staff', u.id).id }); }
    if (b.type === 'feedback') {
      let topicId = int(b.topic_id);
      if (!topicId) {
        const text = clean(b.text, 200);
        if (!text) return bad(c, '내용을 적어 주세요.');
        topicId = q.run('INSERT INTO feedback_topics(env, brand_id, product_id, kind, text, text_en, created_at) VALUES(?,?,?,?,?,?,?)', env, p?.brand_id ?? int(b.brand_id), p?.id ?? null, FEEDBACK_KINDS.includes(b.kind) ? b.kind : 'question', text, clean(b.text_en, 200), now()).id;
      } else if (!q.get('SELECT 1 FROM feedback_topics WHERE id = ?', topicId)) return bad(c, '항목을 찾지 못했습니다.', 404);
      return c.json({ ok: true, type: 'feedback', topic_id: topicId, id: q.run('INSERT INTO feedback(ts, env, session_id, topic_id, staff_id) VALUES(?,?,?,?,?)', now(), q.get('SELECT env FROM feedback_topics WHERE id = ?', topicId).env, sid, topicId, u.id).id });
    }
    return bad(c, '알 수 없는 기록 종류입니다.');
  });
  app.post('/api/staff/undo', async c => {
    const b = await body(c), table = { sample: 'samples', purchase: 'purchases', reaction: 'reactions', feedback: 'feedback' }[b.type], u = c.get('user');
    if (!table) return bad(c, '되돌릴 수 없는 기록입니다.');
    const r = q.run(`UPDATE ${table} SET voided = 1 WHERE id = ?${u.role === 'admin' ? '' : ' AND staff_id = ' + u.id}`, int(b.id, -1));
    return r.changes ? c.json({ ok: true }) : bad(c, '기록을 찾지 못했습니다.', 404);
  });
  app.post('/api/staff/inventory-move', async c => {
    const b = await body(c), p = productById(b.product_id);
    if (!p || !['display', 'sample', 'sale'].includes(b.kind) || !int(b.delta)) return bad(c, '제품, 종류, 수량을 확인해 주세요.');
    q.run('INSERT INTO inventory_moves(ts, env, product_id, kind, delta, note, staff_id) VALUES(?,?,?,?,?,?,?)', now(), envFor(p, null), p.id, b.kind, int(b.delta), clean(b.note, 120), c.get('user').id);
    return c.json({ ok: true });
  });

  /* ── 관리자 ─────────────────────────────────────────────────────── */
  app.use('/api/admin/*', need('admin'));
  const range = c => ({
    env: ['live', 'test'].includes(c.req.query('env')) ? c.req.query('env') : mode(),
    from: clean(c.req.query('from'), 40), to: clean(c.req.query('to'), 40),
  });

  app.get('/api/admin/overview', c => c.json({ ...overview(q, range(c)), mode: mode(), settings: (({ ingest_key, ...s }) => s)(q.settings()) }));
  app.get('/api/admin/products', c => c.json({ rows: productsTable(q, range(c)), brands: q.all('SELECT * FROM brands ORDER BY name') }));

  const journeyCounts = id => ({ recs: q.get('SELECT count(*) AS n FROM recommendations WHERE session_id = ?', id).n,
    acts: q.get('SELECT (SELECT count(*) FROM samples WHERE session_id = ?1 AND voided = 0) + (SELECT count(*) FROM purchases WHERE session_id = ?1 AND voided = 0) + (SELECT count(*) FROM reactions WHERE session_id = ?1 AND voided = 0) AS n', id).n });
  app.get('/api/admin/visitors', c => {
    const r = range(c), F = loadFacts(q, r);
    // 동의 전에 멈춘 방문객 입력 세션도 진행 상태를 보기 위해 목록에 넣는다(집계에는 들어가지 않는다)
    const all = q.all("SELECT s.*, v.nickname FROM sessions s LEFT JOIN visitors v ON v.id = s.visitor_id WHERE s.env = ? AND (s.consent = 1 OR s.source = 'onboarding') ORDER BY s.started_at DESC LIMIT 500", r.env).filter(s => (!r.from || s.started_at >= r.from) && (!r.to || s.started_at <= r.to));
    const cnt = (rows, id) => rows.filter(x => x.session_id === id).length;
    return c.json({
      rows: all.map(s => {
        const n = { recs: cnt(F.recs, s.id), samples: cnt(F.samples, s.id), purchases: cnt(F.purchases, s.id), reactions: cnt(F.reactions, s.id) };
        const st = stagesOf(s, { recs: n.recs, acts: n.samples + n.purchases + n.reactions });
        return { id: s.id, code: s.code, visitor_id: s.visitor_id, source: s.source, nickname: s.nickname, started_at: s.started_at, read: !!s.read_at, sample_read: !!s.is_sample_read, gender: s.gender, age_group: s.age_group, self_age_group: s.self_age_group, top_axis: s.top_axis, sync_score: s.sync_score,
          stage: st.current, flag: st.flag, ...n, views: cnt(F.track.filter(t => t.type !== 'link_click'), s.id), clicks: cnt(F.track.filter(t => t.type === 'link_click'), s.id) };
      }),
      declines: F.declines, stages: STAGES,
    });
  });
  app.get('/api/admin/visitors/:id', c => {
    const s = q.get('SELECT * FROM sessions WHERE id = ?', c.req.param('id'));
    if (!s) return bad(c, '방문객 기록을 찾지 못했습니다.', 404);
    const name = 'p.name AS product, b.name AS brand';
    const join = 'JOIN products p ON p.id = x.product_id JOIN brands b ON b.id = p.brand_id';
    const mile = (ts, type, extra = {}) => (ts ? [{ ts, type, ...extra }] : []);
    const ev = [
      ...mile(s.started_at, s.source === 'onboarding' ? 'onb_start' : 'booth_start'), ...mile(s.consent_at, 'consent'), ...mile(s.profile_at, 'profile'), ...mile(s.survey_at, 'survey'),
      ...mile(s.handoff_at, 'handoff'), ...mile(s.read_at, 'scan'), ...mile(s.rec_at, 'recs'), ...mile(s.ended_at, 'end', { text: s.end_reason }),
      ...q.all(`SELECT x.ts, x.type, x.channel, ${name} FROM track x ${join} WHERE x.session_id = ?`, s.id),
      ...q.all(`SELECT x.ts, 'sample' AS type, x.qty, ${name} FROM samples x ${join} WHERE x.session_id = ? AND x.voided = 0`, s.id),
      ...q.all(`SELECT x.ts, 'purchase' AS type, x.qty, x.unit_price, ${name} FROM purchases x ${join} WHERE x.session_id = ? AND x.voided = 0`, s.id),
      ...q.all(`SELECT x.ts, 'reaction' AS type, x.value, x.source, ${name} FROM reactions x ${join} WHERE x.session_id = ? AND x.voided = 0`, s.id),
      ...q.all(`SELECT f.ts, 'feedback' AS type, t.text, t.kind FROM feedback f JOIN feedback_topics t ON t.id = f.topic_id WHERE f.session_id = ? AND f.voided = 0`, s.id),
    ].sort((a, b) => a.ts.localeCompare(b.ts));
    const answers = new Map(q.all('SELECT question, answer, ts FROM survey_answers WHERE session_id = ?', s.id).map(r => [r.question, r]));
    return c.json({
      session: s, scores: q.all('SELECT axis, score FROM session_scores WHERE session_id = ?', s.id),
      recs: q.all(`SELECT x.rank, x.reason_axis, x.reason_score, x.reason_text, x.reasons, ${name} FROM recommendations x ${join} WHERE x.session_id = ? ORDER BY x.rank`, s.id),
      exclusions: q.all(`SELECT x.reason_text, ${name} FROM exclusions x ${join} WHERE x.session_id = ?`, s.id), events: ev,
      // 개인정보는 관리자 권한에서만 내려간다(스태프 API · 리포트에는 없다)
      profile: s.visitor_id ? q.get('SELECT id, nickname, age, email, marketing_opt_in, pii_deleted_at FROM visitors WHERE id = ?', s.visitor_id) || null : null,
      consents: q.all('SELECT item, granted, version, ts FROM consents WHERE session_id = ? ORDER BY id', s.id),
      survey: SURVEY.map(Q => { const a = answers.get(Q.key), v = a ? JSON.parse(a.answer) : null; return { key: Q.key, label: Q.ko, answered: !!a, ts: a?.ts || null, values: v == null ? [] : [].concat(v).map(x => surveyLabel(Q.key, x)) }; }),
      stages: stagesOf(s, journeyCounts(s.id)),
    });
  });
  // 삭제 요청 대응: 닉네임 · 나이 · 이메일만 지우고 익명 행동 기록은 남긴다
  app.delete('/api/admin/visitors/:id/pii', c => {
    const s = q.get('SELECT visitor_id FROM sessions WHERE id = ?', c.req.param('id'));
    if (!s?.visitor_id) return bad(c, '지울 개인정보가 없습니다.', 404);
    q.run('UPDATE visitors SET nickname = NULL, age = NULL, email = NULL, marketing_opt_in = 0, pii_deleted_at = ? WHERE id = ?', now(), s.visitor_id);
    return c.json({ ok: true });
  });
  // 이메일을 남긴 방문객 목록(결과 안내 · 수신 동의자 발송용). 관리자만 받을 수 있다.
  app.get('/api/admin/contacts.csv', c => {
    const r = range(c), cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = q.all("SELECT s.code, v.nickname, v.email, v.marketing_opt_in, s.consent_at, s.consent_version FROM visitors v JOIN sessions s ON s.visitor_id = v.id WHERE v.env = ? AND v.email IS NOT NULL AND s.consent = 1 ORDER BY s.started_at", r.env);
    const csv = '﻿' + [['session_code', 'nickname', 'email', 'marketing_opt_in', 'consent_at', 'consent_version'], ...rows.map(x => [x.code, x.nickname, x.email, x.marketing_opt_in ? 'yes' : 'no', x.consent_at, x.consent_version])].map(l => l.map(cell).join(',')).join('\r\n');
    return c.body(csv, 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="ksync-contacts-${r.env}.csv"`, 'cache-control': 'no-store' });
  });

  // 브랜드 · 제품 관리
  app.get('/api/admin/brands', c => c.json({ brands: q.all('SELECT * FROM brands ORDER BY is_test, name'), products: q.all('SELECT * FROM products ORDER BY name'), conversions: q.all('SELECT * FROM conversions WHERE env = ? ORDER BY received_at DESC', range(c).env) }));
  app.post('/api/admin/brands', async c => {
    const b = await body(c), name = clean(b.name, 80);
    if (!name) return bad(c, '브랜드 이름을 적어 주세요.');
    if (b.id) { q.run('UPDATE brands SET name = ?, name_ko = ?, note = ?, active = ? WHERE id = ?', name, clean(b.name_ko, 80), clean(b.note, 500), b.active === false ? 0 : 1, int(b.id)); return c.json({ ok: true, id: int(b.id) }); }
    const code = slug(b.code || name);
    if (!code || q.get('SELECT 1 FROM brands WHERE code = ?', code)) return bad(c, '같은 코드의 브랜드가 이미 있습니다.');
    return c.json({ ok: true, id: q.run('INSERT INTO brands(code, name, name_ko, note, created_at) VALUES(?,?,?,?,?)', code, name, clean(b.name_ko, 80), clean(b.note, 500), now()).id });
  });
  const httpUrl = v => { const s = clean(v, 500); if (!s) return null; try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.toString() : undefined; } catch { return undefined; } };
  app.post('/api/admin/products', async c => {
    const b = await body(c), name = clean(b.name, 120), official = httpUrl(b.official_url), amazon = httpUrl(b.amazon_url), image = httpUrl(b.image_url);
    if (!name) return bad(c, '제품 이름을 적어 주세요.');
    if (official === undefined || amazon === undefined || image === undefined) return bad(c, '링크는 http:// 또는 https:// 로 시작하는 주소여야 합니다.');
    const roles = (Array.isArray(b.role_axes) ? b.role_axes : String(b.role_axes || '').split(',')).map(s => s.trim()).filter(k => AXIS_KEYS.includes(k)).join(',');
    const vals = [name, clean(b.name_ko, 120), clean(b.volume, 40), num(b.price_usd), roles || null, clean(b.key_ingredients, 200), clean(b.shelf_cell, 20), official, amazon, clean(b.coupon_code, 40), image, b.active === false ? 0 : 1];
    if (b.id) { q.run('UPDATE products SET name=?, name_ko=?, volume=?, price_usd=?, role_axes=?, key_ingredients=?, shelf_cell=?, official_url=?, amazon_url=?, coupon_code=?, image_url=?, active=? WHERE id=?', ...vals, int(b.id)); return c.json({ ok: true, id: int(b.id) }); }
    const brand = q.get('SELECT * FROM brands WHERE id = ?', int(b.brand_id, -1));
    if (!brand) return bad(c, '브랜드를 골라 주세요.');
    const code = slug(b.code || `${brand.code}-${name}`);
    if (!code || q.get('SELECT 1 FROM products WHERE code = ?', code)) return bad(c, '같은 코드의 제품이 이미 있습니다. 제품 코드를 다르게 적어 주세요.');
    return c.json({ ok: true, id: q.run('INSERT INTO products(brand_id, code, name, name_ko, volume, price_usd, role_axes, key_ingredients, shelf_cell, official_url, amazon_url, coupon_code, image_url, active, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', brand.id, code, ...vals, now()).id });
  });

  // 브랜드사가 전달한 온라인 전환 데이터
  app.post('/api/admin/conversions', async c => {
    const b = await body(c), brand = q.get('SELECT * FROM brands WHERE id = ?', int(b.brand_id, -1));
    if (!brand) return bad(c, '브랜드를 골라 주세요.');
    const env = brand.is_test ? 'test' : (['live', 'test'].includes(b.env) ? b.env : mode());
    const vals = [int(b.product_id), ['official', 'amazon', 'other'].includes(b.channel) ? b.channel : 'official', Math.max(0, int(b.orders, 0)), int(b.units), num(b.revenue_usd), clean(b.basis, 60), clean(b.period_from, 20), clean(b.period_to, 20), b.status === 'confirmed' ? 'confirmed' : 'unverified', clean(b.note, 300)];
    if (b.id) { q.run('UPDATE conversions SET product_id=?, channel=?, orders=?, units=?, revenue_usd=?, basis=?, period_from=?, period_to=?, status=?, note=? WHERE id=?', ...vals, int(b.id)); return c.json({ ok: true }); }
    return c.json({ ok: true, id: q.run('INSERT INTO conversions(env, brand_id, product_id, channel, orders, units, revenue_usd, basis, period_from, period_to, status, note, received_at, created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', env, brand.id, ...vals, now(), c.get('user').id).id });
  });
  app.delete('/api/admin/conversions/:id', c => { q.run('DELETE FROM conversions WHERE id = ?', int(c.req.param('id'), -1)); return c.json({ ok: true }); });

  // 재고
  app.get('/api/admin/inventory', c => {
    const r = range(c), stock = stockOf(r.env), init = new Map(q.all('SELECT * FROM inventory').map(x => [`${x.product_id}:${x.kind}`, x.initial_qty]));
    const used = (t, pid) => q.get(`SELECT ifnull(sum(qty), 0) AS n FROM ${t} WHERE env = ? AND voided = 0 AND product_id = ?`, r.env, pid).n;
    const rows = q.all('SELECT p.id, p.name, p.shelf_cell, b.name AS brand, b.is_test FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.active = 1 AND b.active = 1 ORDER BY b.name, p.name').filter(p => r.env === 'test' || !p.is_test)
      .map(p => ({ ...p, kinds: Object.fromEntries(['display', 'sample', 'sale'].map(k => [k, { initial: init.get(`${p.id}:${k}`) ?? null, left: init.has(`${p.id}:${k}`) ? stock.get(`${p.id}:${k}`) : null }])), samples_out: used('samples', p.id), sold: used('purchases', p.id) }));
    return c.json({ rows, moves: q.all('SELECT m.*, p.name AS product, u.name AS staff FROM inventory_moves m JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.staff_id WHERE m.env = ? ORDER BY m.ts DESC LIMIT 30', r.env) });
  });
  app.post('/api/admin/inventory', async c => {
    const b = await body(c), p = productById(b.product_id);
    if (!p) return bad(c, '제품을 찾지 못했습니다.', 404);
    for (const k of ['display', 'sample', 'sale']) if (b[k] !== undefined && b[k] !== null && b[k] !== '') q.run('INSERT INTO inventory(product_id, kind, initial_qty) VALUES(?,?,?) ON CONFLICT(product_id, kind) DO UPDATE SET initial_qty = excluded.initial_qty', p.id, k, Math.max(0, int(b[k], 0)));
    return c.json({ ok: true });
  });

  // 피드백
  app.get('/api/admin/feedback', c => {
    const r = range(c), F = loadFacts(q, r), bById = new Map(F.brands.map(b => [b.id, b.name]));
    const m = new Map();
    for (const f of F.feedback) { const e = m.get(f.topic_id) || { ...f.topic, n: 0, unlinked: 0, last: f.ts }; e.n++; if (!f.linked) e.unlinked++; if (f.ts > e.last) e.last = f.ts; m.set(f.topic_id, e); }
    return c.json({ rows: [...m.values()].sort((a, b) => b.n - a.n).map(t => ({ ...t, brand: bById.get(t.brand_id) || null, product: F.pById.get(t.product_id)?.name || null })) });
  });
  app.post('/api/admin/feedback-topic', async c => {
    const b = await body(c), text = clean(b.text, 200);
    if (!int(b.id) || !text) return bad(c, '내용을 적어 주세요.');
    q.run('UPDATE feedback_topics SET text = ?, text_en = ?, kind = ? WHERE id = ?', text, clean(b.text_en, 200), FEEDBACK_KINDS.includes(b.kind) ? b.kind : 'question', int(b.id));
    return c.json({ ok: true });
  });

  // 리포트
  const reportOf = c => brandReport(q, { ...range(c), brandId: int(c.req.query('brand'), -1), productId: int(c.req.query('product')) });
  app.get('/api/admin/report', c => { const R = reportOf(c); return R ? c.json(R) : bad(c, '브랜드를 골라 주세요.', 404); });
  app.get('/api/admin/report.csv', c => {
    const R = reportOf(c), lang = c.req.query('lang') === 'en' ? 'en' : 'ko';
    if (!R) return bad(c, '브랜드를 골라 주세요.', 404);
    const file = `ksync-report-${slug(R.meta.brand.name).toLowerCase()}-${R.meta.env}-${lang}.csv`;
    return c.body(reportCsv(R, lang), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${file}"` });
  });
  app.post('/api/admin/report-note', async c => {
    const b = await body(c);
    if (!q.get('SELECT 1 FROM brands WHERE id = ?', int(b.brand_id, -1))) return bad(c, '브랜드를 찾지 못했습니다.', 404);
    q.run('INSERT INTO report_notes(brand_id, lang, text, updated_at) VALUES(?,?,?,?) ON CONFLICT(brand_id, lang) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at', int(b.brand_id), b.lang === 'en' ? 'en' : 'ko', clean(b.text, 3000), now());
    return c.json({ ok: true });
  });

  // 설정 · 사용자 · 테스트 데이터
  const EDITABLE = ['mode', 'event_name', 'event_date', 'event_hours', 'event_venue', 'event_tz', 'utm_source', 'utm_medium', 'utm_campaign', 'consent_version', 'scan_url', 'email_required', 'min_age', 'idle_seconds'];
  app.get('/api/admin/settings', c => c.json({ settings: q.settings(), users: q.all('SELECT id, username, name, role, created_at FROM users ORDER BY id'), public_url: publicUrl(c),
    counts: Object.fromEntries(['live', 'test'].map(e => [e, q.get('SELECT count(*) AS n FROM sessions WHERE env = ?', e).n])) }));
  app.post('/api/admin/settings', async c => {
    const b = await body(c);
    if (b.mode !== undefined && !['live', 'test'].includes(b.mode)) return bad(c, 'mode는 live 또는 test여야 합니다.');
    if (b.scan_url && httpUrl(String(b.scan_url).replace(/\{\w+\}/g, 'x')) === undefined) return bad(c, '얼굴 스캔 주소는 http:// 또는 https:// 로 시작해야 합니다.');
    for (const k of EDITABLE) if (b[k] !== undefined) q.setSetting(k, clean(b[k], 400) ?? '');
    if (b.rotate_ingest_key) q.setSetting('ingest_key', 'ks_' + randomBytes(18).toString('hex'));
    return c.json({ ok: true, settings: q.settings() });
  });
  app.post('/api/admin/users', async c => {
    const b = await body(c), username = String(b.username || '').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30);
    if (!username || String(b.password || '').length < 8) return bad(c, '아이디와 8자 이상의 비밀번호를 적어 주세요.');
    if (q.get('SELECT 1 FROM users WHERE username = ?', username)) return bad(c, '이미 있는 아이디입니다.');
    const { salt, hash } = hashPassword(String(b.password));
    q.run('INSERT INTO users(username, name, role, pass_hash, salt, created_at) VALUES(?,?,?,?,?,?)', username, clean(b.name, 40) || username, b.role === 'admin' ? 'admin' : 'staff', hash, salt, now());
    return c.json({ ok: true });
  });
  app.delete('/api/admin/users/:id', c => {
    const id = int(c.req.param('id'), -1);
    if (id === c.get('user').id) return bad(c, '지금 로그인한 계정은 지울 수 없습니다.');
    q.run('DELETE FROM auth_tokens WHERE user_id = ?', id); q.run('DELETE FROM users WHERE id = ?', id);
    return c.json({ ok: true });
  });
  app.post('/api/admin/test/seed', async c => { const n = int((await body(c)).visitors, 140); clearTest(q); return c.json({ ok: true, ...seedTest(q, n) }); });
  app.post('/api/admin/test/clear', c => c.json({ ok: true, ...clearTest(q) }));

  registerOnboarding(app, { q, mode, publicUrl, body, bad, isHttps, newCode, liveSession, saveRead, saveRecs, visibleProducts });

  /* ── 정적 파일 ───────────────────────────────────────────────────── */
  const root = fileURLToPath(new URL('../public', import.meta.url));
  app.get('/', c => c.redirect('/admin/'));
  app.get('/favicon.ico', c => c.body(null, 204));
  app.use('/admin/*', serveStatic({ root }));
  app.get('/start', c => c.redirect('/start/'));
  app.use('/start/*', async (c, next) => { await next(); c.header('cache-control', 'no-store'); });
  app.use('/start/*', serveStatic({ root, rewriteRequestPath: p => p.replace(/^\/start/, '/visitor') }));
  app.use('/shared/*', serveStatic({ root }));
  app.use('/sdk/*', cors({ origin: '*' }), serveStatic({ root }));
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8787);
  serve({ fetch: createApp().fetch, port }, () => console.log(`K-SYNC Pop-up CRM  →  http://localhost:${port}/admin/`));
}
