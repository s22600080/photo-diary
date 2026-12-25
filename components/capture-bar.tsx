import React, { useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useColors } from "@/hooks/use-colors";
import { pickDiaryPhoto } from "@/lib/media";
import { useDiary } from "@/lib/diary-store";

interface CaptureBarProps {
  onError?: (msg: string) => void;
}

export function CaptureBar({ onError }: CaptureBarProps) {
  const colors = useColors();
  const router = useRouter();
  const { setPendingDraft } = useDiary();
  const [busy, setBusy] = useState<"camera" | "library" | null>(null);

  const handlePick = async (source: "camera" | "library") => {
    if (busy) return;
    if (Platform.OS !== "web") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    setBusy(source);
    try {
      const result = await pickDiaryPhoto(source);
      if (result.status === "ok") {
        setPendingDraft(result.draft);
        router.push("/compose");
      } else if (result.status === "error") {
        onError?.(result.message);
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.pillRow}>
        <Pressable
          onPress={() => handlePick("camera")}
          disabled={busy !== null}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.primary,
              opacity: pressed || busy === "camera" ? 0.88 : 1,
              transform: [{ scale: pressed ? 0.97 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="사진 찍기"
        >
          {busy === "camera" ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <View style={styles.shutterDot} />
          )}
          <Text style={styles.primaryLabel}>사진 찍기</Text>
        </Pressable>

        <Pressable
          onPress={() => handlePick("library")}
          disabled={busy !== null}
          style={({ pressed }) => [
            styles.secondaryBtn,
            {
              backgroundColor: colors.foreground,
              opacity: pressed || busy === "library" ? 0.86 : 1,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="앨범에서 고르기"
        >
          {busy === "library" ? (
            <ActivityIndicator size="small" color={colors.background} />
          ) : (
            <MaterialIcons name="photo-library" size={18} color={colors.background} />
          )}
          <Text style={[styles.secondaryLabel, { color: colors.background }]}>앨범</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 16,
    alignItems: "center",
    zIndex: 20,
  },
  pillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  shutterDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#FFFFFF",
  },
  primaryLabel: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 5,
  },
  secondaryLabel: {
    fontSize: 14.5,
    fontWeight: "600",
    letterSpacing: -0.2,
  },
});
