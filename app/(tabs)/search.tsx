import React, { useMemo, useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { resolvePhotoUri } from "@/lib/media";
import {
  DiaryEntryItem,
  filterDiaryEntries,
  formatKoreanShortDate,
  MOOD_MAP,
  MoodKey,
  MOODS,
  SUGGESTED_TAGS,
} from "@/shared/diary";

export default function SearchScreen() {
  const colors = useColors();
  const router = useRouter();
  const { entries } = useDiary();

  const [query, setQuery] = useState("");
  const [selectedMood, setSelectedMood] = useState<MoodKey | "">("");
  const [selectedTag, setSelectedTag] = useState("");
  const [onlyUnwritten, setOnlyUnwritten] = useState(false);

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries) {
      for (const t of e.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
    if (sorted.length > 0) return sorted;
    return [...SUGGESTED_TAGS];
  }, [entries]);

  const results = useMemo(
    () =>
      filterDiaryEntries(entries, {
        q: query,
        mood: selectedMood,
        tag: selectedTag,
        onlyUnwritten,
      }),
    [entries, query, selectedMood, selectedTag, onlyUnwritten],
  );

  const hasFilter = Boolean(query.trim() || selectedMood || selectedTag || onlyUnwritten);

  const clearAll = () => {
    setQuery("");
    setSelectedMood("");
    setSelectedTag("");
    setOnlyUnwritten(false);
  };

  const haptic = () => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const renderGridItem = ({ item }: { item: DiaryEntryItem }) => {
    const mood = item.mood ? MOOD_MAP[item.mood] : null;
    return (
      <Pressable
        onPress={() => router.push(`/entry/${item.id}`)}
        style={({ pressed }) => [
          styles.gridCard,
          { opacity: pressed ? 0.86 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        ]}
      >
        <View style={[styles.gridThumbWrap, { backgroundColor: colors.surface }]}>
          <Image
            source={{ uri: resolvePhotoUri(item.photoUrl) }}
            style={styles.gridThumb}
            contentFit="cover"
            transition={180}
          />
          <LinearGradient
            colors={["transparent", "rgba(15, 14, 13, 0.72)"]}
            style={styles.gridScrim}
          >
            <Text style={styles.gridDate}>{formatKoreanShortDate(item.dayKey)}</Text>
            {item.place ? (
              <Text style={styles.gridPlace} numberOfLines={1}>
                {item.place}
              </Text>
            ) : null}
          </LinearGradient>
          {mood && (
            <View style={styles.gridMoodDot}>
              <MaterialIcons name={mood.icon} size={12} color="#FFFFFF" />
            </View>
          )}
        </View>
        {item.note.trim().length > 0 && (
          <Text style={[styles.gridNote, { color: colors.foreground }]} numberOfLines={2}>
            {item.note}
          </Text>
        )}
      </Pressable>
    );
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <View style={styles.topArea}>
        <Text style={[styles.screenTitle, { color: colors.foreground }]}>기억 찾기</Text>

        {/* Search Box */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <MaterialIcons name="search" size={20} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="장소, 한 줄 기록, 태그 검색"
            placeholderTextColor={colors.muted}
            style={[styles.searchInput, { color: colors.foreground }]}
            returnKeyType="search"
            clearButtonMode="never"
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery("")} style={{ padding: 4 }}>
              <MaterialIcons name="close" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>

        {/* Mood + Unwritten Filter Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Pressable
            onPress={() => {
              haptic();
              setOnlyUnwritten((v) => !v);
            }}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: onlyUnwritten ? colors.foreground : colors.surface,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                { color: onlyUnwritten ? colors.background : colors.foreground },
              ]}
            >
              글 안 쓴 것만
            </Text>
          </Pressable>
          {MOODS.map((m) => {
            const active = selectedMood === m.key;
            return (
              <Pressable
                key={m.key}
                onPress={() => {
                  haptic();
                  setSelectedMood(active ? "" : m.key);
                }}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: active ? colors.foreground : colors.surface,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <MaterialIcons
                  name={m.icon}
                  size={13}
                  color={active ? colors.background : m.color}
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? colors.background : colors.foreground },
                  ]}
                >
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Tag Filter Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tagRow}
        >
          {availableTags.map((tag) => {
            const active = selectedTag === tag;
            return (
              <Pressable
                key={tag}
                onPress={() => {
                  haptic();
                  setSelectedTag(active ? "" : tag);
                }}
                style={({ pressed }) => [
                  styles.tagPill,
                  {
                    backgroundColor: active ? colors.primary : "transparent",
                    borderColor: active ? colors.primary : colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tagPillText,
                    { color: active ? "#FFFFFF" : colors.muted },
                  ]}
                >
                  #{tag}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Result Summary Bar */}
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryText, { color: colors.muted }]}>
            {hasFilter ? `찾은 기록 ${results.length}개` : `전체 기록 ${results.length}개`}
          </Text>
          {hasFilter && (
            <Pressable onPress={clearAll} style={{ paddingVertical: 4, paddingHorizontal: 6 }}>
              <Text style={[styles.resetText, { color: colors.primary }]}>필터 초기화</Text>
            </Pressable>
          )}
        </View>
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.gridContent}
        renderItem={renderGridItem}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialIcons name="search-off" size={34} color={colors.muted} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              조건에 맞는 기록이 없어요
            </Text>
            <Text style={[styles.emptyDesc, { color: colors.muted }]}>
              다른 키워드나 기분, 태그로 찾아보세요.
            </Text>
          </View>
        }
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topArea: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  screenTitle: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 48,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  chipRow: {
    paddingTop: 12,
    gap: 7,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
  },
  tagRow: {
    paddingTop: 9,
    paddingBottom: 4,
    gap: 6,
  },
  tagPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  tagPillText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    paddingBottom: 10,
  },
  summaryText: {
    fontSize: 13,
    fontWeight: "500",
  },
  resetText: {
    fontSize: 13,
    fontWeight: "600",
  },
  gridContent: {
    paddingHorizontal: 18,
    paddingBottom: 32,
  },
  gridRow: {
    gap: 12,
    marginBottom: 16,
  },
  gridCard: {
    flex: 1,
    maxWidth: "48.5%",
  },
  gridThumbWrap: {
    width: "100%",
    aspectRatio: 4 / 5,
    borderRadius: 16,
    overflow: "hidden",
    position: "relative",
  },
  gridThumb: {
    width: "100%",
    height: "100%",
  },
  gridScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 28,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  gridDate: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  gridPlace: {
    color: "rgba(255,255,255,0.84)",
    fontSize: 11.5,
    marginTop: 1,
  },
  gridMoodDot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(20,20,19,0.56)",
    alignItems: "center",
    justifyContent: "center",
  },
  gridNote: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
    paddingHorizontal: 2,
  },
  emptyBox: {
    alignItems: "center",
    paddingVertical: 64,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16.5,
    fontWeight: "700",
    marginTop: 4,
  },
  emptyDesc: {
    fontSize: 14,
  },
});
