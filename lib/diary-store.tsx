import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";
import type { PickedPhotoDraft } from "@/lib/media";
import {
  buildSampleEntries,
  DiaryEntryItem,
  MoodKey,
  normalizeTags,
  toDayKey,
} from "@/shared/diary";

const LOCAL_ENTRIES_KEY = "photodiary_entries_v1";
const LOCAL_SEEDED_KEY = "photodiary_seeded_v1";
const LOCAL_SETTINGS_KEY = "photodiary_settings_v1";

export interface DiaryUserSettings {
  reminderEnabled: boolean;
  reminderHour: number;
}

export interface CreateDiaryInput {
  draft: PickedPhotoDraft;
  place: string;
  mood: MoodKey | "";
  tags: string[];
  note: string;
  takenAt?: number;
}

export interface UpdateDiaryInput {
  id: string;
  place?: string;
  mood?: MoodKey | "";
  tags?: string[];
  note?: string;
}

interface DiaryContextValue {
  entries: DiaryEntryItem[];
  loading: boolean;
  refreshing: boolean;
  mode: "cloud" | "local";
  user: ReturnType<typeof useAuth>["user"];
  isAuthenticated: boolean;
  authLoading: boolean;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  settings: DiaryUserSettings;
  pendingDraft: PickedPhotoDraft | null;
  setPendingDraft: (draft: PickedPhotoDraft | null) => void;
  refresh: () => Promise<void>;
  createEntry: (input: CreateDiaryInput) => Promise<DiaryEntryItem>;
  updateEntry: (input: UpdateDiaryInput) => Promise<DiaryEntryItem | null>;
  deleteEntry: (id: string) => Promise<void>;
  clearSamples: () => Promise<number>;
  seedSamples: () => Promise<number>;
  updateSettings: (patch: Partial<DiaryUserSettings>) => Promise<void>;
  getEntryById: (id: string) => DiaryEntryItem | undefined;
}

const DiaryContext = createContext<DiaryContextValue | null>(null);

export function DiaryProvider({ children }: { children: React.ReactNode }) {
  const {
    user,
    isAuthenticated,
    loading: authLoading,
    logout: authLogout,
    refresh: refreshAuth,
  } = useAuth();

  const [localEntries, setLocalEntries] = useState<DiaryEntryItem[]>([]);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [localSettings, setLocalSettings] = useState<DiaryUserSettings>({
    reminderEnabled: false,
    reminderHour: 21,
  });
  const [pendingDraft, setPendingDraft] = useState<PickedPhotoDraft | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const utils = trpc.useUtils();

  const cloudListQuery = trpc.diary.list.useQuery(undefined, {
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const cloudSettingsQuery = trpc.diary.getSettings.useQuery(undefined, {
    enabled: isAuthenticated,
    staleTime: 60_000,
  });

  const uploadAndCreateMutation = trpc.diary.uploadAndCreate.useMutation();
  const updateMutation = trpc.diary.update.useMutation();
  const deleteMutation = trpc.diary.delete.useMutation();
  const clearSamplesMutation = trpc.diary.clearSamples.useMutation();
  const seedSamplesMutation = trpc.diary.seedSamples.useMutation();
  const updateSettingsMutation = trpc.diary.updateSettings.useMutation();

  // Initialize local AsyncStorage entries for instant guest experience
  const loadLocal = useCallback(async () => {
    try {
      const [rawEntries, seeded, rawSettings] = await Promise.all([
        AsyncStorage.getItem(LOCAL_ENTRIES_KEY),
        AsyncStorage.getItem(LOCAL_SEEDED_KEY),
        AsyncStorage.getItem(LOCAL_SETTINGS_KEY),
      ]);

      if (rawSettings) {
        try {
          const parsed = JSON.parse(rawSettings);
          setLocalSettings({
            reminderEnabled: Boolean(parsed.reminderEnabled),
            reminderHour: typeof parsed.reminderHour === "number" ? parsed.reminderHour : 21,
          });
        } catch {
          // ignore malformed local settings
        }
      }

      if (rawEntries) {
        const parsed = JSON.parse(rawEntries) as DiaryEntryItem[];
        setLocalEntries(Array.isArray(parsed) ? parsed : []);
      } else if (!seeded) {
        const initial = buildSampleEntries();
        await AsyncStorage.setItem(LOCAL_ENTRIES_KEY, JSON.stringify(initial));
        await AsyncStorage.setItem(LOCAL_SEEDED_KEY, "1");
        setLocalEntries(initial);
      } else {
        setLocalEntries([]);
      }
    } catch (err) {
      console.error("[DiaryStore] Failed loading local storage:", err);
      setLocalEntries(buildSampleEntries());
    } finally {
      setLocalLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      loadLocal();
    }
  }, [authLoading, isAuthenticated, loadLocal]);

  const persistLocal = useCallback(async (next: DiaryEntryItem[]) => {
    setLocalEntries(next);
    try {
      await AsyncStorage.setItem(LOCAL_ENTRIES_KEY, JSON.stringify(next));
    } catch (err) {
      console.error("[DiaryStore] Failed saving local entries:", err);
    }
  }, []);

  const entries = useMemo(() => {
    if (isAuthenticated) {
      return cloudListQuery.data ?? [];
    }
    return [...localEntries].sort((a, b) => b.takenAt - a.takenAt);
  }, [isAuthenticated, cloudListQuery.data, localEntries]);

  const settings: DiaryUserSettings = useMemo(() => {
    if (isAuthenticated && cloudSettingsQuery.data) {
      return {
        reminderEnabled: Boolean(cloudSettingsQuery.data.reminderEnabled),
        reminderHour: cloudSettingsQuery.data.reminderHour ?? 21,
      };
    }
    return localSettings;
  }, [isAuthenticated, cloudSettingsQuery.data, localSettings]);

  const loading = authLoading || (isAuthenticated ? cloudListQuery.isLoading : !localLoaded);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (isAuthenticated) {
        await Promise.all([
          utils.diary.list.invalidate(),
          utils.diary.getSettings.invalidate(),
        ]);
      } else {
        await loadLocal();
      }
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, utils, loadLocal]);

  const createEntry = useCallback(
    async (input: CreateDiaryInput): Promise<DiaryEntryItem> => {
      const takenAt = input.takenAt ?? input.draft.takenAt ?? Date.now();
      const dayKey = toDayKey(takenAt);
      const cleanedTags = normalizeTags(input.tags);

      if (isAuthenticated) {
        const created = await uploadAndCreateMutation.mutateAsync({
          imageBase64: input.draft.imageBase64,
          mimeType: input.draft.mimeType || "image/jpeg",
          photoWidth: input.draft.width,
          photoHeight: input.draft.height,
          takenAt,
          dayKey,
          place: input.place.trim(),
          lat: input.draft.lat,
          lng: input.draft.lng,
          mood: input.mood,
          tags: cleanedTags,
          note: input.note.trim(),
        });
        await utils.diary.list.invalidate();
        return created;
      }

      const dataUrl = input.draft.previewUri.startsWith("data:")
        ? input.draft.previewUri
        : `data:${input.draft.mimeType || "image/jpeg"};base64,${input.draft.imageBase64}`;

      const item: DiaryEntryItem = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        takenAt,
        dayKey,
        photoUrl: input.draft.previewUri || dataUrl,
        photoKey: "local",
        photoWidth: input.draft.width ?? null,
        photoHeight: input.draft.height ?? null,
        place: input.place.trim(),
        lat: input.draft.lat,
        lng: input.draft.lng,
        mood: input.mood,
        tags: cleanedTags,
        note: input.note.trim(),
        isSample: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await persistLocal([item, ...localEntries]);
      return item;
    },
    [isAuthenticated, uploadAndCreateMutation, utils, localEntries, persistLocal],
  );

  const updateEntry = useCallback(
    async (input: UpdateDiaryInput): Promise<DiaryEntryItem | null> => {
      if (isAuthenticated) {
        const numericId = Number(input.id);
        if (!Number.isInteger(numericId) || numericId <= 0) return null;
        const updated = await updateMutation.mutateAsync({
          id: numericId,
          place: input.place,
          mood: input.mood,
          tags: input.tags,
          note: input.note,
        });
        await utils.diary.list.invalidate();
        return updated;
      }

      let found: DiaryEntryItem | null = null;
      const next = localEntries.map((item) => {
        if (item.id !== input.id) return item;
        found = {
          ...item,
          place: input.place !== undefined ? input.place.trim() : item.place,
          mood: input.mood !== undefined ? input.mood : item.mood,
          tags: input.tags !== undefined ? normalizeTags(input.tags) : item.tags,
          note: input.note !== undefined ? input.note.trim() : item.note,
          isSample: false,
          updatedAt: Date.now(),
        };
        return found;
      });
      await persistLocal(next);
      return found;
    },
    [isAuthenticated, updateMutation, utils, localEntries, persistLocal],
  );

  const deleteEntry = useCallback(
    async (id: string): Promise<void> => {
      if (isAuthenticated) {
        const numericId = Number(id);
        if (!Number.isInteger(numericId) || numericId <= 0) return;
        await deleteMutation.mutateAsync({ id: numericId });
        await utils.diary.list.invalidate();
        return;
      }

      const next = localEntries.filter((item) => item.id !== id);
      await persistLocal(next);
    },
    [isAuthenticated, deleteMutation, utils, localEntries, persistLocal],
  );

  const clearSamples = useCallback(async (): Promise<number> => {
    if (isAuthenticated) {
      const res = await clearSamplesMutation.mutateAsync();
      await utils.diary.list.invalidate();
      return res.removed;
    }

    const remaining = localEntries.filter((item) => !item.isSample);
    const removed = localEntries.length - remaining.length;
    await persistLocal(remaining);
    return removed;
  }, [isAuthenticated, clearSamplesMutation, utils, localEntries, persistLocal]);

  const seedSamples = useCallback(async (): Promise<number> => {
    if (isAuthenticated) {
      const res = await seedSamplesMutation.mutateAsync();
      await utils.diary.list.invalidate();
      return res.added;
    }

    const fresh = buildSampleEntries().map((item, idx) => ({
      ...item,
      id: `sample-${Date.now()}-${idx}`,
    }));
    await persistLocal([...fresh, ...localEntries]);
    return fresh.length;
  }, [isAuthenticated, seedSamplesMutation, utils, localEntries, persistLocal]);

  const updateSettings = useCallback(
    async (patch: Partial<DiaryUserSettings>): Promise<void> => {
      if (isAuthenticated) {
        await updateSettingsMutation.mutateAsync(patch);
        await utils.diary.getSettings.invalidate();
        return;
      }
      const next = { ...localSettings, ...patch };
      setLocalSettings(next);
      await AsyncStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(next));
    },
    [isAuthenticated, updateSettingsMutation, utils, localSettings],
  );

  const getEntryById = useCallback(
    (id: string) => entries.find((item) => item.id === id),
    [entries],
  );

  const logout = useCallback(async () => {
    await authLogout();
    await loadLocal();
  }, [authLogout, loadLocal]);

  const value = useMemo<DiaryContextValue>(
    () => ({
      entries,
      loading,
      refreshing,
      mode: isAuthenticated ? "cloud" : "local",
      user,
      isAuthenticated,
      authLoading,
      logout,
      refreshAuth,
      settings,
      pendingDraft,
      setPendingDraft,
      refresh,
      createEntry,
      updateEntry,
      deleteEntry,
      clearSamples,
      seedSamples,
      updateSettings,
      getEntryById,
    }),
    [
      entries,
      loading,
      refreshing,
      isAuthenticated,
      user,
      authLoading,
      logout,
      refreshAuth,
      settings,
      pendingDraft,
      refresh,
      createEntry,
      updateEntry,
      deleteEntry,
      clearSamples,
      seedSamples,
      updateSettings,
      getEntryById,
    ],
  );

  return <DiaryContext.Provider value={value}>{children}</DiaryContext.Provider>;
}

export function useDiary() {
  const ctx = useContext(DiaryContext);
  if (!ctx) {
    throw new Error("useDiary must be used inside DiaryProvider");
  }
  return ctx;
}
