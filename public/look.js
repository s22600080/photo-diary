// 날짜로 돌아보기: 이어 온 날, 몇 년 전 오늘. 화면과 상관없는 계산만 둔다.
const pad = n => String(n).padStart(2, '0');
export const keyOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const before = key => { const d = new Date(key + 'T12:00'); d.setDate(d.getDate() - 1); return keyOf(d); };

export function byDay(entries) {
  const out = new Map();
  for (const e of entries) { const k = keyOf(e.taken); out.has(k) ? out.get(k).push(e) : out.set(k, [e]); }
  return out;
}
/** 오늘까지 이어진 날. 오늘 아직 안 찍었으면 어제까지 센다. */
export function run(days, today) {
  let k = days.has(today) ? today : before(today), n = 0;
  for (; days.has(k); k = before(k)) n++;
  return n;
}
/** 가장 가까운 해의 오늘 */
export function memory(days, today) {
  for (let ago = 1; ago < 100; ago++) {
    const k = `${+today.slice(0, 4) - ago}${today.slice(4)}`;
    if (days.has(k)) return { ago, key: k, entries: days.get(k) };
  }
  return null;
}
/** 그날을 대표할 사진 */
export function cover(entries) {
  const score = e => (e.text ? 4 : 0) + (e.mood ? 2 : 0) + (e.video ? 0 : 1);
  return entries.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && b.taken > a.taken) ? b : a));
}

/* 검색: 장소와 글에서 낱말을 모두 찾고, 기분을 골랐으면 기분도 맞춘다. */
export const match = (e, query, mood) => {
  const hay = `${e.place ?? ''}\n${e.text ?? ''}`.toLocaleLowerCase('ko-KR');
  return (!mood || e.mood === mood) && query.toLocaleLowerCase('ko-KR').split(/\s+/).every(w => hay.includes(w));
};
