import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT, role TEXT NOT NULL,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_tokens (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, name_ko TEXT,
  is_test INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, note TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, brand_id INTEGER NOT NULL REFERENCES brands(id), code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL, name_ko TEXT, volume TEXT, price_usd REAL, role_axes TEXT, key_ingredients TEXT,
  shelf_cell TEXT, official_url TEXT, amazon_url TEXT, coupon_code TEXT, image_url TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);

-- 방문객 1명 = 익명 세션 1개. 얼굴 이미지·이름·연락처 칸은 두지 않는다.
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, code TEXT NOT NULL, env TEXT NOT NULL, started_at TEXT NOT NULL, device TEXT,
  consent INTEGER NOT NULL, consent_version TEXT, gender TEXT, age_group TEXT, skin_type TEXT,
  top_axis TEXT, sync_score INTEGER, is_sample_read INTEGER NOT NULL DEFAULT 0, read_at TEXT);
CREATE INDEX IF NOT EXISTS sessions_code ON sessions(code, env);
CREATE TABLE IF NOT EXISTS session_scores (
  session_id TEXT NOT NULL, axis TEXT NOT NULL, score INTEGER NOT NULL, PRIMARY KEY (session_id, axis));
CREATE TABLE IF NOT EXISTS declines (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, env TEXT NOT NULL, product_id INTEGER NOT NULL,
  rank INTEGER NOT NULL, reason_axis TEXT, reason_score INTEGER, reason_text TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS recs_session ON recommendations(session_id);
CREATE TABLE IF NOT EXISTS exclusions (
  id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, env TEXT NOT NULL, product_id INTEGER NOT NULL,
  reason_text TEXT, created_at TEXT NOT NULL);

-- QR 스캔, 상세 조회, 구매 링크 클릭. session_id가 비면 '미연결'.
CREATE TABLE IF NOT EXISTS track (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, type TEXT NOT NULL,
  session_id TEXT, product_id INTEGER NOT NULL, channel TEXT);
CREATE INDEX IF NOT EXISTS track_env ON track(env, type);

CREATE TABLE IF NOT EXISTS samples (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, session_id TEXT, product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1, staff_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS reactions (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, session_id TEXT, product_id INTEGER NOT NULL,
  value TEXT NOT NULL, source TEXT NOT NULL, staff_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, session_id TEXT, product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1, unit_price REAL, staff_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS feedback_topics (
  id INTEGER PRIMARY KEY, env TEXT NOT NULL, brand_id INTEGER, product_id INTEGER, kind TEXT NOT NULL,
  text TEXT NOT NULL, text_en TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, session_id TEXT, topic_id INTEGER NOT NULL,
  staff_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);

-- 브랜드사가 전달한 온라인 구매 전환. status=confirmed만 리포트 수치에 합산한다.
CREATE TABLE IF NOT EXISTS conversions (
  id INTEGER PRIMARY KEY, env TEXT NOT NULL, brand_id INTEGER NOT NULL, product_id INTEGER, channel TEXT NOT NULL,
  orders INTEGER NOT NULL DEFAULT 0, units INTEGER, revenue_usd REAL, basis TEXT, period_from TEXT, period_to TEXT,
  status TEXT NOT NULL DEFAULT 'unverified', note TEXT, received_at TEXT NOT NULL, created_by INTEGER);

CREATE TABLE IF NOT EXISTS inventory (
  product_id INTEGER NOT NULL, kind TEXT NOT NULL, initial_qty INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (product_id, kind));
CREATE TABLE IF NOT EXISTS inventory_moves (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, env TEXT NOT NULL, product_id INTEGER NOT NULL, kind TEXT NOT NULL,
  delta INTEGER NOT NULL, note TEXT, staff_id INTEGER);

-- 방문객이 직접 입력한 개인정보(닉네임·나이·이메일)는 이 표에만 둔다. 행동·분석 기록은 sessions 쪽에 있고 visitor_id로만 이어진다.
CREATE TABLE IF NOT EXISTS visitors (
  id TEXT PRIMARY KEY, env TEXT NOT NULL, created_at TEXT NOT NULL, nickname TEXT, age INTEGER, email TEXT,
  marketing_opt_in INTEGER NOT NULL DEFAULT 0, updated_at TEXT, pii_deleted_at TEXT);
CREATE TABLE IF NOT EXISTS consents (
  id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, visitor_id TEXT, env TEXT NOT NULL, item TEXT NOT NULL,
  granted INTEGER NOT NULL, version TEXT, ts TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS consents_session ON consents(session_id);
CREATE TABLE IF NOT EXISTS survey_answers (
  session_id TEXT NOT NULL, env TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, ts TEXT NOT NULL,
  PRIMARY KEY (session_id, question));
-- 외부 서비스가 같은 요청을 다시 보냈을 때 처음 응답을 그대로 돌려주기 위한 기록
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT NOT NULL, path TEXT NOT NULL, body_hash TEXT, status INTEGER NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (key, path));

CREATE TABLE IF NOT EXISTS report_notes (
  brand_id INTEGER NOT NULL, lang TEXT NOT NULL, text TEXT, updated_at TEXT, PRIMARY KEY (brand_id, lang));
`;

// 기존 DB 파일에 칸만 더한다(있는 칸 · 데이터는 건드리지 않는다)
const SESSION_COLUMNS = {
  visitor_id: 'TEXT', source: "TEXT NOT NULL DEFAULT 'booth'",      // booth = 부스 앱이 만든 세션, onboarding = 방문객 입력 화면
  consent_at: 'TEXT', profile_at: 'TEXT', survey_at: 'TEXT', handoff_at: 'TEXT', rec_at: 'TEXT', ended_at: 'TEXT', end_reason: 'TEXT',
  scan_status: 'TEXT', scan_error: 'TEXT',                           // pending | started | completed | failed
  self_age_group: 'TEXT', gender_self: 'TEXT',                       // 직접 입력한 값. age_group은 AI 추정값으로 따로 둔다
  concerns: 'TEXT', survey_version: 'TEXT',
  scan_schema_version: 'TEXT', scan_model_version: 'TEXT', rec_algorithm_version: 'TEXT', rec_none_reason: 'TEXT',   // 스캔 서비스가 알려 준 버전 · 추천 없음 사유
};
const MORE_COLUMNS = { recommendations: { reasons: 'TEXT' }, idempotency: { body_hash: 'TEXT' } };

export const now = () => new Date().toISOString();
export const hashPassword = (pw, salt = randomBytes(16).toString('hex')) =>
  ({ salt, hash: scryptSync(pw, salt, 32).toString('hex') });
export const checkPassword = (pw, salt, hash) => {
  const a = scryptSync(pw, salt, 32), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};

const DEFAULT_SETTINGS = {
  mode: 'test',                       // live | test — 새로 들어오는 기록이 어느 쪽에 쌓이는지
  event_name: 'SF Christmas K-Pop-up',
  event_date: '2026-12-05',
  event_hours: '09:00–15:00',
  event_venue: 'Fort Mason, San Francisco',
  event_tz: 'America/Los_Angeles',
  utm_source: 'ksync',
  utm_medium: 'popup',
  utm_campaign: 'sf-popup-2026-12-05',
  consent_version: '2026-12-05.v1',
  scan_url: '',                       // 얼굴 스캔 서비스 주소. 비어 있으면 테스트 모드에서는 모의 스캔 화면으로 간다
  email_required: '1',                // 1이면 이메일 없이 다음으로 넘어갈 수 없다
  min_age: '18',
  idle_seconds: '120',                // 방문객 화면을 이 시간 동안 건드리지 않으면 초기화
};

export function openDb(path = process.env.DB_PATH || './data/ksync.db') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(SCHEMA);
  const have = new Set(db.prepare('PRAGMA table_info(sessions)').all().map(r => r.name));
  for (const [col, type] of Object.entries(SESSION_COLUMNS)) if (!have.has(col)) db.exec(`ALTER TABLE sessions ADD COLUMN ${col} ${type}`);
  db.exec('CREATE INDEX IF NOT EXISTS sessions_visitor ON sessions(visitor_id)');
  for (const [table, cols] of Object.entries(MORE_COLUMNS)) {
    const got = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name));
    for (const [col, type] of Object.entries(cols)) if (!got.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }

  const q = {
    all: (sql, ...p) => db.prepare(sql).all(...p),
    get: (sql, ...p) => db.prepare(sql).get(...p),
    run: (sql, ...p) => { const r = db.prepare(sql).run(...p); return { id: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    tx: fn => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    raw: db,
  };
  q.setting = key => q.get('SELECT value FROM settings WHERE key = ?', key)?.value ?? null;
  q.setSetting = (key, value) => q.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
  q.settings = () => Object.fromEntries(q.all('SELECT key, value FROM settings').map(r => [r.key, r.value]));

  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (q.setting(k) == null) q.setSetting(k, v);
  if (q.setting('ingest_key') == null) q.setSetting('ingest_key', 'ks_' + randomBytes(18).toString('hex'));

  if (!q.get('SELECT id FROM users LIMIT 1')) {
    const pw = process.env.ADMIN_PASSWORD || randomBytes(6).toString('base64url');
    const { salt, hash } = hashPassword(pw);
    q.run('INSERT INTO users(username, name, role, pass_hash, salt, created_at) VALUES(?,?,?,?,?,?)', 'admin', '관리자', 'admin', hash, salt, now());
    if (!process.env.ADMIN_PASSWORD) console.log(`\n[최초 실행] 관리자 계정이 만들어졌습니다.  아이디: admin  비밀번호: ${pw}\n로그인 후 설정 메뉴에서 비밀번호를 바꿔 주세요.\n`);
  }
  return q;
}
