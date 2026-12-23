import qrcode from './qrcode.js';
import { makeBackup, monthOf } from './backup.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const MOODS = ['😊 좋음', '😐 보통', '😔 별로'];
const THUMB = 1, VIDEO = 4, STEP = 120;
const LOST = '인터넷 연결을 확인해 주세요.';

const entries = new Map();  // id → 기록
const pending = new Map();  // id → 아직 저장 안 된 칸 {text, text_at, ...}
let rev = 0, onlyTodo = false, limit = STEP, stale = false, busy = false, saving = false, timer;

const say = s => { $('msg').textContent = s; };
const day = t => new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const time = t => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
const room = n => n < 1e9 ? Math.round(n / 1e6) + 'MB' : +(n / 1e9).toFixed(1) + 'GB';
const media = (e, kind) => `/api/media/${e.id}/${kind}`;

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  if (r.status === 401) { showLogin(); throw new Error('login'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.status);
  return r.json();
}
function showLogin() {
  $('login').hidden = false;
  $('app').hidden = !pending.size;
  if (pending.size) say('다시 로그인해 주세요. 저장 안 된 글은 화면에 그대로 있어요.');
  if (!$('login').contains(document.activeElement) && !$('pair').open) $('name').focus();
}

/* 서버에서 바뀐 것만 받아 온다 */
async function pull() {
  if (busy) return;
  busy = true;
  try {
    for (let more = true; more;) {
      const r = await api('/api/changes?rev=' + rev);
      for (const e of r.entries) {
        if (e.deleted) { entries.delete(e.id); pending.delete(e.id); }
        else entries.set(e.id, { ...e, ...pending.get(e.id) });
        stale = true;
      }
      rev = r.rev; more = r.more;
      $('space').textContent = `사진 저장 공간 ${room(r.bytes)} / ${room(r.limit)} 사용`;
    }
    const first = $('app').hidden;
    $('login').hidden = true; $('app').hidden = false;
    if ($('msg').textContent.includes(LOST) && !pending.size) say('');
    if (stale || first) render();
  } catch (e) { if (e.message !== 'login') { $('app').hidden = false; say('기록을 불러오지 못했어요. ' + LOST); } }
  finally { busy = false; }
}

function edit(e, key, value) {
  const now = Date.now();
  // 그 사이 서버에서 새로 받은 기록이 있으면 그것도 함께 고친다
  for (const o of new Set([e, entries.get(e.id)])) if (o) { o[key] = value; o[key + '_at'] = now; }
  pending.set(e.id, { ...pending.get(e.id), [key]: value, [key + '_at']: now });
  say('저장 중…');
  clearTimeout(timer); timer = setTimeout(save, 700);
}
const wire = (id, f) => { const e = entries.get(id); return { id, taken: e.taken, video: e.video, ...f }; };
async function save() {
  if (saving || !pending.size) return;
  saving = true;
  try {
    while (pending.size) {
      const part = [...pending].filter(([id]) => entries.has(id)).slice(0, 10);
      if (!part.length) { pending.clear(); break; }
      await api('/api/entries', { entries: part.map(([id, f]) => wire(id, f)) });
      for (const [id, f] of part) if (pending.get(id) === f) pending.delete(id);
    }
    say('저장했어요');
  } catch (e) {
    if (e.message !== 'login') { say('아직 저장하지 못했어요. ' + LOST); clearTimeout(timer); timer = setTimeout(save, 5000); }
  } finally { saving = false; }
}

function ask(message, yes) {
  $('askmsg').textContent = message; $('yes').textContent = yes;
  $('ask').returnValue = ''; $('ask').showModal();
  return new Promise(done => $('ask').addEventListener('close', () => done($('ask').returnValue === 'yes'), { once: true }));
}
$('yes').onclick = () => $('ask').close('yes');
$('no').onclick = () => $('ask').close('');

async function remove(e) {
  if (!await ask('이 기록과 클라우드에 올린 사진을 지울까요? 되돌릴 수 없어요. 폰 갤러리의 원본은 그대로 남아요.', '지우기')) return;
  try {
    await api('/api/entries', { entries: [wire(e.id, { deleted: 1 })] });
    entries.delete(e.id); pending.delete(e.id); render(true); say('지웠어요');
  } catch (x) { if (x.message !== 'login') say('지우지 못했어요. ' + LOST); }
}

function card(e) {
  const c = el('article', 'card'), pic = el('button', 'pic');
  pic.setAttribute('aria-label', `${day(e.taken)} ${time(e.taken)} 크게 보기`);
  if (e.media & THUMB) { const i = el('img'); i.loading = 'lazy'; i.alt = ''; i.src = media(e, 'thumb'); pic.append(i); }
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
  const all = [...entries.values()].filter(e => !onlyTodo || !e.text).sort((a, b) => b.taken - a.taken || (a.id < b.id ? 1 : -1));
  const out = document.createDocumentFragment();
  let now = '', grid;
  for (const e of all.slice(0, limit)) {
    const d = day(e.taken);
    if (d !== now) {
      now = d;
      const h = el('div', 'day'), b = el('button', 'pill', '▶ 하루 보기'); b.onclick = () => play(d);
      h.append(el('h2', '', d), b); grid = el('div', 'grid'); out.append(h, grid);
    }
    grid.append(card(e));
  }
  if (!all.length) out.append(el('p', '', onlyTodo ? '모든 순간에 글을 남겼어요.' : '아직 기록이 없어요. 폰의 ‘찍으면 일기’ 앱에서 클라우드를 연결하고 사진을 찍어 보세요.'));
  $('list').replaceChildren(out);
  $('more').hidden = all.length <= limit;
}
document.addEventListener('focusout', () => setTimeout(() => { if (stale) render(); }, 200));
$('more').onclick = () => { limit += STEP; render(true); };
$('todo').onclick = () => { onlyTodo = !onlyTodo; $('todo').setAttribute('aria-pressed', onlyTodo); render(true); };

/* 하루 보기 */
let reel = [], pos = 0, auto = true, tick;
function play(d, id) {
  reel = [...entries.values()].filter(e => day(e.taken) === d && e.media).sort((a, b) => a.taken - b.taken);
  if (!reel.length) { say('아직 올라온 사진이 없어요. 폰에서 올리는 중이에요.'); return; }
  pos = id ? Math.max(0, reel.findIndex(e => e.id === id)) : 0; auto = !id;
  $('bar').replaceChildren(...reel.map(() => el('i')));
  $('play').showModal(); $('next').focus(); show();
}
function show() {
  clearTimeout(tick);
  const e = reel[pos], film = e.video && (e.media & VIDEO), m = el(film ? 'video' : 'img');
  if (film) { m.controls = true; m.playsInline = true; m.onended = () => auto && step(1); m.src = media(e, 'video'); m.play().catch(() => {}); }
  else {
    m.alt = ''; m.src = media(e, e.media & 2 ? 'photo' : 'thumb');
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
  for (const e of entries.values()) { const m = monthOf(e.taken); count.set(m, (count.get(m) ?? 0) + 1); }
  const option = (value, text) => { const o = el('option', '', text); o.value = value; return o; };
  $('backmonth').replaceChildren(...[...count].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([m, n]) => option(m, `${m.slice(0, 4)}년 ${+m.slice(5)}월 (${n}개)`)), option('', `전체 (${entries.size}개)`));
  $('backgo').disabled = !entries.size;
  $('backmsg').textContent = entries.size ? '' : '아직 받을 기록이 없어요.';
  $('back').showModal();
};
$('backclose').onclick = () => $('back').close();
$('backform').onsubmit = async ev => {
  ev.preventDefault();
  if (pending.size) await save();
  const month = $('backmonth').value;
  const list = [...entries.values()].filter(e => !month || monthOf(e.taken) === month).sort((a, b) => a.taken - b.taken);
  $('backgo').disabled = true;
  try {
    const { blob, missed } = await makeBackup(list, $('backmedia').checked, (i, n) => { $('backmsg').textContent = `모으는 중… ${i + 1} / ${n}`; });
    const a = el('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = `찍으면일기_${month || '전체'}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('backmsg').textContent = missed ? `받았어요. 사진 ${missed}개는 가져오지 못했어요. 잠시 뒤 다시 받아 주세요.` : '받았어요. 안전한 곳에 보관해 주세요.';
  } catch { $('backmsg').textContent = '만들지 못했어요. 한 달씩 나누어 받아 보세요.'; }
  finally { $('backgo').disabled = false; }
};

/* 폰 연결: 폰마다 새 열쇠를 만들어 QR로 건넨다. 주소의 # 뒤는 서버로 전송되지 않는다. */
const ANDROID = /Android/i.test(navigator.userAgent);
function pair(key) {
  $('pairerr').textContent = '';
  $('pairqr').hidden = ANDROID; $('pairphone').hidden = !ANDROID;
  if (ANDROID) $('openapp').href = 'intent://pair#Intent;scheme=photodiary;package=com.mydiary.photolog;'
    + `S.base=${encodeURIComponent(location.origin)};S.key=${key};end`;
  else {
    const q = qrcode(0, 'M'); q.addData(`${location.origin}/#pair=${key}`); q.make();
    const n = q.getModuleCount(), c = $('qr'), g = c.getContext('2d'), s = 8;
    c.width = c.height = (n + 8) * s;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * s, (y + 4) * s, s, s);
  }
  if (!$('pair').open) $('pair').showModal();
}
$('pairopen').onclick = async () => {
  try { pair((await api('/api/device', {})).key); }
  catch (e) { say(e.message === 'slow-down' ? '연결을 너무 많이 만들었어요. 15분 뒤에 다시 해 주세요.' : '연결 QR을 만들지 못했어요. ' + LOST); }
};
$('pairclose').onclick = () => $('pair').close();

/* 로그인, 가입, 비밀번호 찾기. 비밀번호는 여기서 오래 걸리는 계산으로 바꾸고, 바꾼 값만 보낸다. */
async function proofOf(name, password) {
  const enc = new TextEncoder(), k = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('photo-diary:v1:' + name), iterations: 600000 }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
let way = 'in', service = { open: false };
const WHY = { wrong: '아이디나 비밀번호가 달라요.', name: '아이디는 영어 소문자, 숫자, 밑줄로 4~20자예요.', taken: '이미 있는 아이디예요. 다른 것으로 해 주세요.', invite: '초대 코드가 맞지 않거나 이미 쓴 코드예요.',
  claimed: '이 서버의 주인은 이미 가입했어요. 로그인해 주세요.', agree: '약관 동의와 나이 확인이 필요해요.', 'slow-down': '너무 많이 시도했어요. 15분 뒤에 다시 해 주세요.' };
function turn(to) {
  way = to; $('err').textContent = '';
  for (const e of $('auth').querySelectorAll('.only-new')) e.hidden = way !== 'new';
  for (const e of $('auth').querySelectorAll('.only-set')) e.hidden = way === 'in';
  for (const e of $('auth').querySelectorAll('.only-find')) e.hidden = way !== 'find';
  if (way === 'new') $('invitebox').hidden = service.open || $('invite').dataset.link === '1';
  $('passlabel').textContent = way === 'in' ? '비밀번호' : '새 비밀번호';
  $('password').autocomplete = way === 'in' ? 'current-password' : 'new-password';
  $('enter').textContent = { in: '들어가기', new: '가입하기', find: '비밀번호 바꾸기' }[way];
  for (const b of document.querySelectorAll('[data-way]')) b.setAttribute('aria-pressed', b.dataset.way === way);
}
for (const b of document.querySelectorAll('[data-way]')) b.onclick = () => turn(b.dataset.way);
$('auth').onsubmit = async ev => {
  ev.preventDefault(); const err = $('err'), name = $('name').value.trim().toLowerCase(), password = $('password').value; err.textContent = '';
  if (!/^[a-z0-9_]{4,20}$/.test(name)) { err.textContent = way === 'in' ? WHY.wrong : WHY.name; return; }
  if (way !== 'in' && password.length < 10) { err.textContent = '비밀번호를 10자 이상으로 정해 주세요.'; return; }
  if (way === 'new' && !($('agree').checked && $('adult14').checked)) { err.textContent = WHY.agree; return; }
  $('enter').disabled = true;
  try {
    const proof = await proofOf(name, password), body = { name, proof };
    if (way === 'new') Object.assign(body, { invite: $('invite').value, agree: true, adult14: true });
    if (way === 'find') body.recovery = $('recovery').value;
    const r = await fetch({ in: '/api/login', new: '/api/signup', find: '/api/recover' }[way], { method: 'POST', body: JSON.stringify(body) }), out = await r.json().catch(() => ({}));
    if (!r.ok) { err.textContent = way === 'find' && out.error === 'wrong' ? '아이디나 복구 코드가 달라요.' : WHY[out.error] ?? '서버에 문제가 있어요. 잠시 뒤 다시 해 주세요.'; return; }
    $('password').value = $('recovery').value = $('invite').value = ''; $('login').hidden = true;
    if (out.recovery) { $('keepcode').textContent = out.recovery.replace(/(.{5})(?=.)/g, '$1-'); $('keep').showModal(); }
    turn('in'); await pull(); save();
  } catch { err.textContent = LOST; } finally { $('enter').disabled = false; }
};
$('keep').oncancel = ev => ev.preventDefault(); // 실수로 닫히지 않게
$('keepok').onclick = () => { $('keepcode').textContent = ''; $('keep').close(); };
$('keepcopy').onclick = async () => { try { await navigator.clipboard.writeText($('keepcode').textContent); $('keepcopy').textContent = '복사했어요'; } catch { $('keepcopy').textContent = '직접 적어 주세요'; } };

$('meopen').onclick = async () => {
  try {
    const m = await api('/api/me');
    $('meinfo').textContent = `${m.name}님 · 연결한 폰 ${m.phones}대`; $('host').hidden = !m.host || m.open; $('memsg').textContent = $('invitelink').textContent = $('closepass').value = '';
    $('me').dataset.name = m.name; $('me').showModal();
  } catch (e) { if (e.message !== 'login') say('계정을 불러오지 못했어요. ' + LOST); }
};
$('meclose').onclick = () => $('me').close();
$('invitego').onclick = async () => { try { const v = await api('/api/invite', {}); $('invitelink').textContent = `${location.origin}/#invite=${v.invite}`; $('memsg').textContent = `${v.days}일 안에 한 번만 쓸 수 있어요. 초대할 사람에게만 보내 주세요.`; } catch { $('memsg').textContent = '만들지 못했어요. ' + LOST; } };
$('cutall').onclick = async () => { try { await api('/api/devices/clear', {}); $('memsg').textContent = '모두 끊었어요. 쓰던 폰은 다시 연결해 주세요.'; } catch { $('memsg').textContent = '끊지 못했어요. ' + LOST; } };
$('closeform').onsubmit = async ev => {
  ev.preventDefault(); const password = $('closepass').value;
  if (!await ask('글과 사진을 모두 지우고 탈퇴할까요? 되돌릴 수 없어요.', '탈퇴하기')) return;
  $('memsg').textContent = '지우는 중이에요…';
  try { await api('/api/close', { proof: await proofOf($('me').dataset.name, password) }); pending.clear(); location.replace('/'); location.reload(); }
  catch (e) { $('memsg').textContent = e.message === 'wrong' ? '비밀번호가 달라요.' : WHY[e.message] ?? '탈퇴하지 못했어요. ' + LOST; }
};

/* 링크로 들어온 경우: 폰 연결(#pair), 초대(#invite), 내 서버의 첫 가입(#start) */
function openWithLink() {
  const m = /^#(pair|invite|start)=([a-z0-9]{12,64})$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', '/'); // 주소창과 방문 기록에 열쇠를 남기지 않는다
  if (m[1] === 'pair') { pair(m[2]); return; }
  $('invite').value = m[2]; $('invite').dataset.link = '1'; turn('new');
  $('lead').textContent = m[1] === 'start' ? '내 서버가 준비됐어요. 첫 계정을 만들어 주세요.' : '초대를 받았어요. 계정을 만들면 바로 쓸 수 있어요.';
}
$('logout').onclick = async () => {
  if (pending.size) await save();
  if (pending.size && !await ask('아직 저장하지 못한 글이 있어요. 그래도 로그아웃할까요?', '로그아웃')) return;
  try { await api('/api/logout', {}); pending.clear(); location.reload(); } catch { say('로그아웃하지 못했어요. ' + LOST); }
};
addEventListener('beforeunload', e => { if (pending.size) e.preventDefault(); });
const refresh = () => { if (!document.hidden && $('login').hidden) pull(); };
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 20000);
addEventListener('hashchange', () => { openWithLink(); pull(); });
turn('in'); openWithLink(); pull();
fetch('/api/service').then(r => r.json()).then(v => { service = v; turn(way); }, () => {});
