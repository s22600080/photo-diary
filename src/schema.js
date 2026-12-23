// 순번대로 한 번씩만 실행된다. 이미 배포한 항목은 고치지 말고 뒤에 추가한다.
export const MIGRATIONS = [
  [
    `CREATE TABLE entry(
      id TEXT PRIMARY KEY,
      taken INTEGER NOT NULL,
      video INTEGER NOT NULL DEFAULT 0,
      lat REAL, lng REAL,
      place TEXT NOT NULL DEFAULT '', place_at INTEGER NOT NULL DEFAULT 0,
      text  TEXT NOT NULL DEFAULT '', text_at  INTEGER NOT NULL DEFAULT 0,
      mood  TEXT NOT NULL DEFAULT '', mood_at  INTEGER NOT NULL DEFAULT 0,
      media INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      rev INTEGER NOT NULL
    )`,
    `CREATE UNIQUE INDEX entry_rev ON entry(rev)`,
    `INSERT INTO meta(k, v) VALUES('rev', 0), ('bytes', 0)`,
  ],
  // 여러 사람이 쓰기: 기록마다 주인(owner)을 적는다. 혼자 쓰던 기록은 주인이 ''인 첫 계정이 이어받는다.
  [
    `CREATE TABLE account(
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE,
      salt TEXT, proof TEXT, recovery TEXT,
      created INTEGER NOT NULL,
      agreed INTEGER NOT NULL DEFAULT 0,
      rev INTEGER NOT NULL DEFAULT 0,
      bytes INTEGER NOT NULL DEFAULT 0,
      closed INTEGER NOT NULL DEFAULT 0
    )`,
    `INSERT INTO account(id, created, rev, bytes) SELECT '', 0, (SELECT v FROM meta WHERE k='rev'), (SELECT v FROM meta WHERE k='bytes')`,
    `CREATE TABLE token(hash TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL, until INTEGER NOT NULL)`,
    `CREATE INDEX token_owner ON token(owner)`,
    `CREATE TABLE invite(hash TEXT PRIMARY KEY, created INTEGER NOT NULL)`,
    `CREATE TABLE attempt(k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)`,
    `CREATE TABLE entry2(
      owner TEXT NOT NULL, id TEXT NOT NULL,
      taken INTEGER NOT NULL,
      video INTEGER NOT NULL DEFAULT 0,
      lat REAL, lng REAL,
      place TEXT NOT NULL DEFAULT '', place_at INTEGER NOT NULL DEFAULT 0,
      text  TEXT NOT NULL DEFAULT '', text_at  INTEGER NOT NULL DEFAULT 0,
      mood  TEXT NOT NULL DEFAULT '', mood_at  INTEGER NOT NULL DEFAULT 0,
      media INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      rev INTEGER NOT NULL,
      PRIMARY KEY(owner, id)
    )`,
    `INSERT INTO entry2 SELECT '', id, taken, video, lat, lng, place, place_at, text, text_at, mood, mood_at, media, deleted, rev FROM entry`,
    `DROP TABLE entry`,
    `ALTER TABLE entry2 RENAME TO entry`,
    `CREATE UNIQUE INDEX entry_rev ON entry(owner, rev)`,
  ],
  // 파일 크기를 DB에 적는다. 저장소(KV)에 크기를 물을 수 없어서다.
  ['thumb', 'photo', 'video'].map(k => `ALTER TABLE entry ADD COLUMN size_${k} INTEGER NOT NULL DEFAULT 0`),
];

let ready;
/** 이번에 실제로 표를 만들거나 고쳤으면 true */
export async function migrate(db) {
  const mine = !ready;
  ready ??= run(db).catch(e => { ready = undefined; throw e; });
  return await ready && mine;
}
async function run(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL)').run();
  const now = async () => (await db.prepare("SELECT v FROM meta WHERE k='schema'").first('v')) ?? 0;
  const from = await now();
  for (let n = from; n < MIGRATIONS.length; n++) {
    try {
      await db.batch([
        ...MIGRATIONS[n].map(s => db.prepare(s)),
        db.prepare("INSERT INTO meta(k, v) VALUES('schema', ?1) ON CONFLICT(k) DO UPDATE SET v=?1").bind(n + 1),
      ]);
    } catch (e) {
      if (await now() <= n) throw e; // 다른 요청이 먼저 끝냈으면 괜찮다
    }
  }
  return from < MIGRATIONS.length;
}
