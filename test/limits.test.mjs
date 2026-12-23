// 가장 무거운 요청(첫 실행 + 10개 한꺼번에 삭제)도 무료 플랜 한도 50 안인지 센다
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
const sql = new DatabaseSync(':memory:'), files = new Map();
let calls = 0;
const stmt = (q, args = []) => {
  const run = () => { calls++; const p = sql.prepare(q); const numbered = /\?\d/.test(q);
    const a = numbered ? [Object.fromEntries(args.map((v, i) => ['?' + (i + 1), v]))] : args;
    return { results: /^\s*SELECT/i.test(q) ? p.all(...a) : (p.run(...a), []) }; };
  return { bind: (...a) => stmt(q, a), run: async () => run(), all: async () => run(), sync: run,
    first: async c => { const r = run().results[0]; return r == null ? null : c ? r[c] : r; } };
};
const env = { DIARY_KEY: 'a'.repeat(25), LIMIT_GB: '9',
  DB: { prepare: q => stmt(q), batch: async l => l.map(s => s.sync()) },
  MEDIA: {
    list: async ({ prefix }) => { calls++; return { objects: [...files].filter(([k]) => k.startsWith(prefix)).map(([key, size]) => ({ key, size })) }; },
    delete: async keys => { calls++; keys.forEach(k => files.delete(k)); } } };
const send = entries => worker.fetch(new Request('https://x/api/entries', { method: 'POST', headers: { Authorization: 'Bearer ' + env.DIARY_KEY }, body: JSON.stringify({ entries }) }), env);
const ids = Array.from({ length: 10 }, (_, i) => String(i).repeat(32));
assert.equal((await send(ids.map(id => ({ id, taken: 1 })))).status, 200);
const first = calls;
for (const id of ids) { files.set(id + '/thumb', 5); files.set(id + '/photo', 5); }
sql.exec("UPDATE entry SET media=3; UPDATE meta SET v=100 WHERE k='bytes'");
calls = 0;
assert.equal((await send(ids.map(id => ({ id, taken: 1, deleted: 1 })))).status, 200);
assert.equal(files.size, 0);
assert.equal(sql.prepare("SELECT v FROM meta WHERE k='bytes'").get().v, 0);
console.log(`ok 요청 하나의 호출 수: 첫 실행 ${first}, 10개 삭제 ${calls} (한도 50)`);
assert.ok(first + calls - 20 <= 50 && calls <= 50);
