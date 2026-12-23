// 계정: 가입, 로그인, 기기 연결, 초대, 비밀번호 찾기, 탈퇴
// 비밀번호는 서버로 오지 않는다. 브라우저가 오래 걸리는 계산(PBKDF2)으로 바꾼 값(proof)만 오고, 서버는 그 값의 해시를 둔다.
import { Refuse, json } from './common.js';
import { files, store } from './store.js';

const MINUTE = 60000, DAY = 1440 * MINUTE;
const HEX64 = /^[0-9a-f]{64}$/, NAME = /^[a-z0-9_]{4,20}$/;
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(i, l, o, 0, 1) 제외
const LEN = 25; // 31^25, 짐작할 수 없는 길이

export const normal = key => String(key ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export async function digest(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// 해시끼리 비교하므로 걸리는 시간으로 값을 짐작할 수 없다
const same = async (a, b) => (await digest('cmp:' + a)) === (await digest('cmp:' + b));
function code(n = LEN) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 248 && out.length < n) out += ABC[b % 31];
  return out;
}
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');
const cookie = (v, age) => ({ 'Set-Cookie': `diary=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict` });

const WEB_DAYS = 180;
async function issue(env, owner, kind) {
  const raw = code(), until = kind === 'web' ? Date.now() + WEB_DAYS * DAY : Number.MAX_SAFE_INTEGER;
  await env.DB.prepare('INSERT INTO token(hash,owner,kind,created,until) VALUES(?,?,?,?,?)').bind(await digest('token:' + raw), owner, kind, Date.now(), until).run();
  return raw;
}

/** 누구인지 알아낸다: { owner, hash, kind } 또는 null */
export async function authorize(req, url, env) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? ''), web = /(?:^|;\s*)diary=([a-z0-9]{25})(?:;|$)/.exec(req.headers.get('Cookie') ?? '');
  const raw = bearer ? normal(bearer[1]) : web?.[1];
  if (!raw) return null;
  // 다른 사이트가 내 로그인으로 쓰기 요청을 보내지 못하게
  if (!bearer && req.method !== 'GET' && req.headers.get('Origin') !== url.origin) throw new Refuse(403, 'origin');
  const own = normal(env.DIARY_KEY);
  // 서버 주인의 열쇠. 혼자 쓰던 폰은 다시 연결하지 않아도 된다. 주인이 탈퇴했으면 통하지 않는다.
  if (bearer && own.length >= 20 && await same(raw, own)) return await env.DB.prepare("SELECT closed FROM account WHERE id=''").first('closed') ? null : { owner: '', hash: '', kind: 'phone' };
  const hash = await digest('token:' + raw);
  const t = await env.DB.prepare('SELECT t.owner, t.kind FROM token t JOIN account a ON a.id=t.owner WHERE t.hash=? AND t.until>? AND a.closed=0').bind(hash, Date.now()).first();
  if (!t || (t.kind === 'web') === !!bearer) return null;
  return { ...t, hash };
}

/* 짐작 막기: 15분에 정해진 횟수까지. 인터넷 주소는 해시로만 둔다. */
async function limit(env, key, max) {
  const k = await digest('limit:' + key), now = Date.now();
  const n = await env.DB.prepare(`INSERT INTO attempt(k,n,until) VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET
    n=CASE WHEN until<?3 THEN 1 ELSE n+1 END, until=CASE WHEN until<?3 THEN ?2 ELSE until END RETURNING n`).bind(k, now + 15 * MINUTE, now).first('n');
  if (n > max) throw new Refuse(429, 'slow-down');
}
const address = req => req.headers.get('CF-Connecting-IP') ?? 'local';
const body = async req => { const b = await req.json().catch(() => null); if (!b || typeof b !== 'object') throw new Refuse(400, 'json'); return b; };
const cleanName = v => { const n = String(v ?? '').trim().toLowerCase(); if (!NAME.test(n)) throw new Refuse(400, 'name'); return n; };
const cleanProof = v => { if (typeof v !== 'string' || !HEX64.test(v)) throw new Refuse(400, 'proof'); return v; };
const seal = (salt, proof) => digest(`proof:${salt}:${proof}`);

export async function accountRoute(at, req, url, env, who) {
  const db = env.DB;
  if (!who) {
    if (!/^POST \/api\/(login|signup|recover)$/.test(at)) return at === 'GET /api/service' ? json({ open: env.SIGNUP === 'open', userGb: Number(env.USER_GB), contact: env.CONTACT_EMAIL || '' }) : null;
    const from = req.headers.get('Origin');
    if (from && from !== url.origin) throw new Refuse(403, 'origin');
    const b = await body(req);

    if (at.endsWith('/login')) {
      await limit(env, 'ip:' + address(req), 30);
      const name = cleanName(b.name), proof = cleanProof(b.proof);
      await limit(env, 'name:' + name, 10);
      const a = await db.prepare('SELECT id, salt, proof FROM account WHERE name=? AND closed=0').bind(name).first();
      // 없는 아이디도 똑같이 계산하고 똑같이 답한다
      const ok = await same(await seal(a?.salt ?? 'none', proof), a?.proof ?? 'none');
      if (!a || !ok) throw new Refuse(403, 'wrong');
      await db.prepare('DELETE FROM attempt WHERE k=?').bind(await digest('limit:name:' + name)).run();
      return json({ ok: true }, 200, cookie(await issue(env, a.id, 'web'), WEB_DAYS * 86400));
    }
    if (at.endsWith('/recover')) {
      await limit(env, 'recover:' + address(req), 10);
      const name = cleanName(b.name), proof = cleanProof(b.proof), salt = hex(16), next = code();
      const done = await db.prepare('UPDATE account SET salt=?, proof=?, recovery=? WHERE name=? AND recovery=? AND closed=0 RETURNING id')
        .bind(salt, await seal(salt, proof), await digest('recovery:' + next), name, await digest('recovery:' + normal(b.recovery))).first();
      if (!done) throw new Refuse(403, 'wrong');
      await db.prepare('DELETE FROM token WHERE owner=?').bind(done.id).run(); // 누가 알아냈을지 모르니 모든 기기를 끊는다
      return json({ ok: true, recovery: next }, 200, cookie(await issue(env, done.id, 'web'), WEB_DAYS * 86400));
    }
    // 가입
    const name = cleanName(b.name), proof = cleanProof(b.proof), invite = normal(b.invite), own = normal(env.DIARY_KEY);
    if (b.agree !== true || b.adult14 !== true) throw new Refuse(400, 'agree');
    await limit(env, 'signup:' + address(req), 10);
    const claim = own.length >= 20 && invite !== '' && await same(invite, own); // 서버 주인의 열쇠로 가입하면 주인 자리를 받는다
    const ticket = await digest('invite:' + invite);
    if (!claim && env.SIGNUP !== 'open' && !(await db.prepare('SELECT 1 AS x FROM invite WHERE hash=? AND created>?').bind(ticket, Date.now() - 14 * DAY).first())) throw new Refuse(403, 'invite');
    const id = claim ? '' : hex(8), salt = hex(16), recovery = code(), now = Date.now();
    const row = [salt, await seal(salt, proof), await digest('recovery:' + recovery), now];
    try {
      if (claim) {
        if (!(await db.prepare("UPDATE account SET name=?, salt=?, proof=?, recovery=?, agreed=? WHERE id='' AND name IS NULL AND closed=0 RETURNING id").bind(name, ...row).first())) throw new Refuse(409, 'claimed');
      } else {
        // 초대는 한 번만 쓸 수 있다. 지운 사람이 임자다.
        if (env.SIGNUP !== 'open' && !(await db.prepare('DELETE FROM invite WHERE hash=? RETURNING hash').bind(ticket).first())) throw new Refuse(403, 'invite');
        await db.prepare('INSERT INTO account(id,name,salt,proof,recovery,agreed,created) VALUES(?1,?2,?3,?4,?5,?6,?6)').bind(id, name, ...row).run();
      }
    } catch (e) {
      if (!/UNIQUE/.test(e.message)) throw e;
      if (!claim && env.SIGNUP !== 'open') await db.prepare('INSERT OR IGNORE INTO invite(hash,created) VALUES(?,?)').bind(ticket, now).run(); // 아이디가 겹쳤을 뿐이니 초대는 돌려준다
      throw new Refuse(409, 'taken');
    }
    return json({ ok: true, recovery }, 200, cookie(await issue(env, id, 'web'), WEB_DAYS * 86400));
  }

  const { owner } = who;
  if (at === 'POST /api/logout') {
    await db.prepare('DELETE FROM token WHERE hash=?').bind(who.hash).run();
    return json({ ok: true }, 200, { ...cookie('', 0), 'Clear-Site-Data': '"cache"' });
  }
  if (at === 'GET /api/me') {
    const a = await db.prepare("SELECT name, bytes, (SELECT count(*) FROM token WHERE owner=account.id AND kind='phone') AS phones FROM account WHERE id=?").bind(owner).first();
    return json({ ...a, host: owner === '', open: env.SIGNUP === 'open' });
  }
  if (who.kind !== 'web') return null; // 아래는 로그인한 화면에서만 할 수 있다
  if (at === 'POST /api/device') { // 폰마다 다른 열쇠를 만든다. 원래 값은 지금 한 번만 볼 수 있다.
    await limit(env, 'device:' + owner, 20);
    return json({ key: await issue(env, owner, 'phone') });
  }
  if (at === 'POST /api/devices/clear') {
    await db.prepare('DELETE FROM token WHERE owner=? AND hash<>?').bind(owner, who.hash).run();
    return json({ ok: true });
  }
  if (at === 'POST /api/invite') {
    if (owner !== '') throw new Refuse(403, 'host-only');
    const c = code(12);
    await db.prepare('INSERT INTO invite(hash,created) VALUES(?,?)').bind(await digest('invite:' + c), Date.now()).run();
    return json({ invite: c, days: 14 });
  }
  if (at === 'POST /api/close') {
    await limit(env, 'close:' + owner, 10);
    const proof = cleanProof((await body(req)).proof), a = await db.prepare('SELECT salt, proof FROM account WHERE id=?').bind(owner).first();
    if (!(await same(await seal(a.salt, proof), a.proof))) throw new Refuse(403, 'wrong');
    // 글, 장소, 로그인은 바로 지운다. 사진은 많을 수 있어 나누어 지우고, 남은 것은 매일 정리할 때 마저 지운다.
    await db.batch([
      db.prepare("UPDATE account SET closed=1, name=NULL, salt=NULL, proof=NULL, recovery=NULL WHERE id=?").bind(owner),
      db.prepare('DELETE FROM token WHERE owner=?').bind(owner),
      db.prepare('DELETE FROM entry WHERE owner=? AND media=0').bind(owner),
      db.prepare("UPDATE entry SET lat=NULL, lng=NULL, place='', text='', mood='', deleted=1 WHERE owner=?").bind(owner),
    ]);
    await erase(env, owner).catch(e => console.error(e)); // 못 지운 사진은 매일 정리할 때 지운다
    return json({ ok: true }, 200, { ...cookie('', 0), 'Clear-Site-Data': '"cache", "cookies", "storage"' });
  }
  return null;
}

/** 탈퇴한 사람의 사진을 지운다. 다 지웠으면 true. 요청 하나에 할 수 있는 만큼만 한다. */
async function erase(env, owner) {
  const box = store(env);
  for (let i = 0; i < box.rounds; i++) {
    const { results } = await env.DB.prepare('SELECT id, media FROM entry WHERE owner=? LIMIT ?').bind(owner, box.rows).all();
    if (!results.length) {
      // 주인 자리는 비워 두어 옛 열쇠로 다시 열리지 않게 한다
      if (owner) await env.DB.prepare('DELETE FROM account WHERE id=? AND closed=1').bind(owner).run();
      else await env.DB.prepare("UPDATE account SET bytes=0, closed=2 WHERE id=''").run();
      return true;
    }
    const old = files(owner, results);
    if (old.length) await box.drop(old);
    for (let k = 0; k < results.length; k += 90) { const part = results.slice(k, k + 90).map(e => e.id); await env.DB.prepare(`DELETE FROM entry WHERE owner=? AND id IN (${part.map(() => '?').join()})`).bind(owner, ...part).run(); }
  }
  return false;
}
export async function sweep(env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM token WHERE until<?').bind(now), env.DB.prepare('DELETE FROM attempt WHERE until<?').bind(now),
    env.DB.prepare('DELETE FROM invite WHERE created<?').bind(now - 14 * DAY),
  ]);
  const gone = await env.DB.prepare('SELECT id FROM account WHERE closed=1 LIMIT 1').first();
  if (gone) await erase(env, gone.id);
}
