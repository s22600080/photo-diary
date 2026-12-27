import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('V2 아카이브 팔레트·터치 영역·필름 장식은 로컬 자산만 쓴다', () => {
  const css = read('public/style.css');
  for (const color of ['#faf7f0', '#201c1a', '#f4c542', '#e85d4a']) assert.ok(css.includes(color));
  assert.ok(css.includes('3px 3px 0 #201c1a'));
  assert.match(css, /min-height:44px/);
  assert.match(css, /\.moods \.pill,#todo/);
  assert.ok(!css.includes('@import') && !css.includes('url('), 'no new font/CDN dependency');
  assert.match(read('public/index.html'), /class="film-strip" aria-hidden="true"/);
  assert.equal(JSON.parse(read('public/manifest.json')).theme_color, '#faf7f0');
});

test('Android 16 파일별 인덱싱·시간대·E2E 선택자 계약을 유지한다', () => {
  const e2e = read('android/e2e/run.py');
  for (const contract of [
    'def set_kst():', 'def scan_and_wait(names, since_sec, sec=120):',
    'content://media/external/images/media', '_display_name:date_added',
    'found.get(n, 0) < since_sec', '--method scan_file --arg /sdcard/DCIM/Camera/{n}',
    "scan_and_wait(['NEW.jpg'], day_start, sec=60)", 'Asia/Seoul',
    '사진 접근 허용하기', '오후 1:05', '저장하고 돌아가기', 'walk_by_the_sea',
    "tap('^달력$')", 'settings put system font_scale 1.5',
  ]) assert.ok(e2e.includes(contract), 'missing Android contract: ' + contract);
  const workflow = read('.github/workflows/test.yml');
  assert.ok(workflow.includes('matrix: { api: [34, 36] }'));
  assert.ok(workflow.includes('assembleDebug assembleRelease bundleRelease lintRelease'));
  const ui = read('android/src/com/mydiary/photolog/Ui.java');
  assert.ok(ui.includes('t.setMinHeight(dp(c, 48))'));
  assert.ok(ui.includes('paper.setStroke(dp(c, 2), INK)'));
});
