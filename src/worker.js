import { migrate } from './schema.js';

const ID = /^[0-9a-f]{32}$/;
const KINDS = { thumb: 1, photo: 2, video: 4 };
const MAX = { thumb: 1 << 20, photo: 15 << 20, video: 95 << 20 };
const PAGE = 500;
const PUSH = 10; // 무료 플랜은 요청 하나에 DB 질의와 저장소 호출이 50개까지

class Refuse extends Error { constructor(status, code) { super(code); this.status = status; } }
const json = (o, status = 200, headers = {}) =>
  Response.json(o, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

const normal = key => String(key ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function digest(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
// 해시끼리 비교하므로 걸리는 시간으로 열쇠를 짐작할 수 없다
const same = async (a, b) => (await digest('cmp:' + a)) === (await digest('cmp:' + b));

async function authorize(req, url, key) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.get('Authorization') ?? '');
  if (bearer) return same(normal(bearer[1]), key);
  const cookie = /(?:^|;\s*)diary=([0-9a-f]{64})/.exec(req.headers.get('Cookie') ?? '');
  if (!cookie || !(await same(cookie[1], await digest('web:' + key)))) return false;
  // 다른 사이트가 내 로그인으로 쓰기 요청을 보내지 못하게
  if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) throw new Refuse(403, 'origin');
  return true;
}

function clean(e) {
  const int = (v, name) => { if (!Number.isSafeInteger(v) || v < 0) throw new Refuse(400, name); return v; };
  const str = (v, max, name) => { if (typeof v !== 'string' || v.length > max) throw new Refuse(400, name); return v; };
  const geo = (v, max) => { if (v == null) return null; if (typeof v !== 'number' || !(Math.abs(v) <= max)) throw new Refuse(400, 'location'); return v; };
  if (!e || typeof e !== 'object' || !ID.test(e.id)) throw new Refuse(400, 'id');
  const soon = Date.now() + 60000; // 시계가 앞선 기기가 이후의 모든 수정을 이기지 못하게
  const at = (v, n) => Math.min(int(v ?? 0, n), soon);
  return [e.id, int(e.taken, 'taken'), e.video ? 1 : 0, geo(e.lat, 90), geo(e.lng, 180),
    str(e.place ?? '', 200, 'place'), at(e.place_at, 'place_at'),
    str(e.text ?? '', 20000, 'text'), at(e.text_at, 'text_at'),
    str(e.mood ?? '', 20, 'mood'), at(e.mood_at, 'mood_at'), e.deleted ? 1 : 0];
}

const field = f => `${f}=CASE WHEN excluded.${f}_at>entry.${f}_at THEN excluded.${f} ELSE entry.${f} END,
  ${f}_at=max(entry.${f}_at, excluded.${f}_at)`;
// 장소, 글, 기분은 각각 가장 나중에 고친 쪽이 남는다. 삭제는 되돌아오지 않는다.
const UPSERT = `INSERT INTO entry(id,taken,video,lat,lng,place,place_at,text,text_at,mood,mood_at,deleted,rev)
  VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,(SELECT v FROM meta WHERE k='rev'))
  ON CONFLICT(id) DO UPDATE SET lat=coalesce(entry.lat,excluded.lat), lng=coalesce(entry.lng,excluded.lng),
  ${['place', 'text', 'mood'].map(field).join(',')}, deleted=max(entry.deleted,excluded.deleted), rev=excluded.rev`;
const bump = db => db.prepare("UPDATE meta SET v=v+1 WHERE k='rev'");

async function push(req, env) {
  let body;
  try { body = await req.json(); } catch { throw new Refuse(400, 'json'); }
  const list = body?.entries;
  if (!Array.isArray(list) || list.length > PUSH) throw new Refuse(400, 'entries');
  if (!list.length) return json({ ok: true });
  const rows = list.map(clean);
  await env.DB.batch(rows.flatMap(r => [bump(env.DB), env.DB.prepare(UPSERT).bind(...r)]));
  await dropMedia(env, rows.filter(r => r[11]).map(r => r[0]));
  return json({ ok: true });
}

// 지운 기록의 사진을 한 번에 없앤다
async function dropMedia(env, ids) {
  if (!ids.length) return;
  const { results } = await env.DB.prepare(`SELECT id FROM entry WHERE media<>0 AND id IN (${ids.map(() => '?').join()})`).bind(...ids).all();
  if (!results.length) return;
  const found = (await Promise.all(results.map(e => env.MEDIA.list({ prefix: e.id + '/' })))).flatMap(l => l.objects);
  if (found.length) await env.MEDIA.delete(found.map(o => o.key));
  await env.DB.batch([
    env.DB.prepare(`UPDATE entry SET media=0 WHERE id IN (${results.map(() => '?').join()})`).bind(...results.map(e => e.id)),
    env.DB.prepare("UPDATE meta SET v=max(0,v-?) WHERE k='bytes'").bind(found.reduce((n, o) => n + o.size, 0)),
  ]);
}

async function changes(url, env) {
  const since = Number(url.searchParams.get('rev') ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) throw new Refuse(400, 'rev');
  const { results } = await env.DB.prepare('SELECT * FROM entry WHERE rev>? ORDER BY rev LIMIT ?').bind(since, PAGE).all();
  const bytes = await env.DB.prepare("SELECT v FROM meta WHERE k='bytes'").first('v');
  return json({ entries: results, rev: results.at(-1)?.rev ?? since, more: results.length === PAGE,
    bytes, limit: Number(env.LIMIT_GB) * 1e9 });
}

async function putMedia(req, env, id, kind) {
  const size = Number(req.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size <= 0) throw new Refuse(411, 'length');
  if (size > MAX[kind]) throw new Refuse(413, 'too-big');
  const row = await env.DB.prepare('SELECT deleted, (SELECT v FROM meta WHERE k=\'bytes\') AS bytes FROM entry WHERE id=?').bind(id).first();
  if (!row) throw new Refuse(404, 'no-entry');
  if (row.deleted) throw new Refuse(410, 'deleted');
  const old = (await env.MEDIA.head(`${id}/${kind}`))?.size ?? 0;
  if (row.bytes - old + size > Number(env.LIMIT_GB) * 1e9) throw new Refuse(507, 'full');
  const sent = req.headers.get('Content-Type') ?? '';
  const type = kind === 'video' ? (/^video\/[a-z0-9.+-]+$/.test(sent) ? sent : 'video/mp4') : 'image/jpeg';
  const saved = await env.MEDIA.put(`${id}/${kind}`, req.body, { httpMetadata: { contentType: type } });
  await env.DB.batch([
    bump(env.DB),
    env.DB.prepare("UPDATE entry SET media=media|?2, rev=(SELECT v FROM meta WHERE k='rev') WHERE id=?1").bind(id, KINDS[kind]),
    env.DB.prepare("UPDATE meta SET v=max(0,v+?) WHERE k='bytes'").bind(saved.size - old),
  ]);
  // 올리는 사이에 지워졌으면 남기지 않는다
  if (await env.DB.prepare('SELECT deleted FROM entry WHERE id=?').bind(id).first('deleted')) await dropMedia(env, [id]);
  return json({ ok: true });
}

async function getMedia(req, env, id, kind) {
  let o;
  try { o = await env.MEDIA.get(`${id}/${kind}`, { range: req.headers }); }
  catch { throw new Refuse(416, 'range'); }
  if (!o) throw new Refuse(404, 'no-media');
  const h = new Headers({ 'Content-Type': o.httpMetadata?.contentType ?? 'application/octet-stream',
    'Cache-Control': 'private, max-age=31536000', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'", 'Accept-Ranges': 'bytes', ETag: o.httpEtag });
  if (req.headers.get('Range') && o.range) {
    const start = o.range.suffix != null ? Math.max(0, o.size - o.range.suffix) : (o.range.offset ?? 0);
    const length = Math.min(o.range.length ?? o.size, o.size - start);
    h.set('Content-Range', `bytes ${start}-${start + length - 1}/${o.size}`);
    h.set('Content-Length', String(length));
    return new Response(o.body, { status: 206, headers: h });
  }
  h.set('Content-Length', String(o.size));
  return new Response(o.body, { headers: h });
}

async function route(req, env) {
  const url = new URL(req.url);
  const key = normal(env.DIARY_KEY);
  if (key.length < 20) throw new Refuse(503, 'no-key');
  const at = req.method + ' ' + url.pathname;
  const cookie = (v, age) => ({ 'Set-Cookie': `diary=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict` });

  if (at === 'POST /api/login') {
    const b = await req.json().catch(() => null);
    if (!(await same(normal(b?.key), key))) throw new Refuse(403, 'wrong-key');
    return json({ ok: true }, 200, cookie(await digest('web:' + key), 180 * 86400));
  }
  if (!(await authorize(req, url, key))) throw new Refuse(401, 'login');
  if (at === 'POST /api/logout') return json({ ok: true }, 200, cookie('', 0));

  await migrate(env.DB);
  if (at === 'GET /api/changes') return changes(url, env);
  if (at === 'POST /api/entries') return push(req, env);
  const m = /^\/api\/media\/([0-9a-f]{32})\/(thumb|photo|video)$/.exec(url.pathname);
  if (m && req.method === 'GET') return getMedia(req, env, m[1], m[2]);
  if (m && req.method === 'PUT') return putMedia(req, env, m[1], m[2]);
  throw new Refuse(404, 'not-found');
}

export default {
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};
