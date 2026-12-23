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
];

let ready;
export function migrate(db) {
  ready ??= run(db).catch(e => { ready = undefined; throw e; });
  return ready;
}
async function run(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL)').run();
  const now = async () => (await db.prepare("SELECT v FROM meta WHERE k='schema'").first('v')) ?? 0;
  for (let n = await now(); n < MIGRATIONS.length; n++) {
    try {
      await db.batch([
        ...MIGRATIONS[n].map(s => db.prepare(s)),
        db.prepare("INSERT INTO meta(k, v) VALUES('schema', ?1) ON CONFLICT(k) DO UPDATE SET v=?1").bind(n + 1),
      ]);
    } catch (e) {
      if (await now() <= n) throw e; // 다른 요청이 먼저 끝냈으면 괜찮다
    }
  }
}
