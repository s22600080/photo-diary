import qrcode from './qrcode.js';
import { makeBackup, monthOf } from './backup.js';
import { Diary, Drive } from './drive.js';
import { byDay, cover, keyOf, match, memory, run } from './look.js';
import { CLIENT_ID } from './config.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const MOODS = ['😊 좋음', '😐 보통', '😔 별로'];
const THUMB = 1, VIDEO = 4, STEP = 120;
const LOST = '인터넷 연결을 확인해 주세요.';

let diary = null, onlyTodo = false, onlyDay = '', query = '', onlyMood = '', limit = STEP, stale = false, busy = false, saving = false, timer;

// Pure presentation helpers: mood strings and Drive data stay unchanged.
function glyph(kind) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.5'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', kind === 'play' ? 'M8 5l11 7-11 7z' : 'M14 4l2 3h4v14H2V7h6l2-3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0');
  svg.append(path); return svg;
}
function syncState(state, text) {
  $('sync').dataset.state = state; $('sync-text').textContent = text;
}
let hush;
/** 화면 아래에 뜨는 한 줄. 끝난 일을 알리는 말은 잠시 뒤 사라지고, 문제를 알리는 말은 남는다. */
const say = s => { if (/저장 중|지우는 중/.test(s)) syncState('busy', 'Drive에 저장 중'); else if (/저장했어요|지웠어요/.test(s)) syncState('idle', 'Drive에 저장됨'); $('msg').textContent = s; clearTimeout(hush); if (/^(저장했어요|지웠어요)$/.test(s)) hush = setTimeout(() => { $('msg').textContent = ''; }, 3000); };
const day = t => new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const time = t => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
const list = () => [...diary.entries.values()].map(e => ({ place: '', text: '', mood: '', ...e, media: diary.media(e) }));
const keep = (box, key, v) => { try { v === undefined ? box.removeItem(key) : box.setItem(key, v); } catch {} };
const kept = (box, key) => { try { return box.getItem(key); } catch { return null; } };

/* 구글 로그인. 한 시간짜리 열쇠를 이 창에만 두고, 비밀번호는 구글에만 넣는다. */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
let pass = null;
try { pass = JSON.parse(kept(sessionStorage, 'pass')); } catch {}
async function token(old) {
  if (old && pass?.token === old) { pass = null; keep(sessionStorage, 'pass'); }
  if (pass && pass.until > Date.now()) return pass.token;
  throw new Error('login');
}
function signIn() {
  $('err').textContent = '';
  if (!globalThis.google?.accounts?.oauth2) { $('err').textContent = '구글 로그인을 불러오지 못했어요. 인터넷이나 광고 차단 기능을 확인하고 새로고침해 주세요.'; return; }
  google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE, login_hint: kept(localStorage, 'hint') ?? undefined,
    error_callback: e => { $('err').textContent = e.type === 'popup_failed_to_open' ? '로그인 창이 막혔어요. 이 사이트의 팝업을 허용해 주세요.' : ''; },
    callback: async r => {
      if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) { $('err').textContent = '드라이브 권한을 허용해야 일기를 볼 수 있어요.'; return; }
      pass = { token: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 };
      keep(sessionStorage, 'pass', JSON.stringify(pass));
      await start(); save();
    },
  }).requestAccessToken({ prompt: kept(localStorage, 'hint') ? '' : 'select_account' });
}
async function start() {
  try {
    const email = await new Drive(token).email();
    if (diary && diary.email !== email) { // 다른 계정으로 들어왔다. 저장 안 된 글이 섞이지 않게 새로 시작한다.
      if (diary.pending.size && !await ask(`아직 저장하지 못한 글은 ${diary.email}의 일기예요. 버리고 ${email}로 들어갈까요?`, '버리고 들어가기')) { pass = null; keep(sessionStorage, 'pass'); showLogin(); return; }
      diary = null; $('list').replaceChildren();
    }
    if (!diary) {
      let device = kept(localStorage, 'device');
      if (!/^[0-9a-f]{32}$/.test(device ?? '')) { device = crypto.randomUUID().replaceAll('-', ''); keep(localStorage, 'device', device); }
      diary = Object.assign(new Diary(new Drive(token), device), { email });
    }
    keep(localStorage, 'hint', email); $('who').textContent = email;
    await pull();
  } catch (e) { failed(e, '일기를 불러오지 못했어요. '); }
}
function showLogin() {
  syncState('error', '다시 연결해 주세요');
  $('login').hidden = false; $('app').hidden = !diary?.pending.size;
  if (diary?.pending.size) say('다시 들어와 주세요. 저장 안 된 글은 화면에 그대로 있어요.');
}
function failed(e, what) {
  syncState('error', 'Drive 연결 확인');
  if (e.message === 'login' || e.status === 401) return showLogin();
  if ($('app').hidden) { $('login').hidden = false; $('err').textContent = what + LOST; }
  else say(what + (e.full ? '구글 드라이브가 가득 찼어요.' : LOST));
}

async function pull() {
  if (busy || !diary) return;
  busy = true;
  syncState('busy', 'Drive에서 불러오는 중');
  try {
    if ($('app').hidden) $('err').textContent = '불러오는 중이에요…';
    stale = await diary.pull() || stale;
    const first = $('app').hidden;
    if (first) restore();
    $('login').hidden = true; $('app').hidden = false; $('err').textContent = '';
    if ($('msg').textContent.includes(LOST) && !diary.pending.size) say('');
    if (stale || first) render();
    if (!diary.pending.size && !saving) syncState('idle', 'Google Drive 연결됨');
    if (diary.pending.size && !saving) save();
  } catch (e) { syncState('error', 'Drive 연결 확인'); failed(e, '기록을 불러오지 못했어요. '); }
  finally { busy = false; }
}

/* 아직 드라이브에 못 보낸 글은 이 창에 적어 둔다. 새로고침해도 이어서 저장한다. 창을 닫으면 사라져 공용 컴퓨터에 남지 않는다. */
const hold = () => keep(sessionStorage, 'unsaved', diary?.pending.size ? JSON.stringify({ email: diary.email, list: [...diary.pending.values()] }) : undefined);
function restore() {
  let old; try { old = JSON.parse(kept(sessionStorage, 'unsaved')); } catch {}
  if (old?.email !== diary.email || !Array.isArray(old.list)) return;
  if (diary.resume(old.list)) stale = true;
  hold();
}

function edit(e, key, value) {
  e[key] = value; diary.edit(e.id, key, value); hold();
  say('저장 중…'); clearTimeout(timer); timer = setTimeout(save, 1200);
}
async function save() {
  if (saving || !diary?.pending.size) return;
  saving = true;
  syncState('busy', 'Drive에 저장 중');
  try {
    await diary.save(); hold(); say('저장했어요');
    if (diary.changed && !document.activeElement?.matches?.('textarea,input')) { diary.changed = false; render(); }
  }
  catch (e) {
    failed(e, '아직 저장하지 못했어요. ');
    if (e.message !== 'login' && e.status !== 401) { clearTimeout(timer); timer = setTimeout(save, 10000); }
  } finally { saving = false; }
}

/* 사진은 로그인 열쇠가 있어야 받을 수 있어서, 받아 둔 것을 화면에 건다. 한 번에 여섯 개씩. */
const shown = new Map(), line = []; let going = 0;
const next = () => { while (going < 6 && line.length) { going++; line.shift()().finally(() => { going--; next(); }); } };
const turn = work => new Promise((ok, no) => { line.push(() => work().then(ok, no)); next(); });
function picture(e, kind) {
  const id = diary.files.get(e.id)?.[kind];
  if (!id) return Promise.reject(new Error('none'));
  const hit = shown.get(id);
  if (hit) { shown.delete(id); shown.set(id, hit); return hit; }
  const p = turn(async () => URL.createObjectURL(await (await diary.drive.read(id)).blob()));
  shown.set(id, p); p.catch(() => shown.delete(id));
  if (shown.size > 300) { const [old, url] = shown.entries().next().value; shown.delete(old); url.then(u => setTimeout(() => URL.revokeObjectURL(u), 60000), () => {}); }
  return p;
}
const near = new IntersectionObserver(list => {
  for (const v of list) if (v.isIntersecting) { near.unobserve(v.target); v.target.load(); }
}, { rootMargin: '600px' });

function ask(message, yes) {
  $('askmsg').textContent = message; $('yes').textContent = yes;
  $('ask').returnValue = ''; openBox($('ask'));
  return new Promise(done => $('ask').addEventListener('close', () => done($('ask').returnValue === 'yes'), { once: true }));
}
$('yes').onclick = () => $('ask').close('yes');
$('no').onclick = () => $('ask').close('');

async function remove(e) {
  if (!await ask('이 기록을 지울까요? 일기에서 사라지고 글은 되살릴 수 없어요. 드라이브에 올린 사진은 드라이브 휴지통에 30일 동안 있고, 폰 갤러리의 원본은 그대로 남아요.', '지우기')) return;
  try { say('지우는 중…'); await diary.remove(e.id); hold(); if (onlyDay && !list().some(x => keyOf(x.taken) === onlyDay)) leaveDay(); else render(true); say('지웠어요'); }
  catch (x) { failed(x, '지우지 못했어요. '); }
}

function card(e) {
  const c = el('article', 'card'), pic = el('button', 'pic');
  pic.setAttribute('aria-label', `${day(e.taken)} ${time(e.taken)} 크게 보기`);
  if (e.media & THUMB) { const i = el('img'); i.alt = ''; pic.append(i); pic.load = () => picture(e, 'thumb').then(u => { i.src = u; }, () => {}); near.observe(pic); }
  else pic.append(el('span', 'wait', '폰에서 올리는 중이에요'));
  pic.append(el('span', 't', (e.video ? '▶ ' : '') + time(e.taken)));
  pic.onclick = () => play(day(e.taken), e.id);

  const where = el('div', 'where'), place = el('input');
  place.id = 'p' + e.id; place.value = e.place; place.maxLength = 200; place.placeholder = '장소 적기'; place.setAttribute('aria-label', '장소');
  place.oninput = () => edit(e, 'place', place.value);
  where.append(place);
  if (e.lat != null) {
    const a = el('a', '', '지도'); a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.href = `https://www.google.com/maps?q=${Number(e.lat)},${Number(e.lng)}`; where.append(a);
  }
  const moods = el('div', 'moods');
  for (const m of MOODS) {
    const b = el('button', 'pill', m); b.setAttribute('aria-pressed', e.mood === m);
    b.onclick = () => { edit(e, 'mood', e.mood === m ? '' : m); for (const n of moods.children) n.setAttribute('aria-pressed', n.textContent === e.mood); };
    moods.append(b);
  }
  const text = el('textarea');
  text.id = 't' + e.id; text.value = e.text; text.maxLength = 20000; text.placeholder = '쓰고 싶을 때 써요'; text.setAttribute('aria-label', '글');
  text.oninput = () => edit(e, 'text', text.value);
  const del = el('button', 'del', '지우기'); del.onclick = () => remove(e);
  c.append(pic, where, moods, text, del);
  return c;
}

function render(force) {
  // 글을 쓰는 중에는 화면을 갈아 끼우지 않는다
  if (!force && document.activeElement?.closest?.('.card')) { stale = true; return; }
  stale = false;
  recall();
  const all = list().filter(e => (!onlyTodo || !e.text) && (!onlyDay || keyOf(e.taken) === onlyDay) && match(e, query, onlyMood)).sort((a, b) => b.taken - a.taken || (a.id < b.id ? 1 : -1));
  const out = document.createDocumentFragment();
  let now = '', grid;
  for (const e of all.slice(0, limit)) {
    const d = day(e.taken);
    if (d !== now) {
      now = d;
      const h = el('div', 'day'), b = el('button', 'pill', '하루 보기'); b.prepend(glyph('play')); b.onclick = () => play(d);
      h.append(el('h2', '', d), b); grid = el('div', 'grid'); out.append(h, grid);
    }
    grid.append(card(e));
  }
  if (!all.length) {
    const empty = el('section', 'empty-state');
    const filtered = query || onlyMood || onlyTodo || onlyDay;
    const title = el('h3', '', !diary.entries.size ? '첫 번째 순간을 기다리고 있어요' : filtered ? '잠시, 다른 순간을 찾아볼까요?' : '기록할 준비가 되었어요');
    const message = (query || onlyMood) && diary.entries.size ? onlyTodo || (query && onlyMood) ? '찾는 기록이 없어요. 켜 둔 조건을 하나 꺼 보세요.' : '찾는 기록이 없어요. 다른 장소나 글로 찾아보세요.' : onlyDay ? '이 날에는 기록이 없어요.' : onlyTodo ? '모든 순간에 글을 남겼어요.' : '폰의 ‘찍으면 일기’ 앱에서 같은 구글 계정으로 드라이브 저장을 켜고 사진을 찍어 보세요. 여기에 나만의 일기가 차곡차곡 쌓여요.';
    empty.append(glyph('camera'), title, el('p', '', message));
    if (!diary.entries.size) {
      const setup = el('button', 'pill getapp', '폰에서 기록 시작하기');
      setup.onclick = () => document.querySelector('.capture-button').click(); empty.append(setup);
    }
    out.append(empty);
  }
  $('list').replaceChildren(out);
  $('more').hidden = all.length <= limit;
}
/* 달력과 몇 년 전 오늘 */
let month = keyOf(Date.now()).slice(0, 7);
function showDay(key) {
  onlyDay = key; limit = STEP; $('alldays').hidden = !key;
  if (key) history.state?.d ? history.replaceState({ day: key }, '') : history.pushState({ day: key }, '');
  $('cal').close(); render(true); scrollTo(0, 0);
}
const leaveDay = () => history.state?.day ? history.back() : showDay('');

/* 뒤로 가기: 열린 창부터 닫고, 하루만 보고 있었으면 모든 날로 돌아온다 */
function openBox(d) { d.showModal(); history.pushState({ d: 1 }, ''); }
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => { if (history.state?.d && !document.querySelector('dialog[open]')) history.back(); });
addEventListener('popstate', e => {
  const open = document.querySelectorAll('dialog[open]');
  if (open.length) { for (const d of open) d.close(); return; }
  if (onlyDay && !e.state?.day) showDay('');
});
function recall() {
  const m = onlyDay || onlyTodo || query || onlyMood ? null : memory(byDay(list()), keyOf(Date.now())), b = $('memory');
  b.hidden = !m;
  if (!m) return;
  const e = cover(m.entries), img = el('img'), say = el('span');
  img.alt = ''; picture(e, 'thumb').then(u => { img.src = u; }, () => img.remove());
  say.append(el('b', '', `${m.ago}년 전 오늘`), el('span', '', e.text || `사진 ${m.entries.length}장`));
  b.replaceChildren(img, say); b.onclick = () => showDay(m.key);
}
function calendar() {
  const [y, m] = month.split('-').map(Number), days = byDay(list()), today = keyOf(Date.now()), out = [];
  $('calmonth').textContent = `${y}년 ${m}월`;
  $('calnext').disabled = month >= today.slice(0, 7);
  for (let i = new Date(y, m - 1, 1).getDay(); i > 0; i--) out.push(el('i'));
  let photos = 0, wrote = 0; const moods = [0, 0, 0];
  for (let n = 1; n <= new Date(y, m, 0).getDate(); n++) {
    const key = `${month}-${String(n).padStart(2, '0')}`, here = days.get(key);
    if (!here) { out.push(el('i', key === today ? 'today' : '', n)); continue; }
    const b = el('button'), img = el('img');
    b.setAttribute('aria-label', `${m}월 ${n}일, 기록 ${here.length}개`);
    img.alt = ''; picture(cover(here), 'thumb').then(u => { img.src = u; }, () => img.remove());
    b.append(img, el('span', '', n)); b.onclick = () => showDay(key); out.push(b);
    photos += here.length; wrote += here.some(e => e.text);
    for (const e of here) { const k = MOODS.indexOf(e.mood); if (k >= 0) moods[k]++; }
  }
  $('caldays').replaceChildren(...out);
  $('calsum').textContent = (run(days, today) ? `${run(days, today)}일째 이어서 기록 · ` : '') + `이 달 사진 ${photos}장 · 글 쓴 날 ${wrote}일` + (moods.some(Boolean) ? `\n😊 ${moods[0]}  😐 ${moods[1]}  😔 ${moods[2]}` : '');
}
const turnMonth = by => { const [y, m] = month.split('-').map(Number); month = keyOf(new Date(y, m - 1 + by, 1)).slice(0, 7); calendar(); };
$('calopen').onclick = () => { month = (onlyDay || keyOf(Date.now())).slice(0, 7); calendar(); openBox($('cal')); };
$('calprev').onclick = () => turnMonth(-1);
$('calnext').onclick = () => turnMonth(1);
$('calclose').onclick = () => $('cal').close();
$('alldays').onclick = leaveDay;
document.addEventListener('focusout', () => { if (diary?.pending.size) save(); });
document.addEventListener('focusout', () => setTimeout(() => { if (stale) render(); }, 200));
$('more').onclick = () => { limit += STEP; render(true); };
$('todo').onclick = () => { onlyTodo = !onlyTodo; $('todo').setAttribute('aria-pressed', onlyTodo); render(true); };

/* 검색 */
const find = () => { limit = STEP; render(true); };
$('q').oninput = () => { query = $('q').value.trim(); find(); };
for (const m of MOODS) {
  const b = el('button', 'pill', m); b.type = 'button'; b.setAttribute('aria-pressed', false);
  b.onclick = () => { onlyMood = onlyMood === m ? '' : m; for (const n of $('qmood').children) n.setAttribute('aria-pressed', n.textContent === onlyMood); find(); };
  $('qmood').append(b);
}

/* 하루 보기 */
let reel = [], pos = 0, auto = true, tick;
function play(d, id) {
  reel = list().filter(e => day(e.taken) === d && e.media).sort((a, b) => a.taken - b.taken);
  if (!reel.length) { say('아직 올라온 사진이 없어요. 폰에서 올리는 중이에요.'); return; }
  pos = id ? Math.max(0, reel.findIndex(e => e.id === id)) : 0; auto = !id;
  $('bar').replaceChildren(...reel.map(() => el('i')));
  openBox($('play')); $('next').focus(); show();
}
function show() {
  clearTimeout(tick);
  const e = reel[pos], film = e.video && (e.media & VIDEO), m = el(film ? 'video' : 'img');
  if (film) { m.controls = true; m.playsInline = true; m.onended = () => auto && step(1); picture(e, 'video').then(u => { if (reel[pos] === e) { m.src = u; m.play().catch(() => {}); } }, () => {}); }
  else {
    m.alt = ''; picture(e, e.media & 2 ? 'photo' : 'thumb').then(u => { m.src = u; }, () => m.dispatchEvent(new Event('error')));
    if (auto) m.onload = m.onerror = () => { if (reel[pos] === e) { clearTimeout(tick); tick = setTimeout(() => step(1), 3500); } };
  }
  $('stage').replaceChildren(m);
  $('cap').textContent = time(e.taken) + (e.place ? '  ·  ' + e.place : '') + (e.video && !film ? '\n(영상은 아직 안 올라왔어요)' : '') + (e.text ? '\n' + e.text : '');
  [...$('bar').children].forEach((n, i) => { n.className = i <= pos ? 'on' : ''; });
}
function step(d) { if (pos + d >= reel.length) { $('play').close(); return; } pos = Math.max(0, pos + d); show(); }
$('play').addEventListener('close', () => { clearTimeout(tick); $('stage').replaceChildren(); });
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('close').onclick = () => $('play').close();
$('play').addEventListener('keydown', e => {
  if (e.target.tagName === 'VIDEO') return;
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
});

/* 백업: 한 달씩 받으면 사진이 많아도 메모리가 넘치지 않는다 */
$('backopen').onclick = () => {
  const count = new Map();
  for (const e of list()) { const m = monthOf(e.taken); count.set(m, (count.get(m) ?? 0) + 1); }
  const option = (value, text) => { const o = el('option', '', text); o.value = value; return o; };
  $('backmonth').replaceChildren(...[...count].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([m, n]) => option(m, `${m.slice(0, 4)}년 ${+m.slice(5)}월 (${n}개)`)), option('', `전체 (${diary.entries.size}개)`));
  $('backgo').disabled = !diary.entries.size;
  $('backmsg').textContent = diary.entries.size ? '' : '아직 받을 기록이 없어요.';
  openBox($('back'));
};
$('backclose').onclick = () => $('back').close();
$('backform').onsubmit = async ev => {
  ev.preventDefault();
  if (diary.pending.size) await save();
  const month = $('backmonth').value;
  const picked = list().filter(e => !month || monthOf(e.taken) === month).sort((a, b) => a.taken - b.taken);
  $('backgo').disabled = true;
  try {
    const { blob, missed } = await makeBackup(picked, $('backmedia').checked, (i, n) => { $('backmsg').textContent = `모으는 중… ${i + 1} / ${n}`; }, (e, kind) => diary.drive.read(diary.files.get(e.id)[kind]));
    const a = el('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = `찍으면일기_${month || '전체'}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('backmsg').textContent = missed ? `받았어요. 사진 ${missed}개는 가져오지 못했어요. 잠시 뒤 다시 받아 주세요.` : '받았어요. 안전한 곳에 보관해 주세요.';
  } catch { $('backmsg').textContent = '만들지 못했어요. 한 달씩 나누어 받아 보세요.'; }
  finally { $('backgo').disabled = false; }
};

/* 폰에 앱 깔기 */
const ANDROID = /Android/i.test(navigator.userAgent);
for (const b of document.querySelectorAll('.getapp')) b.onclick = () => {
  $('pairqr').hidden = ANDROID;
  if (!ANDROID) {
    const q = qrcode(0, 'M'); q.addData(location.origin + '/#app'); q.make();
    const n = q.getModuleCount(), c = $('qr'), g = c.getContext('2d'), s = 8;
    c.width = c.height = (n + 8) * s;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * s, (y + 4) * s, s, s);
  }
  openBox($('pair'));
};
$('pairclose').onclick = () => $('pair').close();
$('meopen').onclick = () => openBox($('me'));
$('meclose').onclick = () => $('me').close();

$('enter').onclick = signIn;
if (!CLIENT_ID) { $('enter').disabled = true; $('err').textContent = '구글 등록을 마치면 열려요. 조금만 기다려 주세요.'; }
$('logout').onclick = async () => {
  if (diary.pending.size) await save();
  if (diary.pending.size && !await ask('아직 저장하지 못한 글이 있어요. 그래도 나갈까요?', '나가기')) return;
  diary.pending.clear(); hold(); keep(sessionStorage, 'pass'); keep(localStorage, 'hint'); location.reload();
};
addEventListener('beforeunload', e => { if (diary?.pending.size) e.preventDefault(); });
const refresh = () => { if (document.hidden) { if (diary?.pending.size) save(); } else if ($('login').hidden) pull(); };
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60000);
if (location.hash === '#app') { history.replaceState(null, '', '/'); document.querySelector('.getapp').click(); }
if (pass?.until > Date.now()) start(); else showLogin();
