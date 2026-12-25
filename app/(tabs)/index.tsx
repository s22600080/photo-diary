import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { PhotoCard } from "@/components/photo-card";
import { CaptureBar } from "@/components/capture-bar";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { resolvePhotoUri } from "@/lib/media";
import {
  calcStreak,
  DayGroup,
  DiaryEntryItem,
  filterDiaryEntries,
  findOnThisDay,
  formatKoreanShortDate,
  groupEntriesByDay,
  MoodKey,
  MOODS,
  toDayKey,
} from "@/shared/diary";

export default function TimelineScreen() {
  const colors = useColors();
  const router = useRouter();
  const { entries, loading, refreshing, refresh, mode } = useDiary();

  const [onlyUnwritten, setOnlyUnwritten] = useState(false);
  const [selectedMood, setSelectedMood] = useState<MoodKey | "">("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const todayKey = useMemo(() => toDayKey(Date.now()), []);

  const streak = useMemo(
    () => calcStreak(entries.map((e) => e.dayKey), todayKey),
    [entries, todayKey],
  );

  const unwrittenCount = useMemo(
    () => entries.filter((e) => e.note.trim().length === 0).length,
    [entries],
  );

  const memory = useMemo(() => {
    if (onlyUnwritten || selectedMood) return null;
    return findOnThisDay(entries, todayKey);
  }, [entries, todayKey, onlyUnwritten, selectedMood]);

  const filteredGroups = useMemo<DayGroup<DiaryEntryItem>[]>(() => {
    const filtered = filterDiaryEntries(entries, {
      onlyUnwritten,
      mood: selectedMood,
    });
    return groupEntriesByDay(filtered, "desc");
  }, [entries, onlyUnwritten, selectedMood]);

  const toggleHaptic = () => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      {/* Brand Title & Sync Pill */}
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.brandTitle, { color: colors.foreground }]}>찍으면 일기</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>
            {streak > 0
              ? `${streak}일째 이어서 기록하는 중이에요`
              : "사진 한 장이면 오늘의 일기는 충분해요"}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push("/(tabs)/settings")}
          style={({ pressed }) => [
            styles.modeBadge,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <View
            style={[
              styles.modeDot,
              { backgroundColor: mode === "cloud" ? colors.success : colors.primary },
            ]}
          />
          <Text style={[styles.modeText, { color: colors.foreground }]}>
            {mode === "cloud" ? "클라우드" : "체험 모드"}
          </Text>
        </Pressable>
      </View>

      {/* Error Toast Banner */}
      {errorBanner && (
        <View
          style={[
            styles.errorBox,
            { backgroundColor: colors.surface, borderColor: colors.primary },
          ]}
        >
          <Text style={[styles.errorText, { color: colors.foreground }]}>{errorBanner}</Text>
          <Pressable onPress={() => setErrorBanner(null)} style={{ padding: 4 }}>
            <MaterialIcons name="close" size={16} color={colors.muted} />
          </Pressable>
        </View>
      )}

      {/* Horizontal Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        <Pressable
          onPress={() => {
            toggleHaptic();
            setOnlyUnwritten((v) => !v);
          }}
          style={({ pressed }) => [
            styles.pill,
            {
              backgroundColor: onlyUnwritten ? colors.foreground : colors.surface,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.pillText,
              { color: onlyUnwritten ? colors.background : colors.foreground },
            ]}
          >
            글 안 쓴 것만{unwrittenCount > 0 ? ` ${unwrittenCount}` : ""}
          </Text>
        </Pressable>

        {MOODS.map((m) => {
          const active = selectedMood === m.key;
          return (
            <Pressable
              key={m.key}
              onPress={() => {
                toggleHaptic();
                setSelectedMood(active ? "" : m.key);
              }}
              style={({ pressed }) => [
                styles.pill,
                {
                  backgroundColor: active ? colors.foreground : colors.surface,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <MaterialIcons
                name={m.icon}
                size={14}
                color={active ? colors.background : m.color}
              />
              <Text
                style={[
                  styles.pillText,
                  { color: active ? colors.background : colors.foreground },
                ]}
              >
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* "N년 전 오늘" Memory Card */}
      {memory && (
        <Pressable
          onPress={() => router.push(`/day/${memory.dayKey}`)}
          style={({ pressed }) => [
            styles.memoryCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.88 : 1,
            },
          ]}
        >
          <Image
            source={{ uri: resolvePhotoUri(memory.cover.photoUrl) }}
            style={styles.memoryThumb}
            contentFit="cover"
            transition={200}
          />
          <View style={styles.memoryBody}>
            <View style={styles.memoryTitleRow}>
              <MaterialIcons name="auto-awesome" size={14} color={colors.primary} />
              <Text style={[styles.memoryTitle, { color: colors.foreground }]}>
                {memory.yearsAgo}년 전 오늘
              </Text>
            </View>
            <Text style={[styles.memoryDesc, { color: colors.muted }]} numberOfLines={2}>
              {memory.cover.note.trim() || `사진 ${memory.entries.length}장이 남아 있어요`}
            </Text>
          </View>
          <MaterialIcons name="chevron-right" size={22} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );

  const renderDayGroup = ({ item }: { item: DayGroup<DiaryEntryItem> }) => (
    <View style={styles.daySection}>
      <View style={styles.dayHeader}>
        <View style={styles.dayTitleGroup}>
          <Text style={[styles.dayHeading, { color: colors.foreground }]}>
            {formatKoreanShortDate(item.dayKey)}
          </Text>
          <Text style={[styles.dayCount, { color: colors.muted }]}>
            {item.entries.length}장
          </Text>
        </View>
        <Pressable
          onPress={() => {
            toggleHaptic();
            router.push(`/story/${item.dayKey}`);
          }}
          style={({ pressed }) => [
            styles.playPill,
            {
              backgroundColor: colors.surface,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${formatKoreanShortDate(item.dayKey)} 하루 보기`}
        >
          <MaterialIcons name="play-arrow" size={15} color={colors.foreground} />
          <Text style={[styles.playPillText, { color: colors.foreground }]}>하루 보기</Text>
        </Pressable>
      </View>

      {item.entries.map((entry) => (
        <PhotoCard
          key={entry.id}
          entry={entry}
          onPress={() => router.push(`/entry/${entry.id}`)}
        />
      ))}
    </View>
  );

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      {loading && entries.length === 0 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.muted }]}>
            일기를 불러오는 중이에요…
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredGroups}
          keyExtractor={(item) => item.dayKey}
          renderItem={renderDayGroup}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <View style={[styles.emptyIconWrap, { backgroundColor: colors.surface }]}>
                <MaterialIcons name="photo-camera" size={28} color={colors.muted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                {onlyUnwritten
                  ? "모든 사진에 글을 남겼어요"
                  : selectedMood
                    ? "선택한 기분의 기록이 아직 없어요"
                    : "아직 쌓인 사진 일기가 없어요"}
              </Text>
              <Text style={[styles.emptyDesc, { color: colors.muted }]}>
                {onlyUnwritten || selectedMood
                  ? "필터를 풀면 전체 타임라인을 다시 볼 수 있어요."
                  : "아래의 ‘사진 찍기’나 ‘앨범’을 눌러 첫 순간을 담아 보세요. 글은 쓰고 싶을 때만 적어도 괜찮아요."}
              </Text>
              {(onlyUnwritten || selectedMood) && (
                <Pressable
                  onPress={() => {
                    setOnlyUnwritten(false);
                    setSelectedMood("");
                  }}
                  style={({ pressed }) => [
                    styles.resetBtn,
                    { backgroundColor: colors.surface, opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Text style={[styles.resetBtnText, { color: colors.foreground }]}>
                    전체 기록 보기
                  </Text>
                </Pressable>
              )}
            </View>
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.primary}
            />
          }
        />
      )}

      <CaptureBar onError={(msg) => setErrorBanner(msg)} />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 112,
  },
  headerBlock: {
    paddingTop: 12,
    paddingBottom: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  brandTitle: {
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: -0.9,
    lineHeight: 36,
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
    letterSpacing: -0.2,
  },
  modeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 4,
  },
  modeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  modeText: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
  filterRow: {
    paddingTop: 16,
    paddingBottom: 6,
    gap: 8,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 13.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  memoryCard: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 14,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    gap: 13,
  },
  memoryThumb: {
    width: 64,
    height: 64,
    borderRadius: 14,
  },
  memoryBody: {
    flex: 1,
    gap: 3,
  },
  memoryTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  memoryTitle: {
    fontSize: 15.5,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  memoryDesc: {
    fontSize: 13.5,
    lineHeight: 19,
    letterSpacing: -0.1,
  },
  daySection: {
    marginTop: 22,
  },
  dayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  dayTitleGroup: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 7,
  },
  dayHeading: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  dayCount: {
    fontSize: 13,
    fontWeight: "500",
  },
  playPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  playPillText: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  loadingText: {
    fontSize: 14.5,
  },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 24,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.4,
    marginBottom: 8,
    textAlign: "center",
  },
  emptyDesc: {
    fontSize: 14.5,
    lineHeight: 22,
    textAlign: "center",
  },
  resetBtn: {
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  resetBtnText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
