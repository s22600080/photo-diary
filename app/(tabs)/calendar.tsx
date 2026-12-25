import React, { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { resolvePhotoUri } from "@/lib/media";
import {
  buildMonthStats,
  DiaryEntryItem,
  formatKoreanMonth,
  formatKoreanShortDate,
  formatKoreanTime,
  MOODS,
  pickDayCover,
  shiftMonthKey,
  toDayKey,
  toMonthKey,
} from "@/shared/diary";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export default function CalendarScreen() {
  const colors = useColors();
  const router = useRouter();
  const { entries } = useDiary();

  const todayKey = useMemo(() => toDayKey(Date.now()), []);
  const currentMonthKey = useMemo(() => toMonthKey(todayKey), [todayKey]);

  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, DiaryEntryItem[]>();
    for (const e of entries) {
      const list = map.get(e.dayKey);
      if (list) list.push(e);
      else map.set(e.dayKey, [e]);
    }
    return map;
  }, [entries]);

  const stats = useMemo(
    () => buildMonthStats(entries, monthKey, todayKey),
    [entries, monthKey, todayKey],
  );

  const calendarCells = useMemo(() => {
    const [y, m] = monthKey.split("-").map(Number);
    const firstWeekday = new Date(y, m - 1, 1).getDay();
    const totalDays = new Date(y, m, 0).getDate();
    const cells: Array<{ key: string; dayNum: number | null; dayKey: string | null }> = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ key: `pad-start-${i}`, dayNum: null, dayKey: null });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dk = `${monthKey}-${String(d).padStart(2, "0")}`;
      cells.push({ key: dk, dayNum: d, dayKey: dk });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `pad-end-${cells.length}`, dayNum: null, dayKey: null });
    }
    return cells;
  }, [monthKey]);

  const canGoNext = monthKey < currentMonthKey;

  const selectedEntries = useMemo(() => {
    if (!selectedDayKey) return [];
    const list = byDay.get(selectedDayKey) ?? [];
    return [...list].sort((a, b) => a.takenAt - b.takenAt);
  }, [selectedDayKey, byDay]);

  const totalMoodCount = useMemo(
    () => Object.values(stats.moodCounts).reduce((a, b) => a + b, 0),
    [stats.moodCounts],
  );

  const handleMoveMonth = (delta: number) => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    setMonthKey((prev) => shiftMonthKey(prev, delta));
    setSelectedDayKey(null);
  };

  const handleCellPress = (dk: string) => {
    const list = byDay.get(dk);
    if (!list || list.length === 0) return;
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    if (selectedDayKey === dk) {
      router.push(`/day/${dk}`);
    } else {
      setSelectedDayKey(dk);
    }
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.monthTitle, { color: colors.foreground }]}>
              {formatKoreanMonth(monthKey)}
            </Text>
            <Text style={[styles.monthSub, { color: colors.muted }]}>
              {stats.photoCount > 0
                ? `${stats.activeDays}일의 순간이 사진으로 채워졌어요`
                : "이 달에는 아직 기록이 없어요"}
            </Text>
          </View>

          <View style={styles.navGroup}>
            {monthKey !== currentMonthKey && (
              <Pressable
                onPress={() => {
                  setMonthKey(currentMonthKey);
                  setSelectedDayKey(null);
                }}
                style={({ pressed }) => [
                  styles.todayBtn,
                  { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Text style={[styles.todayBtnText, { color: colors.foreground }]}>오늘</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => handleMoveMonth(-1)}
              style={({ pressed }) => [
                styles.arrowBtn,
                { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 },
              ]}
              accessibilityLabel="이전 달"
            >
              <MaterialIcons name="chevron-left" size={24} color={colors.foreground} />
            </Pressable>
            <Pressable
              onPress={() => canGoNext && handleMoveMonth(1)}
              disabled={!canGoNext}
              style={({ pressed }) => [
                styles.arrowBtn,
                {
                  backgroundColor: colors.surface,
                  opacity: !canGoNext ? 0.32 : pressed ? 0.7 : 1,
                },
              ]}
              accessibilityLabel="다음 달"
            >
              <MaterialIcons name="chevron-right" size={24} color={colors.foreground} />
            </Pressable>
          </View>
        </View>

        {/* Weekday Row */}
        <View style={styles.weekRow}>
          {WEEKDAYS.map((w, idx) => (
            <View key={w} style={styles.weekCell}>
              <Text
                style={[
                  styles.weekLabel,
                  { color: idx === 0 ? colors.primary : colors.muted },
                ]}
              >
                {w}
              </Text>
            </View>
          ))}
        </View>

        {/* 7-column Photo Mosaic Grid */}
        <View style={styles.grid}>
          {calendarCells.map((cell) => {
            if (!cell.dayKey || cell.dayNum == null) {
              return <View key={cell.key} style={styles.dayCellOuter} />;
            }
            const dayList = byDay.get(cell.dayKey);
            const hasPhotos = Boolean(dayList && dayList.length > 0);
            const isToday = cell.dayKey === todayKey;
            const isFuture = cell.dayKey > todayKey;
            const isSelected = selectedDayKey === cell.dayKey;
            const cover = hasPhotos ? pickDayCover(dayList!) : null;

            return (
              <View key={cell.key} style={styles.dayCellOuter}>
                <Pressable
                  disabled={!hasPhotos}
                  onPress={() => handleCellPress(cell.dayKey!)}
                  style={({ pressed }) => [
                    styles.dayCellInner,
                    {
                      backgroundColor: hasPhotos
                        ? colors.surface
                        : isToday
                          ? colors.surface
                          : "transparent",
                      borderColor: isSelected
                        ? colors.primary
                        : isToday
                          ? colors.primary
                          : "transparent",
                      borderWidth: isSelected ? 2.5 : isToday && !hasPhotos ? 1.5 : 0,
                      opacity: pressed ? 0.84 : 1,
                    },
                  ]}
                  accessibilityLabel={
                    hasPhotos
                      ? `${cell.dayNum}일, 사진 ${dayList!.length}장`
                      : `${cell.dayNum}일`
                  }
                >
                  {cover && (
                    <>
                      <Image
                        source={{ uri: resolvePhotoUri(cover.photoUrl) }}
                        style={styles.cellPhoto}
                        contentFit="cover"
                        transition={180}
                      />
                      <View style={styles.cellScrim} />
                    </>
                  )}
                  <Text
                    style={[
                      styles.cellNum,
                      {
                        color: hasPhotos
                          ? "#FFFFFF"
                          : isToday
                            ? colors.primary
                            : isFuture
                              ? colors.border
                              : colors.muted,
                      },
                    ]}
                  >
                    {cell.dayNum}
                  </Text>
                  {dayList && dayList.length > 1 && (
                    <View style={styles.multiBadge}>
                      <Text style={styles.multiBadgeText}>{dayList.length}</Text>
                    </View>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>

        {/* Selected Day Quick Preview Card */}
        {selectedDayKey && selectedEntries.length > 0 && (
          <View
            style={[
              styles.previewCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.previewHead}>
              <Text style={[styles.previewDate, { color: colors.foreground }]}>
                {formatKoreanShortDate(selectedDayKey)} · 사진 {selectedEntries.length}장
              </Text>
              <View style={styles.previewActions}>
                <Pressable
                  onPress={() => router.push(`/story/${selectedDayKey}`)}
                  style={({ pressed }) => [
                    styles.miniBtn,
                    { backgroundColor: colors.background, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <MaterialIcons name="play-arrow" size={14} color={colors.foreground} />
                  <Text style={[styles.miniBtnText, { color: colors.foreground }]}>
                    하루 보기
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => router.push(`/day/${selectedDayKey}`)}
                  style={({ pressed }) => [
                    styles.miniBtn,
                    { backgroundColor: colors.primary, opacity: pressed ? 0.82 : 1 },
                  ]}
                >
                  <Text style={[styles.miniBtnText, { color: "#FFFFFF" }]}>열기</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.previewStrip}
            >
              {selectedEntries.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => router.push(`/entry/${item.id}`)}
                  style={({ pressed }) => [
                    styles.previewThumbWrap,
                    { opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Image
                    source={{ uri: resolvePhotoUri(item.photoUrl) }}
                    style={styles.previewThumb}
                    contentFit="cover"
                  />
                  <Text style={[styles.previewTime, { color: colors.muted }]} numberOfLines={1}>
                    {formatKoreanTime(item.takenAt)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Monthly Summary Cards */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {stats.streak}일
            </Text>
            <Text style={[styles.statLabel, { color: colors.muted }]}>이어서 기록</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {stats.photoCount}장
            </Text>
            <Text style={[styles.statLabel, { color: colors.muted }]}>이 달의 사진</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {stats.writtenDays}일
            </Text>
            <Text style={[styles.statLabel, { color: colors.muted }]}>글을 쓴 날</Text>
          </View>
        </View>

        {/* Mood Breakdown Card */}
        <View
          style={[
            styles.moodCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.moodCardTitle, { color: colors.foreground }]}>
            이 달의 기분
          </Text>
          {totalMoodCount === 0 ? (
            <Text style={[styles.moodEmpty, { color: colors.muted }]}>
              사진에 기분을 남겨 두면 한 달의 감정 흐름을 모아 보여 줘요.
            </Text>
          ) : (
            <View style={styles.moodBars}>
              {MOODS.filter((m) => stats.moodCounts[m.key] > 0).map((m) => {
                const count = stats.moodCounts[m.key];
                const pct = Math.max(12, Math.round((count / totalMoodCount) * 100));
                return (
                  <View key={m.key} style={styles.moodRow}>
                    <View style={styles.moodLabelCol}>
                      <MaterialIcons name={m.icon} size={15} color={m.color} />
                      <Text style={[styles.moodLabelText, { color: colors.foreground }]}>
                        {m.label}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors.background }]}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${pct}%`, backgroundColor: m.color },
                        ]}
                      />
                    </View>
                    <Text style={[styles.moodCountText, { color: colors.muted }]}>
                      {count}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  monthTitle: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  monthSub: {
    fontSize: 13.5,
    marginTop: 3,
    letterSpacing: -0.2,
  },
  navGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  todayBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  todayBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  arrowBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  weekRow: {
    flexDirection: "row",
    marginBottom: 8,
  },
  weekCell: {
    flex: 1,
    alignItems: "center",
  },
  weekLabel: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCellOuter: {
    width: "14.2857%",
    aspectRatio: 1,
    padding: 2.5,
  },
  dayCellInner: {
    flex: 1,
    borderRadius: 12,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  cellPhoto: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cellScrim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(18, 16, 14, 0.34)",
  },
  cellNum: {
    fontSize: 13.5,
    fontWeight: "700",
    zIndex: 2,
  },
  multiBadge: {
    position: "absolute",
    bottom: 3,
    right: 3,
    backgroundColor: "rgba(0,0,0,0.58)",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 6,
    zIndex: 2,
  },
  multiBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "700",
  },
  previewCard: {
    marginTop: 18,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    gap: 12,
  },
  previewHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  previewDate: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.3,
    flex: 1,
  },
  previewActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  miniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  miniBtnText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  previewStrip: {
    gap: 10,
  },
  previewThumbWrap: {
    width: 74,
    gap: 5,
  },
  previewThumb: {
    width: 74,
    height: 92,
    borderRadius: 12,
  },
  previewTime: {
    fontSize: 11.5,
    textAlign: "center",
  },
  statsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
  },
  statCard: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontSize: 21,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  moodCard: {
    marginTop: 14,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    gap: 12,
  },
  moodCardTitle: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  moodEmpty: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  moodBars: {
    gap: 10,
  },
  moodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  moodLabelCol: {
    width: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  moodLabelText: {
    fontSize: 13,
    fontWeight: "600",
  },
  barTrack: {
    flex: 1,
    height: 9,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
  },
  moodCountText: {
    width: 24,
    textAlign: "right",
    fontSize: 13,
    fontWeight: "600",
  },
});
