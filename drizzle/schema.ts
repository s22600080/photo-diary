import {
  bigint,
  boolean,
  double,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Personal photo diary entries stored per user.
 * User-uploaded photos store private S3 keys (`private/diary/...`) and are served via
 * server-authorized short-lived signed URLs. Curated samples use stable public storage paths.
 */
export const diaryEntries = mysqlTable(
  "diary_entries",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    takenAt: bigint("takenAt", { mode: "number" }).notNull(),
    dayKey: varchar("dayKey", { length: 10 }).notNull(),
    photoKey: varchar("photoKey", { length: 512 }).notNull(),
    photoWidth: int("photoWidth"),
    photoHeight: int("photoHeight"),
    place: varchar("place", { length: 200 }).default("").notNull(),
    lat: double("lat"),
    lng: double("lng"),
    mood: varchar("mood", { length: 32 }).default("").notNull(),
    tagsJson: text("tagsJson").notNull(),
    note: text("note").notNull(),
    isSample: boolean("isSample").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  (table) => [
    index("diary_user_taken_idx").on(table.userId, table.takenAt),
    index("diary_user_day_idx").on(table.userId, table.dayKey),
  ],
);

export type DiaryEntryRow = typeof diaryEntries.$inferSelect;
export type InsertDiaryEntryRow = typeof diaryEntries.$inferInsert;

/**
 * Per-user preferences and one-time demo initialization state.
 */
export const userSettings = mysqlTable("user_settings", {
  userId: int("userId").primaryKey(),
  demoSeeded: boolean("demoSeeded").default(false).notNull(),
  reminderEnabled: boolean("reminderEnabled").default(false).notNull(),
  reminderHour: int("reminderHour").default(21).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type UserSettingsRow = typeof userSettings.$inferSelect;
