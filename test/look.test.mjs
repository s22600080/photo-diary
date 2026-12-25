import assert from 'node:assert/strict';
import test from 'node:test';
import { byDay, cover, keyOf, memory, run, match } from '../public/look.js';

const at = s => new Date(s).getTime();
const e = (s, more = {}) => ({ taken: at(s), text: '', mood: '', video: 0, ...more });
test('이어 온 날', () => {
  const days = byDay([e('2026-02-28T10:00'), e('2026-03-01T23:59'), e('2026-03-02T00:00'), e('2026-03-02T09:00'), e('2026-02-20T09:00')]);
  assert.equal(days.size, 4);
  assert.equal(run(days, '2026-03-02'), 3);
  assert.equal(run(days, '2026-03-03'), 3);
  assert.equal(run(days, '2026-03-04'), 0);
});
test('몇 년 전 오늘은 가까운 해부터, 2월 29일은 있는 해만', () => {
  const days = byDay([e('2023-12-25T10:00'), e('2024-12-25T10:00'), e('2024-02-29T10:00')]);
  assert.equal(memory(days, '2026-12-25').ago, 2);
  assert.equal(memory(days, '2025-02-28'), null);
  assert.equal(memory(days, '2028-02-29').ago, 4);
});
test('대표 사진은 글이 있는 것, 그다음 나중 것', () => {
  const a = e('2026-01-01T10:00'), b = e('2026-01-01T11:00'), c = e('2026-01-01T09:00', { text: '글' });
  assert.equal(cover([a, b]), b);
  assert.equal(cover([a, c, b]), c);
  assert.equal(keyOf(a.taken), '2026-01-01');
});

test('검색은 장소와 글의 낱말을 모두 찾고 기분을 맞춘다', () => {
  const e = { place: '한강 공원', text: 'Sunset 산책', mood: '😊 좋음' };
  assert.ok(match(e, '', ''));
  assert.ok(match(e, '한강 sunset', '😊 좋음'));
  assert.ok(!match(e, '한강 바다', ''));
  assert.ok(!match(e, '', '😔 별로'));
});
