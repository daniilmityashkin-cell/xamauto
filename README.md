# ХАМ AUTO · контент и лендинг

Материалы для продвижения тонировочной студии **ХАМ AUTO** (Уфа): контент-план, сценарии Reels, шаблоны директа и графика для лендинга и соцсетей.

🌐 Лендинг: https://xamauto.pages.dev/ · 📸 Instagram: [@xam_auto_ufa](https://instagram.com/xam_auto_ufa)

## Сайт (`site/`)

Статический сайт без сборки: весь текст (бегущая строка, подписи работ, FAQ, цены) лежит прямо в HTML, поэтому Яндекс видит его без JavaScript. Есть разметка schema.org: `AutoRepair` (адрес, часы работы, услуги с ценами) и `FAQPage`.

```
site/
  index.html            — вся страница
  privacy.html          — что отправляет форма
  robots.txt, sitemap.xml, _headers (заголовки безопасности и кэш для Cloudflare Pages)
  assets/site.css       — стиль: графит + зерно, один акцент (янтарь), Unbounded / Manrope / JetBrains Mono
  assets/site.js        — визуализатор тонировки, калькулятор, форма записи, анимации
  assets/booking.js     — отправка заявки в Cloudflare Worker (без изменений)
  assets/xam-protection.js — интерактив «Защита зон риска»
```

Деплой на Cloudflare Pages: в настройках проекта укажите `site` как каталог сборки, команда сборки не нужна.

- **Визуализатор**: фото и полигоны стёкол задаются в `SCENE` в начале блока визуализатора в `site.js`. Затемнение считается по пикселям, блики сохраняются.
- **Калькулятор**: цены в `PRICES`, наценки по классу авто в `CLASS_K` (сейчас 1 — заполните, если наценка есть).
- **3D-история** (`#story`, `assets/story.js`): машина в тёмном боксе, на скролле камера облетает её по главам (передние → задние → лобовое → фары → итог), стёкла тонируются прямо в 3D. three.js лежит локально в `assets/vendor/three/` (MIT), модель — `assets/models/camry.glb` (1,6 МБ, meshopt + WebP). Камера и тонировка — массив `KEYS` в `story.js`. Все стёкла модели — одна сетка, на зоны её делит `assets/car-zones.js` (по нормали и положению треугольника). Другую машину сжимайте так: `npx gltf-transform optimize in.glb out.glb --texture-compress webp --texture-size 1024 --compress meshopt --join false --flatten false`, затем поправьте `GLASS_NODES` и пороги в `car-zones.js`.
- **Живой фон**: `assets/bg.js` — WebGL-шейдер (дым, лучи, пыль), без библиотек; на телефоне 30 fps и низкое разрешение, при «уменьшить движение» — статичный кадр.
- **3D-модель**: [Toyota Camry 2020](https://sketchfab.com/3d-models/toyota-camry-2020-236a5a6e2fa6420fbdf641f4800cd544) by ItsDiyor, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — 3D-история и рендер вида сверху в калькуляторе (зоны вырезаны по стёклам модели). Подпись с автором на сайте обязательна.
- **Фото в визуализаторе**: Porsche 911 Targa, автор Dllu, [CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Porsche_911_Targa_pink_dllu.jpg). Подпись с автором обязательна, она есть на картинке.

## Структура

```
instagram_bot/             — Telegram-бот: тренды конкурентов, боли из комментариев,
                             контент-план, аналитика в Excel (см. instagram_bot/README.md)
brand/
  brand.json              — контакты, адрес, прайс, палитра, шрифты, герои, красные линии
content-plan/
  content-plan.csv        — план 21.09–31.10.2026 (открывается в Excel / Google Таблицах)
  content-plan.json       — тот же план для кода/бота
  build_plan.py           — правите список ROWS → пересобираете CSV и JSON
  covers/                 — обложки Reels 1080×1920 на каждую дату (SVG + PNG)
scripts/
  a4-backstage.md         — «Закулисье съёмки», 4 сценария + банк идей
  a5-expert.md            — экспертные монологи, 4 сценария + банк идей
  new-sketches.md         — скетчи, пулемёты, абсурдный прайс, футбол, Хэллоуин (8 шт.)
  dm-templates.md         — быстрые ответы в директ
landing/
  build_images.py         — генератор всей графики
  img/
    hero.png / hero-bg.png   — первый экран 1920×1080 (с текстом / без)
    og-image.png             — превью ссылки 1200×630
    price-card.png           — прайс 1080×1350 (пост + блок на сайте)
    gift-certificate.png     — подарочный сертификат 1600×900
    logo-white / logo-black  — логотип (SVG + PNG)
    favicon.png              — иконка 512×512
    highlights/              — обложки актуальных: прайс, локация, работы, отзывы, команда, подарок
```

## Контент-план

| Колонка | Что это |
|---|---|
| `date`, `weekday`, `week` | дата публикации |
| `shoot_day` | день съёмки (один выезд ≈ 3 ролика) |
| `platform`, `format` | IG+TT+VK Reels / Telegram-пост / Stories |
| `archetype` | А1 пулемёт · А2 абсурдный прайс · А3 скетч · А4 закулисье · А5 эксперт · А6 кино · showcase |
| `rubric` | развлекательный / познавательный / продающий / футбол / вовлечение |
| `hook` | первая реплика или текст на экране |
| `stories_engagement` | чем вовлекаем новых подписчиков в сторис в тот же день |
| `script` | ссылка на готовый сценарий |
| `status`, `views`, `saves`, `dm_leads` | заполнять после публикации |

Ритм: 5 Reels в неделю, 1 пост в Telegram, сторис ежедневно, по выходным — серия с вовлечением.

## Пересобрать файлы

```bash
pip install cairosvg
python3 content-plan/build_plan.py     # CSV + JSON
python3 landing/build_images.py        # вся графика и обложки
```

Шрифты: [Unbounded](https://fonts.google.com/specimen/Unbounded) (заголовки) и [Inter](https://fonts.google.com/specimen/Inter) (текст) — поставьте в систему перед генерацией. Цены и контакты берутся из `brand/brand.json`: поменяли там — пересобрали картинки.

## Правила бренда

- Только монохром: чёрный, белый, серый.
- Без мата, без названий конкурентов, без шуток про уход от ДПС.
- Не обещаем того, чего нет: замера тауметром и бронеплёнки сейчас нет.
- Перед съёмкой уточнить: условия −20% на реставрацию руля, время работы, цены на кожу.
