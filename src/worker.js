import { migrate } from './schema.js';
import { accountRoute, authorize, sweep } from './account.js';
import { Refuse, json } from './common.js';
import { files, place, span, store } from './store.js';

const ID = /^[0-9a-f]{32}$/;
const KINDS = { thumb: 1, photo: 2, video: 4 };
const MAX = { thumb: 1 << 20, photo: 15 << 20, video: 95 << 20 };
const PAGE = 500;
const PUSH = 10; // 무료 플랜은 요청 하나에 DB 질의가 50개까지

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

// 지운 기록의 사진을 없앤다. 하루 지우기 한도를 넘으면 남겨 두고, 매일 정리할 때 마저 지운다.
export async function dropMedia(env, owner, ids) {
  if (!ids.length) return;
  const marks = ids.map(() => '?').join();
  const { results } = await env.DB.prepare(`SELECT id, media FROM entry WHERE owner=? AND deleted=1 AND media<>0 AND id IN (${marks})`).bind(owner, ...ids).all();
  if (!results.length) return;
  try { await store(env).drop(files(owner, results)); } catch (e) { console.error(e); return; }
  await env.DB.batch([
    env.DB.prepare(`UPDATE account SET bytes=max(0,bytes-(SELECT coalesce(sum(size_thumb+size_photo+size_video),0) FROM entry WHERE owner=?1 AND media<>0 AND id IN (${ids.map((_, i) => '?' + (i + 2)).join()}))) WHERE id=?1`).bind(owner, ...ids),
    env.DB.prepare(`UPDATE entry SET media=0, size_thumb=0, size_photo=0, size_video=0 WHERE owner=? AND id IN (${marks})`).bind(owner, ...ids),
  ]);
}

async function changes(url, env, owner) {
  const since = Number(url.searchParams.get('rev') ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) throw new Refuse(400, 'rev');
  const { results } = await env.DB.prepare('SELECT * FROM entry WHERE owner=? AND rev>? ORDER BY rev LIMIT ?').bind(owner, since, PAGE).all();
  const bytes = await env.DB.prepare('SELECT bytes FROM account WHERE id=?').bind(owner).first('bytes');
  for (const e of results) for (const k of ['owner', 'size_thumb', 'size_photo', 'size_video']) delete e[k];
  return json({ entries: results, rev: results.at(-1)?.rev ?? since, more: results.length === PAGE,
    bytes, limit: quota(env, owner) });
}

// 한 사람의 한도. 서버 주인은 전체 한도까지 쓸 수 있다.
const quota = (env, owner) => Number(owner ? env.USER_GB : env.LIMIT_GB) * 1e9;

async function putMedia(req, env, owner, id, kind) {
  const size = Number(req.headers.get('Content-Length')), files = store(env), col = 'size_' + kind;
  if (!Number.isSafeInteger(size) || size <= 0) throw new Refuse(411, 'length');
  if (size > Math.min(MAX[kind], files.max)) throw new Refuse(413, 'too-big');
  const row = await env.DB.prepare(`SELECT deleted, ${col} AS old, (SELECT bytes FROM account WHERE id=?1) AS mine, (SELECT sum(bytes) FROM account) AS total FROM entry WHERE owner=?1 AND id=?2`).bind(owner, id).first();
  if (!row) throw new Refuse(404, 'no-entry');
  if (row.deleted) throw new Refuse(410, 'deleted');
  if (row.mine - row.old + size > quota(env, owner) || row.total - row.old + size > Number(env.LIMIT_GB) * 1e9) throw new Refuse(507, 'full');
  const sent = req.headers.get('Content-Type') ?? '';
  const type = kind === 'video' ? (/^video\/[a-z0-9.+-]+$/.test(sent) ? sent : 'video/mp4') : 'image/jpeg';
  await files.put(place(owner, id, kind), req.body, type);
  await env.DB.batch([
    bump(env.DB, owner),
    env.DB.prepare(`UPDATE account SET bytes=max(0,bytes+?1-(SELECT ${col} FROM entry WHERE owner=?2 AND id=?3)) WHERE id=?2 AND EXISTS(SELECT 1 FROM entry WHERE owner=?2 AND id=?3)`).bind(size, owner, id),
    env.DB.prepare(`UPDATE entry SET media=media|?2, ${col}=?4, rev=(SELECT rev FROM account WHERE id=?3) WHERE owner=?3 AND id=?1`).bind(id, KINDS[kind], owner, size),
  ]);
  // 올리는 사이에 지웠거나 탈퇴했으면 남기지 않는다
  const now = await env.DB.prepare('SELECT deleted FROM entry WHERE owner=? AND id=?').bind(owner, id).first('deleted');
  if (now === null) { await files.drop([place(owner, id, kind)]); throw new Refuse(410, 'deleted'); }
  if (now) await dropMedia(env, owner, [id]);
  return json({ ok: true });
}

async function getMedia(req, env, owner, id, kind) {
  const row = await env.DB.prepare(`SELECT media, size_${kind} AS size FROM entry WHERE owner=? AND id=? AND deleted=0`).bind(owner, id).first();
  if (!row || !(row.media & KINDS[kind])) throw new Refuse(404, 'no-media');
  const range = span(req.headers.get('Range'), row.size);
  const o = await store(env).get(place(owner, id, kind), range);
  if (!o) throw new Refuse(503, 'retry'); // 방금 올린 사진이 다른 지역까지 퍼지는 데 1분쯤 걸릴 수 있다
  const h = new Headers({ 'Content-Type': o.type ?? 'application/octet-stream', 'Content-Length': String(range ? range[1] - range[0] + 1 : row.size),
    'Cache-Control': 'private, max-age=31536000', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'", 'Accept-Ranges': 'bytes' });
  if (range) h.set('Content-Range', `bytes ${range[0]}-${range[1]}/${row.size}`);
  return new Response(o.body, { status: range ? 206 : 200, headers: h });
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
  // 하루 한 번: 탈퇴했거나 지운 기록의 남은 사진과 기한이 지난 로그인을 지운다
  async scheduled(event, env) {
    await migrate(env.DB);
    await sweep(env);
    const { results } = await env.DB.prepare("SELECT owner, id FROM entry WHERE deleted=1 AND media<>0 AND owner IN (SELECT id FROM account WHERE closed=0) ORDER BY owner LIMIT 60").all();
    for (const owner of new Set(results.map(e => e.owner))) await dropMedia(env, owner, results.filter(e => e.owner === owner).map(e => e.id));
  },
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};
