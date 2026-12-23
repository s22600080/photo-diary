import { migrate } from './schema.js';
import { accountRoute, authorize, sweep } from './account.js';
import { Refuse, json } from './common.js';

const ID = /^[0-9a-f]{32}$/;
const KINDS = { thumb: 1, photo: 2, video: 4 };
const MAX = { thumb: 1 << 20, photo: 15 << 20, video: 95 << 20 };
const PAGE = 500;
const PUSH = 10; // 무료 플랜은 요청 하나에 DB 질의와 저장소 호출이 50개까지

/* 사람마다 다른 폴더. 주인이 ''이면 혼자 쓰던 때의 자리 그대로다. */
export const folder = (owner, id) => (owner ? `u/${owner}/` : '') + id;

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
const UPSERT = `INSERT INTO entry(id,taken,video,lat,lng,place,place_at,text,text_at,mood,mood_at,deleted,owner,rev)
  VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,(SELECT rev FROM account WHERE id=?13))
  ON CONFLICT(owner,id) DO UPDATE SET lat=coalesce(entry.lat,excluded.lat), lng=coalesce(entry.lng,excluded.lng),
  ${['place', 'text', 'mood'].map(field).join(',')}, deleted=max(entry.deleted,excluded.deleted), rev=excluded.rev`;
const bump = (db, owner) => db.prepare('UPDATE account SET rev=rev+1 WHERE id=?').bind(owner);

async function push(req, env, owner) {
  let body;
  try { body = await req.json(); } catch { throw new Refuse(400, 'json'); }
  const list = body?.entries;
  if (!Array.isArray(list) || list.length > PUSH) throw new Refuse(400, 'entries');
  if (!list.length) return json({ ok: true });
  const rows = list.map(clean);
  await env.DB.batch(rows.flatMap(r => [bump(env.DB, owner), env.DB.prepare(UPSERT).bind(...r, owner)]));
  await dropMedia(env, owner, rows.filter(r => r[11]).map(r => r[0]));
  return json({ ok: true });
}

// 지운 기록의 사진을 한 번에 없앤다
export async function dropMedia(env, owner, ids) {
  if (!ids.length) return;
  const { results } = await env.DB.prepare(`SELECT id FROM entry WHERE owner=? AND media<>0 AND id IN (${ids.map(() => '?').join()})`).bind(owner, ...ids).all();
  if (!results.length) return;
  const found = (await Promise.all(results.map(e => env.MEDIA.list({ prefix: folder(owner, e.id) + '/' })))).flatMap(l => l.objects);
  if (found.length) await env.MEDIA.delete(found.map(o => o.key));
  await env.DB.batch([
    env.DB.prepare(`UPDATE entry SET media=0 WHERE owner=? AND id IN (${results.map(() => '?').join()})`).bind(owner, ...results.map(e => e.id)),
    env.DB.prepare('UPDATE account SET bytes=max(0,bytes-?) WHERE id=?').bind(found.reduce((n, o) => n + o.size, 0), owner),
  ]);
}

async function changes(url, env, owner) {
  const since = Number(url.searchParams.get('rev') ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) throw new Refuse(400, 'rev');
  const { results } = await env.DB.prepare('SELECT * FROM entry WHERE owner=? AND rev>? ORDER BY rev LIMIT ?').bind(owner, since, PAGE).all();
  const bytes = await env.DB.prepare('SELECT bytes FROM account WHERE id=?').bind(owner).first('bytes');
  for (const e of results) delete e.owner;
  return json({ entries: results, rev: results.at(-1)?.rev ?? since, more: results.length === PAGE,
    bytes, limit: quota(env, owner) });
}

// 한 사람의 한도. 서버 주인은 전체 한도까지 쓸 수 있다.
const quota = (env, owner) => Number(owner ? env.USER_GB : env.LIMIT_GB) * 1e9;

async function putMedia(req, env, owner, id, kind) {
  const size = Number(req.headers.get('Content-Length'));
  if (!Number.isSafeInteger(size) || size <= 0) throw new Refuse(411, 'length');
  if (size > MAX[kind]) throw new Refuse(413, 'too-big');
  const row = await env.DB.prepare('SELECT deleted, (SELECT bytes FROM account WHERE id=?1) AS mine, (SELECT sum(bytes) FROM account) AS total FROM entry WHERE owner=?1 AND id=?2').bind(owner, id).first();
  if (!row) throw new Refuse(404, 'no-entry');
  if (row.deleted) throw new Refuse(410, 'deleted');
  const old = (await env.MEDIA.head(`${folder(owner, id)}/${kind}`))?.size ?? 0;
  if (row.mine - old + size > quota(env, owner) || row.total - old + size > Number(env.LIMIT_GB) * 1e9) throw new Refuse(507, 'full');
  const sent = req.headers.get('Content-Type') ?? '';
  const type = kind === 'video' ? (/^video\/[a-z0-9.+-]+$/.test(sent) ? sent : 'video/mp4') : 'image/jpeg';
  const saved = await env.MEDIA.put(`${folder(owner, id)}/${kind}`, req.body, { httpMetadata: { contentType: type } });
  await env.DB.batch([
    bump(env.DB, owner),
    env.DB.prepare("UPDATE entry SET media=media|?2, rev=(SELECT rev FROM account WHERE id=?3) WHERE owner=?3 AND id=?1").bind(id, KINDS[kind], owner),
    env.DB.prepare('UPDATE account SET bytes=max(0,bytes+?) WHERE id=?').bind(saved.size - old, owner),
  ]);
  // 올리는 사이에 지웠거나 탈퇴했으면 남기지 않는다
  const now = await env.DB.prepare('SELECT deleted FROM entry WHERE owner=? AND id=?').bind(owner, id).first('deleted');
  if (now === null) { await env.MEDIA.delete(`${folder(owner, id)}/${kind}`); throw new Refuse(410, 'deleted'); }
  if (now) await dropMedia(env, owner, [id]);
  return json({ ok: true });
}

async function getMedia(req, env, owner, id, kind) {
  let o;
  try { o = await env.MEDIA.get(`${folder(owner, id)}/${kind}`, { range: req.headers }); }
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
  const url = new URL(req.url), at = req.method + ' ' + url.pathname;
  // 표를 만드는 데 호출을 많이 쓰므로, 그 요청은 거기서 끝낸다. 앱과 웹은 잠시 뒤 다시 보낸다.
  if (await migrate(env.DB) && req.method !== 'GET') throw new Refuse(503, 'retry');
  const open = await accountRoute(at, req, url, env, null);
  if (open) return open;
  const who = await authorize(req, url, env);
  if (!who) throw new Refuse(401, 'login');
  const mine = await accountRoute(at, req, url, env, who);
  if (mine) return mine;
  const { owner } = who;
  if (at === 'GET /api/changes') return changes(url, env, owner);
  if (at === 'POST /api/entries') return push(req, env, owner);
  const m = /^\/api\/media\/([0-9a-f]{32})\/(thumb|photo|video)$/.exec(url.pathname);
  if (m && req.method === 'GET') return getMedia(req, env, owner, m[1], m[2]);
  if (m && req.method === 'PUT') return putMedia(req, env, owner, m[1], m[2]);
  throw new Refuse(404, 'not-found');
}

export default {
  // 하루 한 번: 탈퇴한 사람의 남은 사진과 기한이 지난 로그인을 지운다
  async scheduled(event, env) { await migrate(env.DB); await sweep(env); },
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};
