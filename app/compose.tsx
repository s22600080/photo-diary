import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { pickDiaryPhoto, PickedPhotoDraft, requestLocationPlace } from "@/lib/media";
import {
  formatKoreanFullDate,
  formatKoreanTime,
  MoodKey,
  MOODS,
  normalizeTags,
  SUGGESTED_TAGS,
  toDayKey,
} from "@/shared/diary";

export default function ComposeScreen() {
  const colors = useColors();
  const router = useRouter();
  const { pendingDraft, setPendingDraft, createEntry } = useDiary();

  const [draft, setDraft] = useState<PickedPhotoDraft | null>(pendingDraft);
  const [place, setPlace] = useState(pendingDraft?.place ?? "");
  const [mood, setMood] = useState<MoodKey | "">("");
  const [tags, setTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (pendingDraft && !draft) {
      setDraft(pendingDraft);
      setPlace(pendingDraft.place || "");
    }
  }, [pendingDraft, draft]);

  const handleRepick = async (source: "camera" | "library") => {
    setErrorMsg(null);
    const res = await pickDiaryPhoto(source);
    if (res.status === "ok") {
      setDraft(res.draft);
      setPendingDraft(res.draft);
      if (res.draft.place && !place) {
        setPlace(res.draft.place);
      }
    } else if (res.status === "error") {
      setErrorMsg(res.message);
    }
  };

  const handleLocate = async () => {
    if (locating) return;
    setLocating(true);
    setErrorMsg(null);
    try {
      const loc = await requestLocationPlace();
      if (loc.place) {
        setPlace(loc.place);
        if (draft) {
          setDraft({ ...draft, lat: loc.lat, lng: loc.lng, place: loc.place });
        }
      } else if (loc.error) {
        setErrorMsg(loc.error);
      }
    } finally {
      setLocating(false);
    }
  };

  const toggleTag = (tag: string) => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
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

  const handleClose = () => {
    setPendingDraft(null);
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await createEntry({
        draft,
        place,
        mood,
        tags,
        note,
        takenAt: draft.takenAt,
      });
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setPendingDraft(null);
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "일기를 저장하지 못했어요.";
      setErrorMsg(msg);
    } finally {
      setSaving(false);
    }
  };

  const takenAt = draft?.takenAt ?? Date.now();
  const dayKey = toDayKey(takenAt);

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Modal Header */}
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={handleClose}
            style={({ pressed }) => [styles.topBtn, { opacity: pressed ? 0.65 : 1 }]}
          >
            <Text style={[styles.cancelText, { color: colors.muted }]}>닫기</Text>
          </Pressable>
          <Text style={[styles.topTitle, { color: colors.foreground }]}>새 사진 일기</Text>
          <Pressable
            onPress={handleSave}
            disabled={!draft || saving}
            style={({ pressed }) => [
              styles.savePill,
              {
                backgroundColor: colors.primary,
                opacity: !draft || saving ? 0.45 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.savePillText}>담기</Text>
            )}
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {errorMsg && (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: colors.surface, borderColor: colors.primary },
              ]}
            >
              <Text style={[styles.errorText, { color: colors.foreground }]}>{errorMsg}</Text>
            </View>
          )}

          {/* Photo Preview or Picker */}
          {draft ? (
            <View style={[styles.photoWrap, { backgroundColor: colors.surface }]}>
              <Image
                source={{ uri: draft.previewUri }}
                style={styles.photo}
                contentFit="cover"
                transition={200}
              />
              <View style={styles.photoOverlayActions}>
                <Pressable
                  onPress={() => handleRepick("camera")}
                  style={({ pressed }) => [
                    styles.overlayChip,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <MaterialIcons name="photo-camera" size={14} color="#FFFFFF" />
                  <Text style={styles.overlayChipText}>다시 찍기</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleRepick("library")}
                  style={({ pressed }) => [
                    styles.overlayChip,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <MaterialIcons name="photo-library" size={14} color="#FFFFFF" />
                  <Text style={styles.overlayChipText}>다른 사진</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.emptyPicker,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <MaterialIcons name="add-a-photo" size={34} color={colors.muted} />
              <Text style={[styles.emptyPickerTitle, { color: colors.foreground }]}>
                오늘의 순간을 골라 주세요
              </Text>
              <View style={styles.pickerBtnRow}>
                <Pressable
                  onPress={() => handleRepick("camera")}
                  style={({ pressed }) => [
                    styles.pickerBtn,
                    { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={[styles.pickerBtnText, { color: "#FFFFFF" }]}>사진 찍기</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleRepick("library")}
                  style={({ pressed }) => [
                    styles.pickerBtn,
                    { backgroundColor: colors.foreground, opacity: pressed ? 0.85 : 1 },
                  ]}
                >
                  <Text style={[styles.pickerBtnText, { color: colors.background }]}>
                    앨범에서 고르기
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Timestamp */}
          <View style={styles.timeBlock}>
            <Text style={[styles.timeMain, { color: colors.foreground }]}>
              {formatKoreanTime(takenAt)}
            </Text>
            <Text style={[styles.timeDate, { color: colors.muted }]}>
              {formatKoreanFullDate(dayKey)}
            </Text>
          </View>

          {/* Place Input */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Text style={[styles.sectionLabel, { color: colors.muted }]}>장소</Text>
              {Platform.OS !== "web" && (
                <Pressable
                  onPress={handleLocate}
                  disabled={locating}
                  style={({ pressed }) => [
                    styles.locateBtn,
                    { opacity: pressed || locating ? 0.65 : 1 },
                  ]}
                >
                  <MaterialIcons name="my-location" size={14} color={colors.primary} />
                  <Text style={[styles.locateBtnText, { color: colors.primary }]}>
                    {locating ? "찾는 중…" : "현재 위치"}
                  </Text>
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
                placeholder="어디에서 찍은 사진인가요? (선택)"
                placeholderTextColor={colors.muted}
                maxLength={200}
                style={[styles.singleInput, { color: colors.foreground }]}
              />
            </View>
          </View>

          {/* Mood Selector */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>오늘의 기분</Text>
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

          {/* Tags Selector */}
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
                placeholder="직접 태그 추가 (예: 커피, 산책)"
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

          {/* One-line Note */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, { color: colors.muted }]}>한 줄 기록</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="쓰고 싶을 때만 가볍게 남겨요. 비워 둬도 사진만으로 일기가 돼요."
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

          <Pressable
            onPress={handleSave}
            disabled={!draft || saving}
            style={({ pressed }) => [
              styles.bottomSaveBtn,
              {
                backgroundColor: colors.primary,
                opacity: !draft || saving ? 0.45 : pressed ? 0.86 : 1,
              },
            ]}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.bottomSaveText}>오늘의 일기에 담기</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 0.75,
  },
  topBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    minWidth: 56,
  },
  cancelText: {
    fontSize: 15.5,
    fontWeight: "600",
  },
  topTitle: {
    fontSize: 16.5,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  savePill: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 999,
    minWidth: 64,
    alignItems: "center",
  },
  savePillText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontWeight: "700",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 48,
    gap: 20,
  },
  errorBox: {
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  photoWrap: {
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
  photoOverlayActions: {
    position: "absolute",
    bottom: 14,
    right: 14,
    flexDirection: "row",
    gap: 8,
  },
  overlayChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(20,20,19,0.68)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  overlayChipText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "600",
  },
  emptyPicker: {
    borderRadius: 22,
    borderWidth: 1,
    paddingVertical: 46,
    paddingHorizontal: 20,
    alignItems: "center",
    gap: 12,
  },
  emptyPickerTitle: {
    fontSize: 16,
    fontWeight: "700",
  },
  pickerBtnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },
  pickerBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  pickerBtnText: {
    fontSize: 14,
    fontWeight: "700",
  },
  timeBlock: {
    gap: 2,
  },
  timeMain: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.7,
  },
  timeDate: {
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
  locateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  locateBtnText: {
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
    minHeight: 120,
    fontSize: 15.5,
    lineHeight: 24,
  },
  bottomSaveBtn: {
    paddingVertical: 16,
    borderRadius: 999,
    alignItems: "center",
    marginTop: 6,
  },
  bottomSaveText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
});
