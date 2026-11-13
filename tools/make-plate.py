"""Текстура номерного знака с логотипом ХАМ AUTO (без растяжения, максимум детализации).
Раскладка совпадает с UV знака в модели: полоса u 0..1, v 0.327..0.689 (сверху вниз)
на текстуре 2560x1440. Запуск: python3 tools/make-plate.py logo.png out.png
logo.png - белый логотип на прозрачном фоне (assets/img/logo-src.png)."""
import sys
from PIL import Image, ImageDraw
import numpy as np

W, H = 2560, 1440
V0, V1 = 0.327, 0.689
src, out = sys.argv[1], sys.argv[2]
logo = Image.open(src).convert('RGBA')
a = np.array(logo)[:, :, 3]
ys, xs = np.nonzero(a > 8)
logo = logo.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
mask = logo.getchannel('A')

y0, y1 = round(V0 * H), round(V1 * H)           # полоса знака
sh = y1 - y0
img = Image.new('RGBA', (W, H), (255, 255, 255, 255))
d = ImageDraw.Draw(img)
# корпус знака: белое поле, тонкая чёрная рамка со скруглением
d.rectangle((0, y0, W, y1), fill=(245, 245, 243, 255))
b = 14
d.rounded_rectangle((b, y0 + b, W - b, y1 - b), radius=34, outline=(18, 18, 20, 255), width=9, fill=(250, 250, 248, 255))
d.rounded_rectangle((b + 22, y0 + b + 22, W - b - 22, y1 - b - 22), radius=20, outline=(18, 18, 20, 70), width=2)
# логотип: пропорции сохранены, высота 70% поля
th = round(sh * .8); tw = round(th * logo.width / logo.height)
big = mask.resize((tw * 2, th * 2), Image.LANCZOS).resize((tw, th), Image.LANCZOS)
black = Image.new('RGBA', (tw, th), (14, 14, 16, 255)); black.putalpha(big)
img.alpha_composite(black, ((W - tw) // 2, y0 + (sh - th) // 2))
img.convert('RGB').save(out, optimize=True)
print(out, img.size, 'logo', tw, th)
