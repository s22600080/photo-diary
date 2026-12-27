import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const policy = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url))).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
const originalIds = 'login lead demo sky enter err app calopen todo backopen meopen logout find q qmood msg memory alldays list more play bar stage cap prev next close cal calprev calmonth calnext caldays calsum calclose pair pairtitle pairqr qr pairclose back backtitle backform backmonth backmedia backgo backmsg backclose me metitle who meclose ask askmsg no yes'.split(' ');

test('기존 DOM 식별자와 JS 대상이 모두 유일하게 남는다', () => {
  assert.equal(new Set(ids).size, ids.length, 'duplicate DOM ID');
  for (const id of originalIds) assert.ok(ids.includes(id), `missing original ID: ${id}`);
  for (const [, id] of app.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.includes(id), `missing JS target: ${id}`);
});

test('CSP를 완화하지 않고 로컬 스타일과 사진만 사용한다', () => {
  assert.ok(policy.includes("default-src 'none'"));
  assert.ok(policy.includes("img-src 'self' blob:"));
  assert.ok(!policy.includes('unsafe-inline') && !policy.includes('unsafe-eval'));
  assert.ok(!/<style\b|\sstyle=|\son\w+=/i.test(html), 'inline CSS or handlers');
  for (const [, src] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (src.startsWith('/')) assert.ok(existsSync(new URL('../public' + src, import.meta.url)), `missing asset: ${src}`);
    else if (src.startsWith('https://')) assert.ok(['https://accounts.google.com/', 'https://myaccount.google.com/'].some(origin => src.startsWith(origin)), `new external dependency: ${src}`);
  }
});

test('모달 레이블과 키보드·상태·검색 접근성을 유지한다', () => {
  const dialogs = [...html.matchAll(/<dialog\b([^>]*)>/g)];
  assert.equal(dialogs.length, 6);
  for (const [, attrs] of dialogs) {
    assert.match(attrs, /aria-label(?:ledby)?=/);
    const ref = /aria-labelledby="([^"]+)"/.exec(attrs)?.[1];
    if (ref) assert.ok(ids.includes(ref));
  }
  assert.match(html, /id="msg" role="status"/);
  assert.match(html, /id="err" role="alert"/);
  assert.match(html, /id="todo" aria-pressed="false"/);
  assert.match(html, /id="find" role="search"/);
  assert.match(app, /e\.key === 'ArrowRight'/);
  assert.match(app, /e\.key === 'ArrowLeft'/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /prefers-color-scheme:dark/);
  assert.match(css, /focus-visible/);
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});

test('기분 값은 표시 문자열뿐 아니라 저장 데이터이므로 그대로 둔다', () => {
  assert.match(app, /const MOODS = \['😊 좋음', '😐 보통', '😔 별로'\]/);
  assert.match(app, /function syncState\(state, text\)/);
  assert.match(app, /syncState\('busy', 'Drive에 저장 중'\)/);
  assert.match(app, /syncState\('error', 'Drive 연결 확인'\)/);
});
