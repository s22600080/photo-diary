// install.bat 또는 npm run setup : Cloudflare 로그인 → 서버 만들기 → 열쇠 등록 → 폰 연결 화면 열기
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';

const FILE = 'diary-key.txt', OUT = '.deploy-result.txt';
const wrangler = (args, opts = {}) => spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], { stdio: 'inherit', ...opts });
const open = url => process.env.NO_OPEN ? console.log('OPEN ' + url)
  : process.platform === 'win32' ? spawnSync('rundll32', ['url.dll,FileProtocolHandler', url])
  : spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
const fail = lines => { console.error('\n멈췄어요. 위의 영어 메시지에 이유가 적혀 있어요.\n' + lines + '\n고친 뒤 다시 실행하면 이어서 설치돼요. 데이터는 지워지지 않아요.'); process.exit(1); };

if (!existsSync(FILE)) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(i, l, o, 0, 1) 제외
  const group = () => Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join('');
  writeFileSync(FILE, Array.from({ length: 5 }, group).join('-') + '\n');
}
const key = readFileSync(FILE, 'utf8').trim();

console.log('\n[1/3] Cloudflare 로그인. 브라우저가 열리면 허용(Allow)을 눌러 주세요.\n');
const who = wrangler(['whoami', '--json'], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });
if (!/"loggedIn":\s*true/.test(who.stdout ?? '') && wrangler(['login']).status !== 0) fail('- Cloudflare에 가입하고 이메일 인증을 마쳤는지 확인해 주세요.');

console.log('\n[2/3] 내 서버와 저장소 만들기\n');
rmSync(OUT, { force: true });
if (wrangler(['deploy'], { env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: OUT } }).status !== 0) {
  open('https://dash.cloudflare.com/?to=/:account/r2');
  fail('- R2(사진 저장소)를 아직 안 켰다면, 방금 연 페이지에서 켜 주세요.\n- 가입 이메일의 인증 링크를 눌렀는지 확인해 주세요.');
}
const url = existsSync(OUT) ? /https:\/\/[a-z0-9.-]+\.workers\.dev/.exec(readFileSync(OUT, 'utf8'))?.[0] : null;
rmSync(OUT, { force: true });

console.log('\n[3/3] 일기 열쇠 등록\n');
if (wrangler(['secret', 'put', 'DIARY_KEY'], { stdio: ['pipe', 'inherit', 'inherit'], input: key + '\n' }).status !== 0) fail('');

console.log(`\n끝났어요!\n\n  주소: ${url ?? '위에 나온 https://….workers.dev 주소'}\n  열쇠: ${key}  (${FILE}에도 있어요)\n\n열쇠는 내 서버의 주인이라는 증거예요. 아무에게도 보내지 마세요.\n`);
if (url) {
  console.log('새 주소가 열릴 때까지 기다리는 중이에요. 처음에는 1~2분 걸릴 수 있어요…');
  const until = Date.now() + 180000;
  let ready = false;
  while (!ready && Date.now() < until) {
    ready = await fetch(url + '/api/changes', { headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(10000) }).then(r => r.ok, () => false);
    if (!ready) await new Promise(r => setTimeout(r, 3000));
  }
  if (!ready) console.log('아직 안 열려요. 몇 분 뒤 위 주소를 직접 열고 "가입하기"의 초대 코드 칸에 열쇠를 넣어 주세요.');
  else { console.log('브라우저에서 첫 계정을 만들어 주세요. 이미 만들었으면 로그인하면 돼요.'); open(`${url}/#start=${key.replace(/-/g, '')}`); }
}
