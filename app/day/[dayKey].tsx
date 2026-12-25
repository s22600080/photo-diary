import React, { useMemo } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { PhotoCard } from "@/components/photo-card";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { formatKoreanFullDate } from "@/shared/diary";

export default function SingleDayScreen() {
  const { dayKey } = useLocalSearchParams<{ dayKey: string }>();
  const colors = useColors();
  const router = useRouter();
  const { entries } = useDiary();

  const resolvedKey = String(dayKey || "");

  const dayEntries = useMemo(
    () =>
      entries
        .filter((e) => e.dayKey === resolvedKey)
        .sort((a, b) => a.takenAt - b.takenAt),
    [entries, resolvedKey],
  );

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
          style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.65 : 1 }]}
        >
          <MaterialIcons name="chevron-left" size={26} color={colors.foreground} />
          <Text style={[styles.backText, { color: colors.foreground }]}>돌아가기</Text>
        </Pressable>

        {dayEntries.length > 0 && (
          <Pressable
            onPress={() => router.push(`/story/${resolvedKey}`)}
            style={({ pressed }) => [
              styles.playPill,
              { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <MaterialIcons name="play-arrow" size={16} color="#FFFFFF" />
            <Text style={styles.playPillText}>하루 보기</Text>
          </Pressable>
        )}
      </View>

      <FlatList
        data={dayEntries}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Text style={[styles.dayTitle, { color: colors.foreground }]}>
              {resolvedKey ? formatKoreanFullDate(resolvedKey) : "하루의 기록"}
            </Text>
            <Text style={[styles.daySub, { color: colors.muted }]}>
              {dayEntries.length > 0
                ? `시간순으로 담긴 사진 ${dayEntries.length}장`
                : "이 날의 기록이 비어 있어요"}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <PhotoCard
            entry={item}
            onPress={() => router.push(`/entry/${item.id}`)}
          />
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              이 날짜에 남아 있는 사진 일기가 없어요.
            </Text>
          </View>
        }
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 0.75,
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
  },
  backText: {
    fontSize: 15.5,
    fontWeight: "600",
  },
  playPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  playPillText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontWeight: "700",
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  headerBlock: {
    paddingTop: 18,
    paddingBottom: 18,
    gap: 4,
  },
  dayTitle: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  daySub: {
    fontSize: 14,
  },
  emptyBox: {
    paddingVertical: 56,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 14.5,
  },
});
