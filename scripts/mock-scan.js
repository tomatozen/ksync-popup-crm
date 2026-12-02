// 얼굴 스캔 서비스 흉내: docs/mock의 예시를 실제 수집 API로 보낸다. 스캔 서비스가 보낼 요청과 같은 경로 · 인증을 쓴다.
//   node scripts/mock-scan.js <session_id> [fail]
//   환경 변수: KSYNC_URL (기본 http://localhost:8787), KSYNC_KEY (관리자 화면 → 설정의 연동 키)
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const [sessionId, outcome] = process.argv.slice(2);
const base = (process.env.KSYNC_URL || 'http://localhost:8787').replace(/\/$/, ''), key = process.env.KSYNC_KEY;
if (!sessionId || !key) { console.error('사용법: KSYNC_KEY=ks_… node scripts/mock-scan.js <session_id> [fail]'); process.exit(1); }
const load = name => ({ ...JSON.parse(readFileSync(new URL(`../docs/mock/${name}.json`, import.meta.url))), session_id: sessionId });

// 실패하면 같은 Idempotency-Key로 다시 보낸다(연동 문서의 재시도 규칙과 같다)
async function post(path, body) {
  const idem = randomUUID();
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${base}/api/ingest/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ksync-key': key, 'idempotency-key': idem }, body: JSON.stringify(body) });
      const json = await r.json();
      if (r.status < 500) { console.log(`${path} → ${r.status}`, JSON.stringify(json)); return r.ok; }
    } catch (e) { console.warn(`${path} 연결 실패, 다시 시도: ${e.message}`); }
    await new Promise(res => setTimeout(res, 500 * 2 ** i));
  }
  return false;
}

await post('scan-status', { session_id: sessionId, status: 'started' });
if (outcome === 'fail') await post('scan-status', load('scan-failed'));
else if (await post('read', load('scan-result'))) await post('recommendations', load('recommendations'));
