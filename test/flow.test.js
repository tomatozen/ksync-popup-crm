// 부스 앱 → QR → 스태프 기록 → 리포트까지 한 흐름과, 실전/테스트 분리, 5명 미만 통합을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/index.js';
import { kanon } from '../server/metrics.js';

process.env.ADMIN_PASSWORD = 'test-password-1';
const q = openDb(':memory:');
const app = createApp(q);
const key = q.setting('ingest_key');
let cookie = '';
const call = async (method, path, body, headers = {}) => {
  const res = await app.request(path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { res, json, text };
};
const ingest = (path, body) => call('POST', '/api/ingest/' + path, body, { 'x-ksync-key': key });

test('관리자 API는 로그인 없이 열리지 않는다', async () => {
  assert.equal((await call('GET', '/api/admin/overview')).res.status, 401);
  assert.equal((await call('POST', '/api/ingest/session', { consent: true })).res.status, 401);
});

test('로그인', async () => {
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'wrong' })).res.status, 401);
  const r = await call('POST', '/api/auth/login', { username: 'admin', password: 'test-password-1' });
  assert.equal(r.res.status, 200);
  cookie = r.res.headers.get('set-cookie').split(';')[0];
});

let brandId, serumId, session;
test('브랜드·제품 등록과 실전 모드 전환', async () => {
  brandId = (await call('POST', '/api/admin/brands', { name: 'Acme Skin' })).json.id;
  serumId = (await call('POST', '/api/admin/products', { brand_id: brandId, code: 'ACME-SERUM', name: 'Glow Serum', price_usd: 35, official_url: 'https://acme.example/serum?ref=1', role_axes: 'brightness' })).json.id;
  assert.ok(brandId && serumId);
  assert.equal((await call('POST', '/api/admin/products', { brand_id: brandId, name: 'Bad', official_url: 'javascript:alert(1)' })).res.status, 400);
  await call('POST', '/api/admin/settings', { mode: 'live' });
});

test('동의하지 않으면 세션을 만들지 않는다', async () => {
  const r = await ingest('session', { consent: false });
  assert.equal(r.json.session_id, null);
});

test('체험 → 추천 → QR → 클릭 → 샘플 → 구매가 한 세션으로 이어진다', async () => {
  session = (await ingest('session', { consent: true, gender: 'female' })).json;
  assert.equal(session.env, 'live');
  const scores = { hydration: 71, barrier: 74, brightness: 52, pigmentation: 56, pores: 80 };
  const read = await ingest('read', { session_id: session.session_id, scores, age_range: '30s' });
  assert.equal(read.json.top_axis, 'brightness');
  const rec = await ingest('recommendations', { session_id: session.session_id, items: [{ product_code: 'ACME-SERUM', rank: 1, reason_axis: 'brightness', reason_score: 52, reason_text: 'Brightness 52' }, { product_code: 'NOPE', rank: 2 }] });
  assert.deepEqual(rec.json.unknown_products, ['NOPE']);

  const scan = await call('GET', `/q/ACME-SERUM?s=${session.session_id}`);
  assert.equal(scan.res.status, 302);
  const phone = scan.res.headers.get('set-cookie').split(';')[0];
  const page = await call('GET', '/p/ACME-SERUM', null, { cookie: phone });
  assert.match(page.text, /Glow Serum/);
  const go = await call('GET', '/go/ACME-SERUM/official', null, { cookie: phone });
  const loc = new URL(go.res.headers.get('location'));
  assert.equal(loc.searchParams.get('utm_source'), 'ksync');
  assert.equal(loc.searchParams.get('ref'), '1');
  assert.ok(!loc.toString().includes(session.session_id), '세션 ID가 브랜드 쪽으로 넘어가면 안 된다');

  assert.equal((await call('POST', '/api/staff/record', { type: 'sample', session_code: 'ZZZZ', product_id: serumId })).res.status, 404);
  await call('POST', '/api/staff/record', { type: 'sample', session_code: session.code, product_id: serumId });
  await call('POST', '/api/staff/record', { type: 'purchase', session_code: session.code, product_id: serumId });
  const stray = await call('POST', '/api/staff/record', { type: 'purchase', product_id: serumId });      // 코드 없이 기록 = 미연결
  const undone = await call('POST', '/api/staff/record', { type: 'sample', product_id: serumId });
  await call('POST', '/api/staff/undo', { type: 'sample', id: undone.json.id });
  assert.ok(stray.json.id);
  await call('GET', '/q/ACME-SERUM');                                                                    // 진열대 QR, 세션 없음

  const R = (await call('GET', `/api/admin/report?brand=${brandId}`)).json;
  assert.equal(R.kpi.visitors, 1);
  assert.equal(R.kpi.recommended, 1);
  assert.equal(R.kpi.scans, 2);
  assert.equal(R.kpi.scans_unlinked, 1);
  const p = R.products[0];
  assert.deepEqual(p.funnel, { rec: 1, view: 1, click: 1, purchase: 1 });
  assert.equal(p.purchases.onsite_orders, 2);
  assert.equal(p.purchases.onsite_unlinked, 1);
  assert.equal(p.samples.qty, 1, '되돌린 샘플은 세지 않는다');
});

test('브랜드 리포트는 5명 미만 구간을 드러내지 않는다', async () => {
  const R = (await call('GET', `/api/admin/report?brand=${brandId}`)).json;
  assert.equal(R.audience.age.suppressed, true);
  assert.deepEqual(R.audience.age.rows, []);
  assert.equal(R.products[0].reasons.suppressed, true);
  assert.deepEqual(kanon([{ key: 'a', n: 12 }, { key: 'b', n: 6 }, { key: 'c', n: 3 }]).rows.map(r => [r.key, r.n]), [['a', 12], ['_other', 9]]);
  assert.deepEqual(kanon([{ key: 'a', n: 12 }, { key: 'b', n: 3 }, { key: 'c', n: 4 }]).rows.map(r => [r.key, r.n]), [['a', 12], ['_other', 7]]);
  assert.deepEqual(kanon([{ key: 'a', n: 12 }, { key: 'b', n: 2 }]).rows.map(r => r.key), ['_all']);
});

test('온라인 전환은 확인된 것만 합산하고 미확인은 따로 둔다', async () => {
  await call('POST', '/api/admin/conversions', { brand_id: brandId, product_id: serumId, channel: 'official', orders: 4, status: 'confirmed' });
  await call('POST', '/api/admin/conversions', { brand_id: brandId, product_id: serumId, channel: 'official', orders: 9 });
  const R = (await call('GET', `/api/admin/report?brand=${brandId}`)).json;
  assert.equal(R.kpi.online_confirmed, 4);
  assert.equal(R.kpi.online_unverified, 9);
});

test('테스트 데이터는 실전 집계에 섞이지 않는다', async () => {
  const before = (await call('GET', '/api/admin/overview?env=live')).json.kpi;
  const seeded = (await call('POST', '/api/admin/test/seed', { visitors: 80 })).json;
  assert.ok(seeded.recommendations > 0);
  const after = (await call('GET', '/api/admin/overview?env=live')).json;
  assert.deepEqual(after.kpi, before);
  assert.ok(after.brands.every(b => !b.is_test));
  const t = (await call('GET', '/api/admin/overview?env=test')).json;
  assert.ok(t.kpi.visitors > 50);
  // 실전 모드에서도 테스트 브랜드 제품의 기록은 테스트 쪽으로 간다
  const tp = q.get("SELECT id FROM products WHERE code = 'TEST-DALBIT-GLOW'").id;
  await call('POST', '/api/staff/record', { type: 'sample', product_id: tp });
  assert.deepEqual((await call('GET', '/api/admin/overview?env=live')).json.kpi, before);
  const csv = (await call('GET', `/api/admin/report.csv?brand=${q.get("SELECT id FROM brands WHERE code = 'TEST-DALBIT'").id}&env=test`)).text;
  assert.match(csv, /테스트 데이터/);
  assert.ok(!/[0-9a-f]{18}/.test(csv), 'CSV에 세션 ID가 없어야 한다');
  await call('POST', '/api/admin/test/clear');
  assert.equal((await call('GET', '/api/admin/overview?env=test')).json.kpi.visitors, 0);
  assert.deepEqual((await call('GET', '/api/admin/overview?env=live')).json.kpi, before);
});

test('스태프 계정은 관리자 메뉴에 들어갈 수 없다', async () => {
  await call('POST', '/api/admin/users', { username: 'floor1', password: 'floor-pass-1', role: 'staff' });
  const r = await call('POST', '/api/auth/login', { username: 'floor1', password: 'floor-pass-1' });
  const staff = r.res.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('GET', '/api/admin/overview', null, { cookie: staff })).res.status, 403);
  assert.equal((await call('GET', '/api/staff/context', null, { cookie: staff })).res.status, 200);
});
