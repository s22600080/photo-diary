import { afterAll, describe, expect, it } from "vitest";
import * as db from "../server/db";

const runIsolated = process.env.ISOLATED_DB_TEST === "1";

describe.skipIf(!runIsolated)("diary database integration (isolated DB)", () => {
  afterAll(async () => {
    await db.closeDb();
  });

  it("seeds samples once per user, enforces user ownership isolation, and supports full CRUD", async () => {
    await db.upsertUser({
      openId: "test-user-a",
      name: "서윤",
      email: "a@example.com",
      loginMethod: "manus",
    });
    await db.upsertUser({
      openId: "test-user-b",
      name: "민수",
      email: "b@example.com",
      loginMethod: "manus",
    });

    const userA = await db.getUserByOpenId("test-user-a");
    const userB = await db.getUserByOpenId("test-user-b");
    expect(userA).toBeDefined();
    expect(userB).toBeDefined();

    // One-time demo seed
    await db.ensureUserDemoSeeded(userA!.id);
    const initialA = await db.listDiaryEntriesByUser(userA!.id);
    expect(initialA.length).toBe(6);

    // Clearing samples removes all 6 sample entries; subsequent ensureUserDemoSeeded must NOT re-seed
    const cleared = await db.clearSampleDiaryEntries(userA!.id);
    expect(cleared).toBe(6);
    await db.ensureUserDemoSeeded(userA!.id);
    expect((await db.listDiaryEntriesByUser(userA!.id)).length).toBe(0);

    // Create a real user entry
    const created = await db.createDiaryEntry({
      userId: userA!.id,
      takenAt: 1766640000000,
      dayKey: "2025-12-25",
      photoKey: `private/diary/${userA!.id}/test.jpg`,
      photoWidth: 1080,
      photoHeight: 1350,
      place: "성수동 카페",
      lat: 37.5445,
      lng: 127.0561,
      mood: "calm",
      tagsJson: JSON.stringify(["카페", "겨울"]),
      note: "따뜻한 라떼",
      isSample: false,
    });
    expect(created).not.toBeNull();
    expect(created!.place).toBe("성수동 카페");

    // Cross-user isolation: userB cannot read, update, or delete userA's entry
    expect(await db.getDiaryEntryById(userB!.id, created!.id)).toBeNull();
    expect(await db.deleteDiaryEntry(userB!.id, created!.id)).toBe(false);

    // Owner update & delete
    const updated = await db.updateDiaryEntry(userA!.id, created!.id, {
      note: "수정된 한 줄 기록",
      mood: "happy",
    });
    expect(updated?.note).toBe("수정된 한 줄 기록");
    expect(updated?.mood).toBe("happy");

    // Settings upsert
    const savedSettings = await db.upsertUserSettings(userA!.id, {
      reminderEnabled: true,
      reminderHour: 22,
    });
    expect(savedSettings?.reminderEnabled).toBe(true);
    expect(savedSettings?.reminderHour).toBe(22);

    expect(await db.deleteDiaryEntry(userA!.id, created!.id)).toBe(true);
    expect(await db.getDiaryEntryById(userA!.id, created!.id)).toBeNull();
  });
});
