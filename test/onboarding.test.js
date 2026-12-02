// 방문객 입력 화면 → 설문 → 스캔으로 넘기기 → (모의) 분석 · 추천 수신 → 방문객 여정 · 브랜드 리포트 반영까지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/index.js';
import { seedTest } from '../server/testdata.js';
import { SURVEY } from '../server/survey.js';

process.env.ADMIN_PASSWORD = 'test-password-1';
const q = openDb(':memory:');
const app = createApp(q);
const key = q.setting('ingest_key');
seedTest(q, 20);   // [TEST] 브랜드 · 제품

const jar = () => {
  const cookies = new Map();
  return async (method, path, body, headers = {}) => {
    const res = await app.request(path, { method, headers: { 'content-type': 'application/json', cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const line of res.headers.getSetCookie()) { const [k, v] = line.split(';')[0].split('='); if (v) cookies.set(k, v); else cookies.delete(k); }
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { res, json, text };
  };
};
const admin = jar(), staff = jar();
const ingest = (path, body, headers = {}, method = 'POST') => jar()(method, '/api/ingest/' + path, body, { 'x-ksync-key': key, ...headers });
const ANSWERS = { skin_type: 'dry', concerns: ['hydration', 'redness'], sensitivity: 'high', avoid: ['fragrance'], routine: 'moderate' };
const CONSENT = { privacy: true, face_analysis: true, brand_report: true, marketing_email: true };

async function onboard(v, { profile = { nickname: 'Mina', age: 31, gender: 'woman', email: 'Mina@Example.com' }, consent = CONSENT } = {}) {
  const start = (await v('POST', '/v/onboarding/start', {})).json;
  await v('POST', '/v/onboarding/consent', consent);
  await v('POST', '/v/onboarding/profile', profile);
  for (const Q of SURVEY) await v('POST', '/v/onboarding/survey', { question: Q.key, answer: ANSWERS[Q.key] });
  return start;
}
const detail = async id => (await admin('GET', '/api/admin/visitors/' + id)).json;

test('준비: 관리자 · 스태프 로그인', async () => {
  assert.equal((await admin('POST', '/api/auth/login', { username: 'admin', password: 'test-password-1' })).res.status, 200);
  await admin('POST', '/api/admin/users', { username: 'floor1', password: 'floor-pass-1', role: 'staff' });
  assert.equal((await staff('POST', '/api/auth/login', { username: 'floor1', password: 'floor-pass-1' })).res.status, 200);
});

test('단계마다 저장되고 진행 상태가 순서대로 올라간다', async () => {
  const v = jar(), stage = async id => (await detail(id)).stages.current;
  const s = (await v('POST', '/v/onboarding/start', {})).json;
  assert.match(s.visitor_id, /^v_[0-9a-f]{16}$/); assert.match(s.session_id, /^[0-9a-f]{18}$/); assert.equal(s.env, 'test');
  assert.equal(await stage(s.session_id), 'onboarding_started');

  // 동의 전에는 기본 정보도, 외부 분석 결과도 받지 않는다
  assert.equal((await v('POST', '/v/onboarding/profile', { nickname: 'A', age: 30, gender: 'woman' })).res.status, 409);
  assert.equal((await ingest('read', { session_id: s.session_id, scores: { hydration: 50 } })).res.status, 404);
  assert.equal((await v('POST', '/v/onboarding/consent', { ...CONSENT, face_analysis: false })).res.status, 400);
  assert.equal((await v('POST', '/v/onboarding/consent', { ...CONSENT, marketing_email: false })).res.status, 200);
  assert.equal(await stage(s.session_id), 'consent_completed');

  assert.equal((await v('POST', '/v/onboarding/profile', { nickname: 'Jay', age: 27, gender: 'prefer_not', email: 'not-an-email' })).json.error, 'email_invalid');
  assert.equal((await v('POST', '/v/onboarding/profile', { nickname: 'Jay', age: 27, gender: 'prefer_not' })).json.error, 'email_required');   // 이메일은 필수
  assert.equal((await v('POST', '/v/onboarding/profile', { nickname: 'Jay', age: 27, gender: 'prefer_not', email: 'jay@example.com' })).res.status, 200);
  assert.equal(await stage(s.session_id), 'profile_completed');

  assert.equal((await v('POST', '/v/onboarding/survey', { question: 'concerns', answer: ['a', 'b'] })).res.status, 400);
  assert.equal((await v('POST', '/v/onboarding/handoff', {})).res.status, 409);
  for (const Q of SURVEY.slice(0, 3)) await v('POST', '/v/onboarding/survey', { question: Q.key, answer: ANSWERS[Q.key] });
  let d = await detail(s.session_id);
  assert.equal(d.stages.current, 'profile_completed');
  assert.equal(d.survey.filter(a => a.answered).length, 3, '중간에 나가도 답한 문항은 남는다');
  for (const Q of SURVEY.slice(3)) await v('POST', '/v/onboarding/survey', { question: Q.key, answer: ANSWERS[Q.key] });
  assert.equal(await stage(s.session_id), 'survey_completed');

  const h = (await v('POST', '/v/onboarding/handoff', {})).json;
  assert.equal(h.mode, 'mock');
  const u = new URL(h.url, 'http://x');
  assert.equal(u.searchParams.get('session_id'), s.session_id); assert.equal(u.searchParams.get('visitor_id'), s.visitor_id); assert.ok(u.searchParams.get('return_url').endsWith('/start/?done=1'));
  d = await detail(s.session_id);
  assert.equal(d.stages.current, 'scan_pending');
  assert.deepEqual([d.profile.nickname, d.profile.age, d.profile.email, d.session.gender, d.session.gender_self, d.session.self_age_group], ['Jay', 27, 'jay@example.com', null, 'prefer_not', '20s']);
  assert.deepEqual(d.consents.map(c => [c.item, c.granted]), [['privacy', 1], ['face_analysis', 1], ['brand_report', 1], ['marketing_email', 0]]);
  assert.ok(d.consents.every(c => c.version === q.setting('consent_version') && c.ts));
});

test('스캔 주소를 설정하면 그 주소로 세션 ID를 붙여 보낸다', async () => {
  const v = jar(); const s = await onboard(v);
  assert.equal((await admin('POST', '/api/admin/settings', { scan_url: 'javascript:alert(1)' })).res.status, 400);
  await admin('POST', '/api/admin/settings', { scan_url: 'https://scan.example.com/start?booth=1' });
  let h = (await v('POST', '/v/onboarding/handoff', {})).json;
  assert.equal(h.mode, 'external');
  assert.ok(h.url.startsWith('https://scan.example.com/start?booth=1&session_id=' + s.session_id));
  await admin('POST', '/api/admin/settings', { scan_url: 'https://scan.example.com/s/{session_id}?c={code}' });
  h = (await v('POST', '/v/onboarding/handoff', {})).json;
  assert.equal(h.url, `https://scan.example.com/s/${s.session_id}?c=${s.code}`);
  await admin('POST', '/api/admin/settings', { scan_url: '' });
});

test('스캔이 실패해도 앞 단계 데이터는 남고, 다시 받으면 이어진다', async () => {
  const v = jar(); const s = await onboard(v);
  await v('POST', '/v/onboarding/handoff', {});
  assert.equal((await ingest('scan-status', { session_id: s.session_id, status: 'failed', error_code: 'NO_FACE', message: 'face not found' })).res.status, 200);
  let d = await detail(s.session_id);
  assert.equal(d.stages.current, 'scan_pending'); assert.equal(d.stages.flag, 'scan_failed'); assert.equal(d.session.scan_error, 'NO_FACE: face not found');
  assert.equal(d.profile.nickname, 'Mina'); assert.equal(d.survey.filter(a => a.answered).length, 5);
  assert.equal((await v('GET', '/v/onboarding/state')).json.scan_status, 'failed');

  const scores = { hydration: 48, barrier: 55, redness: 61, brightness: 77, pigmentation: 80, texture: 72, congestion: 81, pores: 70, oiliness: 83, blemishes: 79, wrinkles: 84, elasticity: 82, eye: 76, dark_circles: 74, puffiness: 88 };
  const read = { session_id: s.session_id, scores, concerns: [{ axis: 'barrier', priority: 2 }, { axis: 'hydration', priority: 1 }], ai_age_range: '25-29', skin_type: 'dry', sync_score: 71, analyzed_at: '2026-12-01T10:00:00Z', gender: 'male', image_b64: 'AAAA' };
  const r1 = await ingest('read', read, { 'idempotency-key': 'scan-1' });
  assert.equal(r1.res.status, 200); assert.deepEqual(r1.json.concerns, ['hydration', 'barrier']);
  // 같은 키로 다시 보내면 처리하지 않고 처음 응답을 돌려준다
  const r2 = await ingest('read', read, { 'idempotency-key': 'scan-1' });
  assert.equal(r2.res.headers.get('idempotent-replay'), 'true'); assert.deepEqual(r2.json, r1.json);
  // 같은 키에 다른 내용이면 거절한다
  const r3 = await ingest('read', { ...read, scores: { hydration: 1 } }, { 'idempotency-key': 'scan-1' });
  assert.equal(r3.res.status, 409); assert.equal(r3.json.code, 'IDEMPOTENCY_KEY_REUSED_WITH_A_DIFFERENT_PAYLOAD'); assert.equal(r3.json.retryable, false);

  const recs = { session_id: s.session_id, items: [
    { product_code: 'TEST-SODAM-ESSENCE', brand_code: 'TEST-SODAM', rank: 1, reason_axis: 'hydration', reason_score: 48, reason_text: 'Hydration read 48.' },
    { product_code: 'TEST-DALBIT-CREAM', brand_code: 'TEST-SODAM', rank: 2, reason_axis: 'barrier' },   // 브랜드가 맞지 않음
    { product_code: 'NOPE', rank: 3 } ],
    excluded: [{ product_code: 'TEST-DALBIT-GLOW', reason_text: 'Vitamin C held back for reactive skin.' }] };
  const rr = (await ingest('recommendations', recs)).json;
  assert.equal(rr.saved, 1); assert.equal(rr.excluded_saved, 1);
  assert.deepEqual(rr.rejected.map(x => x.reason), ['brand_mismatch', 'not_registered']);
  await ingest('recommendations', recs);   // 재시도해도 중복으로 쌓이지 않는다

  d = await detail(s.session_id);
  assert.equal(d.stages.current, 'recommendation_completed'); assert.equal(d.stages.flag, null);
  assert.equal(d.scores.length, 15); assert.equal(d.scores.find(x => x.axis === 'hydration').score, 48);
  assert.equal(d.session.age_group, '20s', 'AI 추정 연령대'); assert.equal(d.session.self_age_group, '30s', '직접 입력한 나이대는 따로');
  assert.equal(d.session.gender, 'female', '분석 서비스가 성별을 바꾸지 못한다');
  assert.equal(d.session.read_at, '2026-12-01T10:00:00.000Z');
  assert.equal(d.recs.length, 1); assert.equal(d.exclusions.length, 1);
  assert.ok(!JSON.stringify(d).includes('AAAA'), '이미지는 저장하지 않는다');
  assert.deepEqual(d.events.map(e => e.type).filter(t => ['onb_start', 'consent', 'profile', 'survey', 'handoff', 'scan', 'recs'].includes(t)).sort(), ['consent', 'handoff', 'onb_start', 'profile', 'recs', 'scan', 'survey']);

  // 스캔 서비스가 읽어 가는 세션 정보에는 개인정보가 없다
  const ctx = await ingest('session/' + s.session_id, null, {}, 'GET');
  assert.equal(ctx.json.survey.skin_type, 'dry'); assert.equal(ctx.json.stage, 'recommendation_completed');
  assert.ok(!/Mina|example\.com|"age":/i.test(ctx.text));
});

test('모의 스캔 전체 흐름: 입력 → 설문 → 스캔 → 추천 → QR · 샘플 → 브랜드 리포트', async () => {
  const before = (await admin('GET', '/api/admin/overview?env=test')).json.kpi.visitors;
  const v = jar(); const s = await onboard(v);
  await v('POST', '/v/onboarding/handoff', {});
  const m = (await v('POST', '/v/mock-scan', { session_id: s.session_id, outcome: 'success' })).json;
  assert.equal(m.scan_status, 'completed'); assert.ok(m.saved >= 1);
  const st = (await v('GET', '/v/onboarding/state')).json;
  assert.equal(st.scan_status, 'completed'); assert.equal(st.recommended, true);
  assert.ok(!/Mina|example/i.test(JSON.stringify(st)), '화면에는 입력했던 개인정보를 다시 내려보내지 않는다');

  const code = m.payload.recommendations.items[0].product_code;
  assert.equal((await v('GET', '/q/' + code)).res.status, 302);   // 동의 때 받은 쿠키로 QR 스캔이 같은 방문객에 붙는다
  const pid = q.get('SELECT id FROM products WHERE code = ?', code).id;
  await staff('POST', '/api/staff/record', { type: 'sample', product_id: pid, session_code: s.code });
  await v('POST', '/v/onboarding/reset', { reason: 'done' });

  const d = await detail(s.session_id);
  assert.equal(d.stages.current, 'experience_completed');
  for (const t of ['qr_scan', 'sample', 'end']) assert.ok(d.events.some(e => e.type === t), t);
  assert.equal((await admin('GET', '/api/admin/overview?env=test')).json.kpi.visitors, before + 1);
  const brand = q.get('SELECT brand_id FROM products WHERE id = ?', pid).brand_id;
  const rep = await admin('GET', `/api/admin/report?env=test&brand=${brand}`);
  assert.ok(rep.json.products.find(p => p.id === pid).rec_sessions >= 1);
  assert.ok(!/Mina|mina@example\.com|v_[0-9a-f]{16}/i.test(rep.text), '브랜드 리포트에 개인정보가 없다');
  assert.ok(!/Mina|mina@example/i.test((await admin('GET', `/api/admin/report.csv?env=test&brand=${brand}`)).text));

  // 초기화 뒤에는 이 기기에서 앞사람 세션이 보이지 않는다
  assert.equal((await v('GET', '/v/onboarding/state')).json.active, false);
  assert.equal((await v('POST', '/v/onboarding/survey', { question: 'routine', answer: 'full' })).res.status, 409);
});

test('계약서 초안의 필드 이름도 받는다 · 버전 · 여러 사유 · 추천 없음', async () => {
  const v = jar(); const s = await onboard(v);
  const r = (await ingest('read', { session_id: s.session_id, schema_version: 'skin.v1', model_version: 'm-2', scores: { hydration: 46, brightness: 52, barrier: 60 },
    priority_concerns: [{ metric: 'brightness', rank: 2 }, { metric: 'hydration', rank: 1 }], estimated_age_band: '50_plus' })).json;
  assert.deepEqual(r.concerns, ['hydration', 'brightness']);
  const pid = q.get("SELECT id, brand_id FROM products WHERE code = 'TEST-SODAM-ESSENCE'");
  let rr = (await ingest('recommendations', { session_id: s.session_id, algorithm_version: 'reco-3', items: [
    { product_id: 'TEST-SODAM-ESSENCE', brand_id: 'TEST-SODAM', rank: 1, reasons: [{ metric: 'hydration', score: 46, reason_code: 'low_score' }, { metric: 'brightness', score: 52, reason_code: 'low_score' }], reason_text: 'Hydration is low.' },
    { product_id: pid.id, brand_id: pid.brand_id + 999, rank: 2 } ],
    excluded_items: [{ product_id: 'TEST-DALBIT-GLOW', reason_text: 'Held back.' }] })).json;
  assert.equal(rr.saved, 1); assert.equal(rr.excluded_saved, 1); assert.equal(rr.rejected[0].reason, 'brand_mismatch');
  let d = await detail(s.session_id);
  assert.deepEqual([d.session.age_group, d.session.scan_schema_version, d.session.scan_model_version, d.session.rec_algorithm_version], ['50+', 'skin.v1', 'm-2', 'reco-3']);
  assert.deepEqual([d.recs[0].reason_axis, d.recs[0].reason_score, JSON.parse(d.recs[0].reasons).length], ['hydration', 46, 2]);
  rr = (await ingest('recommendations', { session_id: s.session_id, items: [], no_recommendation_reason: 'All scores above baseline' })).json;
  d = await detail(s.session_id);
  assert.equal(rr.saved, 0); assert.equal(d.session.rec_none_reason, 'All scores above baseline'); assert.equal(d.stages.current, 'recommendation_completed', '추천 0개도 추천 단계는 끝난 것으로 본다');
  await ingest('scan-status', { session_id: s.session_id, status: 'failed', stage: 'analysis', code: 'SCAN_QUALITY_LOW', retryable: true });
  assert.equal((await detail(s.session_id)).session.read_at != null, true, '이미 받은 분석 결과는 실패 알림으로 지워지지 않는다');
});

test('모의 스캔은 실전 세션에서 막힌다 · 실전과 테스트가 섞이지 않는다', async () => {
  await admin('POST', '/api/admin/settings', { mode: 'live' });
  const v = jar(); const s = await onboard(v);
  assert.equal(s.env, 'live');
  assert.equal((await v('POST', '/v/onboarding/handoff', {})).json.mode, 'staff');
  assert.equal((await v('POST', '/v/mock-scan', { session_id: s.session_id })).res.status, 403);
  const r = (await ingest('recommendations', { session_id: s.session_id, items: [{ product_code: 'TEST-SODAM-ESSENCE', rank: 1 }] })).json;
  assert.equal(r.saved, 0); assert.equal(r.rejected[0].reason, 'test_product_in_live');
  assert.equal((await ingest('read', { session_id: s.session_id, schema_version: 'mock.v1', scores: { hydration: 50 } })).res.status, 422);
  const live = (await admin('GET', '/api/admin/visitors?env=live')).json.rows, testRows = (await admin('GET', '/api/admin/visitors?env=test')).json.rows;
  assert.ok(live.some(x => x.id === s.session_id)); assert.ok(!testRows.some(x => x.id === s.session_id));
  await admin('POST', '/api/admin/settings', { mode: 'test' });
});

test('동의 거절 · 나이 기준 미달은 개인정보를 남기지 않는다', async () => {
  const declines = q.get("SELECT count(*) AS n FROM declines WHERE env = 'test'").n;
  const a = jar(); const s1 = (await a('POST', '/v/onboarding/start', {})).json;
  await a('POST', '/v/onboarding/decline', {});
  assert.equal(q.get("SELECT count(*) AS n FROM declines WHERE env = 'test'").n, declines + 1);
  assert.equal((await detail(s1.session_id)).stages.flag, 'declined');

  const b = jar(); const s2 = (await b('POST', '/v/onboarding/start', {})).json;
  await b('POST', '/v/onboarding/consent', CONSENT);
  const r = await b('POST', '/v/onboarding/profile', { nickname: 'Kid', age: 15, gender: 'man', email: 'kid@example.com' });
  assert.equal(r.res.status, 403); assert.equal(r.json.error, 'under_age');
  const d = await detail(s2.session_id);
  assert.deepEqual([d.profile.nickname, d.profile.age, d.profile.email], [null, null, null]); assert.equal(d.stages.flag, 'under_age');
});

test('개인정보는 관리자만 본다 · 삭제 요청 · 이메일 목록', async () => {
  const v = jar(); const s = await onboard(v);
  assert.equal((await staff('GET', '/api/admin/visitors/' + s.session_id)).res.status, 403);
  assert.equal((await staff('GET', '/api/admin/contacts.csv')).res.status, 403);
  const card = await staff('GET', '/api/staff/session/' + s.code);
  assert.ok(!/Mina|example/i.test(card.text));
  const csv = (await admin('GET', '/api/admin/contacts.csv?env=test')).text;
  assert.ok(csv.includes('mina@example.com') && csv.includes(s.code));
  assert.equal((await admin('DELETE', `/api/admin/visitors/${s.session_id}/pii`)).res.status, 200);
  const d = await detail(s.session_id);
  assert.deepEqual([d.profile.nickname, d.profile.email], [null, null]); assert.ok(d.profile.pii_deleted_at);
  assert.equal(d.survey.filter(a => a.answered).length, 5, '익명 응답은 남는다');
});

test('수집 API는 연동 키 없이는 열리지 않는다', async () => {
  assert.equal((await jar()('POST', '/api/ingest/read', { session_id: 'x' })).res.status, 401);
  assert.equal((await jar()('POST', '/api/ingest/scan-status', { session_id: 'x', status: 'failed' }, { 'x-ksync-key': 'wrong' })).res.status, 401);
});
