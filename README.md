# 찍으면 일기

폰으로 사진을 찍으면 그날의 일기가 됩니다. 사진과 글은 **쓰는 사람의 구글 드라이브**에 저장됩니다. 우리 서버도, 저장 요금도 없습니다.

| 부분 | 기술 | 파일 |
|---|---|---|
| 폰 앱 | 안드로이드(Java) | `android/`, 설치 파일 `public/photo-diary.apk` |
| 웹 화면 | HTML, CSS, JavaScript (서버 없음) | `public/` |
| 저장 | Google Drive API, `drive.file` 권한 | 폰 `Drive.java`·`SyncCore.java`, 웹 `public/drive.js` |
| 놓는 곳 | Vercel | `vercel.json` |

서버에 저장하던 옛 버전(0.9)은 `server-version` 가지에 있습니다.

## 한 번만 하는 구글 등록
[Google Cloud 콘솔](https://console.cloud.google.com)에서 합니다. 비밀 키는 만들거나 저장하지 않습니다. 결제 등록을 묻지 않는 범위만 씁니다.

1. 프로젝트를 만들고 **Google Drive API**를 켭니다.
2. **Google 인증 플랫폼**에서 앱 이름, 지원 이메일을 넣고 대상을 **외부**로 합니다. 범위에 `.../auth/drive.file`을 추가합니다.
3. 클라이언트를 두 개 만듭니다. **같은 프로젝트**여야 폰과 웹이 서로의 파일을 봅니다.
   - **Android**: 패키지 `com.mydiary.photolog`, SHA-1 `42:13:CB:FE:F0:9B:34:03:75:B1:BC:32:49:7D:73:23:D2:6F:6E:19`
   - **웹 애플리케이션**: 승인된 JavaScript 원본에 사이트 주소
4. 웹 클라이언트 ID를 `public/config.js`에 넣고 올립니다. 비밀이 아닙니다.
5. **대상**에서 앱을 **게시**합니다. 게시 전에는 테스트 사용자로 넣은 사람만 들어올 수 있습니다.

## 드라이브에 저장되는 모양
'찍으면 일기' 폴더 하나에 들어갑니다. 파일이 무엇인지는 이름이 아니라 `appProperties`로 알아봅니다.

| 파일 | `appProperties` |
|---|---|
| 사진, 작은 사진, 영상 | `diary`=`photo`·`thumb`·`video`, `entry`=기록 번호 |
| 글 | `diary`=`log`, `device`=기기 번호, `year`=연도 |

- 글은 **기기마다, 해마다 자기 파일 하나에만** 씁니다. 그래서 두 기기가 동시에 써도 덮지 않습니다. 읽을 때 모두 합치고, 장소·글·기분은 칸마다 나중에 고친 쪽이 남습니다.
- 지운 기록은 "지웠음"만 남기고 글을 비웁니다. 다른 기기도 다음 동기화 때 자기 파일에서 글을 비웁니다. 사진은 드라이브 휴지통으로 갑니다.

## 시험
- `android/e2e/run.py`: 에뮬레이터(안드로이드 14, 16)에서 앱을 실제로 눌러 보는 시험. 결과와 화면은 `app-build` 가지의 `shots-*`에 있습니다
- `npm test`: 웹 저장 부분과 백업
- `android/test.sh`: 폰 여러 대의 동기화 (가짜 드라이브 `test/fake-drive.mjs`)
- GitHub가 올릴 때마다 위 시험을 하고 앱을 빌드합니다.

스토어 문구와 올리는 순서: [docs/STORE.md](docs/STORE.md)

아직 못 한 시험: 실제 구글 로그인, 실제 드라이브, 실제 폰.

## 폰 앱 새로 내기
1. `android/build.gradle`의 `versionCode`를 올리고 올립니다. GitHub가 서명 안 된 앱을 `app-build` 가지에 둡니다.
2. `android/sign.sh 받은파일.apk debug.keystore`로 서명하면 `public/photo-diary.apk`가 바뀝니다. **원래 키로 서명해야** 깔린 앱이 업데이트됩니다. 키는 GitHub에 올리지 마세요.

## 상용화 전에
- [ ] 실제 폰과 구글 계정으로 시험하기
- [ ] 이용약관과 개인정보 처리방침 법률 검토. 사진의 위치를 다루므로 위치정보법 신고가 필요한지도 확인하기 (위치가 우리에게 오지 않는 구조라는 점을 함께 물어보기)
- [ ] Play 스토어: 개발자 계정, 출시용 서명 키(새 SHA-1을 구글 등록에도 추가), 최신 `targetSdk`
- [ ] 돈을 받으려면 사업자 등록과 Vercel Pro
