// 방문객 5단계 설문. 문항을 바꿀 때는 이 파일만 고치고 SURVEY_VERSION을 올린다.
// 2번(고민)의 값은 15개 피부 항목 키와 같아서, 얼굴 읽기 결과 · 추천 사유와 바로 견줄 수 있다.
export const SURVEY_VERSION = '2026-12-05.s1';

export const SURVEY = [
  { key: 'skin_type', type: 'single', ko: '피부 타입',
    title: 'How does your skin usually feel?', hint: 'Think midday, a few hours after washing.',
    options: [
      { value: 'dry', label: 'Dry', sub: 'Tight or flaky', ko: '건성' },
      { value: 'oily', label: 'Oily', sub: 'Shiny all over', ko: '지성' },
      { value: 'combination', label: 'Combination', sub: 'Oily T-zone, dry cheeks', ko: '복합성' },
      { value: 'normal', label: 'Balanced', sub: 'Not much of either', ko: '중성' },
      { value: 'unsure', label: 'Not sure', sub: 'That’s what the scan is for', ko: '모르겠음' },
    ] },
  { key: 'concerns', type: 'multi', max: 3, ko: '주요 피부 고민',
    title: 'What would you most like to work on?', hint: 'Pick up to 3.',
    options: [
      { value: 'hydration', label: 'Dryness', ko: '건조 · 수분' },
      { value: 'redness', label: 'Redness', ko: '붉은기' },
      { value: 'blemishes', label: 'Breakouts', ko: '트러블' },
      { value: 'pores', label: 'Pores', ko: '모공' },
      { value: 'oiliness', label: 'Oil & shine', ko: '유분 · 번들거림' },
      { value: 'pigmentation', label: 'Dark spots', ko: '잡티 · 색소' },
      { value: 'brightness', label: 'Dullness', ko: '칙칙함 · 톤' },
      { value: 'wrinkles', label: 'Fine lines', ko: '잔주름' },
      { value: 'elasticity', label: 'Firmness', ko: '탄력' },
      { value: 'texture', label: 'Rough texture', ko: '피부결' },
      { value: 'dark_circles', label: 'Dark circles', ko: '다크서클' },
      { value: 'barrier', label: 'Irritated skin', sub: 'Stings or feels raw', ko: '장벽 · 자극' },
    ] },
  { key: 'sensitivity', type: 'single', ko: '민감도',
    title: 'How does your skin react to new products?', hint: '',
    options: [
      { value: 'low', label: 'Rarely reacts', sub: 'I can try almost anything', ko: '거의 반응 없음' },
      { value: 'medium', label: 'Sometimes', sub: 'A little redness or stinging now and then', ko: '가끔 반응' },
      { value: 'high', label: 'Often', sub: 'I have to be careful', ko: '자주 반응' },
      { value: 'very_high', label: 'Very sensitive', sub: 'Most new things irritate it', ko: '매우 민감' },
    ] },
  { key: 'avoid', type: 'multi', max: 4, exclusive: 'none', ko: '피하는 성분',
    title: 'Anything you’d rather avoid?', hint: 'Pick any that apply.',
    options: [
      { value: 'fragrance', label: 'Fragrance', ko: '향료' },
      { value: 'alcohol', label: 'Drying alcohol', ko: '알코올' },
      { value: 'essential_oils', label: 'Essential oils', ko: '에센셜 오일' },
      { value: 'retinoids', label: 'Retinol', sub: 'Including if you’re pregnant or nursing', ko: '레티놀' },
      { value: 'acids', label: 'Strong acids', sub: 'AHA / BHA', ko: '강한 산(AHA · BHA)' },
      { value: 'none', label: 'No, I’m open', ko: '없음' },
    ] },
  { key: 'routine', type: 'single', ko: '루틴 단계 수',
    title: 'How many steps is your routine right now?', hint: 'Cleanser counts as one.',
    options: [
      { value: 'minimal', label: '1–2 steps', sub: 'Keep it simple', ko: '1–2단계' },
      { value: 'moderate', label: '3–4 steps', sub: 'A solid basic routine', ko: '3–4단계' },
      { value: 'full', label: '5 or more', sub: 'I love a full routine', ko: '5단계 이상' },
    ] },
];

// 받은 응답을 문항 정의에 맞춰 정리한다. 맞지 않으면 null.
export function validAnswer(key, answer) {
  const Q = SURVEY.find(x => x.key === key);
  if (!Q) return null;
  const ok = new Set(Q.options.map(o => o.value));
  if (Q.type === 'single') return ok.has(answer) ? answer : null;
  let list = [...new Set(Array.isArray(answer) ? answer : [])].filter(v => ok.has(v));
  if (Q.exclusive && list.includes(Q.exclusive)) list = [Q.exclusive];
  return list.length && list.length <= Q.max ? list : null;
}
export const surveyLabel = (key, value, lang = 'ko') => {
  const o = SURVEY.find(x => x.key === key)?.options.find(o => o.value === value);
  return o ? (lang === 'ko' ? o.ko : o.label) : value;
};
