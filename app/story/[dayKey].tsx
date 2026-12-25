import React, { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useDiary } from "@/lib/diary-store";
import { resolvePhotoUri } from "@/lib/media";
import { formatKoreanShortDate, formatKoreanTime, MOOD_MAP } from "@/shared/diary";

export default function DayStoryScreen() {
  const { dayKey, startId } = useLocalSearchParams<{ dayKey: string; startId?: string }>();
  const router = useRouter();
  const { entries } = useDiary();

  const resolvedKey = String(dayKey || "");

  const reel = useMemo(
    () =>
      entries
        .filter((e) => e.dayKey === resolvedKey)
        .sort((a, b) => a.takenAt - b.takenAt),
    [entries, resolvedKey],
  );

  const initialPos = useMemo(() => {
    if (!startId) return 0;
    const idx = reel.findIndex((item) => item.id === String(startId));
    return idx >= 0 ? idx : 0;
  }, [reel, startId]);

  const [pos, setPos] = useState(initialPos);
  const [autoPlay, setAutoPlay] = useState(!startId && reel.length > 1);

  useEffect(() => {
    setPos(initialPos);
  }, [initialPos]);

  const closeViewer = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  const step = (delta: number) => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    setPos((prev) => {
      const next = prev + delta;
      if (next >= reel.length) {
        closeViewer();
        return prev;
      }
      return Math.max(0, next);
    });
  };

  useEffect(() => {
    if (!autoPlay || reel.length === 0) return;
    const timer = setTimeout(() => {
      if (pos + 1 >= reel.length) {
        closeViewer();
      } else {
        setPos((prev) => prev + 1);
      }
    }, 3600);
    return () => clearTimeout(timer);
  }, [autoPlay, pos, reel.length]);

  const current = reel[pos];

  if (!current) {
    return (
      <View style={styles.blackRoot}>
        <SafeAreaView style={styles.emptySafe}>
          <Text style={styles.emptyLabel}>표시할 사진이 없어요.</Text>
          <Pressable onPress={closeViewer} style={styles.closeFallbackBtn}>
            <Text style={styles.closeFallbackText}>닫기</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    );
  }

  const moodMeta = current.mood ? MOOD_MAP[current.mood] : null;

  return (
    <View style={styles.blackRoot}>
      {/* Fullscreen Image Stage */}
      <View style={styles.stage}>
        <Image
          source={{ uri: resolvePhotoUri(current.photoUrl) }}
          style={styles.stageImage}
          contentFit="contain"
          transition={180}
        />

        {/* Invisible Left/Right Tap Zones */}
        <View style={styles.tapOverlay}>
          <Pressable
            onPress={() => step(-1)}
            style={styles.tapLeft}
            accessibilityLabel="이전 사진"
          />
          <Pressable
            onPress={() => step(1)}
            style={styles.tapRight}
            accessibilityLabel="다음 사진"
          />
        </View>
      </View>

      {/* Top Gradient Chrome: Progress Bars + Controls */}
      <LinearGradient
        colors={["rgba(0,0,0,0.72)", "transparent"]}
        style={styles.topGradient}
        pointerEvents="box-none"
      >
        <SafeAreaView edges={["top", "left", "right"]} pointerEvents="box-none">
          <View style={styles.progressRow}>
            {reel.map((item, idx) => (
              <View
                key={item.id}
                style={[
                  styles.progressBar,
                  {
                    backgroundColor:
                      idx <= pos ? "#FFFFFF" : "rgba(255, 255, 255, 0.30)",
                  },
                ]}
              />
            ))}
          </View>

          <View style={styles.topControls}>
            <View style={styles.topMeta}>
              <Text style={styles.topDate}>{formatKoreanShortDate(resolvedKey)}</Text>
              <Text style={styles.topIndex}>
                {pos + 1} / {reel.length}
              </Text>
            </View>

            <View style={styles.topActionRow}>
              {reel.length > 1 && (
                <Pressable
                  onPress={() => setAutoPlay((v) => !v)}
                  style={({ pressed }) => [
                    styles.iconBtn,
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                  accessibilityLabel={autoPlay ? "자동 재생 멈춤" : "자동 재생 시작"}
                >
                  <MaterialIcons
                    name={autoPlay ? "pause" : "play-arrow"}
                    size={20}
                    color="#FFFFFF"
                  />
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  setAutoPlay(false);
                  router.replace(`/entry/${current.id}`);
                }}
                style={({ pressed }) => [
                  styles.iconBtn,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
                accessibilityLabel="기록 수정"
              >
                <MaterialIcons name="edit" size={18} color="#FFFFFF" />
              </Pressable>
              <Pressable
                onPress={closeViewer}
                style={({ pressed }) => [
                  styles.iconBtn,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
                accessibilityLabel="닫기"
              >
                <MaterialIcons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </LinearGradient>

      {/* Bottom Caption Overlay */}
      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.82)"]}
        style={styles.bottomGradient}
        pointerEvents="box-none"
      >
        <SafeAreaView edges={["bottom", "left", "right"]}>
          <View style={styles.captionBox}>
            <View style={styles.captionHead}>
              <Text style={styles.captionTime}>{formatKoreanTime(current.takenAt)}</Text>
              {current.place ? (
                <Text style={styles.captionPlace} numberOfLines={1}>
                  ·  {current.place}
                </Text>
              ) : null}
              {moodMeta && (
                <View style={styles.captionMood}>
                  <MaterialIcons name={moodMeta.icon} size={13} color="#FFFFFF" />
                  <Text style={styles.captionMoodText}>{moodMeta.label}</Text>
                </View>
              )}
            </View>

            {current.note.trim().length > 0 && (
              <Text style={styles.captionNote}>{current.note}</Text>
            )}

            {current.tags.length > 0 && (
              <View style={styles.captionTags}>
                {current.tags.map((t) => (
                  <Text key={t} style={styles.captionTagText}>
                    #{t}
                  </Text>
                ))}
              </View>
            )}
          </View>
        </SafeAreaView>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  blackRoot: {
    flex: 1,
    backgroundColor: "#000000",
  },
  emptySafe: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  emptyLabel: {
    color: "#FFFFFF",
    fontSize: 16,
  },
  closeFallbackBtn: {
    backgroundColor: "#2C2C2A",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
  },
  closeFallbackText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  stage: {
    flex: 1,
    position: "relative",
  },
  stageImage: {
    width: "100%",
    height: "100%",
  },
  tapOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: "row",
  },
  tapLeft: {
    flex: 1,
  },
  tapRight: {
    flex: 2,
  },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingBottom: 24,
  },
  progressRow: {
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  progressBar: {
    flex: 1,
    height: 3,
    borderRadius: 2,
  },
  topControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  topMeta: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  topDate: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontWeight: "700",
  },
  topIndex: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 13,
    fontWeight: "600",
  },
  topActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  bottomGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 48,
  },
  captionBox: {
    paddingHorizontal: 20,
    paddingBottom: 18,
    gap: 8,
  },
  captionHead: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  captionTime: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  captionPlace: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 14.5,
    flexShrink: 1,
  },
  captionMood: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255,255,255,0.18)",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  captionMoodText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  captionNote: {
    color: "#FFFFFF",
    fontSize: 15.5,
    lineHeight: 23,
  },
  captionTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  captionTagText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 13,
    fontWeight: "500",
  },
});
