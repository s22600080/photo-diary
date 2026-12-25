import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { DiaryEntryRow } from "../drizzle/schema";
import {
  buildMonthStats,
  DiaryEntryItem,
  filterDiaryEntries,
  findOnThisDay,
  isValidMood,
  MoodKey,
  normalizeTags,
  parseTagsJson,
  toDayKey,
} from "../shared/diary";
import {
  getSessionCookieName,
  getSessionCookieOptions,
} from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import * as db from "./db";
import { storageGetSignedUrl, storagePut } from "./storage";

const ALLOWED_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB

const moodInputSchema = z.enum(["", "happy", "calm", "excited", "neutral", "tired", "sad"]);

async function resolvePhotoUrl(photoKey: string): Promise<string> {
  if (!photoKey) return "";
  if (
    photoKey.startsWith("/manus-storage/public/") ||
    photoKey.startsWith("http://") ||
    photoKey.startsWith("https://")
  ) {
    return photoKey;
  }
  if (photoKey.startsWith("public/")) {
    return `/manus-storage/${photoKey}`;
  }
  // Private per-user photos are resolved via short-lived signed CDN URLs after ownership verification.
  try {
    return await storageGetSignedUrl(photoKey, 3600);
  } catch (err) {
    console.error("[Diary] Failed to sign private photo key", err);
    return "";
  }
}

async function serializeEntry(row: DiaryEntryRow): Promise<DiaryEntryItem> {
  const photoUrl = await resolvePhotoUrl(row.photoKey);
  return {
    id: String(row.id),
    takenAt: row.takenAt,
    dayKey: row.dayKey,
    photoUrl,
    photoKey: row.photoKey,
    photoWidth: row.photoWidth,
    photoHeight: row.photoHeight,
    place: row.place ?? "",
    lat: row.lat,
    lng: row.lng,
    mood: isValidMood(row.mood) ? row.mood : "",
    tags: parseTagsJson(row.tagsJson),
    note: row.note ?? "",
    isSample: Boolean(row.isSample),
    createdAt: row.createdAt ? new Date(row.createdAt).getTime() : undefined,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).getTime() : undefined,
  };
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(getSessionCookieName(ctx.req), {
        ...cookieOptions,
        maxAge: -1,
      });
      return {
        success: true,
      } as const;
    }),
  }),

  diary: router({
    list: protectedProcedure
      .input(
        z
          .object({
            q: z.string().max(120).optional(),
            mood: moodInputSchema.optional(),
            tag: z.string().max(32).optional(),
            onlyUnwritten: z.boolean().optional(),
            dayKey: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            monthKey: z
              .string()
              .regex(/^\d{4}-\d{2}$/)
              .optional(),
          })
          .optional(),
      )
      .query(async ({ ctx, input }) => {
        await db.ensureUserDemoSeeded(ctx.user.id);
        const rows = await db.listDiaryEntriesByUser(ctx.user.id);
        const serialized = await Promise.all(rows.map(serializeEntry));
        if (!input) return serialized;
        return filterDiaryEntries(serialized, {
          q: input.q,
          mood: (input.mood || "") as MoodKey | "",
          tag: input.tag,
          onlyUnwritten: input.onlyUnwritten,
          dayKey: input.dayKey,
          monthKey: input.monthKey,
        });
      }),

    getById: protectedProcedure
      .input(z.object({ id: z.coerce.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        const row = await db.getDiaryEntryById(ctx.user.id, input.id);
        if (!row) {
          throw new TRPCError({ code: "NOT_FOUND", message: "일기를 찾지 못했어요." });
        }
        return serializeEntry(row);
      }),

    summary: protectedProcedure
      .input(
        z.object({
          monthKey: z.string().regex(/^\d{4}-\d{2}$/),
          todayKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        }),
      )
      .query(async ({ ctx, input }) => {
        await db.ensureUserDemoSeeded(ctx.user.id);
        const rows = await db.listDiaryEntriesByUser(ctx.user.id);
        const serialized = await Promise.all(rows.map(serializeEntry));
        const stats = buildMonthStats(serialized, input.monthKey, input.todayKey);
        const onThisDay = findOnThisDay(serialized, input.todayKey);
        return { stats, onThisDay };
      }),

    uploadAndCreate: protectedProcedure
      .input(
        z.object({
          imageBase64: z.string().min(16),
          mimeType: z.string().default("image/jpeg"),
          photoWidth: z.number().int().positive().optional(),
          photoHeight: z.number().int().positive().optional(),
          takenAt: z.number().int().positive().optional(),
          dayKey: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          place: z.string().max(200).default(""),
          lat: z.number().min(-90).max(90).nullable().optional(),
          lng: z.number().min(-180).max(180).nullable().optional(),
          mood: moodInputSchema.default(""),
          tags: z.array(z.string().max(32)).max(12).default([]),
          note: z.string().max(10000).default(""),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const mime = input.mimeType.toLowerCase().split(";")[0].trim();
        const ext = ALLOWED_MIME[mime];
        if (!ext) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "지원하지 않는 사진 형식이에요. JPG, PNG, WebP 이미지를 사용해 주세요.",
          });
        }

        const cleanedBase64 = input.imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
        const buffer = Buffer.from(cleanedBase64, "base64");
        if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "사진 크기는 10MB 이하로 올려 주세요.",
          });
        }

        const takenAt = input.takenAt ?? Date.now();
        const dayKey = input.dayKey ?? toDayKey(takenAt);
        const relKey = `private/diary/${ctx.user.id}/${dayKey}-${Date.now()}.${ext}`;

        const uploaded = await storagePut(relKey, buffer, mime);
        const normalizedTags = normalizeTags(input.tags);

        const created = await db.createDiaryEntry({
          userId: ctx.user.id,
          takenAt,
          dayKey,
          photoKey: uploaded.key,
          photoWidth: input.photoWidth ?? null,
          photoHeight: input.photoHeight ?? null,
          place: input.place.trim(),
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          mood: input.mood,
          tagsJson: JSON.stringify(normalizedTags),
          note: input.note.trim(),
          isSample: false,
        });

        if (!created) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "일기를 저장하지 못했어요.",
          });
        }

        return serializeEntry(created);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.coerce.number().int().positive(),
          place: z.string().max(200).optional(),
          mood: moodInputSchema.optional(),
          tags: z.array(z.string().max(32)).max(12).optional(),
          note: z.string().max(10000).optional(),
          takenAt: z.number().int().positive().optional(),
          dayKey: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const existing = await db.getDiaryEntryById(ctx.user.id, input.id);
        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "수정할 일기를 찾지 못했어요." });
        }

        const nextTakenAt = input.takenAt ?? existing.takenAt;
        const nextDayKey = input.dayKey ?? (input.takenAt ? toDayKey(input.takenAt) : existing.dayKey);

        const updated = await db.updateDiaryEntry(ctx.user.id, input.id, {
          place: input.place !== undefined ? input.place.trim() : undefined,
          mood: input.mood,
          tagsJson:
            input.tags !== undefined ? JSON.stringify(normalizeTags(input.tags)) : undefined,
          note: input.note !== undefined ? input.note.trim() : undefined,
          takenAt: nextTakenAt,
          dayKey: nextDayKey,
          // Once the user edits a sample entry, treat it as their real personal entry.
          isSample: false,
        });

        if (!updated) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "일기를 수정하지 못했어요.",
          });
        }

        return serializeEntry(updated);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.coerce.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const deleted = await db.deleteDiaryEntry(ctx.user.id, input.id);
        if (!deleted) {
          throw new TRPCError({ code: "NOT_FOUND", message: "지울 일기를 찾지 못했어요." });
        }
        return { success: true };
      }),

    clearSamples: protectedProcedure.mutation(async ({ ctx }) => {
      const removed = await db.clearSampleDiaryEntries(ctx.user.id);
      return { removed };
    }),

    seedSamples: protectedProcedure.mutation(async ({ ctx }) => {
      const added = await db.seedSampleDiaryEntries(ctx.user.id);
      return { added };
    }),

    getSettings: protectedProcedure.query(async ({ ctx }) => {
      return db.getUserSettings(ctx.user.id);
    }),

    updateSettings: protectedProcedure
      .input(
        z.object({
          reminderEnabled: z.boolean().optional(),
          reminderHour: z.number().int().min(0).max(23).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        return db.upsertUserSettings(ctx.user.id, input);
      }),
  }),
});

export type AppRouter = typeof appRouter;
