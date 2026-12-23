// 사진과 글을 압축 파일 하나로 내려받는다. 사진은 이미 압축된 형식이라 그대로 담는다(ZIP의 '저장' 방식).
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const two = n => String(n).padStart(2, '0');

function record(sig, size, fields) {
  const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true);
  for (const [at, bytes, value] of fields) bytes === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value, true);
  return new Uint8Array(v.buffer);
}
export class Zip {
  parts = []; index = []; offset = 0;
  add(name, bytes, when) {
    const d = new Date(when), file = new TextEncoder().encode(name), crc = crc32(bytes);
    const clock = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
    const date = Math.max(0, d.getFullYear() - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate();
    // 0x800: 파일 이름이 UTF-8
    const local = record(0x04034b50, 30, [[4, 2, 20], [6, 2, 0x800], [10, 2, clock], [12, 2, date], [14, 4, crc], [18, 4, bytes.length], [22, 4, bytes.length], [26, 2, file.length]]);
    this.index.push(record(0x02014b50, 46, [[4, 2, 20], [6, 2, 20], [8, 2, 0x800], [12, 2, clock], [14, 2, date], [16, 4, crc], [20, 4, bytes.length], [24, 4, bytes.length], [28, 2, file.length], [42, 4, this.offset]]), file);
    // Blob으로 넘겨 두면 큰 파일도 브라우저가 디스크에 보관할 수 있다
    this.parts.push(new Blob([local, file, bytes]));
    this.offset += 30 + file.length + bytes.length;
  }
  done() {
    const size = this.index.reduce((n, b) => n + b.length, 0), count = this.index.length / 2;
    return new Blob([...this.parts, ...this.index, record(0x06054b50, 22, [[8, 2, count], [10, 2, count], [12, 4, size], [16, 4, this.offset]])], { type: 'application/zip' });
  }
}

export const monthOf = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}`; };
const stamp = t => { const d = new Date(t); return `${monthOf(t)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`; };
const EXT = { 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp' };

// 읽기 쉬운 글 파일
export function diaryText(list) {
  let out = '', now = '';
  for (const e of list) {
    const d = new Date(e.taken), day = d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    if (day !== now) { out += `${now ? '\n' : ''}■ ${day}\n`; now = day; }
    out += `\n${d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}${e.place ? ' · ' + e.place : ''}${e.mood ? ' · ' + e.mood : ''}\n${e.text ? e.text + '\n' : ''}`;
  }
  return '\uFEFF' + out.replace(/\r?\n/g, '\r\n'); // 메모장에서도 한글과 줄이 제대로 보이게
}

/** list: 오래된 순. 받지 못한 사진 수를 함께 돌려준다. */
export async function makeBackup(list, withMedia, progress = () => {}, get = fetch) {
  const zip = new Zip(), enc = new TextEncoder(), files = {}, missed = [];
  if (withMedia) for (const [i, e] of list.entries()) {
    progress(i, list.length);
    const kinds = e.video ? (e.media & 4 ? ['video'] : e.media & 2 ? ['photo'] : e.media & 1 ? ['thumb'] : []) : e.media & 2 ? ['photo'] : e.media & 1 ? ['thumb'] : [];
    for (const kind of kinds) {
      try {
        const r = await get(`/api/media/${e.id}/${kind}`);
        if (!r.ok) throw new Error(r.status);
        const name = `사진/${stamp(e.taken)}_${e.id.slice(0, 6)}.${EXT[(r.headers.get('Content-Type') ?? '').split(';')[0]] ?? 'bin'}`;
        zip.add(name, new Uint8Array(await r.arrayBuffer()), e.taken);
        files[e.id] = name;
      } catch { missed.push(e.id); }
    }
  }
  const now = Date.now();
  zip.add('일기.txt', enc.encode(diaryText(list)), now);
  zip.add('기록.json', enc.encode(JSON.stringify({ app: 'photo-diary', version: 1, exported: new Date(now).toISOString(),
    entries: list.map(({ id, taken, video, lat, lng, place, place_at, text, text_at, mood, mood_at }) => ({ id, taken, video, lat, lng, place, place_at, text, text_at, mood, mood_at, file: files[id] ?? null })) }, null, 1)), now);
  return { blob: zip.done(), missed: missed.length };
}
