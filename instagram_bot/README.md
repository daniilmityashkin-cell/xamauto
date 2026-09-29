# ХАМ AUTO · Instagram-бот продвижения

Telegram-бот, который собирает тренды конкурентов, разбирает комментарии, генерирует контент-план и выгружает аналитику профиля в Excel.

## Модули

| Файл | Что делает |
|---|---|
| `bot.py` | Telegram-бот (aiogram 3): меню из 4 кнопок + ежедневная рассылка идей в 10:00 |
| `instagram_parser.py` | instaloader: тренды конкурентов (посты выше медианы в N раз) и выгрузка 50 комментариев + анализ болей |
| `content_generator.py` | 5 тем для постов/Reels: хук, сценарий, CTA, хэштеги |
| `analytics.py` | подписчики, охваты, ER, топ-3 за неделю → красивый `.xlsx` |
| `llm.py` | обёртка над Claude API (необязательно) |
| `config.py` | настройки из `.env` + контекст бренда |

Без ключа Claude всё работает: комментарии анализируются по ключевым словам, идеи берутся из шаблонов под боли аудитории. С ключом — умный анализ и уникальные идеи в стиле бренда.

## Запуск по шагам

1. **Python 3.11+.** Проверьте: `python3 --version`.
2. **Скачайте проект и перейдите в папку:**
   ```bash
   git clone https://github.com/daniilmityashkin-cell/xamauto.git
   cd xamauto/instagram_bot
   ```
3. **Создайте виртуальное окружение и установите зависимости:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate        # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   ```
4. **Создайте бота:** в Telegram напишите [@BotFather](https://t.me/BotFather) → `/newbot` → скопируйте токен.
5. **Узнайте свой Telegram ID:** напишите [@userinfobot](https://t.me/userinfobot).
6. **Заполните `.env`:**
   ```bash
   cp .env.example .env
   ```
   Откройте `.env` и впишите: `TELEGRAM_BOT_TOKEN`, `ADMIN_CHAT_IDS`, `INSTAGRAM_LOGIN`, `INSTAGRAM_PASSWORD`, `COMPETITORS` (3–5 ников через запятую), `MY_INSTAGRAM`. По желанию — `ANTHROPIC_API_KEY` (ключ на [platform.claude.com](https://platform.claude.com)).
7. **Если в Instagram включена двухфакторка**, один раз войдите вручную — сессия сохранится, и бот будет её использовать:
   ```bash
   instaloader -l ВАШ_ЛОГИН --sessionfile data/session-ВАШ_ЛОГИН
   ```
8. **Запустите бота:**
   ```bash
   python bot.py
   ```
   Откройте бота в Telegram и нажмите `/start`.
9. **Чтобы бот работал круглосуточно** (и присылал идеи в 10:00), запустите его на сервере/VPS, например через `screen`, `tmux` или systemd:
   ```ini
   # /etc/systemd/system/xambot.service
   [Unit]
   Description=XAM AUTO Instagram bot
   After=network-online.target

   [Service]
   WorkingDirectory=/opt/xamauto/instagram_bot
   ExecStart=/opt/xamauto/instagram_bot/.venv/bin/python bot.py
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```
   `sudo systemctl enable --now xambot`

## Кнопки

- **🔥 Собрать тренды** — смотрит последние 20 постов каждого конкурента и присылает ссылки на те, у которых просмотры/лайки выше медианы аккаунта в `ANOMALY_FACTOR` раз (по умолчанию ×2).
- **💬 Спарсить комментарии** — выбор аккаунта → 50 последних комментариев под свежим постом → отчёт «что чаще спрашивают / какие боли». Результат сохраняется и используется в контент-плане.
- **💡 Сгенерировать контент-план** — 5 тем с хуком, сценарием, CTA и хэштегами на основе трендов и болей.
- **📊 Скачать аналитику** — Excel с листами «Сводка», «Топ-3 за неделю», «Все посты», «Подписчики» (с графиком). Динамика подписчиков копится с первого запуска.

Команды-дубли: `/trends`, `/comments`, `/plan`, `/analytics`, `/help`.

## Важно знать

- **Безопасность аккаунта.** Instagram не любит автоматизацию. Используйте для входа отдельный технический аккаунт, не нажимайте кнопки десятки раз подряд. При сообщении «Instagram временно ограничил запросы» подождите 30–60 минут.
- **Охваты.** Через instaloader Instagram отдаёт только лайки, комментарии и просмотры Reels, поэтому без Graph API охват в отчёте — это оценка по просмотрам. Для настоящих охватов переведите профиль в бизнес-аккаунт, привяжите к странице Facebook, получите токен в [Meta for Developers](https://developers.facebook.com/) и заполните `IG_GRAPH_TOKEN` и `IG_USER_ID`.
- **Секреты.** `.env` и папка `data/` (сессия Instagram, кэш, отчёты) в git не попадают.
