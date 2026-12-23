// 사진과 영상을 두는 곳. 기본은 카드 없이 쓰는 KV이고, R2를 연결하면 R2를 쓴다.
// 크기는 DB(entry.size_*)에 적어 두므로 저장소에 따로 묻지 않는다.
import { Refuse } from './common.js';

const kv = ns => ({
  max: 25 << 20, // KV는 파일 하나에 25MB까지
  rows: 240, rounds: 1, // 무료 KV는 지우기가 하루 1,000번. 기록 하나에 파일이 셋까지다.
  async put(key, body, type) {
    try { await ns.put(key, body, { metadata: { type } }); }
    catch (e) { console.error(e); throw new Refuse(503, 'busy'); } // 하루 쓰기 한도(1,000번)를 넘으면 다음 날 다시 된다
  },
  async get(key, range) {
    const { value, metadata } = await ns.getWithMetadata(key, { type: range ? 'arrayBuffer' : 'stream' });
    return value && { type: metadata?.type, body: range ? value.slice(range[0], range[1] + 1) : value };
  },
  drop: keys => Promise.all(keys.map(k => ns.delete(k))),
});
const r2 = bucket => ({
  max: Infinity, rows: 300, rounds: 6,
  put: (key, body, type) => bucket.put(key, body, { httpMetadata: { contentType: type } }),
  async get(key, range) {
    const o = await bucket.get(key, range ? { range: { offset: range[0], length: range[1] - range[0] + 1 } } : {});
    return o && { type: o.httpMetadata?.contentType, body: o.body };
  },
  drop: keys => bucket.delete(keys),
});
export const store = env => env.MEDIA ? r2(env.MEDIA) : kv(env.FILES);

const KINDS = { thumb: 1, photo: 2, video: 4 };
/* 사람마다 다른 폴더. 주인이 ''이면 혼자 쓰던 때의 자리 그대로다. */
export const place = (owner, id, kind) => (owner ? `u/${owner}/` : '') + `${id}/${kind}`;
export const files = (owner, rows) => rows.flatMap(e => Object.keys(KINDS).filter(k => e.media & KINDS[k]).map(k => place(owner, e.id, k)));

/** "bytes=0-99" → [0, 99]. 범위가 없거나 모르는 모양이면 null */
export function span(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from > to) throw new Refuse(416, 'range');
  return [from, to];
}
