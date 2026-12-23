// 시험용 가짜 구글 드라이브. 이 앱이 쓰는 요청만 흉내 낸다. 모르는 요청이나 검색식은 400으로 막아 실수를 드러낸다.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

export function fakeDrive({ origin = '*' } = {}) {
  const files = new Map(), places = new Map(), good = new Set(['good']);
  const s = { files, good, log: [], quota: Infinity, fail: [], page: 1000, email: 'me@example.com', last: 0 };
  const now = () => new Date(s.last = Math.max(Date.now(), s.last + 1)).toISOString(); // 바뀔 때마다 시각이 달라진다
  const used = () => [...files.values()].reduce((n, f) => n + f.data.length, 0);
  const view = f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, appProperties: f.appProperties, parents: f.parents, ...(f.mimeType.includes('folder') ? {} : { md5Checksum: createHash('md5').update(f.data).digest('hex') }) });
  const save = (meta, data) => {
    for (const [k, v] of Object.entries(meta.appProperties ?? {})) if (Buffer.byteLength(k + v) > 124) throw [400, 'propertyTooLong'];
    if (used() + data.length > s.quota) throw [403, 'storageQuotaExceeded'];
    const f = { id: randomBytes(12).toString('hex'), name: meta.name, mimeType: meta.mimeType, parents: meta.parents, appProperties: meta.appProperties, trashed: false, data, modifiedTime: now() };
    files.set(f.id, f); return { id: f.id };
  };
  const match = q => {
    const tests = q.split(' and ').reduce((l, x) => { if (l.length && /\{[^}]*$/.test(l.at(-1))) l[l.length - 1] += ' and ' + x; else l.push(x); return l; }, []).map(t => {
      let m;
      if (t === 'trashed=false') return f => !f.trashed;
      if ((m = /^modifiedTime > '([\d-]+T[\d:.]+Z)'$/.exec(t))) return f => f.modifiedTime > m[1];
      if ((m = /^mimeType='([^']+)'$/.exec(t))) return f => f.mimeType === m[1];
      if ((m = /^appProperties has \{ key='(\w+)' and value='(\w+)' \}$/.exec(t))) return f => f.appProperties?.[m[1]] === m[2];
      throw [400, 'invalid query ' + t];
    });
    return f => tests.every(t => t(f));
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), method = req.headers['x-http-method-override'] ?? req.method;
    const head = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization,content-type,x-upload-content-type,x-upload-content-length', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT', 'Access-Control-Expose-Headers': 'Location' };
    const send = (code, body, more = {}) => { res.writeHead(code, { ...head, ...(Buffer.isBuffer(body) ? {} : { 'Content-Type': 'application/json' }), ...more }); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return send(204, {});
    const parts = []; for await (const c of req) parts.push(c); const body = Buffer.concat(parts);
    try {
      const p = url.pathname; let m;
      s.log.push(method + ' ' + p);
      const bad = s.fail.findIndex(f => f.when.test(method + ' ' + p)); if (bad >= 0) { const [f] = s.fail.splice(bad, 1); throw f.as; }
      if ((m = /^\/place\/(\w+)$/.exec(p)) && method === 'PUT') { const meta = places.get(m[1]); if (!meta) throw [404, 'notFound']; places.delete(m[1]); return send(200, save(meta, body)); }
      if (!good.has((req.headers.authorization ?? '').replace('Bearer ', ''))) throw [401, 'authError'];
      if (method === 'GET' && p === '/drive/v3/about') return send(200, { user: { emailAddress: s.email } });
      if (method === 'GET' && p === '/drive/v3/files') {
        const all = [...files.values()].filter(match(url.searchParams.get('q'))).sort((a, b) => a.modifiedTime < b.modifiedTime ? -1 : 1), at = Number(url.searchParams.get('pageToken') ?? 0);
        return send(200, { files: all.slice(at, at + s.page).map(view), ...(all.length > at + s.page ? { nextPageToken: String(at + s.page) } : {}) });
      }
      if (method === 'POST' && p === '/drive/v3/files') return send(200, save(JSON.parse(body), Buffer.alloc(0)));
      if (method === 'POST' && p === '/upload/drive/v3/files') {
        const kind = url.searchParams.get('uploadType');
        if (kind === 'multipart') {
          const cut = /boundary=(.+)$/.exec(req.headers['content-type'])[1], mark = Buffer.from('\r\n\r\n');
          const a = body.indexOf(mark) + 4, b = body.indexOf('\r\n--' + cut, a), c = body.indexOf(mark, b) + 4, d = body.lastIndexOf('\r\n--' + cut + '--');
          if (!body.subarray(0, 60).toString().startsWith('--' + cut) || d < c) throw [400, 'multipart'];
          return send(200, save(JSON.parse(body.subarray(a, b)), body.subarray(c, d)));
        }
        if (kind === 'resumable') {
          if (used() + Number(req.headers['x-upload-content-length']) > s.quota) throw [403, 'storageQuotaExceeded'];
          const k = randomBytes(8).toString('hex'); places.set(k, JSON.parse(body)); return send(200, {}, { Location: `http://${req.headers.host}/place/${k}` });
        }
      }
      if ((m = /^\/(upload\/)?drive\/v3\/files\/(\w+)$/.exec(p))) {
        const f = files.get(m[2]); if (!f || (f.trashed && method === 'PATCH' && m[1] && s.strict)) throw [404, 'notFound'];
        if (method === 'GET' && url.searchParams.get('alt') === 'media') return send(200, f.data, { 'Content-Type': f.mimeType });
        if (method === 'PATCH' && m[1]) { f.data = body; f.modifiedTime = now(); return send(200, { id: f.id }); }
        if (method === 'PATCH') { Object.assign(f, JSON.parse(body)); f.modifiedTime = now(); return send(200, { id: f.id }); }
      }
      throw [400, 'unknown ' + method + ' ' + p];
    } catch (e) { if (!Array.isArray(e)) throw e; send(e[0], { error: { code: e[0], errors: [{ reason: e[1] }], message: e[1] } }); }
  });
  return Object.assign(s, { listen: port => new Promise(r => server.listen(port, '127.0.0.1', r)), close: () => server.close() });
}
// 혼자 실행하면 /test 주소로 상태를 바꿀 수 있는 서버가 된다 (자바 시험에서 쓴다)
if (process.argv[1]?.endsWith('fake-drive.mjs')) {
  const d = fakeDrive(); await d.listen(Number(process.argv[2] ?? 8790));
  createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const v = await new Function('d', `return (${b})`)(d); res.end(JSON.stringify(v ?? null));
  }).listen(Number(process.argv[2] ?? 8790) + 1, '127.0.0.1');
}
