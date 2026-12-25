export type MoodKey = "happy" | "calm" | "excited" | "neutral" | "tired" | "sad";

export interface MoodMeta {
  key: MoodKey;
  label: string;
  color: string;
  tintLight: string;
  tintDark: string;
  icon: "wb-sunny" | "spa" | "auto-awesome" | "cloud" | "bedtime" | "water-drop";
}

export const MOODS: readonly MoodMeta[] = [
  {
    key: "happy",
    label: "행복",
    color: "#D97706",
    tintLight: "#FEF3C7",
    tintDark: "#3B290E",
    icon: "wb-sunny",
  },
  {
    key: "calm",
    label: "평온",
    color: "#2F855A",
    tintLight: "#DCFCE7",
    tintDark: "#132F21",
    icon: "spa",
  },
  {
    key: "excited",
    label: "설렘",
    color: "#E2411D",
    tintLight: "#FFEDD5",
    tintDark: "#3C1B12",
    icon: "auto-awesome",
  },
  {
    key: "neutral",
    label: "보통",
    color: "#6B6A64",
    tintLight: "#ECEBE5",
    tintDark: "#2A2926",
    icon: "cloud",
  },
  {
    key: "tired",
    label: "지침",
    color: "#6366A1",
    tintLight: "#E8E9F8",
    tintDark: "#21223A",
    icon: "bedtime",
  },
  {
    key: "sad",
    label: "우울",
    color: "#476C9B",
    tintLight: "#E1ECF7",
    tintDark: "#182638",
    icon: "water-drop",
  },
] as const;

export const MOOD_MAP: Record<MoodKey, MoodMeta> = MOODS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<MoodKey, MoodMeta>,
);

export const SUGGESTED_TAGS = [
  "일상",
  "카페",
  "산책",
  "음식",
  "하늘",
  "노을",
  "여행",
  "집",
  "친구",
  "기록",
] as const;

export interface DiaryEntryItem {
  id: string;
  takenAt: number;
  dayKey: string;
  photoUrl: string;
  photoKey: string;
  photoWidth?: number | null;
  photoHeight?: number | null;
  place: string;
  lat?: number | null;
  lng?: number | null;
  mood: MoodKey | "";
  tags: string[];
  note: string;
  isSample: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface DiaryFilter {
  q?: string;
  mood?: MoodKey | "";
  tag?: string;
  onlyUnwritten?: boolean;
  dayKey?: string;
  monthKey?: string;
}

export interface DayGroup<T extends { dayKey: string; takenAt: number }> {
  dayKey: string;
  entries: T[];
}

export interface OnThisDayMemory<T> {
  yearsAgo: number;
  dayKey: string;
  entries: T[];
  cover: T;
}

export interface MonthCalendarStats {
  monthKey: string;
  streak: number;
  photoCount: number;
  writtenDays: number;
  activeDays: number;
  moodCounts: Record<MoodKey, number>;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function toDayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toMonthKey(dayKey: string): string {
  return dayKey.slice(0, 7);
}

export function prevDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  dt.setDate(dt.getDate() - 1);
  return toDayKey(dt.getTime());
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1, 12, 0, 0);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function formatKoreanShortDate(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  return `${m}월 ${d}일 (${WEEKDAYS_KO[dt.getDay()]})`;
}

export function formatKoreanFullDate(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  return `${y}년 ${m}월 ${d}일 (${WEEKDAYS_KO[dt.getDay()]})`;
}

export function formatKoreanMonth(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${y}년 ${m}월`;
}

export function formatKoreanTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  const hours = d.getHours();
  const minutes = pad2(d.getMinutes());
  const period = hours < 12 ? "오전" : "오후";
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${period} ${h12}:${minutes}`;
}

export function isValidMood(val: string): val is MoodKey {
  return val in MOOD_MAP;
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.replace(/^#+/, "").trim().replace(/\s+/g, " ");
    if (!cleaned) continue;
    const clipped = cleaned.slice(0, 20);
    const lower = clipped.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(clipped);
    if (out.length >= 8) break;
  }
  return out;
}

export function parseTagsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return normalizeTags(parsed.filter((item): item is string => typeof item === "string"));
    }
    return [];
  } catch {
    return [];
  }
}

export function groupEntriesByDay<T extends { dayKey: string; takenAt: number }>(
  entries: readonly T[],
  direction: "desc" | "asc" = "desc",
): DayGroup<T>[] {
  const sorted = [...entries].sort((a, b) =>
    direction === "desc" ? b.takenAt - a.takenAt : a.takenAt - b.takenAt,
  );
  const map = new Map<string, T[]>();
  for (const entry of sorted) {
    const bucket = map.get(entry.dayKey);
    if (bucket) bucket.push(entry);
    else map.set(entry.dayKey, [entry]);
  }
  return Array.from(map.entries()).map(([dayKey, list]) => ({
    dayKey,
    entries: list,
  }));
}

/**
 * Picks the representative cover photo for a day.
 * Evolves original look.js cover(): prefers entries with notes (+4), moods (+2), and latest capture time.
 */
export function pickDayCover<T extends { note: string; mood: string; takenAt: number }>(
  entries: readonly T[],
): T {
  const score = (e: T) => (e.note.trim().length > 0 ? 4 : 0) + (e.mood ? 2 : 0);
  return entries.reduce((best, cur) => {
    const sCur = score(cur);
    const sBest = score(best);
    if (sCur > sBest) return cur;
    if (sCur === sBest && cur.takenAt > best.takenAt) return cur;
    return best;
  });
}

/**
 * Calculates consecutive diary recording streak up to today.
 * If nothing has been recorded today yet, continues counting from yesterday.
 */
export function calcStreak(dayKeys: Iterable<string>, todayKey: string): number {
  const set = new Set(dayKeys);
  let cursor = set.has(todayKey) ? todayKey : prevDayKey(todayKey);
  let count = 0;
  while (set.has(cursor)) {
    count += 1;
    cursor = prevDayKey(cursor);
  }
  return count;
}

/**
 * Finds the nearest previous year's entries matching today's MM-DD ("N년 전 오늘").
 */
export function findOnThisDay<
  T extends { dayKey: string; takenAt: number; note: string; mood: string },
>(entries: readonly T[], todayKey: string): OnThisDayMemory<T> | null {
  const todayYear = Number(todayKey.slice(0, 4));
  const suffix = todayKey.slice(4); // "-MM-DD"
  const byDay = new Map<string, T[]>();
  for (const e of entries) {
    const bucket = byDay.get(e.dayKey);
    if (bucket) bucket.push(e);
    else byDay.set(e.dayKey, [e]);
  }
  for (let ago = 1; ago <= 50; ago++) {
    const key = `${todayYear - ago}${suffix}`;
    const list = byDay.get(key);
    if (list && list.length > 0) {
      const sorted = [...list].sort((a, b) => a.takenAt - b.takenAt);
      return {
        yearsAgo: ago,
        dayKey: key,
        entries: sorted,
        cover: pickDayCover(sorted),
      };
    }
  }
  return null;
}

export function filterDiaryEntries<T extends DiaryEntryItem>(
  entries: readonly T[],
  filter: DiaryFilter,
): T[] {
  const q = filter.q?.trim().toLowerCase() ?? "";
  return entries.filter((e) => {
    if (filter.dayKey && e.dayKey !== filter.dayKey) return false;
    if (filter.monthKey && toMonthKey(e.dayKey) !== filter.monthKey) return false;
    if (filter.onlyUnwritten && e.note.trim().length > 0) return false;
    if (filter.mood && e.mood !== filter.mood) return false;
    if (filter.tag && !e.tags.some((t) => t.toLowerCase() === filter.tag!.toLowerCase())) {
      return false;
    }
    if (q) {
      const haystack = [e.note, e.place, ...e.tags].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function buildMonthStats(
  allEntries: readonly DiaryEntryItem[],
  monthKey: string,
  todayKey: string,
): MonthCalendarStats {
  const allDays = new Set(allEntries.map((e) => e.dayKey));
  const monthEntries = allEntries.filter((e) => toMonthKey(e.dayKey) === monthKey);
  const byDay = new Map<string, DiaryEntryItem[]>();
  const moodCounts: Record<MoodKey, number> = {
    happy: 0,
    calm: 0,
    excited: 0,
    neutral: 0,
    tired: 0,
    sad: 0,
  };
  for (const e of monthEntries) {
    const list = byDay.get(e.dayKey);
    if (list) list.push(e);
    else byDay.set(e.dayKey, [e]);
    if (e.mood && isValidMood(e.mood)) {
      moodCounts[e.mood] += 1;
    }
  }
  let writtenDays = 0;
  for (const list of byDay.values()) {
    if (list.some((e) => e.note.trim().length > 0)) writtenDays += 1;
  }
  return {
    monthKey,
    streak: calcStreak(allDays, todayKey),
    photoCount: monthEntries.length,
    writtenDays,
    activeDays: byDay.size,
    moodCounts,
  };
}

export const SAMPLE_PHOTO_URLS = {
  cafe: "/manus-storage/public/async-images/xRY30F8dmNXPRX76QqMHpE/image-1.webp",
  hangang: "/manus-storage/public/async-images/xRY30F8dmNXPRX76QqMHpE/image-2.webp",
  alley: "/manus-storage/public/async-images/xRY30F8dmNXPRX76QqMHpE/image-3.webp",
  breakfast: "/manus-storage/public/async-images/xRY30F8dmNXPRX76QqMHpE/image-4.webp",
  winterSea: "/manus-storage/public/async-images/xRY30F8dmNXPRX76QqMHpE/image-5.webp",
} as const;

export interface SampleSeedSpec {
  id: string;
  takenAt: number;
  dayKey: string;
  photoUrl: string;
  photoKey: string;
  place: string;
  lat: number;
  lng: number;
  mood: MoodKey | "";
  tags: string[];
  note: string;
  isSample: true;
}

/**
 * Generates 6 curated Korean everyday sample diary entries relative to nowMs,
 * spanning today, yesterday, earlier this week, and 1 year ago today.
 */
export function buildSampleEntries(nowMs: number = Date.now()): SampleSeedSpec[] {
  const base = new Date(nowMs);
  const atOffset = (daysOffset: number, hours: number, minutes: number, yearsOffset = 0) => {
    const dt = new Date(
      base.getFullYear() + yearsOffset,
      base.getMonth(),
      base.getDate() + daysOffset,
      hours,
      minutes,
      0,
      0,
    );
    return dt.getTime();
  };

  const t1 = atOffset(0, 15, 20);
  const t2 = atOffset(0, 8, 45);
  const t3 = atOffset(-1, 17, 50);
  const t4 = atOffset(-2, 19, 15);
  const t5 = atOffset(-4, 14, 10);
  const t6 = atOffset(0, 16, 5, -1);

  return [
    {
      id: "sample-1",
      takenAt: t1,
      dayKey: toDayKey(t1),
      photoUrl: SAMPLE_PHOTO_URLS.cafe,
      photoKey: SAMPLE_PHOTO_URLS.cafe,
      place: "성수동 골목 카페",
      lat: 37.5445,
      lng: 127.0561,
      mood: "calm",
      tags: ["카페", "일상"],
      note: "창가로 들어오는 오후 햇살이 좋아서 한참 앉아 있었다. 따뜻한 마들렌과 차가운 라떼 조합은 언제나 옳다.",
      isSample: true,
    },
    {
      id: "sample-2",
      takenAt: t2,
      dayKey: toDayKey(t2),
      photoUrl: SAMPLE_PHOTO_URLS.breakfast,
      photoKey: SAMPLE_PHOTO_URLS.breakfast,
      place: "우리 집 식탁",
      lat: 37.5665,
      lng: 126.978,
      mood: "happy",
      tags: ["집", "음식", "일상"],
      note: "천천히 내린 드립 커피랑 버터 토스트. 서두르지 않은 아침이라 기분이 좋았다.",
      isSample: true,
    },
    {
      id: "sample-3",
      takenAt: t3,
      dayKey: toDayKey(t3),
      photoUrl: SAMPLE_PHOTO_URLS.hangang,
      photoKey: SAMPLE_PHOTO_URLS.hangang,
      place: "망원 한강공원",
      lat: 37.5557,
      lng: 126.8951,
      mood: "excited",
      tags: ["산책", "노을", "하늘"],
      note: "해 질 녘 강물에 번진 주황빛이 너무 예뻐서 발걸음을 멈췄다. 바람이 선선해서 30분 더 걸었다.",
      isSample: true,
    },
    {
      id: "sample-4",
      takenAt: t4,
      dayKey: toDayKey(t4),
      photoUrl: SAMPLE_PHOTO_URLS.alley,
      photoKey: SAMPLE_PHOTO_URLS.alley,
      place: "연남동 동네 골목",
      lat: 37.5661,
      lng: 126.9255,
      mood: "calm",
      tags: ["산책", "일상"],
      note: "비 그친 뒤 골목 빵집 불빛이 따뜻해 보였다. 갓 구운 식빵 냄새 때문에 결국 한 봉지 사 들고 귀가.",
      isSample: true,
    },
    {
      id: "sample-5",
      takenAt: t5,
      dayKey: toDayKey(t5),
      photoUrl: SAMPLE_PHOTO_URLS.cafe,
      photoKey: SAMPLE_PHOTO_URLS.cafe,
      place: "서촌 작은 찻집",
      lat: 37.5796,
      lng: 126.971,
      mood: "neutral",
      tags: ["카페"],
      note: "",
      isSample: true,
    },
    {
      id: "sample-6",
      takenAt: t6,
      dayKey: toDayKey(t6),
      photoUrl: SAMPLE_PHOTO_URLS.winterSea,
      photoKey: SAMPLE_PHOTO_URLS.winterSea,
      place: "강릉 안목해변",
      lat: 37.7731,
      lng: 128.9472,
      mood: "happy",
      tags: ["여행", "하늘", "기록"],
      note: "작년 오늘, 겨울 바다를 보러 훌쩍 떠났던 날. 차가운 공기랑 잔잔한 파도 소리가 아직도 생생하다.",
      isSample: true,
    },
  ];
}
