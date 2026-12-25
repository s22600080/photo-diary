import { and, desc, eq } from "drizzle-orm";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import {
  diaryEntries,
  InsertDiaryEntryRow,
  InsertUser,
  userSettings,
  users,
} from "../drizzle/schema";
import { buildSampleEntries } from "../shared/diary";
import { ENV } from "./_core/env";

let _db: MySql2Database | null = null;
let _pool: mysql.Pool | null = null;

/**
 * Lazily creates a pooled Drizzle instance.
 * Configured with maxIdle < connectionLimit and 240s idleTimeout so idle MySQL connections
 * close cleanly before the managed server's ~340s timeout.
 */
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _pool = mysql.createPool({
        uri: process.env.DATABASE_URL,
        connectionLimit: 10,
        maxIdle: 5,
        idleTimeout: 240_000,
      });
      _db = drizzle(_pool);
    } catch {
      console.warn("[Database] Failed to connect");
      _db = null;
      _pool = null;
    }
  }
  return _db;
}

export async function closeDb() {
  if (_pool) {
    await _pool.end();
    _pool = null;
    _db = null;
  }
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user");
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ---- Diary settings & one-time demo seeding ----

export async function getUserSettings(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  if (rows.length > 0) return rows[0];
  return {
    userId,
    demoSeeded: false,
    reminderEnabled: false,
    reminderHour: 21,
    updatedAt: new Date(),
  };
}

export async function upsertUserSettings(
  userId: number,
  patch: { demoSeeded?: boolean; reminderEnabled?: boolean; reminderHour?: number },
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const existing = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(userSettings).values({
      userId,
      demoSeeded: patch.demoSeeded ?? false,
      reminderEnabled: patch.reminderEnabled ?? false,
      reminderHour: patch.reminderHour ?? 21,
    });
  } else {
    const updateSet: Record<string, unknown> = {};
    if (patch.demoSeeded !== undefined) updateSet.demoSeeded = patch.demoSeeded;
    if (patch.reminderEnabled !== undefined) updateSet.reminderEnabled = patch.reminderEnabled;
    if (patch.reminderHour !== undefined) updateSet.reminderHour = patch.reminderHour;
    if (Object.keys(updateSet).length > 0) {
      await db.update(userSettings).set(updateSet).where(eq(userSettings.userId, userId));
    }
  }

  return getUserSettings(userId);
}

/**
 * Seeds initial curated Korean sample entries ONCE per new user,
 * recording completion in user_settings.demoSeeded so subsequent edits or deletions are preserved.
 */
export async function ensureUserDemoSeeded(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const settings = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  if (settings.length > 0 && settings[0].demoSeeded) {
    return;
  }

  const existing = await db
    .select({ id: diaryEntries.id })
    .from(diaryEntries)
    .where(eq(diaryEntries.userId, userId))
    .limit(1);

  if (existing.length === 0) {
    const samples = buildSampleEntries();
    await db.insert(diaryEntries).values(
      samples.map((s) => ({
        userId,
        takenAt: s.takenAt,
        dayKey: s.dayKey,
        photoKey: s.photoKey,
        photoWidth: 1080,
        photoHeight: 1350,
        place: s.place,
        lat: s.lat,
        lng: s.lng,
        mood: s.mood,
        tagsJson: JSON.stringify(s.tags),
        note: s.note,
        isSample: true,
      })),
    );
  }

  await upsertUserSettings(userId, { demoSeeded: true });
}

export async function seedSampleDiaryEntries(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const samples = buildSampleEntries();
  await db.insert(diaryEntries).values(
    samples.map((s) => ({
      userId,
      takenAt: s.takenAt,
      dayKey: s.dayKey,
      photoKey: s.photoKey,
      photoWidth: 1080,
      photoHeight: 1350,
      place: s.place,
      lat: s.lat,
      lng: s.lng,
      mood: s.mood,
      tagsJson: JSON.stringify(s.tags),
      note: s.note,
      isSample: true,
    })),
  );
  await upsertUserSettings(userId, { demoSeeded: true });
  return samples.length;
}

// ---- Diary CRUD ----

export async function listDiaryEntriesByUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(diaryEntries)
    .where(eq(diaryEntries.userId, userId))
    .orderBy(desc(diaryEntries.takenAt), desc(diaryEntries.id));
}

export async function getDiaryEntryById(userId: number, entryId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const rows = await db
    .select()
    .from(diaryEntries)
    .where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function createDiaryEntry(input: InsertDiaryEntryRow) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const [result] = await db.insert(diaryEntries).values(input);
  const insertId = Number(result.insertId);
  return getDiaryEntryById(input.userId, insertId);
}

export async function updateDiaryEntry(
  userId: number,
  entryId: number,
  patch: {
    place?: string;
    mood?: string;
    tagsJson?: string;
    note?: string;
    takenAt?: number;
    dayKey?: string;
    isSample?: boolean;
  },
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const updateSet: Record<string, unknown> = {};
  if (patch.place !== undefined) updateSet.place = patch.place;
  if (patch.mood !== undefined) updateSet.mood = patch.mood;
  if (patch.tagsJson !== undefined) updateSet.tagsJson = patch.tagsJson;
  if (patch.note !== undefined) updateSet.note = patch.note;
  if (patch.takenAt !== undefined) updateSet.takenAt = patch.takenAt;
  if (patch.dayKey !== undefined) updateSet.dayKey = patch.dayKey;
  if (patch.isSample !== undefined) updateSet.isSample = patch.isSample;

  if (Object.keys(updateSet).length > 0) {
    await db
      .update(diaryEntries)
      .set(updateSet)
      .where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)));
  }

  return getDiaryEntryById(userId, entryId);
}

export async function deleteDiaryEntry(userId: number, entryId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const [result] = await db
    .delete(diaryEntries)
    .where(and(eq(diaryEntries.id, entryId), eq(diaryEntries.userId, userId)));

  return Number(result.affectedRows ?? 0) > 0;
}

export async function clearSampleDiaryEntries(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const [result] = await db
    .delete(diaryEntries)
    .where(and(eq(diaryEntries.userId, userId), eq(diaryEntries.isSample, true)));

  return Number(result.affectedRows ?? 0);
}
