/* K-SYNC Pop-up 연동 스크립트 — 부스 앱(거울 화면)에서 부른다.
   추천 로직은 건드리지 않는다. 기존 앱이 이미 계산한 결과를 그대로 보내 저장만 한다.
   기록 실패가 체험을 막지 않도록 모든 호출은 실패해도 예외를 던지지 않고 null을 돌려준다.

   KSync.init({ endpoint: 'https://popup.example.com', key: 'ks_…' })
   await KSync.start({ consent: true, gender: 'female' | 'male' | 'other' | null })   // 동의 화면 직후
   KSync.read({ scores, age_range, skin_type, sample })                               // /analyze/face 응답 그대로
   KSync.recommend([{ product_code, rank, reason_axis, reason_score, reason_text }], [{ product_code, reason_text }])
   KSync.reaction('PRODUCT-CODE', 'want' | 'later' | 'no')                            // 화면의 1탭 응답
   KSync.qrImage('PRODUCT-CODE')   → 이 방문객 세션이 담긴 QR 이미지 주소
   KSync.code                      → 스태프에게 보여 줄 4자리 코드 */
(function (root) {
  var cfg = { endpoint: '', key: '', test: false }, session = null;
  function post(path, body, tries) {
    tries = tries == null ? 2 : tries;
    return fetch(cfg.endpoint + '/api/ingest/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ksync-key': cfg.key }, body: JSON.stringify(body), keepalive: true })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) {
        if (tries > 0) return new Promise(function (res) { setTimeout(res, 800); }).then(function () { return post(path, body, tries - 1); });
        console.warn('[KSync] ' + path + ' 기록 실패:', e.message); return null;
      });
  }
  var sid = function () { return session && session.session_id; };
  root.KSync = {
    init: function (o) { cfg.endpoint = String(o.endpoint || '').replace(/\/$/, ''); cfg.key = o.key || ''; cfg.test = !!o.test; return this; },
    start: function (o) {
      o = o || {}; session = null;
      return post('session', { consent: o.consent === true, gender: o.gender || null, device: o.device || null, test: cfg.test }).then(function (r) { session = r && r.session_id ? r : null; return session; });
    },
    read: function (r) { return sid() ? post('read', Object.assign({}, r, { session_id: sid(), regions: undefined, images_b64: undefined })) : Promise.resolve(null); },
    recommend: function (items, excluded) { return sid() ? post('recommendations', { session_id: sid(), items: items || [], excluded: excluded || [] }) : Promise.resolve(null); },
    reaction: function (code, value) { return sid() ? post('reaction', { session_id: sid(), product_code: code, value: value }) : Promise.resolve(null); },
    qrUrl: function (code) { return cfg.endpoint + '/q/' + encodeURIComponent(code) + (sid() ? '?s=' + sid() : ''); },
    qrImage: function (code) { return cfg.endpoint + '/qr/' + encodeURIComponent(code) + '.svg' + (sid() ? '?s=' + sid() : ''); },
    end: function () { session = null; },
    get code() { return session ? session.code : null; },
    get sessionId() { return sid() || null; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
