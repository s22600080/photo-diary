import { fakeDrive } from '../test/fake-drive.mjs';
import { Drive } from '../public/drive.js';
import { readFileSync } from 'node:fs';
const d = fakeDrive(); await d.listen(8796);
const real = fetch; globalThis.fetch = (u,o) => real(String(u).replace('https://www.googleapis.com','http://127.0.0.1:8796'),o);
const drive = new Drive(async () => 'good');
const taken = Date.now() - 3600000;
const entries = [
 {id:'a'.repeat(32),taken,video:0,place:'강릉 안목해변',text:'바람이 셌는데 다들 집에 가기 싫어했다.',mood:'😊 좋음',text_at:1,place_at:1,mood_at:1,lat:37.77,lng:128.94},
 {id:'b'.repeat(32),taken:taken-1200000,video:0,place:'오후의 산책',text:'',mood:'',text_at:1},
 {id:'c'.repeat(32),taken:taken-2400000,video:0,place:'바다 앞 작은 카페',text:'천천히, 오늘의 속도로.',mood:'😐 보통',text_at:1,mood_at:1},
 {id:'d'.repeat(32),taken:new Date(new Date().getFullYear()-1,new Date().getMonth(),new Date().getDate(),16).getTime(),video:0,place:'작년 오늘',text:'다시 꺼내 보는 여름날의 마음.',mood:'😊 좋음',text_at:1,mood_at:1}
];
await drive.create('글 2026',{diary:'log',device:'f'.repeat(32),year:'2026'},JSON.stringify({entries:entries.map(e=>({place_at:1,mood_at:1,...e}))}));
for (const e of entries) for (const kind of ['thumb','photo']) {
 const id = await drive.create(kind,{diary:kind,entry:e.id},'');
 d.files.get(id).data = readFileSync('public/images/quiet-sea.webp'); d.files.get(id).mimeType='image/webp';
}
console.log('ready');
