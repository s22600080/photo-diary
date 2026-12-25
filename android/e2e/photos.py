"""시험과 스토어 그림에 쓸 사진을 그린다. 진짜 사람이나 장소가 없는 풍경 그림이다."""
import datetime, math, os, random, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
W, H = 1200, 1500
SKY = [((250, 190, 140), (120, 110, 180)), ((190, 225, 250), (70, 140, 215)), ((250, 225, 190), (240, 140, 120)), ((40, 45, 90), (15, 15, 40)), ((215, 235, 225), (120, 175, 170))]

def scene(seed):
    r = random.Random(seed); low, high = SKY[seed % len(SKY)]
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / (H * .75); d.line([(0, y), (W, y)], tuple(int(high[i] + (low[i] - high[i]) * min(1, t)) for i in range(3)))
    x, y, s = r.randint(250, 950), r.randint(250, 600), r.randint(60, 130)
    glow = Image.new('RGB', (W, H)); ImageDraw.Draw(glow).ellipse((x - s, y - s, x + s, y + s), fill=(120, 105, 80))
    im = Image.blend(im, Image.composite(Image.new('RGB', (W, H), (255, 250, 230)), im, glow.convert('L').filter(ImageFilter.GaussianBlur(14)).point(lambda v: min(255, v * 2))), .9)
    d = ImageDraw.Draw(im)
    for k in range(4):
        base, amp, ph = 850 + k * 130, 110 - k * 15, r.random() * 9
        c = tuple(int(v * (.62 - k * .13)) for v in low)
        d.polygon([(0, H)] + [(q, base + amp * math.sin(q / (170 + 40 * k) + ph) + amp * .4 * math.sin(q / 61 + ph * 2)) for q in range(0, W + 20, 20)] + [(W, H)], fill=c)
    return im

today = datetime.datetime.strptime(sys.argv[2], '%Y%m%d')
plan = [(0, 9, 12), (0, 13, 5), (1, 18, 40), (2, 8, 30), (2, 12, 10), (2, 19, 0), (4, 15, 20), (6, 17, 45), (9, 11, 0), (12, 18, 5), (13, 9, 9), (17, 14, 14), (20, 20, 20)]
shots = [today - datetime.timedelta(days=a) + datetime.timedelta(hours=h, minutes=m) for a, h, m in plan] + [today.replace(year=today.year - 2, hour=16, minute=30)]
for i, t in enumerate(shots):
    im = scene(i); e = im.getexif(); s = t.strftime('%Y:%m:%d %H:%M:%S')
    e[0x0132] = s; e.get_ifd(0x8769)[0x9003] = s; e.get_ifd(0x8769)[0x9004] = s
    if i % 2: e.get_ifd(0x8769)[0x9011] = '+09:00' # 시간대를 적지 않는 카메라도 있다
    im.save(out / f'IMG_{t:%Y%m%d_%H%M%S}.jpg', quality=88, exif=e)
    if i % 3 == 0 or i == 2: os.utime(out / f'IMG_{t:%Y%m%d_%H%M%S}.jpg', (t.replace(tzinfo=datetime.timezone(datetime.timedelta(hours=9))).timestamp(),) * 2) # 나머지는 옮겨 온 사진처럼 파일 시각이 다르다
print(len(shots))
