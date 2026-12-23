# 찍으면 일기 · 클라우드

폰 앱이 올린 사진과 글을 보관하고, 어디서든 브라우저로 보여 주는 서버와 웹 화면입니다.

## 설치 (한 번만)
1. [Cloudflare](https://dash.cloudflare.com/sign-up)에 가입하고 이메일 인증을 마칩니다. 대시보드의 **R2 Object Storage**에서 R2를 켭니다. 결제 수단을 물을 수 있습니다.
2. 압축을 풀고 `install.bat`을 더블클릭합니다. [Node.js](https://nodejs.org) 22 이상이 없으면 설치 페이지가 열립니다. (맥, 리눅스: `npm install` 뒤 `npm run setup`)
3. 끝나면 브라우저에 QR이 나옵니다. 폰 카메라로 찍고 **앱 받기 → 설치 → 앱에 연결하기 → 연결하기** 순서로 누릅니다.

다시 실행해도 안전합니다. 데이터는 지워지지 않습니다. QR은 웹 화면의 **폰 연결**에서 언제든 다시 볼 수 있습니다.

## 열쇠
- 열쇠를 아는 사람은 일기를 모두 볼 수 있습니다. `diary-key.txt`를 공유하거나 GitHub에 올리지 마세요(`.gitignore`에 있음).
- 바꾸려면 `diary-key.txt`를 지우고 `install.bat`을 다시 실행합니다. 예전 열쇠와 로그인은 모두 끊깁니다.

## 백업
웹 화면의 **백업 받기**에서 한 달씩 압축 파일로 받습니다. 안에는 바로 읽는 `일기.txt`, 사진과 영상, 모든 값이 든 `기록.json`이 있습니다. 백업을 서버에 다시 넣는 기능은 아직 없습니다. 폰 갤러리의 원본은 앱과 상관없이 그대로 남습니다.

## 구조
| 부분 | 기술 | 파일 |
|---|---|---|
| 웹 화면 | HTML, CSS, JavaScript | `public/` |
| 서버 | Cloudflare Workers | `src/worker.js` |
| 글, 시간, 장소 | D1 (SQLite) | `src/schema.js` |
| 사진, 영상 | R2 (비공개) | |
| 폰 앱 설치 파일 | 안드로이드 APK | `public/photo-diary.apk` |
| 폰 앱 소스 | Java | `android/` |
| QR 만들기 | qrcode-generator 2.0.4 (MIT) | `public/qrcode.js` |

- 장소, 글, 기분은 칸마다 가장 나중에 고친 내용이 남습니다. 삭제는 모든 기기에 적용되고 되돌릴 수 없습니다.
- 저장 용량이 `LIMIT_GB`(기본 9GB)에 이르면 업로드를 멈춥니다. `wrangler.jsonc`에서 바꿀 수 있고, 10GB를 넘기면 요금이 나옵니다.

## 시험
`.dev.vars`에 `DIARY_KEY=20자이상열쇠`를 넣고 `npm run dev`를 켠 뒤 다른 창에서 `npm test`. 백업 시험만 하려면 `node test/backup.test.mjs`.
