// 서버(CSV)와 화면이 함께 쓰는 라벨. 15개 피부 항목은 기존 K-SYNC 읽기 결과의 키와 같다.
export const AXES = [
  { key: 'hydration', ko: '수분', en: 'Hydration' },
  { key: 'barrier', ko: '장벽', en: 'Barrier' },
  { key: 'redness', ko: '붉은기', en: 'Redness' },
  { key: 'brightness', ko: '밝기 · 톤', en: 'Brightness' },
  { key: 'pigmentation', ko: '색소', en: 'Pigmentation' },
  { key: 'texture', ko: '피부결', en: 'Texture' },
  { key: 'congestion', ko: '피지 막힘', en: 'Congestion' },
  { key: 'pores', ko: '모공', en: 'Pores' },
  { key: 'oiliness', ko: '유분', en: 'Oiliness' },
  { key: 'blemishes', ko: '트러블', en: 'Breakouts' },
  { key: 'wrinkles', ko: '주름', en: 'Lines' },
  { key: 'elasticity', ko: '탄력', en: 'Firmness' },
  { key: 'eye', ko: '눈가', en: 'Eye area' },
  { key: 'dark_circles', ko: '다크서클', en: 'Dark circles' },
  { key: 'puffiness', ko: '붓기', en: 'Puffiness' },
];
export const AXIS_KEYS = AXES.map(a => a.key);
export const axisLabel = (key, lang = 'ko') => {
  if (key === '_other') return lang === 'ko' ? '기타 (5명 미만 통합)' : 'Other (under 5, merged)';
  const a = AXES.find(x => x.key === key);
  return a ? a[lang] : (key || (lang === 'ko' ? '미기록' : 'Not recorded'));
};

export const AGE_GROUPS = ['10s', '20s', '30s', '40s', '50+'];
export const ageLabel = (key, lang = 'ko') => {
  if (key === '_other') return lang === 'ko' ? '기타 (5명 미만 통합)' : 'Other (under 5, merged)';
  const ko = { '10s': '10대', '20s': '20대', '30s': '30대', '40s': '40대', '50+': '50대 이상' };
  const en = { '10s': 'Teens', '20s': '20s', '30s': '30s', '40s': '40s', '50+': '50+' };
  return (lang === 'ko' ? ko : en)[key] || (lang === 'ko' ? '미추정' : 'Not estimated');
};

export const GENDERS = ['female', 'male', 'other'];
export const genderLabel = (key, lang = 'ko') => {
  if (key === '_other') return lang === 'ko' ? '기타 (5명 미만 통합)' : 'Other (under 5, merged)';
  const ko = { female: '여성', male: '남성', other: '기타' };
  const en = { female: 'Female', male: 'Male', other: 'Other' };
  return (lang === 'ko' ? ko : en)[key] || key;
};

export const REACTIONS = ['want', 'later', 'no'];
export const reactionLabel = (key, lang = 'ko') => {
  const ko = { want: '써보고 싶다', later: '나중에 볼게요 (보류)', no: '관심 없음' };
  const en = { want: 'Want to try', later: 'Maybe later', no: 'Not interested' };
  return (lang === 'ko' ? ko : en)[key] || key;
};

export const FEEDBACK_KINDS = ['question', 'usage', 'other'];
export const kindLabel = (key, lang = 'ko') => {
  const ko = { question: '질문', usage: '사용 소감', other: '기타' };
  const en = { question: 'Question', usage: 'After trying', other: 'Other' };
  return (lang === 'ko' ? ko : en)[key] || key;
};
