// 다른 창에서 서버를 띄운 뒤 실행: DIARY_KEY를 .dev.vars에 넣고 npm run dev
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const B = process.env.BASE ?? 'http://127.0.0.1:8787';
const KEY = /DIARY_KEY=(.+)/.exec(readFileSync('.dev.vars', 'utf8'))[1].trim();
const A = { Authorization: 'Bearer ' + KEY };
const f = (p, o = {}) => fetch(B + p, { ...o, headers: { ...A, ...o.headers } });
const id = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
const push = (...entries) => f('/api/entries', { method: 'POST', body: JSON.stringify({ entries }) });
const all = async (rev = 0) => { const m = new Map(); for (;;) { const r = await (await f('/api/changes?rev=' + rev)).json(); r.entries.forEach(e => m.set(e.id, e)); rev = r.rev; if (!r.more) return Object.assign(m, { rev, bytes: r.bytes }); } };
let n = 0; const test = async (name, fn) => { await fn(); console.log('ok', ++n, name); };

await test('열쇠 없이는 아무것도 못 본다', async () => {
  for (const [p, o] of [['/api/changes'], ['/api/entries', { method: 'POST', body: '{}' }], [`/api/media/${id()}/thumb`]]) assert.equal((await fetch(B + p, o)).status, 401);
  assert.equal((await fetch(B + '/api/changes', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await fetch(B + '/api/login', { method: 'POST', body: '{"key":"x"}' })).status, 403);
});
await test('웹 로그인, 다른 사이트의 쓰기 요청 차단', async () => {
  const r = await fetch(B + '/api/login', { method: 'POST', body: JSON.stringify({ key: KEY.toUpperCase().replaceAll('-', ' ') }) });
  assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie'); assert.match(c, /HttpOnly; Secure; SameSite=Strict/); assert.ok(!c.includes(KEY));
  const Cookie = c.split(';')[0];
  assert.equal((await fetch(B + '/api/changes', { headers: { Cookie } })).status, 200);
  assert.equal((await fetch(B + '/api/entries', { method: 'POST', headers: { Cookie, Origin: 'https://evil.example' }, body: '{"entries":[]}' })).status, 403);
  assert.equal((await fetch(B + '/api/entries', { method: 'POST', headers: { Cookie, Origin: B }, body: '{"entries":[]}' })).status, 200);
});
const a = id(), t = Date.now() - 100000;
await test('칸마다 나중에 고친 쪽이 남는다', async () => {
  await push({ id: a, taken: t, text: '새 글', text_at: 200, mood: 'x', mood_at: 100 });
  await push({ id: a, taken: t, text: '옛 글', text_at: 150, mood: 'y', mood_at: 300, lat: 37.5, lng: 127 });
  const e = (await all()).get(a);
  assert.deepEqual([e.text, e.mood, e.lat], ['새 글', 'y', 37.5]);
});
await test('잘못된 값 거부', async () => {
  for (const bad of [{ id: 'x', taken: 1 }, { id: id(), taken: 'a' }, { id: id(), taken: 1, lat: 999 }, { id: id(), taken: 1, text: 'a'.repeat(20001) }, null]) assert.equal((await push(bad)).status, 400);
  assert.equal((await push(...Array(11).fill({ id: a, taken: 1 }))).status, 400);
  assert.equal((await f('/api/entries', { method: 'POST', body: '{' })).status, 400);
});
await test('미래 시각은 지금으로 제한', async () => {
  const x = id(); await push({ id: x, taken: 1, text: 'a', text_at: 9e15 });
  assert.ok((await all()).get(x).text_at < Date.now() + 61000);
});
await test('사진 올리기, 다시 올리기, 부분 받기, 용량 계산', async () => {
  const before = (await all()).bytes, put = (p, b) => f(p, { method: 'PUT', body: b });
  assert.equal((await put(`/api/media/${id()}/thumb`, 'x')).status, 404);
  assert.equal((await put(`/api/media/${a}/thumb`, '0123456789')).status, 200);
  assert.equal((await put(`/api/media/${a}/thumb`, '01234567')).status, 200);
  const s = await all(); assert.equal(s.bytes - before, 8); assert.equal(s.get(a).media, 1);
  const r = await f(`/api/media/${a}/thumb`, { headers: { Range: 'bytes=2-4' } });
  assert.deepEqual([r.status, r.headers.get('content-range'), await r.text()], [206, 'bytes 2-4/8', '234']);
  const q = await f(`/api/media/${a}/thumb`, { headers: { Range: 'bytes=-3' } });
  assert.deepEqual([q.status, q.headers.get('content-range'), await q.text()], [206, 'bytes 5-7/8', '567']);
  const w = await f(`/api/media/${a}/thumb`); assert.deepEqual([w.status, w.headers.get('content-type'), await w.text()], [200, 'image/jpeg', '01234567']);
  assert.equal((await put(`/api/media/${a}/thumb`, new Uint8Array((1 << 20) + 1))).status, 413);
});
await test('지우면 사진도 사라지고 되살아나지 않는다', async () => {
  const before = (await all()).bytes;
  await push({ id: a, taken: t, deleted: 1 }); await push({ id: a, taken: t, text: '다시', text_at: Date.now() });
  const s = await all(); assert.equal(s.get(a).deleted, 1); assert.equal(before - s.bytes, 8);
  assert.equal((await f(`/api/media/${a}/thumb`)).status, 404);
  assert.equal((await f(`/api/media/${a}/thumb`, { method: 'PUT', body: 'x' })).status, 410);
});
await test('동시에 저장해도 빠짐없이 전달', async () => {
  const from = (await all()).rev, ids = Array.from({ length: 600 }, id);
  await Promise.all(Array.from({ length: 60 }, (_, i) => push(...ids.slice(i * 10, i * 10 + 10).map(x => ({ id: x, taken: 5, deleted: 1 })))));
  const s = await all(from); assert.equal(ids.filter(x => s.has(x)).length, 600);
});
console.log('모두 통과');
