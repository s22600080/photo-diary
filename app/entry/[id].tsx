import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { ConfirmModal } from "@/components/confirm-modal";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { resolvePhotoUri } from "@/lib/media";
import {
  formatKoreanFullDate,
  formatKoreanTime,
  MoodKey,
  MOODS,
  normalizeTags,
  SUGGESTED_TAGS,
} from "@/shared/diary";

export default function EntryDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const router = useRouter();
  const { getEntryById, updateEntry, deleteEntry } = useDiary();

  const entry = id ? getEntryById(String(id)) : undefined;

  const [place, setPlace] = useState(entry?.place ?? "");
  const [mood, setMood] = useState<MoodKey | "">(entry?.mood ?? "");
  const [tags, setTags] = useState<string[]>(entry?.tags ?? []);
  const [customTag, setCustomTag] = useState("");
  const [note, setNote] = useState(entry?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!entry) return;
    setPlace(entry.place);
    setMood(entry.mood);
    setTags(entry.tags);
    setNote(entry.note);
  }, [entry?.id]);

  if (!entry) {
    return (
      <ScreenContainer edges={["top", "bottom", "left", "right"]}>
        <View style={styles.missingBox}>
          <Text style={[styles.missingTitle, { color: colors.foreground }]}>
            일기를 찾지 못했어요
          </Text>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
            style={({ pressed }) => [
              styles.backPill,
              { backgroundColor: colors.surface, opacity: pressed ? 0.78 : 1 },
            ]}
          >
            <Text style={[styles.backPillText, { color: colors.foreground }]}>돌아가기</Text>
          </Pressable>
        </View>
      </ScreenContainer>
    );
  }

  const isDirty =
    place.trim() !== entry.place.trim() ||
    mood !== entry.mood ||
    note.trim() !== entry.note.trim() ||
    JSON.stringify(normalizeTags(tags)) !== JSON.stringify(entry.tags);

  const toggleTag = (tag: string) => {
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : normalizeTags([...prev, tag]),
    );
  };

  const addCustomTag = () => {
    const cleaned = customTag.replace(/^#+/, "").trim();
    if (!cleaned) return;
    setTags((prev) => normalizeTags([...prev, cleaned]));
    setCustomTag("");
  };

  const handleSave = async () => {
    if (saving || !isDirty) return;
    setSaving(true);
    try {
      await updateEntry({
        id: entry.id,
        place,
        mood,
        tags,
        note,
      });
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const handleBack = async () => {
    if (isDirty && !saving) {
      try {
        await updateEntry({
          id: entry.id,
          place,
          mood,
          tags,
          note,
        });
      } catch {
        // allow navigation even if background save fails
      }
    }
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  const handleConfirmDelete = async () => {
    setConfirmDeleteOpen(false);
    await deleteEntry(entry.id);
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  const openMap = () => {
    if (entry.lat == null || entry.lng == null) return;
    const url = `https://www.google.com/maps?q=${entry.lat},${entry.lng}`;
    Linking.openURL(url).catch(() => {});
  };

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Nav Bar */}
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={handleBack}
            style={({ pressed }) => [styles.backBtn, { opacity: pressed ? 0.65 : 1 }]}
          >
            <MaterialIcons name="chevron-left" size={26} color={colors.foreground} />
            <Text style={[styles.backText, { color: colors.foreground }]}>
              {isDirty ? "저장하고 돌아가기" : "돌아가기"}
            </Text>
          </Pressable>

          <View style={styles.topRight}>
            {savedToast && (
              <Text style={[styles.savedBadge, { color: colors.success }]}>저장했어요</Text>
            )}
            {isDirty && (
              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={({ pressed }) => [
                  styles.saveBtn,
                  { backgroundColor: colors.primary, opacity: pressed || saving ? 0.8 : 1 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>저장</Text>
                )}
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Full Photo Frame */}
          <Pressable
            onPress={() => router.push(`/story/${entry.dayKey}?startId=${entry.id}`)}
            style={({ pressed }) => [
              styles.photoFrame,
              { backgroundColor: colors.surface, opacity: pressed ? 0.94 : 1 },
            ]}
          >
            <Image
              source={{ uri: resolvePhotoUri(entry.photoUrl) }}
              style={styles.photo}
              contentFit="cover"
              transition={200}
            />
            <View style={styles.fullscreenPill}>
              <MaterialIcons name="fullscreen" size={16} color="#FFFFFF" />
              <Text style={styles.fullscreenText}>크게 보기</Text>
            </View>
          </Pressable>

          {/* Time & Date */}
          <View style={styles.metaHeader}>
            <Text style={[styles.timeText, { color: colors.foreground }]}>
              {formatKoreanTime(entry.takenAt)}
            </Text>
            <Text style={[styles.dateText, { color: colors.muted }]}>
              {formatKoreanFullDate(entry.dayKey)}
            </Text>
          </View>

          {/* Place Input + Optional Map Link */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionLabel, { color: colors.muted }]}>장소</Text>
              {entry.lat != null && entry.lng != null && (
                <Pressable
                  onPress={openMap}
                  style={({ pressed }) => [styles.mapLink, { opacity: pressed ? 0.65 : 1 }]}
                >
                  <MaterialIcons name="map" size={14} color={colors.primary} />
                  <Text style={[styles.mapLinkText, { color: colors.primary }]}>지도에서 보기</Text>
                </Pressable>
              )}
            </View>
            <View
              style={[
                styles.inputBox,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <MaterialIcons name="place" size={18} color={colors.muted} />
              <TextInput
                value={place}
                onChangeText={setPlace}
                placeholder="장소 적기"
                placeholderTextColor={colors.muted}
                maxLength={200}
                style={[styles.singleInput, { color: colors.foreground }]}
              />
            </View>
          </View>

          {/* Mood Chips */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>기분</Text>
            <View style={styles.moodGrid}>
              {MOODS.map((m) => {
                const active = mood === m.key;
                return (
                  <Pressable
                    key={m.key}
                    onPress={() => {
                      if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
                      setMood(active ? "" : m.key);
                    }}
                    style={({ pressed }) => [
                      styles.moodChip,
                      {
                        backgroundColor: active ? colors.foreground : colors.surface,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <MaterialIcons
                      name={m.icon}
                      size={16}
                      color={active ? colors.background : m.color}
                    />
                    <Text
                      style={[
                        styles.moodChipText,
                        { color: active ? colors.background : colors.foreground },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Tags */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>태그</Text>
            <View style={styles.tagWrap}>
              {Array.from(new Set([...tags, ...SUGGESTED_TAGS])).map((tag) => {
                const active = tags.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    onPress={() => toggleTag(tag)}
                    style={({ pressed }) => [
                      styles.tagChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tagChipText,
                        { color: active ? "#FFFFFF" : colors.foreground },
                      ]}
                    >
                      #{tag}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View
              style={[
                styles.customTagRow,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <TextInput
                value={customTag}
                onChangeText={setCustomTag}
                placeholder="새 태그 추가"
                placeholderTextColor={colors.muted}
                maxLength={20}
                onSubmitEditing={addCustomTag}
                returnKeyType="done"
                style={[styles.singleInput, { color: colors.foreground }]}
              />
              <Pressable
                onPress={addCustomTag}
                disabled={!customTag.trim()}
                style={({ pressed }) => [
                  styles.addTagBtn,
                  {
                    backgroundColor: colors.foreground,
                    opacity: !customTag.trim() ? 0.35 : pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text style={[styles.addTagBtnText, { color: colors.background }]}>추가</Text>
              </Pressable>
            </View>
          </View>

          {/* Note Editor */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>기록</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="이 순간에 대해 쓰고 싶을 때 써요"
              placeholderTextColor={colors.muted}
              multiline
              textAlignVertical="top"
              maxLength={10000}
              style={[
                styles.noteInput,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.foreground,
                },
              ]}
            />
          </View>

          {/* Delete Action */}
          <Pressable
            onPress={() => setConfirmDeleteOpen(true)}
            style={({ pressed }) => [styles.deleteRow, { opacity: pressed ? 0.6 : 1 }]}
          >
            <MaterialIcons name="delete-outline" size={17} color={colors.muted} />
            <Text style={[styles.deleteText, { color: colors.muted }]}>일기에서 빼기</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={confirmDeleteOpen}
        title="이 기록을 일기에서 뺄까요?"
        message="삭제한 일기는 되돌릴 수 없어요. 휴대폰 앨범의 원본 사진은 그대로 남아요."
        confirmLabel="빼기"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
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
    letterSpacing: -0.2,
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  savedBadge: {
    fontSize: 13,
    fontWeight: "600",
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 48,
    gap: 20,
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
  fullscreenPill: {
    position: "absolute",
    bottom: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(20, 20, 19, 0.62)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  fullscreenText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "600",
  },
  metaHeader: {
    gap: 2,
  },
  timeText: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  dateText: {
    fontSize: 14,
  },
  section: {
    gap: 10,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: "700",
  },
  mapLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  mapLinkText: {
    fontSize: 13,
    fontWeight: "600",
  },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 48,
  },
  singleInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  moodGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  moodChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  moodChipText: {
    fontSize: 14,
    fontWeight: "600",
  },
  tagWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  tagChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  tagChipText: {
    fontSize: 13,
    fontWeight: "600",
  },
  customTagRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 15,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 6,
    height: 46,
    gap: 8,
  },
  addTagBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addTagBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  noteInput: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    minHeight: 132,
    fontSize: 16,
    lineHeight: 24,
  },
  deleteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 16,
    marginTop: 6,
  },
  deleteText: {
    fontSize: 14,
    fontWeight: "500",
  },
  missingBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  missingTitle: {
    fontSize: 17,
    fontWeight: "700",
  },
  backPill: {
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
  },
  backPillText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
