// 내 구글 드라이브를 일기장으로 쓴다. 폰 앱(android/…/SyncCore.java)과 같은 약속을 따른다.
// 글은 기기마다, 해마다 자기 파일 하나에만 쓴다. 읽을 때 모두 합치고, 칸마다 나중에 고친 쪽을 남긴다.
const API = 'https://www.googleapis.com', FOLDER = 'application/vnd.google-apps.folder';
export const KINDS = { thumb: 1, photo: 2, video: 4 }, FIELDS = ['place', 'text', 'mood'];
const ID = /^[0-9a-f]{32}$/, OVERLAP = 10 * 60000;
const q = s => encodeURIComponent(s), has = (k, v) => `appProperties has { key='${k}' and value='${v}' }`;

export class Drive {
  /** token(stale): 쓸 수 있는 토큰을 준다. stale이 있으면 그 토큰은 만료됐다. */
  constructor(token) { this.token = token; }
  async call(path, o = {}) {
    let t = await this.token();
    for (let turn = 0; ; turn++) {
      const r = await fetch(API + path, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + t } });
      if (r.ok) return r;
      if (r.status === 401 && !turn) { t = await this.token(t); continue; }
      const why = await r.text().catch(() => '');
      throw Object.assign(new Error('drive ' + r.status), { status: r.status, full: r.status === 403 && why.includes('storageQuotaExceeded') });
    }
  }
  json(path, o) { return this.call(path, o).then(r => r.json()); }
  async email() { return (await this.json('/drive/v3/about?fields=' + q('user(emailAddress)'))).user.emailAddress; }
  async list(query) {
    const out = [];
    for (let next = ''; ;) {
      const r = await this.json(`/drive/v3/files?pageSize=1000&orderBy=modifiedTime&fields=${q('nextPageToken,files(id,modifiedTime,md5Checksum,appProperties)')}&q=${q(query)}${next && '&pageToken=' + q(next)}`);
      out.push(...r.files);
      if (!(next = r.nextPageToken ?? '')) return out;
    }
  }
  async folder() {
    return this.home ??= (await this.list(`trashed=false and mimeType='${FOLDER}' and ${has('diary', 'folder')}`))[0]?.id
      ?? (await this.json('/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '찍으면 일기', mimeType: FOLDER, appProperties: { diary: 'folder' } }) })).id;
  }
  read(id) { return this.call(`/drive/v3/files/${q(id)}?alt=media`); }
  async create(name, props, text) {
    const cut = 'diary-' + crypto.randomUUID(), type = 'application/json';
    const meta = JSON.stringify({ name, mimeType: type, parents: [await this.folder()], appProperties: props });
    return (await this.json('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + cut },
      body: `--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${cut}\r\nContent-Type: ${type}\r\n\r\n${text}\r\n--${cut}--` })).id;
  }
  write(id, text) { return this.call(`/upload/drive/v3/files/${q(id)}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text }); }
  async trash(id) {
    try { await this.call(`/drive/v3/files/${q(id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' }); }
    catch (e) { if (e.status !== 404) throw e; }
  }
}

/** b의 내용을 a에 합친다. 같은 때에 고쳤으면 어느 기기에서나 같은 쪽이 남게 글자로 정한다. */
export function merge(a, b) {
  if (a.deleted || b.deleted === 1) return { id: a.id, taken: a.taken, video: a.video, deleted: 1 };
  const out = { ...a };
  if (out.lat == null && Number.isFinite(b.lat) && Number.isFinite(b.lng)) { out.lat = b.lat; out.lng = b.lng; }
  for (const f of FIELDS) {
    const at = Number.isSafeInteger(b[f + '_at']) ? b[f + '_at'] : 0, had = out[f + '_at'] ?? 0, v = String(b[f] ?? '');
    if (at > had || (at > 0 && at === had && v > (out[f] ?? ''))) { out[f] = v; out[f + '_at'] = at; }
  }
  return out;
}
const blank = e => ({ id: e.id, taken: Number.isFinite(e.taken) ? e.taken : 0, video: e.video === 1 ? 1 : 0 });
const year = e => String(new Date(e.taken).getUTCFullYear());
const back = t => t && new Date(Date.parse(t) - OVERLAP).toISOString();

export class Diary {
  entries = new Map(); // id → 기록
  files = new Map();   // id → { thumb, photo, video } 드라이브 파일
  pending = new Map(); // id → 아직 저장 안 된 칸
  #own = new Map(); #seen = new Map(); #gone = new Set(); #mark = '';
  constructor(drive, device) { this.drive = drive; this.device = device; }

  /** 바뀐 것만 받아 온다. 화면을 다시 그려야 하면 true. */
  async pull() {
    let fresh = false, last = this.#mark;
    const news = await this.drive.list('trashed=false' + (last && ` and modifiedTime > '${back(last)}'`));
    const logs = news.filter(f => f.appProperties?.diary === 'log' && this.#seen.get(f.id) !== f.md5Checksum);
    for (const [f, list] of await Promise.all(logs.map(async f => [f, await this.#entriesOf(f.id)]))) {
      const own = f.appProperties.device === this.device;
      for (const e of list) {
        if (!ID.test(e?.id)) continue;
        if (own) this.#own.set(e.id, e);
        fresh = this.#take(e) || fresh;
      }
      this.#seen.set(f.id, f.md5Checksum);
    }
    for (const f of news) {
      const p = f.appProperties ?? {};
      if (KINDS[p.diary] && ID.test(p.entry) && this.files.get(p.entry)?.[p.diary] !== f.id) { this.files.set(p.entry, { ...this.files.get(p.entry), [p.diary]: f.id }); fresh = true; }
      if (f.modifiedTime > last) last = f.modifiedTime;
    }
    this.#mark = last;
    for (const id of this.#gone) if (this.#own.has(id) && !this.#own.get(id).deleted) this.pending.set(id, { ...blank(this.#own.get(id)), deleted: 1 }); // 내 글 파일에서도 지운다
    return fresh;
  }
  async #entriesOf(id) {
    const r = await this.drive.read(id);
    try { const v = await r.json(); return Array.isArray(v?.entries) ? v.entries : []; } catch { return []; } // 사람이 고쳐서 깨진 파일
  }
  #take(e) {
    if (this.#gone.has(e.id)) return false;
    const old = this.entries.get(e.id), now = merge(old ?? blank(e), e);
    if (now.deleted) { this.#gone.add(e.id); return this.entries.delete(e.id); }
    if (old && JSON.stringify(old) === JSON.stringify(now)) return false;
    this.#both(e, now);
    this.entries.set(e.id, now); return true;
  }
  /** 내가 아직 못 보낸 글을 다른 기기의 더 나중 글이 덮으려 하면, 서로 못 보고 쓴 것이라 둘 다 이어 붙여 남긴다. */
  #both(e, now) {
    const mine = this.pending.get(e.id), a = String(e.text ?? ''), b = mine?.text;
    if (!b || !a || a === b || !(e.text_at >= mine.text_at) || now.text !== a) return;
    now.text = a.includes(b) ? a : b.includes(a) ? b : `${a}\n${b}`; now.text_at = e.text_at + 1;
    this.pending.set(e.id, { ...mine, text: now.text, text_at: now.text_at });
  }
  media(e) { const f = this.files.get(e.id) ?? {}; return Object.keys(KINDS).reduce((n, k) => n | (f[k] ? KINDS[k] : 0), 0); }

  /** 보고 있는 글보다 늘 나중이 되게 시각을 적는다. 시계가 앞선 기기에서 쓴 글도 고칠 수 있다. */
  edit(id, field, value) {
    const e = this.entries.get(id); if (!e) return;
    const now = { ...e, [field]: value, [field + '_at']: Math.max(Date.now(), (e[field + '_at'] ?? 0) + 1) };
    this.entries.set(id, now);
    this.pending.set(id, { ...blank(e), ...this.pending.get(id), [field]: value, [field + '_at']: now[field + '_at'] });
  }
  /** 새로고침 전에 못 보낸 글을 다시 올릴 줄에 세운다. 그사이 다른 곳에서 더 나중에 고친 칸은 건드리지 않는다. */
  resume(list) {
    let n = 0;
    for (const p of list) {
      const e = ID.test(p?.id) && this.entries.get(p.id); if (!e) continue;
      for (const f of FIELDS) if (Number.isSafeInteger(p[f + '_at']) && p[f + '_at'] > (e[f + '_at'] ?? 0)) {
        const now = { ...this.entries.get(p.id), [f]: String(p[f] ?? ''), [f + '_at']: p[f + '_at'] };
        this.entries.set(p.id, now);
        this.pending.set(p.id, { ...blank(e), ...this.pending.get(p.id), [f]: now[f], [f + '_at']: now[f + '_at'] }); n++;
      }
    }
    return n;
  }
  async remove(id) {
    const e = this.entries.get(id); if (!e) return;
    const kept = this.pending.get(id);
    this.pending.set(id, { ...blank(e), deleted: 1 });
    try { await this.save(); } catch (x) { kept ? this.pending.set(id, kept) : this.pending.delete(id); throw x; }
    this.entries.delete(id); this.#gone.add(id);
    // 사진을 못 치웠어도 폰이 다음 동기화 때 치운다
    await Promise.all(Object.values(this.files.get(id) ?? {}).map(f => this.drive.trash(f))).catch(() => {});
    this.files.delete(id);
  }
  /** 같은 브라우저의 다른 창과 겹치지 않게 차례로 쓰고, 쓰기 직전에 내 파일을 다시 읽어 합친다. */
  save() {
    const work = async () => {
      this.changed = await this.pull() || this.changed; // 내가 끊겨 있던 사이에 다른 기기에서 쓴 글을 먼저 본다
      while (this.pending.size) {
        const y = year([...this.pending.values()][0]), part = [...this.pending].filter(([, e]) => year(e) === y);
        const old = await this.drive.list(`trashed=false and ${has('device', this.device)} and ${has('year', y)}`), all = new Map();
        for (const f of old) for (const e of await this.#entriesOf(f.id)) if (ID.test(e?.id)) all.set(e.id, merge(all.get(e.id) ?? blank(e), e));
        for (const [id, e] of part) all.set(id, merge(all.get(id) ?? blank(e), e));
        const text = JSON.stringify({ app: 'photo-diary', version: 2, entries: [...all.values()] });
        if (old[0]) await this.drive.write(old[0].id, text);
        for (const f of old.slice(1)) await this.drive.trash(f.id); // 방금 만든 파일이 늦게 보여 둘이 됐으면 하나로
        if (!old[0]) await this.drive.create(`글 ${y} (웹 ${this.device.slice(0, 6)}).json`, { diary: 'log', device: this.device, year: y }, text);
        for (const [id, e] of all) this.#own.set(id, e);
        for (const [id, e] of part) if (this.pending.get(id) === e) this.pending.delete(id); // 보내는 사이에 또 고쳤으면 다시 보낸다
      }
    };
    return navigator.locks ? navigator.locks.request('diary-save', work) : work();
  }
}
