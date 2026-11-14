"""Метки версий для JS/CSS: /assets/site.js -> /assets/site.js?v=<хеш содержимого>.
Без них встроенные браузеры (Instagram, Telegram) держат старые скрипты до 7 дней.
Запускать перед каждым деплоем: python3 tools/stamp-assets.py"""
import hashlib, pathlib, re

SITE = pathlib.Path(__file__).resolve().parent.parent / 'site'
A = SITE / 'assets'
h = lambda p: hashlib.sha1(p.read_bytes()).hexdigest()[:8]
strip = lambda s: re.sub(r'\?v=[0-9a-f]{8}', '', s)

# 1) модули импортируют друг друга: car-scene.js - лист, остальные зависят от него
for f in A.glob('*.js'):
    f.write_text(strip(f.read_text()))
leaf = h(A / 'car-scene.js')
for f in A.glob('*.js'):
    s = f.read_text()
    s2 = s.replace("'./car-scene.js'", f"'./car-scene.js?v={leaf}'")
    if s2 != s: f.write_text(s2)
# 2) ссылки из site.js на динамически подгружаемый модуль
site = A / 'site.js'
s = site.read_text()
for name in ('story.js', 'viz3d.js'):
    s = s.replace(f"'/assets/{name}'", f"'/assets/{name}?v={h(A / name)}'")
site.write_text(s)
# 3) HTML
for page in SITE.glob('*.html'):
    s = strip(page.read_text())
    s = re.sub(r'(/assets/[\w.-]+\.(?:js|css))(?=")', lambda m: f"{m.group(1)}?v={h(SITE / m.group(1).lstrip('/'))}", s)
    page.write_text(s)
print('stamped', leaf)
