# 찍으면 일기 — Architecture & Design

## 1. 기존 저장소 분석 및 발전 방향

`s22600080/photo-diary`("찍으면 일기")의 핵심 철학은 **"일기를 쓰려는 부담을 없애고, 사진 한 장만으로 그날의 기록을 자연스럽게 쌓는다"**는 것입니다. 기존 안드로이드(Java) + 정적 웹(Google Drive API) 구조에서 다음 장점을 계승하되, 현대적인 크로스 플랫폼 모바일 앱(Expo / React Native / TypeScript + Express/tRPC + MySQL + S3 스토리지)으로 재설계합니다.

- **계승하는 핵심 가치**: 따뜻한 종이 톤의 한국어 마이크로카피, 4:5 사진 우선 타임라인, 날짜별 `▶ 하루 보기` 스토리 뷰어, `몇 년 전 오늘` 추억 카드, `글 안 쓴 것만` 필터, 월별 포토 캘린더와 연속 기록(streak)·기분 통계.
- **확장·고도화하는 기능**:
  1. **즉각적인 카메라/앨범 연동**: 하단 플로팅 촬영 버튼과 앨범 선택 시트(`expo-image-picker`), 촬영 시각·위치 자동 추출(`expo-location`), 이미지 최적화 리사이즈(`expo-image-manipulator`) 후 클라우드 업로드.
  2. **감성적 무드 & 커스텀 태그 시스템**: 기존 3종 기분을 6종 일상 무드(`행복`, `평온`, `설렘`, `보통`, `지침`, `우울`)로 정교화하고, 추천 태그(`#카페`, `#산책`, `#음식`, `#여행`, `#일상`, `#하늘`, `#집`, `#친구`)와 자유로운 사용자 태그 추가를 지원.
  3. **실시간 검색 & 다중 필터 탭**: 메모·장소·태그 키워드 검색, 무드별/태그별 필터링, `글 안 쓴 것만` 모아보기.
  4. **실제 동작하는 풀스택 백엔드·DB·보안 스토리지**: Express/tRPC API, Drizzle ORM + MySQL(`diary_entries`, `user_settings`), 개인 사진의 `private/` S3 스토리지 격리 저장 및 소유자 검증 기반 단기 서명 URL 발급.
  5. **로그인 전·후 모두 끊김 없는 사용성**: Manus OAuth 로그인 시 MySQL/S3에 안전하게 영구 저장되며, 비로그인 상태에서도 로컬(`AsyncStorage`)에서 전체 기능과 샘플 일기를 바로 체험할 수 있음.

---

## 2. Design

기존 `찍으면 일기`의 따뜻한 종이 화이트(`#FAFAF8`) + 셔터 버밀리온(`#E8431F`) 레퍼런스를 계승하고, 아날로그 35mm 필름 인화지와 현대적인 에디토리얼 저널 감각으로 정교화합니다.

- **Design Movement**: **Warm Analog Editorial (따뜻한 아날로그 필름 저널리즘)** — 일본/한국 독립 사진집과 35mm 필름 콘택트 시트에서 영감을 받은 여백 중심의 촉각적 미니멀리즘.
- **Core Principles**:
  1. **Photo First, Words Optional**: 카드의 75% 이상을 4:5 사진이 차지하며, 텍스트가 없어도 시각적으로 완성된 일기처럼 보이게 설계합니다.
  2. **Paper-Warm Calm**: 차가운 순백(`#FFFFFF`) 대신 미색 인화지 톤(`#FAFAF8`)과 따뜻한 스톤(`#F0EFEA`)을 사용해 오래 봐도 눈이 편안합니다.
  3. **Zero-Guilt Capture**: 한 손 엄지 영역에 셔터 버밀리온 촬영 버튼을 배치해 1~2탭 안에 사진이 일기로 쌓이게 합니다.
  4. **Honest Korean Microcopy**: 기계적 라벨 대신 다정하고 간결한 한국어 문장(`쓰고 싶을 때 한 줄 남겨요`, `이 달은 사진 12장으로 채워졌어요`)을 사용합니다.
- **Color Philosophy**:
  - **Paper Canvas** (`#FAFAF8` / Dark `#141413`): 사진 본연의 색감이 돋보이는 중립적 미색 바탕.
  - **Warm Stone Surface** (`#F0EFEA` / Dark `#22211F`): 캘린더 요약 카드, 입력창, 칩에 은은한 촉감을 부여.
  - **Charcoal Ink** (`#191918` / Dark `#F2F1EC`): 선명하지만 날카롭지 않은 활판 잉크 톤.
  - **Muted Taupe** (`#6B6A64` / Dark `#9E9C94`): 보조 메타데이터(장소, 요일, 안내 문구)의 조용한 계층.
  - **Shutter Vermilion (Signature)** (`#E2411D` / Dark `#FF6542`): 필름 카메라 셔터 버튼과 현상실 포인트에서 가져온 단 하나의 활력 색. 촬영 CTA, 오늘 날짜, 활성 상태에만 절제해 사용.
- **Layout Paradigm**: 중앙 정렬 카드 나열을 피하고, **비대칭 에디토리얼 타임라인**을 채택합니다. 날짜 헤더는 좌측에 대담한 날짜 타이틀, 우측에 컴팩트한 `하루 보기` 필을 두고, 사진 카드는 풀-블리드에 가까운 4:5 라운드 프레임 하단에 부드러운 스크림으로 촬영 시각과 장소를 각인합니다. 캘린더 탭은 7열 포토 모자이크 달력과 하단 스트릭·기분 인사이트 카드를 결합합니다.
- **Signature Elements**:
  1. **Time-Stamped 4:5 Photo Card**: 사진 좌하단에 굵은 촬영 시각(`오후 3:20`)과 위치 핀(`성수동 카페`)이 자연스럽게 얹히는 시그니처 카드.
  2. **Photo Mosaic Calendar**: 기록이 있는 날짜 칸이 그날의 대표 사진으로 채워지고 흰 숫자가 올라가는 월별 포토 캘린더.
  3. **Full-Bleed Day Story Reel**: 상단 세그먼트 진행 바와 좌/우 탭 탐색, 자동 재생을 지원하는 `하루 보기` 풀스크린 뷰어.
- **Interaction Philosophy**: 모든 핵심 행동(촬영, 무드 선택, 태그 토글, 하루 보기)은 햅틱 피드백(`expo-haptics`)과 즉각적 낙관적 상태 반영으로 반응합니다. 삭제 같은 파괴적 동작은 네이티브 `Alert`와 웹 전용 모달 확인 분기를 모두 지원합니다.
- **Animation**: 과장된 바운스 대신 필름 셔터와 책장 넘김처럼 단정하고 빠른 180~240ms ease-out 전환과 부드러운 카드 프레스 스케일(`0.985`)을 사용합니다.
- **Typography System**: 시스템 산세리프(iOS Apple SD Gothic Neo / Android Noto Sans KR / Web Pretendard 계열) 기반으로, 날짜/시각에는 타이트한 자간(`-0.6` ~ `-0.8`)과 강한 굵기(`700`)를, 일기 본문에는 넉넉한 행간(`1.55`)을 적용해 시각적 리듬을 만듭니다.
- **Brand Essence**: *"일기 쓸 결심 없이, 셔터 한 번으로 쌓이는 나만의 사진 일기장."* — 다정한 · 가벼운 · 오래 남는.
- **Brand Voice**:
  - `"사진 한 장이면 오늘의 일기는 충분해요."`
  - `"쓰고 싶은 날에만 한 줄을 더해 보세요."`
- **Wordmark & Logo**: 셔터 버밀리온(`#E2411D`) 사각 배경 위에 따뜻한 크림색 미니멀 카메라 프레임과 조리개 링을 담은 독자적 엠블럼.
- **Signature Brand Color**: **Shutter Vermilion `#E2411D`**

---

## 3. 시스템 아키텍처 및 데이터 모델

### 기술 스택
- **Mobile Frontend**: Expo SDK 58, Expo Router (File-based Routing), React Native, TypeScript, NativeWind v4, `expo-image`, `expo-image-picker`, `expo-image-manipulator`, `expo-location`, `expo-linear-gradient`, `expo-haptics`.
- **Backend API**: Express + tRPC v11 (`server/routers.ts`), SuperJSON, Zod v4.
- **Database**: Managed MySQL + Drizzle ORM (`drizzle/schema.ts`).
- **Image Storage**: Manus Object Storage (`server/storage.ts`).
  - 사용자 업로드 개인 사진은 `private/diary/{userId}/{uuid}.jpg`에 저장하고, DB에는 `photoKey`만 보관합니다.
  - 인증된 조회 시 소유자(`userId`)를 확인한 뒤 단기 서명 URL(`storageGetSignedUrl`)을 응답에 주입해 iOS/Android/Web 어디서나 안전하게 이미지를 렌더링합니다.
  - 초기 샘플 사진은 `public/samples/...` 또는 관리형 스토리지 공용 경로를 사용합니다.

### 데이터베이스 스키마 (`drizzle/schema.ts`)
1. `users`: 기본 Manus OAuth 사용자 테이블 (`id`, `openId`, `name`, `email`, `loginMethod`, `role`, timestamps).
2. `diary_entries`:
   - `id`: `int` PK autoincrement
   - `userId`: `int` FK -> `users.id` (index)
   - `takenAt`: `bigint` (epoch ms — 촬영 시각, 타임라인/캘린더/추억 기준)
   - `dayKey`: `varchar(10)` (`YYYY-MM-DD`, 날짜별 그룹·캘린더·추억 조회용 인덱스)
   - `photoKey`: `varchar(512)` (S3 object key, `private/...` 또는 `public/...`)
   - `photoWidth`: `int` nullable
   - `photoHeight`: `int` nullable
   - `place`: `varchar(200)` default `""`
   - `lat`: `double` nullable
   - `lng`: `double` nullable
   - `mood`: `varchar(32)` default `""` (`happy` | `calm` | `excited` | `neutral` | `tired` | `sad` | `""`)
   - `tagsJson`: `text` (JSON 배열 문자열, 예: `["카페","오후"]`)
   - `note`: `text` (한 줄 기록 또는 긴 일기 본문)
   - `isSample`: `boolean` default `false` (예시 일기 일괄 정리 지원)
   - `createdAt`, `updatedAt`: `timestamp`
3. `user_settings`:
   - `userId`: `int` PK (FK -> `users.id`)
   - `demoSeeded`: `boolean` default `false` (최초 1회 샘플 일기 시드 완료 여부)
   - `reminderEnabled`: `boolean` default `false`
   - `reminderHour`: `int` default `21`
   - `updatedAt`: `timestamp`

### tRPC API 라우터 (`server/routers.ts`)
- `auth.me`, `auth.logout` (기존 유지)
- `diary.list`: 로그인 사용자의 일기 목록 조회 (검색어 `q`, `mood`, `tag`, `onlyUnwritten`, `dayKey`, `monthKey` 필터 지원) + 최초 1회 자동 샘플 시드 + 서명 URL 해결.
- `diary.getById`: 단건 상세 조회 (소유권 검증).
- `diary.calendar`: 특정 `YYYY-MM` 월의 날짜별 대표 사진, 연속 기록일(`streak`), 월간 사진 수, 글 쓴 날, 기분 분포 집계 반환.
- `diary.onThisDay`: 오늘과 같은 월-일의 과거 연도 기록(`N년 전 오늘`) 반환.
- `diary.uploadAndCreate`: Base64 이미지 수신 -> 크기·MIME 검증 -> `private/diary/{userId}/{uuid}.{ext}` 업로드 -> DB 레코드 생성.
- `diary.update`: 장소, 기분, 태그, 한 줄 기록, 촬영 시각 수정 (소유권 검증).
- `diary.delete`: 기록 삭제 (소유권 검증).
- `diary.clearSamples`: `isSample = true`인 샘플 일기 일괄 삭제.
- `diary.seedSamples`: 예시 일기 다시 채우기.
- `diary.settings` / `diary.updateSettings`: 저녁 리마인더 등 사용자 설정 조회/저장.

### 화면 구조 (`app/`)
- `app/(tabs)/_layout.tsx`: 4개 하단 탭 — **일기(타임라인)**, **달력(포토 캘린더)**, **검색(탐색)**, **설정(내 일기장)**.
- `app/(tabs)/index.tsx`: 메인 타임라인 (상단 헤더 + 빠른 필터칩 + `N년 전 오늘` 추억 카드 + 날짜별 그룹 & `▶ 하루 보기` + 4:5 사진 카드 + 하단 플로팅 `사진 찍기` / `앨범` 빠른 기록 바).
- `app/(tabs)/calendar.tsx`: 월별 포토 캘린더 (월 이동, 7열 대표 사진 셀, 연속 기록·사진 수·글 쓴 날 요약 카드, 무드 통계 막대, 선택 날짜 미리보기).
- `app/(tabs)/search.tsx`: 실시간 검색창 + 무드 필터칩 + 태그 필터칩 + `글 안 쓴 것만` 토글 + 2열 포토 그리드/카드 결과.
- `app/(tabs)/settings.tsx`: 내 계정 & 클라우드 동기화 상태(Manus OAuth 로그인/로그아웃), 기록 통계 요약, 저녁 기록 알림 설정, 샘플 일기 정리/복원, 앱 정보.
- `app/compose.tsx` (modal): 사진 촬영/앨범 선택 직후 열리는 초간편 기록 시트 (사진 미리보기, 촬영 시각·장소, 무드 6종, 태그 칩 & 직접 추가, 한 줄 기록, 즉시 저장).
- `app/entry/[id].tsx`: 상세 뷰어 & 인라인 편집 화면 (전체 사진 보기, 촬영 시각·장소·무드·태그·기록 편집, 자동/수동 저장, 삭제 확인).
- `app/day/[dayKey].tsx`: 특정 날짜의 타임라인 모아보기 (달력 날짜 또는 `N년 전 오늘` 카드 탭 시 진입).
- `app/story/[dayKey].tsx` (fullScreenModal): 풀스크린 `하루 보기` 스토리 뷰어 (상단 세그먼트 진행 바, 좌/우 탭 이동, 일시정지/자동재생 토글, 하단 시각·장소·무드·태그·한 줄 캡션).

---

## 4. 디렉토리 및 모듈 경계
- `shared/diary.ts`: 무드 상수, 추천 태그, 날짜 키(`dayKey`), 연속 기록(`calcStreak`), 대표 사진 선정(`pickCover`), `몇 년 전 오늘`(`findOnThisDay`) 등 프론트/백엔드 공용 순수 도메인 로직 (단위 테스트 대상).
- `lib/diary-store.tsx`: 로그인 시 tRPC/MySQL/S3와 통신하고, 비로그인 시 `AsyncStorage` 로컬 모드로 투명하게 동작하는 통합 Diary Provider.
- `components/photo-card.tsx`: 4:5 타임라인 사진 카드.
- `components/capture-sheet.tsx`: 카메라 촬영 / 앨범 선택 실행 유틸 및 모달.
- `components/confirm-modal.tsx`: iOS/Android/Web 모두 안정적으로 동작하는 확인 다이얼로그.
