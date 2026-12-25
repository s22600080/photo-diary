import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useColors } from "@/hooks/use-colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { resolvePhotoUri } from "@/lib/media";
import { DiaryEntryItem, formatKoreanTime, MOOD_MAP } from "@/shared/diary";

interface PhotoCardProps {
  entry: DiaryEntryItem;
  onPress: () => void;
  onStoryPress?: () => void;
}

export function PhotoCard({ entry, onPress }: PhotoCardProps) {
  const colors = useColors();
  const scheme = useColorScheme();
  const moodMeta = entry.mood ? MOOD_MAP[entry.mood] : null;
  const resolvedUri = resolvePhotoUri(entry.photoUrl);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.wrapper,
        { transform: [{ scale: pressed ? 0.985 : 1 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${formatKoreanTime(entry.takenAt)} ${entry.place || "사진 일기"}`}
    >
      {/* 4:5 Photo Frame */}
      <View style={[styles.photoFrame, { backgroundColor: colors.surface }]}>
        {resolvedUri ? (
          <Image
            source={{ uri: resolvedUri }}
            style={styles.photo}
            contentFit="cover"
            transition={220}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={styles.placeholder}>
            <MaterialIcons name="photo" size={36} color={colors.muted} />
          </View>
        )}

        {/* Top-right Mood Pill */}
        {moodMeta && (
          <View style={styles.moodBadge}>
            <MaterialIcons name={moodMeta.icon} size={13} color="#FFFFFF" />
            <Text style={styles.moodBadgeText}>{moodMeta.label}</Text>
          </View>
        )}

        {/* Bottom Scrim with Time & Place */}
        <LinearGradient
          colors={["transparent", "rgba(18, 16, 14, 0.22)", "rgba(18, 16, 14, 0.78)"]}
          locations={[0, 0.45, 1]}
          style={styles.scrim}
        >
          <Text style={styles.timeText}>{formatKoreanTime(entry.takenAt)}</Text>
          <View style={styles.placeRow}>
            <MaterialIcons
              name="place"
              size={14}
              color="rgba(255, 255, 255, 0.88)"
              style={{ marginTop: 1 }}
            />
            <Text style={styles.placeText} numberOfLines={1}>
              {entry.place || "장소 기록 없음"}
            </Text>
          </View>
        </LinearGradient>
      </View>

      {/* Optional Note & Tags below frame */}
      <View style={styles.metaArea}>
        {entry.note.trim().length > 0 ? (
          <Text style={[styles.noteText, { color: colors.foreground }]} numberOfLines={3}>
            {entry.note}
          </Text>
        ) : (
          <Text style={[styles.emptyNoteHint, { color: colors.muted }]}>
            탭해서 한 줄 기록 남기기
          </Text>
        )}

        {entry.tags.length > 0 && (
          <View style={styles.tagsRow}>
            {entry.tags.map((tag) => (
              <View
                key={tag}
                style={[
                  styles.tagChip,
                  {
                    backgroundColor:
                      scheme === "dark" ? "rgba(255,255,255,0.07)" : colors.surface,
                  },
                ]}
              >
                <Text style={[styles.tagText, { color: colors.muted }]}>#{tag}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 24,
  },
  photoFrame: {
    width: "100%",
    aspectRatio: 4 / 5,
    borderRadius: 22,
    overflow: "hidden",
    position: "relative",
  },
  photo: {
    width: "100%",
    height: "100%",
  },
  placeholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  moodBadge: {
    position: "absolute",
    top: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(20, 20, 19, 0.56)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  moodBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 56,
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  timeText: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.7,
    lineHeight: 29,
  },
  placeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginTop: 3,
  },
  placeText: {
    color: "rgba(255, 255, 255, 0.88)",
    fontSize: 13.5,
    fontWeight: "500",
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  metaArea: {
    paddingHorizontal: 4,
    paddingTop: 11,
    gap: 8,
  },
  noteText: {
    fontSize: 15.5,
    lineHeight: 23,
    letterSpacing: -0.2,
  },
  emptyNoteHint: {
    fontSize: 13.5,
    letterSpacing: -0.1,
    opacity: 0.78,
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tagText: {
    fontSize: 12.5,
    fontWeight: "500",
    letterSpacing: -0.1,
  },
});
