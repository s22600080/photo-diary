"""에뮬레이터에서 앱을 실제로 써 본다. CI(.github/workflows/test.yml)가 부른다. 사용: run.py 앱.apk 결과폴더"""
import datetime, re, subprocess, sys, time
from pathlib import Path

PKG = 'com.mydiary.photolog'
apk, out = sys.argv[1], Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
report, bad = [], 0

def adb(*a, raw=False):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=120)
    return r.stdout if raw else r.stdout.decode('utf-8', 'replace') + r.stderr.decode('utf-8', 'replace')
def sh(c): return adb('shell', c)
def shot(n): (out / f'{n}.png').write_bytes(adb('exec-out', 'screencap', '-p', raw=True))
def ui():
    for _ in range(5):
        sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml')
        x = sh('cat /sdcard/u.xml')
        if '<hierarchy' in x: return x
        time.sleep(1)
    return ''
def nodes(x):
    for m in re.finditer(r'<node [^>]*>', x):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', m[0])); b = list(map(int, re.findall(r'\d+', a['bounds'])))
        yield a, ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2), b
def find(t, x=None, last=False):
    hit = [n for n in nodes(x or ui()) if re.search(t, n[0].get('text', '')) or re.search(t, n[0].get('content-desc', ''))]
    return (hit[-1] if last else hit[0]) if hit else None
def wait(t, sec=20):
    end = time.time() + sec
    while time.time() < end:
        n = find(t)
        if n: return n
        time.sleep(.5)
    raise AssertionError(f'화면에 없음: {t}')
def tap(t, sec=20, last=False):
    wait(t, sec); a, (x, y), _ = find(t, last=last) or wait(t); sh(f'input tap {x} {y}'); time.sleep(1.2)
def gone(t, sec=10):
    end = time.time() + sec
    while time.time() < end:
        if not find(t): return
        time.sleep(.5)
    raise AssertionError(f'아직 보임: {t}')
def back(): sh('input keyevent BACK'); time.sleep(1.2)
def start(): sh(f'am start -W -n {PKG}/.MainActivity'); time.sleep(1.5)
def focus(): return re.search(r'mCurrentFocus.*', sh('dumpsys window'))[0]

def check(name):
    def run(f):
        global bad
        try: v = f(); report.append(f'통과  {name}' + (f' ({v})' if v else ''))
        except Exception as e:
            bad += 1; report.append(f'실패  {name}: {str(e)[:300]}'); shot(f'fail-{bad}')
        print(report[-1], flush=True); (out / 'report.txt').write_text('\n'.join(report) + '\n')
    return run

adb('root'); adb('wait-for-device'); time.sleep(3)
for _ in range(30):
    if sh('getprop sys.boot_completed').strip() == '1': break
    time.sleep(1)
sh('settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put global hide_error_dialogs 1; settings put secure anr_show_background 0')
KST = datetime.timezone(datetime.timedelta(hours=9))
today = datetime.datetime.now(KST).replace(hour=14, minute=0, second=0, microsecond=0)
y, md = f'{today:%Y}', f'{today:%m%d}'
day_start = int(today.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
def clock(t): sh(f'cmd alarm set-time {int(t.timestamp() * 1000)}'); time.sleep(1)
def set_kst():
    for _ in range(15):
        sh('settings put global auto_time 0; settings put global auto_time_zone 0; setprop persist.sys.timezone Asia/Seoul; cmd alarm set-timezone Asia/Seoul')
        time.sleep(1.5)
        now = sh('date').strip()
        if 'KST' in now or '+0900' in now: return now
    raise AssertionError(f'시간대 설정 실패: {sh("date").strip()}')
def scan_and_wait(names, since_sec, sec=120):
    """Android 16에서는 부팅 직후 internal 볼륨 스캔이 끝나기 전까지 scan_volume이 지연된다.
    파일 단위 scan_file을 직접 부르고 MediaStore에 실제로 행이 생길 때까지 기다린다."""
    end = time.time() + sec
    while time.time() < end:
        rows = sh("content query --uri content://media/external/images/media --projection _display_name:date_added")
        found = {}
        for m in re.finditer(r'_display_name=([^,\n]+),\s*date_added=(\d+)', rows):
            found[m[1].strip()] = int(m[2])
        missing = [n for n in names if found.get(n, 0) < since_sec]
        if not missing:
            print(f'indexed {len(names)}/{len(names)}', flush=True)
            return
        for n in missing:
            sh(f'content call --uri content://media --method scan_file --arg /sdcard/DCIM/Camera/{n}')
        sh('content call --uri content://media --method scan_volume --arg external_primary')
        time.sleep(3)
    raise AssertionError(f'미디어 인덱싱 시간 초과: {missing[:5]}')
set_kst(); clock(today); print(sh('date').strip(), flush=True)
subprocess.run([sys.executable, 'android/e2e/photos.py', '/tmp/photos', f'{y}{md}'], check=True)
pushed = sorted(p.name for p in Path('/tmp/photos').glob('*.jpg'))
sh('mkdir -p /sdcard/DCIM/Camera'); adb('push', '-a', '/tmp/photos/.', '/sdcard/DCIM/Camera/')
scan_and_wait(pushed, day_start)
print(adb('install', '-r', apk)); sh('logcat -c')

@check('사진·영상 수집 범위와 위치 기본값을 설명한 뒤 권한을 묻는다')
def _():
    start(); wait('사진 접근 허용하기'); shot('01-first')
    if 'permissioncontroller' in focus(): raise AssertionError('묻지도 않았는데 권한 창이 떴다')
    tap('사진 접근 허용하기')
    wait('사진과 영상을 일기에 담을까요?')
    if not find('GPS 위치는 기본으로 읽지 않으며'): raise AssertionError('위치 기본값 안내가 없다')
    if not find('선택한 앨범의 사진과 영상'): raise AssertionError('자동 수집 범위 안내가 없다')
    shot('02-disclosure'); tap('^계속$'); shot('03-ask'); tap(r'^Allow all$|^Allow$|^모두 허용$')
    if find(r'^Allow$'): tap(r'^Allow$')
    sdk = int(sh('getprop ro.build.version.sdk').strip() or '0')
    if sdk >= 29 and sh(f'pm check-permission android.permission.ACCESS_MEDIA_LOCATION {PKG}').strip() != 'denied':
        raise AssertionError('위치 저장을 켜지 않았는데 위치 권한을 요청했다')
@check('Android 14 이상에서 선택한 사진 접근도 인식한다')
def _():
    sdk = int(sh('getprop ro.build.version.sdk').strip() or '0')
    if sdk < 34: return 'API 34 미만이라 건너뜀'
    sh(f'pm revoke {PKG} android.permission.READ_MEDIA_IMAGES; pm revoke {PKG} android.permission.READ_MEDIA_VIDEO; pm grant {PKG} android.permission.READ_MEDIA_VISUAL_USER_SELECTED')
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('사진 접근 허용하기'): raise AssertionError('선택한 사진 접근 권한을 허용 상태로 인식하지 못했다')
    sh(f'pm grant {PKG} android.permission.READ_MEDIA_IMAGES; pm grant {PKG} android.permission.READ_MEDIA_VIDEO; pm grant {PKG} android.permission.READ_MEDIA_VISUAL_USER_SELECTED')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
); shot('03-ask'); tap(r'^Allow all$|^Allow$|^모두 허용
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
)
    if find(r'^Allow
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
): tap(r'^Allow
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
)
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
)
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
); shot('03-ask'); tap(r'^Allow all$|^Allow$|^모두 허용
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
)
    if find(r'^Allow
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
): tap(r'^Allow
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
)
@check('오늘 찍은 사진이 저절로 담긴다')
def _():
    wait('오후 1:05', 30); shot('03-today')
@check('지난 사진을 가져온다')
def _():
    tap('^설정$'); shot('04-settings'); tap('지난 사진 가져오기'); shot('05-past'); tap('^모두$')
    wait('2년 전 오늘', 60); shot('06-main')
@check('글과 기분을 쓰면 저장된다')
def _():
    n = wait('오후 1:05'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5)
    wait('저장하고 돌아가기'); sh('input swipe 540 1700 540 500 300'); time.sleep(1); tap('좋음')
    n = wait('이 순간에 대해'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1.5); sh('input text walk_by_the_sea'); time.sleep(.5); shot('07-write')
    x = ui(); hit = find('walk_by_the_sea', x)
    if not hit: raise AssertionError('글자판이 글 칸을 가린다')
    back()
    if find('저장하고 돌아가기'): back()
    wait('walk_by_the_sea'); shot('08-written')
@check('폰에서도 글로 찾을 수 있다')
def _():
    tap('^찾기$'); time.sleep(1); sh('input text sea'); time.sleep(1.5); shot('08b-search'); sh('input keyevent ENTER'); time.sleep(1.5); shot('08c-found')
    if not find('walk_by_the_sea'): sh('input swipe 540 1200 540 800 400'); time.sleep(1.5); sh('input swipe 540 1700 540 1100 400'); time.sleep(1); shot('08d-scrolled')
    if not find('walk_by_the_sea'): raise AssertionError('찾은 글이 안 보인다. 화면: ' + ' | '.join((n.get('text') or n.get('content-desc') or '') + str(xy) for n, xy, _ in nodes(ui()) if n.get('text') or n.get('content-desc'))[:900])
    if find('2년 전 오늘'): raise AssertionError('찾는 말과 상관없는 기록이 보인다')
    n = wait('^sea$'); sh(f'input tap {n[1][0]} {n[1][1]}'); time.sleep(1); sh('input text zzz'); time.sleep(1); wait('찾는 기록이 없어요')
    tap('^찾기$'); time.sleep(1); wait('2년 전 오늘')
@check('달력에 그날 사진이 보이고 누르면 열린다')
def _():
    tap('^달력$'); wait('이어서 기록'); time.sleep(2); shot('09-calendar')
    run = [a['text'] for a, _, _ in nodes(ui()) if re.fullmatch(r'\d+일', a.get('text', ''))][0]
    if run != '3일': raise AssertionError(f'연속 {run}')
    tap(r'기록 3개' if int(md[2:]) > 2 else r'기록 2개'); wait('하루 보기'); shot('10-day'); back(); wait('이어서 기록')
    tap('이전 달'); time.sleep(1); shot('11-last-month'); back(); wait('^달력$'); return run
@check('하루 보기')
def _():
    tap('하루 보기'); time.sleep(1.5); shot('12-play'); sh('input tap 1010 190'); time.sleep(1)
    wait('^달력$')
@check('위젯을 놓으면 오늘 사진이 보인다')
def _():
    tap('^설정$'); tap('홈 화면에 위젯 놓기'); time.sleep(1.5); shot('13-widget-ask'); tap(r'^Add(?: automatically| to home screen)?$'); time.sleep(2)
    sh('input keyevent HOME'); time.sleep(3)
    if not find('오늘 2장'): sh('input swipe 900 900 150 900 200'); time.sleep(1.5)
    shot('14-widget'); wait('오늘 2장'); start()
@check('저녁 알림은 글을 안 쓴 날에만 울린다')
def _():
    if not find('저녁에 한 줄 알림'): tap('^설정$')
    tap('저녁에 한 줄 알림', last=True); shot('15-notify-ask'); tap('^Allow$'); wait('오후 9:00'); shot('16-notify-on')
    if 'photolog.RING' not in sh('dumpsys alarm'): raise AssertionError('예약 안 됨')
    ring = lambda: (sh(f'am broadcast -a {PKG}.RING -n {PKG}/.Evening'), time.sleep(4), sh('dumpsys notification --noredact').split('Archive')[0])[2]
    if '장을 찍었어요' in ring(): raise AssertionError('글을 썼는데 울렸다')
    clock(today - datetime.timedelta(days=1)) # 어제는 글이 없다
    n = ring(); clock(today)
    if '1장을 찍었어요' not in n: raise AssertionError('안 울렸다')
@check('어두운 화면')
def _():
    sh('cmd uimode night yes'); time.sleep(2); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); time.sleep(1.5); shot('17-dark'); tap('^달력$'); time.sleep(1.5); shot('18-dark-calendar'); sh('cmd uimode night no'); time.sleep(1)
@check('글자를 1.5배로 키워도 쓸 수 있다')
def _():
    sh('settings put system font_scale 1.5'); time.sleep(1); sh(f'am force-stop {PKG}'); start(); wait('^달력$'); shot('19-big'); tap('^달력$'); time.sleep(1.5); shot('20-big-calendar'); sh('settings put system font_scale 1.0'); time.sleep(1)
@check('앱이 닫혀 있어도 새 사진을 담는다')
def _():
    count = lambda: int(sh(f"sqlite3 /data/data/{PKG}/databases/diary.db 'select count(*) from entry'").strip())
    sh('input keyevent HOME'); time.sleep(1); before = count(); clock(today + datetime.timedelta(minutes=90))
    sh('cp /sdcard/DCIM/Camera/$(ls /sdcard/DCIM/Camera | head -1) /sdcard/DCIM/Camera/NEW.jpg')
    scan_and_wait(['NEW.jpg'], day_start, sec=60)
    sh(f'cmd jobscheduler run -f {PKG} 1'); time.sleep(8)
    if 'photolog' in focus(): raise AssertionError('앱이 열려 있다')
    if count() != before + 1: raise AssertionError(f'{before} -> {count()}')
    sh(f'am force-stop {PKG}'); start(); wait('^달력$')
@check('잠그면 휴대폰 비밀번호를 물어본다')
def _():
    sh('locksettings set-pin 1234'); sh(f'am force-stop {PKG}'); start(); tap('^설정$'); tap('일기 잠그기', last=True); time.sleep(1)
    sh(f'am force-stop {PKG}'); start(); time.sleep(2)
    if find('^달력$') and 'photolog' in focus(): raise AssertionError('잠기지 않았다')
    shot('21-lock'); sh('input text 1234; input keyevent ENTER'); time.sleep(2); wait('^달력$'); sh('locksettings clear --old 1234')
@check('앱이 멈추거나 꺼지지 않았다')
def _():
    m = re.search(r'(FATAL EXCEPTION.*\n.*photolog.*\n.*|ANR in com\.mydiary\.photolog.*)', sh('logcat -d -b crash,main,system'))
    if m: raise AssertionError(m[0])

(out / 'logcat.txt').write_text(adb('logcat', '-d'))
if len(sys.argv) > 3: # 실제로 올릴 앱(코드 줄인 것)
    @check('올릴 앱이 켜진다')
    def _():
        adb('uninstall', PKG); sh('logcat -c'); r = adb('install', sys.argv[3])
        if 'Success' not in r: raise AssertionError(r)
        start(); wait('사진 접근 허용하기'); tap('사진 접근 허용하기'); tap(r'^Allow all$|^Allow$'); 
        if find(r'^Allow$'): tap(r'^Allow$')
        wait('^달력$'); tap('^달력$'); time.sleep(1); shot('22-release')
        if 'photolog' in sh('logcat -d -b crash'): raise AssertionError('꺼졌다')
sys.exit(1 if bad else 0)
