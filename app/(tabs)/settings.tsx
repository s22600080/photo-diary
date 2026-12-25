import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import * as Haptics from "expo-haptics";
import { ScreenContainer } from "@/components/screen-container";
import { ConfirmModal } from "@/components/confirm-modal";
import { startOAuthLogin } from "@/constants/oauth";
import { useColors } from "@/hooks/use-colors";
import { useDiary } from "@/lib/diary-store";
import { calcStreak, toDayKey } from "@/shared/diary";

const REMINDER_HOURS = [20, 21, 22, 23] as const;

export default function SettingsScreen() {
  const colors = useColors();
  const {
    entries,
    mode,
    user,
    isAuthenticated,
    logout,
    settings,
    updateSettings,
    clearSamples,
    seedSamples,
  } = useDiary();

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  const todayKey = useMemo(() => toDayKey(Date.now()), []);

  const stats = useMemo(() => {
    const days = new Set(entries.map((e) => e.dayKey));
    const written = entries.filter((e) => e.note.trim().length > 0).length;
    const samples = entries.filter((e) => e.isSample).length;
    return {
      total: entries.length,
      days: days.size,
      written,
      samples,
      streak: calcStreak(days, todayKey),
    };
  }, [entries, todayKey]);

  const handleLogin = async () => {
    setBusyAction("login");
    setNotice(null);
    try {
      await startOAuthLogin();
    } catch {
      setNotice("로그인 화면을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogoutConfirm = async () => {
    setConfirmLogoutOpen(false);
    setBusyAction("logout");
    try {
      await logout();
      setNotice("로그아웃했어요. 기기 체험 모드로 전환되었습니다.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearSamples = async () => {
    setConfirmClearOpen(false);
    setBusyAction("clear");
    try {
      const count = await clearSamples();
      setNotice(count > 0 ? `예시 일기 ${count}개를 깔끔하게 비웠어요.` : "비울 예시 일기가 없어요.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeedSamples = async () => {
    setBusyAction("seed");
    try {
      const count = await seedSamples();
      setNotice(`예시 일기 ${count}개를 다시 담아 두었어요.`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleReminder = async (value: boolean) => {
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    await updateSettings({ reminderEnabled: value });
    setNotice(
      value
        ? `매일 오후 ${settings.reminderHour - 12}시에 오늘 찍은 사진을 돌아보도록 설정했어요.`
        : "저녁 기록 알림을 껐어요.",
    );
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.screenTitle, { color: colors.foreground }]}>내 일기장</Text>

        {notice && (
          <View
            style={[
              styles.noticeBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.noticeText, { color: colors.foreground }]}>{notice}</Text>
            <Pressable onPress={() => setNotice(null)} style={{ padding: 4 }}>
              <MaterialIcons name="close" size={16} color={colors.muted} />
            </Pressable>
          </View>
        )}

        {/* Account & Cloud Sync Card */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View
              style={[
                styles.avatarCircle,
                { backgroundColor: isAuthenticated ? colors.primary : colors.background },
              ]}
            >
              <MaterialIcons
                name={isAuthenticated ? "cloud-done" : "person-outline"}
                size={22}
                color={isAuthenticated ? "#FFFFFF" : colors.muted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                {isAuthenticated
                  ? user?.name || user?.email || "내 일기 계정"
                  : "기기 체험 모드"}
              </Text>
              <Text style={[styles.cardSub, { color: colors.muted }]}>
                {isAuthenticated
                  ? user?.email || "클라우드 DB와 개인 스토리지에 안전하게 동기화 중이에요"
                  : "로그인하면 사진과 일기가 개인 클라우드에 안전하게 저장돼요"}
              </Text>
            </View>
          </View>

          {isAuthenticated ? (
            <View style={styles.syncFooter}>
              <View style={[styles.statusPill, { backgroundColor: colors.background }]}>
                <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
                <Text style={[styles.statusPillText, { color: colors.foreground }]}>
                  클라우드 동기화 활성화됨
                </Text>
              </View>
              <Pressable
                onPress={() => setConfirmLogoutOpen(true)}
                disabled={busyAction !== null}
                style={({ pressed }) => [
                  styles.outlineBtn,
                  { borderColor: colors.border, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <Text style={[styles.outlineBtnText, { color: colors.muted }]}>로그아웃</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={handleLogin}
              disabled={busyAction !== null}
              style={({ pressed }) => [
                styles.primaryActionBtn,
                { backgroundColor: colors.primary, opacity: pressed ? 0.86 : 1 },
              ]}
            >
              {busyAction === "login" ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <MaterialIcons name="cloud-upload" size={18} color="#FFFFFF" />
              )}
              <Text style={styles.primaryActionText}>계정 연결하고 클라우드에 저장하기</Text>
            </Pressable>
          )}
        </View>

        {/* Diary Insights Summary */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionLabel, { color: colors.muted }]}>나의 기록 요약</Text>
          <View style={styles.summaryGrid}>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: colors.foreground }]}>
                {stats.total}장
              </Text>
              <Text style={[styles.summaryCaption, { color: colors.muted }]}>전체 사진</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: colors.foreground }]}>
                {stats.days}일
              </Text>
              <Text style={[styles.summaryCaption, { color: colors.muted }]}>기록한 날</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: colors.foreground }]}>
                {stats.written}편
              </Text>
              <Text style={[styles.summaryCaption, { color: colors.muted }]}>남긴 글</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: colors.primary }]}>
                {stats.streak}일
              </Text>
              <Text style={[styles.summaryCaption, { color: colors.muted }]}>연속 기록</Text>
            </View>
          </View>
        </View>

        {/* Evening Reminder Preference */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                저녁 한 줄 기록 알림
              </Text>
              <Text style={[styles.cardSub, { color: colors.muted }]}>
                하루를 마무리하며 오늘 찍은 사진에 짧은 메모를 남겨요
              </Text>
            </View>
            <Switch
              value={settings.reminderEnabled}
              onValueChange={handleToggleReminder}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          {settings.reminderEnabled && (
            <View style={styles.hourRow}>
              {REMINDER_HOURS.map((hr) => {
                const active = settings.reminderHour === hr;
                return (
                  <Pressable
                    key={hr}
                    onPress={() => updateSettings({ reminderHour: hr })}
                    style={({ pressed }) => [
                      styles.hourChip,
                      {
                        backgroundColor: active ? colors.foreground : colors.background,
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.hourChipText,
                        { color: active ? colors.background : colors.foreground },
                      ]}
                    >
                      오후 {hr - 12}시
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* Sample Data Management */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionLabel, { color: colors.muted }]}>예시 일기 관리</Text>
          <Text style={[styles.cardSub, { color: colors.muted, marginBottom: 12 }]}>
            처음 둘러보기용으로 담긴 예시 일기를 한 번에 비우거나, 다시 담아 테스트할 수 있어요.
          </Text>
          <View style={styles.sampleActions}>
            {stats.samples > 0 && (
              <Pressable
                onPress={() => setConfirmClearOpen(true)}
                disabled={busyAction !== null}
                style={({ pressed }) => [
                  styles.sampleBtn,
                  { backgroundColor: colors.background, opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <MaterialIcons name="delete-outline" size={16} color={colors.error} />
                <Text style={[styles.sampleBtnText, { color: colors.error }]}>
                  예시 일기 비우기 ({stats.samples})
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={handleSeedSamples}
              disabled={busyAction !== null}
              style={({ pressed }) => [
                styles.sampleBtn,
                { backgroundColor: colors.background, opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <MaterialIcons name="auto-awesome" size={16} color={colors.foreground} />
              <Text style={[styles.sampleBtnText, { color: colors.foreground }]}>
                예시 일기 담아보기
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Brand Footer */}
        <View style={styles.brandFooter}>
          <Image
            source={require("@/assets/images/icon.png")}
            style={styles.footerIcon}
            contentFit="cover"
          />
          <Text style={[styles.footerName, { color: colors.foreground }]}>
            찍으면 일기 · v1.0
          </Text>
          <Text style={[styles.footerTagline, { color: colors.muted }]}>
            {mode === "cloud"
              ? "모든 사진은 본인 계정 전용 비공개 스토리지에 안전하게 보관돼요."
              : "사진을 찍기만 하면 시간과 장소가 담긴 나만의 일기가 돼요."}
          </Text>
        </View>
      </ScrollView>

      <ConfirmModal
        visible={confirmClearOpen}
        title="예시 일기를 모두 비울까요?"
        message="처음 둘러보기용 예시 일기만 정리되고, 직접 찍거나 수정한 내 일기는 그대로 남아요."
        confirmLabel="비우기"
        destructive
        onConfirm={handleClearSamples}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ConfirmModal
        visible={confirmLogoutOpen}
        title="로그아웃할까요?"
        message="클라우드에 저장된 일기는 안전하게 남아 있으며, 다시 로그인하면 언제든 이어서 볼 수 있어요."
        confirmLabel="로그아웃"
        onConfirm={handleLogoutConfirm}
        onCancel={() => setConfirmLogoutOpen(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 44,
    gap: 14,
  },
  screenTitle: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginBottom: 4,
  },
  noticeBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  noticeText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
  card: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 14,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: {
    fontSize: 16.5,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 18.5,
    marginTop: 2,
  },
  syncFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusPillText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  outlineBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  primaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 999,
  },
  primaryActionText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontWeight: "700",
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    letterSpacing: -0.1,
    marginBottom: 12,
  },
  summaryGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  summaryItem: {
    alignItems: "center",
    flex: 1,
    gap: 3,
  },
  summaryNum: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  summaryCaption: {
    fontSize: 12,
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  hourRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  hourChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: "center",
  },
  hourChipText: {
    fontSize: 13,
    fontWeight: "600",
  },
  sampleActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  sampleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  sampleBtnText: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  brandFooter: {
    alignItems: "center",
    paddingTop: 16,
    paddingBottom: 8,
    gap: 6,
  },
  footerIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    marginBottom: 2,
  },
  footerName: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  footerTagline: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
    paddingHorizontal: 20,
  },
});
