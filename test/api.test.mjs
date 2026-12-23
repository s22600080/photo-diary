// 다른 창에서 서버를 띄운 뒤 실행: DIARY_KEY를 .dev.vars에 넣고 npm run dev. 주인의 가입을 시험하므로 .wrangler 폴더를 지우고 시작한다.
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
  assert.equal((await fetch(B + '/api/login', { method: 'POST', body: '{"key":"x"}' })).status, 400);
});
const hexOf = async x => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))].map(b => b.toString(16).padStart(2, '0')).join('');
const tag = Date.now().toString(36).slice(-6), post = (p, body, h = {}) => fetch(B + p, { method: 'POST', headers: h, body: JSON.stringify(body) });
const jar = r => r.headers.get('set-cookie').split(';')[0];
const join = async (name, invite, more = {}) => post('/api/signup', { name, proof: await hexOf('pw-' + name), invite, agree: true, adult14: true, ...more });
let host, guest, guestKey, recovery;
await test('초대 없이는, 동의 없이는 가입할 수 없다', async () => {
  assert.equal((await join('no_' + tag, '')).status, 403); assert.equal((await join('no_' + tag, 'abcdefgh2345')).status, 403);
  assert.equal((await join('no_' + tag, KEY, { agree: false })).status, 400); assert.equal((await join('no_' + tag, KEY, { adult14: 'yes' })).status, 400);
  for (const bad of ['ab', 'a'.repeat(21), '한글이름', "a' or 1", '<b>x</b>']) assert.equal((await join(bad, KEY)).status, 400);
});
await test('서버 주인의 가입은 한 번만, 쿠키는 안전하게', async () => {
  const r = await join('host_' + tag, KEY.toUpperCase()); assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/); host = { Cookie: jar(r), Origin: B };
  assert.equal((await join('host2_' + tag, KEY)).status, 409);
  assert.equal((await (await fetch(B + '/api/me', { headers: host })).json()).host, true);
});
await test('초대는 한 번만 쓸 수 있고, 아이디가 겹치면 돌려준다', async () => {
  const { invite } = await (await post('/api/invite', {}, host)).json();
  assert.equal((await join('host_' + tag, invite)).status, 409);
  const r = await join('guest_' + tag, invite); assert.equal(r.status, 200); guest = { Cookie: jar(r), Origin: B }; recovery = (await r.json()).recovery;
  assert.equal((await join('late_' + tag, invite)).status, 403);
  assert.equal((await post('/api/invite', {}, guest)).status, 403);
});
await test('다른 사이트의 요청은 막는다', async () => {
  assert.equal((await post('/api/entries', { entries: [] }, { ...guest, Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/login', { name: 'guest_' + tag, proof: await hexOf('pw-guest_' + tag) }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/entries', { entries: [] }, guest)).status, 200);
});
await test('폰 연결: 폰 열쇠로는 글과 사진만 다룬다', async () => {
  guestKey = (await (await post('/api/device', {}, guest)).json()).key; const h = { Authorization: 'Bearer ' + guestKey };
  assert.equal((await fetch(B + '/api/changes', { headers: h })).status, 200);
  assert.equal((await fetch(B + '/api/changes', { headers: { Cookie: 'diary=' + guestKey } })).status, 401);
  assert.equal((await fetch(B + '/api/changes', { headers: { Authorization: 'Bearer ' + guest.Cookie.slice(6) } })).status, 401);
  for (const p of ['/api/device', '/api/invite', '/api/close', '/api/devices/clear']) assert.equal((await post(p, {}, h)).status, 404, p);
});
await test('서로의 기록과 사진은 볼 수도, 고칠 수도 없다', async () => {
  const x = id(), g = { Authorization: 'Bearer ' + guestKey };
  await post('/api/entries', { entries: [{ id: x, taken: 5, text: '손님의 비밀', text_at: 5 }] }, g);
  assert.equal((await fetch(B + `/api/media/${x}/thumb`, { method: 'PUT', headers: g, body: 'guest' })).status, 200);
  assert.ok(!(await all()).has(x)); assert.equal((await f(`/api/media/${x}/thumb`)).status, 404); assert.equal((await f(`/api/media/${x}/thumb`, { method: 'PUT', body: 'z' })).status, 404);
  await push({ id: x, taken: 9, text: '주인의 글', text_at: 9 }, { id: x, taken: 9, deleted: 1 }); // 같은 번호를 써도 섞이지 않는다
  const mine = (await (await fetch(B + '/api/changes', { headers: g })).json()).entries.find(e => e.id === x);
  assert.deepEqual([mine.text, mine.deleted, mine.owner], ['손님의 비밀', 0, undefined]); assert.equal(await (await fetch(B + `/api/media/${x}/thumb`, { headers: g })).text(), 'guest');
});
await test('비밀번호를 여러 번 틀리면 잠시 막는다', async () => {
  const s = []; for (let i = 0; i < 12; i++) s.push((await post('/api/login', { name: 'nobody_' + tag, proof: '0'.repeat(64) })).status);
  assert.deepEqual([s[0], s.at(-1)], [403, 429]);
});
await test('복구 코드로 비밀번호를 바꾸면 모든 기기가 끊긴다', async () => {
  const name = 'guest_' + tag, proof = await hexOf('new');
  assert.equal((await post('/api/recover', { name, proof, recovery: 'x'.repeat(25) })).status, 403);
  const r = await post('/api/recover', { name, proof, recovery }); assert.equal(r.status, 200);
  assert.equal((await fetch(B + '/api/changes', { headers: guest })).status, 401); assert.equal((await fetch(B + '/api/changes', { headers: { Authorization: 'Bearer ' + guestKey } })).status, 401);
  assert.equal((await post('/api/recover', { name, proof, recovery })).status, 403, '복구 코드는 한 번만');
  assert.equal((await post('/api/login', { name, proof: await hexOf('pw-' + name) })).status, 403);
  const l = await post('/api/login', { name, proof }); assert.equal(l.status, 200); guest = { Cookie: jar(l), Origin: B };
});
await test('탈퇴하면 모두 지워지고 다른 사람 것은 그대로다', async () => {
  const keep = id(); await push({ id: keep, taken: 1, text: '남는 글', text_at: 1 });
  assert.equal((await post('/api/close', { proof: '0'.repeat(64) }, guest)).status, 403);
  assert.equal((await post('/api/close', { proof: await hexOf('new') }, guest)).status, 200);
  assert.equal((await fetch(B + '/api/changes', { headers: guest })).status, 401);
  assert.equal((await post('/api/login', { name: 'guest_' + tag, proof: await hexOf('new') })).status, 403);
  assert.equal((await all()).get(keep).text, '남는 글');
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
  assert.equal((await f(`/api/media/${a}/thumb`, { headers: { Range: 'bytes=9-' } })).status, 416);
  assert.equal((await put(`/api/media/${a}/thumb`, new Uint8Array((1 << 20) + 1))).status, 413);
  const v = id(), film = new Uint8Array(24 << 20).map((_, i) => i * 7); await push({ id: v, taken: 1, video: 1 });
  assert.equal((await f(`/api/media/${v}/video`, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: film })).status, 200);
  const part = await f(`/api/media/${v}/video`, { headers: { Range: 'bytes=20000000-' } }); assert.equal(part.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(new Uint8Array(await part.arrayBuffer()), film.slice(20000000));
  assert.equal((await put(`/api/media/${v}/video`, new Uint8Array((25 << 20) + 1))).status, 413); await push({ id: v, taken: 1, deleted: 1 });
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
