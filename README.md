# K-SYNC Pop-up CRM & Brand Analytics

12월 5일 샌프란시스코 팝업에서 방문객 체험·추천·QR·샘플·구매 기록을 익명 세션으로 모으고, 브랜드별 성과 리포트(PDF·CSV)를 만드는 서비스입니다.

## 실행

```
npm install
ADMIN_PASSWORD=원하는비밀번호 npm start      # http://localhost:8787/admin/  (아이디 admin)
npm test                                     # 흐름 · 분리 · 익명화 검사
```

Node 22.13 이상이 필요합니다. DB는 `data/ksync.db` 파일 하나입니다(SQLite). 배포할 때는 `DB_PATH`를 지워지지 않는 디스크 경로로, `PUBLIC_URL`을 방문객이 QR로 들어올 공개 주소로 지정합니다(`.env.example` 참고).

## 화면

| 주소 | 대상 | 언어 |
|---|---|---|
| `/admin/` 개요 · 방문객 · 브랜드 · 제품 · 재고 · 피드백 · 리포트 · 설정 | 관리자 | 한국어 |
| `/admin/#/staff` 현장 기록 | 스태프(태블릿 · 휴대폰) | 한국어 |
| `/q/제품코드` → `/p/제품코드` → `/go/제품코드/official` | 방문객 | 영어 |
| 리포트 | 브랜드 전달용 | 한국어 · 영어 전환 |

## 기존 부스 앱과의 연동

추천 알고리즘은 건드리지 않습니다. 부스 앱이 이미 계산한 결과를 `public/sdk/ksync-track.js`로 보내 저장만 합니다. 붙여 넣을 코드는 **설정 → 부스 앱 연동**에 연동 키와 함께 나옵니다.

1. `KSync.start({ consent, gender })` — 동의 화면 직후. 동의하지 않으면 세션을 만들지 않습니다.
2. `KSync.read({ scores, age_range, … })` — 얼굴 읽기 응답 그대로. 이미지는 보내지 않습니다.
3. `KSync.recommend(items, excluded)` — 제품 코드, 순위, 사유 항목 · 점수 · 문장.
4. `KSync.qrImage(code)`와 `KSync.code` — 세션이 담긴 QR, 스태프용 4자리 코드.
5. `KSync.reaction(code, 'want' | 'later' | 'no')` — 화면의 1탭 응답.

스태프가 따로 입력하는 것은 샘플, 현장 구매, 구두 반응, 질문 · 피드백뿐입니다.

## 세션 연결과 미연결

- 추천 화면 QR에는 세션이 담겨 QR 스캔 · 상세 조회 · 링크 클릭이 그 방문객과 이어집니다.
- 스태프는 화면의 4자리 코드(또는 방금 체험한 방문객 목록)로 샘플 · 구매를 잇습니다.
- 진열대 QR이나 코드 없이 남긴 기록은 `미연결`로 따로 집계하고 퍼널에는 넣지 않습니다.

## 실전 / 테스트 분리

모든 기록에는 `env`(live · test)가 붙습니다. 리허설용 가상 데이터와 `[TEST]` 브랜드는 test에만 쌓이며 실전 집계 · 리포트에 섞이지 않습니다. 테스트 리포트에는 모든 쪽에 `TEST DATA` 표시가 찍힙니다. **행사 시작 전에 설정에서 기록 모드를 ‘실전’으로 바꿔야 합니다.**

## 개인정보

- 얼굴 이미지 · 이름 · 연락처를 받는 칸이 없습니다. 성별은 고객이 직접 고른 값만 저장합니다.
- 브랜드 리포트와 CSV에는 집계만 나가고, 5명 미만 구간은 묶습니다(`server/metrics.js`의 `kanon`).
- 구매 링크에는 UTM만 붙이고 세션 ID는 넘기지 않습니다.
- 공식몰 구매 전환은 브랜드사가 준 데이터 중 ‘확인’으로 표시한 것만 합산하고, 미확인은 따로 보여 줍니다.

## 구조

```
server/index.js     API(수집 · 방문객 · 스태프 · 관리자)와 권한
server/db.js        DB 스키마
server/metrics.js   집계, 리포트, 익명화, CSV
server/visitor.js   방문객 제품 페이지
server/testdata.js  리허설용 가상 데이터
public/admin/       관리자 · 스태프 화면
public/sdk/         부스 앱 연동 스크립트
```
