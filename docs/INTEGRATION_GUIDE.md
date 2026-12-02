# 얼굴 스캔 서비스 ↔ K-SYNC Pop-up CRM 연동 가이드

얼굴 스캔 · AI 피부 분석 · 제품 추천 서비스(이하 **스캔 서비스**)가 결과를 CRM에 넘기는 방법입니다. 이 문서만 보고 연동할 수 있게 썼습니다.

- CRM은 분석이나 추천을 하지 않습니다. 스캔 서비스가 계산한 결과를 **받아서 저장만** 합니다.
- 얼굴 이미지는 CRM으로 보내지 마세요. 보내도 저장하지 않습니다.
- 방문객 동의 문구에 "사진은 분석에만 쓰고 저장하지 않는다"고 적혀 있습니다. **스캔 서비스도 얼굴 원본 이미지를 저장하지 않아야** 이 문구가 사실이 됩니다.

## 1. 전체 흐름

```
방문객 화면(/start/)                       스캔 서비스                         CRM
Welcome → 동의 → 기본 정보 → 설문 5단계
        │  "Start my face scan"
        └────────────► {scan_url}?session_id=…&visitor_id=…&code=…&env=…&return_url=…
                                  │ (선택) GET  /api/ingest/session/{session_id}  설문 응답 참고
                                  │ (선택) POST /api/ingest/scan-status           started
                                  │ 얼굴 스캔 · 분석 · 추천
                                  ├─────► POST /api/ingest/read                   15개 점수 · 고민 순위 · AI 연령대
                                  ├─────► POST /api/ingest/recommendations        추천 · 제외 제품
                                  │       (실패 시) POST /api/ingest/scan-status  failed
        ◄─────────────────────────┘ return_url 로 방문객을 돌려보냄
"You're all set" + 4자리 코드  →  진열대 QR · 샘플 · 구매는 CRM이 같은 세션에 기록
```

## 2. ID 체계

| 이름 | 예 | 설명 |
|---|---|---|
| `visitor_id` | `v_9d3e7eaa7b63a131` | 방문객 1명. `v_` + 16자리 hex. 닉네임 · 나이 · 이메일은 이 ID 아래 따로 보관되며 스캔 서비스에는 넘기지 않습니다. |
| `session_id` | `03eb8fbfe67ecc053c` | 체험 1회. 18자리 hex. **모든 API 호출의 기준 값**입니다. 추측할 수 없는 값이므로 외부(브랜드 · 분석 도구 · 로그)로 내보내지 마세요. |
| `code` | `RSMH` | 스태프가 샘플 · 구매를 이어 붙일 때 쓰는 4자리 코드. 화면에 보여 줘도 됩니다. |
| `env` | `test` / `live` | 세션이 테스트인지 실전인지. CRM이 정하며 바꿀 수 없습니다. |

두 ID는 방문객이 `/start/`에서 **Let's go**를 누를 때 CRM이 발급합니다. 스캔 서비스가 만들지 않습니다.

## 3. 세션 ID를 넘겨받는 방식

설문이 끝나고 방문객이 **Start my face scan**을 누르면 브라우저가 스캔 서비스 주소로 이동합니다. 주소는 CRM 관리자 화면 → 설정 → *얼굴 스캔 서비스 주소*에 넣습니다(코드 수정 불필요).

- 일반 주소: `https://scan.example.com/start` → 아래 값이 쿼리로 붙습니다.
- 자리 표시 주소: `https://scan.example.com/s/{session_id}?c={code}` → `{이름}`이 값으로 바뀝니다.

| 쿼리 | 설명 |
|---|---|
| `session_id` | 필수. 결과를 보낼 때 그대로 사용 |
| `visitor_id` | 참고용 |
| `code` | 화면에 다시 보여 줄 4자리 코드 |
| `env` | `test` 또는 `live` |
| `return_url` | 스캔이 끝나면(성공 · 실패 모두) 방문객을 이 주소로 보내 주세요. 예: `https://popup.k-sync.ai/start/?done=1` |

돌아온 화면은 CRM 상태를 보고 "You're all set" 또는 "That scan didn't go through → Try the scan again"을 보여 줍니다. 다시 시도하면 **같은 `session_id`**로 스캔 서비스에 다시 들어옵니다.

## 4. 인증 · 공통 규칙

- 주소: `{CRM 주소}/api/ingest/…` (예: `https://popup.k-sync.ai/api/ingest/read`)
- 헤더: `x-ksync-key: ks_…` — 관리자 화면 → 설정의 **연동 키**. 서버에서만 쓰는 것을 권장합니다.
- 본문: `content-type: application/json`, UTF-8
- CORS: 모든 출처 허용(`x-ksync-key`, `content-type`, `idempotency-key` 헤더)
- 시각: ISO 8601 UTC (`2026-12-05T18:04:12Z`). 생략하면 CRM이 받은 시각을 씁니다.

### 중복 방지 · 재시도

- 모든 POST에 `Idempotency-Key: <UUID>` 헤더를 붙이세요. 같은 키로 다시 온 요청은 처리하지 않고 **처음 응답을 그대로** 돌려줍니다(응답 헤더 `idempotent-replay: true`, 48시간 보관).
- 키 없이 다시 보내도 안전합니다. `read`와 `recommendations`는 세션당 **덮어쓰기**라서 여러 번 보내도 한 번 보낸 것과 결과가 같습니다.
- 재시도 기준: 연결 실패 또는 `5xx` → 같은 키로 0.5초, 1초, 2초, 4초 간격 최대 4회. `4xx`는 요청이 잘못된 것이므로 재시도하지 말고 고쳐서 보내세요.
- `read`는 성공했는데 `recommendations`가 실패해도 `read` 결과는 남습니다. `recommendations`만 다시 보내면 됩니다.

### 오류 응답

모든 오류는 `{ "error": "<사유>" }` 형태입니다.

| 상태 | `error` | 뜻 · 조치 |
|---|---|---|
| 401 | `invalid ingest key` | 연동 키 확인 |
| 404 | `unknown session` | 없는 세션이거나 **필수 동의 전** 세션. 결과를 받지 않습니다 |
| 400 | `scores required` | `scores`에 유효한 항목이 하나도 없음 |
| 400 | `status must be started \| failed` | `scan-status`의 값 오류 |
| 500 | `서버 오류가 발생했습니다.` | 같은 키로 재시도 |

## 5. API

### 5-1. `GET /api/ingest/catalog` — 제품 · 브랜드 목록

추천 결과에는 **CRM에 등록된 제품 코드**만 쓸 수 있습니다. 행사 전에 이 목록과 추천 카탈로그의 코드를 맞춰 주세요.

```json
{ "mode": "test",
  "products": [ { "id": 5, "code": "TEST-SODAM-ESSENCE", "name": "First Water Essence", "brand_id": 2, "brand_code": "TEST-SODAM", "brand": "[TEST] Sodam Skin",
                  "role_axes": "hydration,texture", "key_ingredients": "Hyaluronic acid · betaine", "volume": "150 ml", "price_usd": 28, "shelf_cell": "04", "is_test": 1,
                  "qr_url": "https://popup.k-sync.ai/q/TEST-SODAM-ESSENCE" } ] }
```

실전 모드에서는 `[TEST]` 브랜드 제품이 목록에 나오지 않습니다.

### 5-2. `GET /api/ingest/session/{session_id}` — 설문 응답 조회 (선택)

추천에 설문을 쓰고 싶을 때 부릅니다. 닉네임 · 이메일 · 정확한 나이는 들어 있지 않습니다.

```json
{ "session_id": "03eb8fbfe67ecc053c", "visitor_id": "v_9d3e7eaa7b63a131", "code": "RSMH", "env": "test", "source": "onboarding",
  "stage": "scan_pending", "scan_status": "pending",
  "self_reported": { "age_group": "40s", "gender": "male" },
  "survey": { "skin_type": "oily", "concerns": ["pores"], "sensitivity": "low", "avoid": ["none"], "routine": "minimal" },
  "survey_version": "2026-12-05.s1" }
```

| 설문 키 | 값 |
|---|---|
| `skin_type` | `dry` `oily` `combination` `normal` `unsure` |
| `concerns` (최대 3) | `hydration` `redness` `blemishes` `pores` `oiliness` `pigmentation` `brightness` `wrinkles` `elasticity` `texture` `dark_circles` `barrier` — 15개 피부 항목 키와 같습니다 |
| `sensitivity` | `low` `medium` `high` `very_high` |
| `avoid` | `fragrance` `alcohol` `essential_oils` `retinoids` `acids` 또는 `["none"]` |
| `routine` | `minimal` `moderate` `full` |

`self_reported.gender`는 `female` `male` `other` `null`(응답 거부)입니다.

### 5-3. `POST /api/ingest/scan-status` — 스캔 시작 · 실패 알림

| 필드 | 필수 | 설명 |
|---|---|---|
| `session_id` | ✔ | |
| `status` | ✔ | `started` 또는 `failed` |
| `error_code` | | 실패 사유 코드 (예: `NO_FACE`, `CAMERA_DENIED`, `TIMEOUT`) |
| `message` | | 사람이 읽는 설명. 관리자 화면에 표시됩니다 |

```json
{ "session_id": "03eb8fbfe67ecc053c", "status": "failed", "error_code": "NO_FACE", "message": "No face found in frame" }
```
```json
{ "ok": true, "session_id": "03eb8fbfe67ecc053c", "scan_status": "failed" }
```

실패해도 동의 · 기본 정보 · 설문은 그대로 남습니다. 이미 분석 결과가 저장된 세션은 `failed`가 와도 결과를 지우지 않습니다(`scan_status: "completed"`로 응답).

### 5-4. `POST /api/ingest/read` — 피부 분석 결과 저장

| 필드 | 필수 | 설명 |
|---|---|---|
| `session_id` | ✔ | |
| `scores` | ✔ | 15개 항목 점수(0–100, 높을수록 좋음). `{ "hydration": 48 }` 또는 `{ "hydration": { "value": 48 } }` 둘 다 받습니다. 일부만 보내도 됩니다 |
| `concerns` | | 주요 고민과 우선순위. `[{ "axis": "hydration", "priority": 1 }]` 또는 `["hydration", "barrier"]`. 생략하면 CRM이 1순위만 채웁니다(가중치 × 부족분) |
| `ai_age_range` | | AI 추정 나이. `"25-29"`, `"30s"`, `27` 모두 가능. 10살 단위(`10s`–`50+`)로 저장합니다. 방문객이 직접 입력한 나이와 **따로** 보관됩니다 |
| `skin_type` | | AI가 본 피부 타입(자유 문자열) |
| `sync_score` | | 종합 점수 |
| `analyzed_at` | | 분석 완료 시각 |
| `sample` | | `true`면 실제 측정이 아닌 예시 결과. 집계에서 뺍니다 |

점수 키: `hydration` `barrier` `redness` `brightness` `pigmentation` `texture` `congestion` `pores` `oiliness` `blemishes` `wrinkles` `elasticity` `eye` `dark_circles` `puffiness`

성별은 방문객이 직접 고른 값만 씁니다. `gender`를 보내도 방문객 입력 화면에서 만든 세션에는 반영하지 않습니다.

요청 예: [`docs/mock/scan-result.json`](mock/scan-result.json)

```json
{ "ok": true, "session_id": "03eb8fbfe67ecc053c", "top_axis": "hydration", "concerns": ["hydration", "barrier", "redness"], "scores_saved": 15 }
```

### 5-5. `POST /api/ingest/recommendations` — 추천 결과 저장

| 필드 | 필수 | 설명 |
|---|---|---|
| `session_id` | ✔ | |
| `items[]` | ✔ | 추천 제품(최대 12개). 추천이 없으면 빈 배열 |
| `items[].product_code` | ✔* | CRM 제품 코드. *대신 `product_id`(숫자)를 써도 됩니다 |
| `items[].brand_code` | | 보내면 제품의 브랜드와 맞는지 검사합니다(권장) |
| `items[].rank` | | 추천 순위(1부터). 생략하면 배열 순서 |
| `items[].reason_axis` | | 추천 사유가 된 피부 항목 키 — **브랜드 리포트의 "추천 사유 분포"가 이 값으로 만들어집니다** |
| `items[].reason_score` | | 그 항목의 점수 |
| `items[].reason_text` | | 방문객에게 보여 준 사유 문장(400자 이내) |
| `excluded[]` | | 추천에서 뺀 제품. `product_code`(또는 `product_id`), `reason_text` |
| `recommended_at` | | 추천 완료 시각 |

요청 예: [`docs/mock/recommendations.json`](mock/recommendations.json)

```json
{ "ok": true, "session_id": "03eb8fbfe67ecc053c", "saved": 2, "excluded_saved": 1,
  "unknown_products": ["NOPE"],
  "rejected": [ { "product_code": "NOPE", "product_id": null, "reason": "not_registered" } ],
  "qr_base": "https://popup.k-sync.ai/q/", "session_code": "RSMH" }
```

- 저장하지 못한 제품이 있어도 나머지는 저장하고 `200`을 돌려줍니다. **`rejected`가 비어 있는지 꼭 확인하세요.**
- `rejected[].reason`: `not_registered`(CRM에 없는 코드) · `brand_mismatch`(`brand_code`가 제품의 브랜드와 다름) · `test_product_in_live`(실전 세션에 `[TEST]` 제품)
- 추천 화면에 제품 QR을 띄울 때: `{CRM 주소}/qr/{제품코드}.svg?s={session_id}` (이미지) 또는 `{qr_base}{제품코드}?s={session_id}` (링크). 이렇게 하면 방문객이 자기 휴대폰으로 찍어도 같은 세션에 기록됩니다.

## 6. 진행 상태

CRM 방문객 메뉴에 표시되는 단계와, 무엇이 그 단계를 만드는지입니다.

| 단계 | 조건 |
|---|---|
| Onboarding Started | `/start/`에서 시작 |
| Consent Completed | 필수 동의 3개 완료 |
| Profile Completed | 닉네임 · 나이 · 성별 저장 |
| Survey Completed | 설문 5문항 모두 저장 |
| Scan Pending | 스캔으로 넘어감(또는 `scan-status: started`). 실패하면 여기에 "스캔 실패" 표시 |
| Scan Completed | **`/api/ingest/read` 성공** |
| Recommendation Completed | **`/api/ingest/recommendations`로 1개 이상 저장** |
| Experience Completed | 샘플 · 구매 · 반응 기록이 있거나 방문객이 Done을 누름 |

## 7. 테스트

스캔 서비스 없이도 전체 흐름을 돌려 볼 수 있습니다. CRM 기록 모드가 **테스트**여야 합니다(기본값).

1. `npm install && ADMIN_PASSWORD=원하는비밀번호 npm start`
2. 관리자 화면 → 설정 → **가상 방문객 140명 채우기** (`[TEST]` 브랜드 · 제품이 생깁니다)
3. `http://localhost:8787/start/` 에서 설문까지 진행 → **Start my face scan**
4. 스캔 주소를 비워 두었다면 모의 스캔 화면이 열립니다. 주소에 실제로 넘어온 `session_id` 등을 확인할 수 있고, 성공 · 실패를 골라 볼 수 있습니다.
5. 실제 API로 보내 보려면(스캔 서비스가 보낼 요청과 같은 경로):
   ```
   KSYNC_URL=http://localhost:8787 KSYNC_KEY=ks_… node scripts/mock-scan.js <session_id>        # 성공
   KSYNC_URL=http://localhost:8787 KSYNC_KEY=ks_… node scripts/mock-scan.js <session_id> fail   # 실패
   ```
   curl로는:
   ```
   curl -X POST $KSYNC_URL/api/ingest/read -H "x-ksync-key: $KSYNC_KEY" -H "content-type: application/json" \
        -H "idempotency-key: $(uuidgen)" -d @docs/mock/scan-result.json      # session_id를 바꾼 뒤
   ```
6. 관리자 화면 → 방문객에서 그 방문객을 누르면 기본 정보 · 동의 · 설문 · 분석 · 추천 · 타임라인이 한 화면에 보이고, 리포트 메뉴의 `[TEST]` 브랜드 수치에 반영됩니다.

자동 검사: `npm test` (`test/onboarding.test.js`가 이 문서의 흐름 전체를 확인합니다)

### 실전 전 확인

- [ ] 실제 브랜드 · 제품을 CRM에 등록하고, 추천 카탈로그의 제품 코드를 `GET /api/ingest/catalog`와 맞췄다
- [ ] 설정에 스캔 서비스 주소를 넣었고, 스캔 후 `return_url`로 돌아온다
- [ ] 실패 시 `scan-status: failed`를 보내고 `return_url`로 돌려보낸다
- [ ] 스캔 서비스가 얼굴 원본 이미지를 저장하지 않는다
- [ ] 테스트 모드에서 처음부터 끝까지 돌려 본 뒤, 행사 직전에 기록 모드를 **실전**으로 바꿨다
