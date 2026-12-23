// 서버 없이 실행된다. 만든 압축 파일을 다른 프로그램(unzip 또는 tar)으로 풀어 본다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diaryText, makeBackup } from '../public/backup.js';

const pic = crypto.getRandomValues(new Uint8Array(50000));
const base = { video: 0, lat: null, lng: null, place: '', place_at: 0, text: '', text_at: 0, mood: '', mood_at: 0 };
const list = [
  { ...base, id: 'a'.repeat(32), taken: +new Date(2026, 11, 1, 9, 5), place: '한동대', text: '첫눈 <b>펑펑</b>\n좋았다', mood: '😊 좋음', media: 3 },
  { ...base, id: 'b'.repeat(32), taken: +new Date(2026, 11, 1, 9, 5), media: 1 },
  { ...base, id: 'c'.repeat(32), taken: +new Date(2026, 11, 2, 23, 59), video: 1, media: 5 },
  { ...base, id: 'd'.repeat(32), taken: +new Date(2026, 11, 3), media: 2 },
  { ...base, id: 'e'.repeat(32), taken: +new Date(2026, 11, 4), text: '사진은 아직', media: 0 },
];
const get = async (e, kind) => e.id.startsWith('ddd') ? new Response('', { status: 500 }) : new Response(pic, { headers: { 'Content-Type': kind === 'video' ? 'video/mp4' : 'image/jpeg' } });
const { blob, missed } = await makeBackup(list, true, undefined, get);
assert.equal(missed, 1);
const dir = mkdtempSync(join(tmpdir(), 'diary-'));
try {
  const file = join(dir, 'b.zip'); writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  const run = process.platform === 'win32' ? spawnSync('tar', ['-xf', file, '-C', dir]) : spawnSync('unzip', ['-q', file, '-d', dir]);
  assert.equal(run.status, 0, String(run.stderr));
  const names = readdirSync(join(dir, '사진')).sort();
  assert.deepEqual(names, ['2026-12-01_090500_aaaaaa.jpg', '2026-12-01_090500_bbbbbb.jpg', '2026-12-02_235900_cccccc.mp4']);
  assert.ok(readFileSync(join(dir, '사진', names[0])).equals(Buffer.from(pic)));
  const text = readFileSync(join(dir, '일기.txt'), 'utf8');
  assert.match(text, /한동대 · 😊 좋음\r\n첫눈 <b>펑펑<\/b>\r\n좋았다/);
  const saved = JSON.parse(readFileSync(join(dir, '기록.json'), 'utf8'));
  assert.equal(saved.entries.length, 5); assert.equal(saved.entries[3].file, null); assert.equal(saved.entries[0].text, list[0].text);
} finally { rmSync(dir, { recursive: true, force: true }); }
assert.equal((await makeBackup(list, false, undefined, () => assert.fail('사진을 받으면 안 된다'))).missed, 0);
assert.equal(diaryText([]), '\uFEFF');
console.log('ok 백업 압축 파일');
