import { describe, expect, it } from "vitest";
import {
  buildMonthStats,
  buildSampleEntries,
  calcStreak,
  DiaryEntryItem,
  filterDiaryEntries,
  findOnThisDay,
  formatKoreanMonth,
  formatKoreanShortDate,
  groupEntriesByDay,
  normalizeTags,
  pickDayCover,
  prevDayKey,
  shiftMonthKey,
  toDayKey,
} from "../shared/diary";

function makeEntry(overrides: Partial<DiaryEntryItem> = {}): DiaryEntryItem {
  const takenAt = overrides.takenAt ?? new Date(2026, 11, 25, 14, 0, 0).getTime();
  return {
    id: overrides.id ?? "1",
    takenAt,
    dayKey: overrides.dayKey ?? toDayKey(takenAt),
    photoUrl: overrides.photoUrl ?? "/manus-storage/public/sample.webp",
    photoKey: overrides.photoKey ?? "public/sample.webp",
    place: overrides.place ?? "성수동 카페",
    mood: overrides.mood ?? "calm",
    tags: overrides.tags ?? ["카페"],
    note: overrides.note ?? "따뜻한 라떼 한 잔",
    isSample: overrides.isSample ?? false,
  };
}

describe("photo diary domain logic", () => {
  it("computes consecutive streaks accurately from today or yesterday", () => {
    expect(calcStreak(["2026-12-25", "2026-12-24", "2026-12-23"], "2026-12-25")).toBe(3);
    // If today has not been recorded yet, streak still counts through yesterday
    expect(calcStreak(["2026-12-24", "2026-12-23"], "2026-12-25")).toBe(2);
    // A 1-day gap breaks the streak
    expect(calcStreak(["2026-12-25", "2026-12-23", "2026-12-22"], "2026-12-25")).toBe(1);
    expect(calcStreak([], "2026-12-25")).toBe(0);
  });

  it("picks the representative cover photo prioritizing written notes, mood, and latest time", () => {
    const plain = makeEntry({ id: "a", takenAt: 3000, note: "", mood: "" });
    const withMood = makeEntry({ id: "b", takenAt: 2000, note: "", mood: "happy" });
    const withNote = makeEntry({ id: "c", takenAt: 1000, note: "좋은 하루", mood: "" });
    const withBoth = makeEntry({ id: "d", takenAt: 500, note: "완벽한 하루", mood: "excited" });

    expect(pickDayCover([plain, withMood]).id).toBe("b");
    expect(pickDayCover([plain, withMood, withNote]).id).toBe("c");
    expect(pickDayCover([plain, withMood, withNote, withBoth]).id).toBe("d");
  });

  it("finds the nearest prior year memory for 'N년 전 오늘'", () => {
    const todayEntry = makeEntry({ id: "today", dayKey: "2026-12-25" });
    const twoYearsAgo = makeEntry({ id: "2y", dayKey: "2024-12-25", note: "2년 전 겨울" });
    const oneYearAgo = makeEntry({ id: "1y", dayKey: "2025-12-25", note: "작년 강릉 바다" });

    const mem = findOnThisDay([todayEntry, twoYearsAgo, oneYearAgo], "2026-12-25");
    expect(mem).not.toBeNull();
    expect(mem?.yearsAgo).toBe(1);
    expect(mem?.dayKey).toBe("2025-12-25");
    expect(mem?.cover.id).toBe("1y");

    expect(findOnThisDay([todayEntry], "2026-12-25")).toBeNull();
  });

  it("normalizes hashtags cleanly without duplicates or empty strings", () => {
    expect(
      normalizeTags(["#카페", "  산책 ", "카페", "", "###노을", "a", "b", "c", "d", "e", "f", "g"]),
    ).toEqual(["카페", "산책", "노을", "a", "b", "c", "d", "e"]);
  });

  it("filters diary entries by keyword, mood, tag, and unwritten status", () => {
    const list = [
      makeEntry({ id: "1", place: "성수동 카페", mood: "calm", tags: ["카페"], note: "햇살이 좋다" }),
      makeEntry({ id: "2", place: "한강공원", mood: "excited", tags: ["산책", "노을"], note: "" }),
      makeEntry({ id: "3", place: "우리 집", mood: "happy", tags: ["집"], note: "토스트와 커피" }),
    ];

    expect(filterDiaryEntries(list, { onlyUnwritten: true }).map((e) => e.id)).toEqual(["2"]);
    expect(filterDiaryEntries(list, { q: "한강" }).map((e) => e.id)).toEqual(["2"]);
    expect(filterDiaryEntries(list, { q: "커피" }).map((e) => e.id)).toEqual(["3"]);
    expect(filterDiaryEntries(list, { tag: "노을" }).map((e) => e.id)).toEqual(["2"]);
    expect(filterDiaryEntries(list, { mood: "calm" }).map((e) => e.id)).toEqual(["1"]);
  });

  it("computes monthly calendar stats and groups days in descending order", () => {
    const list = [
      makeEntry({ id: "1", dayKey: "2026-12-25", takenAt: 200, mood: "happy", note: "메모" }),
      makeEntry({ id: "2", dayKey: "2026-12-25", takenAt: 100, mood: "calm", note: "" }),
      makeEntry({ id: "3", dayKey: "2026-12-24", takenAt: 50, mood: "happy", note: "" }),
      makeEntry({ id: "4", dayKey: "2025-12-25", takenAt: 10, mood: "excited", note: "작년" }),
    ];

    const stats = buildMonthStats(list, "2026-12", "2026-12-25");
    expect(stats.photoCount).toBe(3);
    expect(stats.activeDays).toBe(2);
    expect(stats.writtenDays).toBe(1);
    expect(stats.streak).toBe(2);
    expect(stats.moodCounts.happy).toBe(2);
    expect(stats.moodCounts.calm).toBe(1);

    const grouped = groupEntriesByDay(list, "desc");
    expect(grouped.map((g) => g.dayKey)).toEqual(["2026-12-25", "2026-12-24", "2025-12-25"]);
  });

  it("formats dates and builds curated sample entries including 1 year ago today", () => {
    expect(prevDayKey("2026-03-01")).toBe("2026-02-28");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
    expect(formatKoreanMonth("2026-12")).toBe("2026년 12월");
    expect(formatKoreanShortDate("2026-12-25")).toContain("12월 25일");

    const now = new Date(2026, 11, 25, 18, 0, 0).getTime();
    const samples = buildSampleEntries(now);
    expect(samples.length).toBe(6);
    expect(samples.some((s) => s.note === "")).toBe(true);
    const memory = findOnThisDay(samples, toDayKey(now));
    expect(memory?.yearsAgo).toBe(1);
  });
});
