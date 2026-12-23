// 가장 무거운 요청(첫 실행 + 10개 한꺼번에 삭제)도 무료 플랜 한도 50 안인지 센다
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
const sql = new DatabaseSync(':memory:'), files = new Map();
let calls = 0, ops = 0, full = false; // DB 질의, KV 호출, 하루 한도를 다 썼는지
const stmt = (q, args = []) => {
  const run = () => { calls++; const p = sql.prepare(q); const numbered = /\?\d/.test(q);
    const a = numbered ? [Object.fromEntries(args.map((v, i) => ['?' + (i + 1), v]))] : args;
    return { results: /^\s*SELECT|RETURNING/i.test(q) ? p.all(...a) : (p.run(...a), []) }; };
  return { bind: (...a) => stmt(q, a), run: async () => run(), all: async () => run(), sync: run,
    first: async c => { const r = run().results[0]; return r == null ? null : c ? r[c] : r; } };
};
const env = { DIARY_KEY: 'a'.repeat(25), LIMIT_GB: '9', USER_GB: '1',
  DB: { prepare: q => stmt(q), batch: async l => l.map(s => s.sync()) },
  FILES: { // 가짜 KV
    put: async (k, b) => { ops++; if (full) throw new Error('KV put() limit exceeded for the day.'); files.set(k, (await new Response(b).arrayBuffer()).byteLength); },
    delete: async k => { ops++; if (full) throw new Error('KV delete() limit exceeded for the day.'); files.delete(k); } } };
const send = entries => worker.fetch(new Request('https://x/api/entries', { method: 'POST', headers: { Authorization: 'Bearer ' + env.DIARY_KEY }, body: JSON.stringify({ entries }) }), env);
const ids = Array.from({ length: 10 }, (_, i) => String(i).repeat(32));
assert.equal((await send(ids.map(id => ({ id, taken: 1 })))).status, 503); // 첫 요청은 준비만 한다
const first = calls; calls = 0;
assert.equal((await send(ids.map(id => ({ id, taken: 1 })))).status, 200);
for (const id of ids) { files.set(id + '/thumb', 5); files.set(id + '/photo', 5); }
sql.exec("UPDATE entry SET media=3, size_thumb=5, size_photo=5; UPDATE account SET bytes=100 WHERE id=''");
calls = 0;
assert.equal((await send(ids.map(id => ({ id, taken: 1, deleted: 1 })))).status, 200);
assert.equal(files.size, 0);
assert.equal(sql.prepare("SELECT bytes AS v FROM account WHERE id=''").get().v, 0);
console.log(`ok 요청 하나의 호출 수: 첫 실행 ${first}, 10개 삭제 ${calls} (한도 50)`);
assert.ok(first <= 50 && calls <= 50);

// 하루 한도를 다 쓴 날: 올리기는 나중에 다시(503), 지우기는 되고 사진은 다음 정리 때 없어진다
{
  const { default: w } = await import('../src/worker.js'), id = 'e'.repeat(32), H = { Authorization: 'Bearer ' + env.DIARY_KEY };
  const put = (kind, size) => w.fetch(new Request(`https://x/api/media/${id}/${kind}`, { method: 'PUT', headers: { ...H, 'Content-Length': String(size) }, body: new Uint8Array(Math.min(size, 100)) }), env);
  const bytes = () => sql.prepare("SELECT bytes AS v FROM account WHERE id=''").get().v;
  await send([{ id, taken: 1, video: 1 }]);
  full = true; assert.equal((await put('thumb', 100)).status, 503); assert.equal(bytes(), 0);
  full = false; assert.equal((await put('thumb', 100)).status, 200); assert.equal(bytes(), 100);
  assert.equal((await put('video', (25 << 20) + 1)).status, 413);
  full = true; assert.equal((await send([{ id, taken: 1, deleted: 1 }])).status, 200); assert.equal(files.size, 1);
  assert.equal((await w.fetch(new Request(`https://x/api/media/${id}/thumb`, { headers: H }), env)).status, 404); // 지운 사진은 남아 있어도 보이지 않는다
  full = false; await w.scheduled({}, env); assert.equal(files.size, 0); assert.equal(bytes(), 0);
  console.log('ok 하루 한도를 넘은 날');
}

// 혼자 쓰던 예전 자료에서 넘어와도 글이 그대로 남는다
{
  const { MIGRATIONS } = await import('../src/schema.js'), old = new DatabaseSync(':memory:');
  old.exec('CREATE TABLE meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL)'); MIGRATIONS[0].forEach(q => old.exec(q));
  old.exec(`UPDATE meta SET v=7 WHERE k='rev'; UPDATE meta SET v=123 WHERE k='bytes'; INSERT INTO entry(id,taken,text,text_at,media,rev) VALUES('${'a'.repeat(32)}',5,'예전 글',9,3,7)`);
  MIGRATIONS[1].forEach(q => old.exec(q));
  assert.deepEqual({ ...old.prepare('SELECT owner,text,media,rev FROM entry').get() }, { owner: '', text: '예전 글', media: 3, rev: 7 });
  assert.deepEqual({ ...old.prepare('SELECT id,name,rev,bytes FROM account').get() }, { id: '', name: null, rev: 7, bytes: 123 });
  console.log('ok 예전 자료 옮기기');
}
// 사진이 아주 많은 사람의 탈퇴도 한 번에 할 수 있는 만큼만 하고, 나머지는 매일 정리할 때 끝난다
{
  const { sweep } = await import('../src/account.js');
  sql.exec("INSERT INTO account(id,created,closed) VALUES('ff',0,1)");
  const add = sql.prepare("INSERT INTO entry(owner,id,taken,media,rev) VALUES('ff',?,0,3,?)");
  for (let i = 0; i < 2500; i++) { const x = i.toString(16).padStart(32, '0'); add.run(x, i + 1); files.set(`u/ff/${x}/thumb`, 1); files.set(`u/ff/${x}/photo`, 1); }
  let days = 0;
  while (sql.prepare("SELECT count(*) AS n FROM account WHERE id='ff'").get().n) { calls = ops = 0; await sweep(env); assert.ok(calls <= 50 && ops <= 800, `호출 ${calls}, ${ops}`); assert.ok(++days < 20); }
  assert.equal([...files.keys()].filter(k => k.startsWith('u/ff/')).length, 0); assert.ok(days > 1);
  console.log('ok 큰 계정 탈퇴', days + '번에 나누어');
}
