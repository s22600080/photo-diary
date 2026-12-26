package com.mydiary.photolog;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** 날짜로 돌아보기: 달력, 이어 온 날, 몇 년 전 오늘. 화면과 상관없는 계산만 둔다. */
class Look {
    static LocalDate day(Entry e) { return Instant.ofEpochMilli(e.taken).atZone(ZoneId.systemDefault()).toLocalDate(); }

    static Map<LocalDate, List<Entry>> byDay(List<Entry> all) {
        Map<LocalDate, List<Entry>> out = new HashMap<>();
        for (Entry e : all) out.computeIfAbsent(day(e), k -> new ArrayList<>()).add(e);
        return out;
    }

    /** 오늘까지 이어진 날. 오늘 아직 안 찍었으면 어제까지 센다. */
    static int run(Set<LocalDate> days, LocalDate today) {
        LocalDate d = days.contains(today) ? today : today.minusDays(1);
        int n = 0;
        for (; days.contains(d); d = d.minusDays(1)) n++;
        return n;
    }

    /** 몇 년 전 오늘. 가까운 해부터. */
    static Map<Integer, List<Entry>> memories(Map<LocalDate, List<Entry>> days, LocalDate today) {
        Map<Integer, List<Entry>> out = new TreeMap<>();
        for (Map.Entry<LocalDate, List<Entry>> d : days.entrySet()) {
            int ago = today.getYear() - d.getKey().getYear();
            if (ago > 0 && d.getKey().getMonth() == today.getMonth() && d.getKey().getDayOfMonth() == today.getDayOfMonth()) out.put(ago, d.getValue());
        }
        return out;
    }

    /** 찾는 낱말이 장소나 글, 기분에 모두 들어 있는가 */
    static boolean match(Entry e, String query) {
        String hay = java.util.stream.Stream.of(e.place, e.text, e.mood).filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.joining("\n")).toLowerCase(java.util.Locale.KOREA);
        for (String word : query.toLowerCase(java.util.Locale.KOREA).split("\\s+")) if (!hay.contains(word)) return false;
        return true;
    }

    /** 그날을 대표할 사진: 글을 쓴 것, 기분을 고른 것, 사진, 나중 것 순서 */
    static Entry cover(List<Entry> day) {
        Entry best = null;
        for (Entry e : day) if (best == null || score(e) > score(best) || (score(e) == score(best) && e.taken > best.taken)) best = e;
        return best;
    }
    private static int score(Entry e) { return (e.text.isEmpty() ? 0 : 4) + (e.mood.isEmpty() ? 0 : 2) + (e.video ? 0 : 1); }
}
