"""Сбор данных из Instagram через instaloader: тренды конкурентов и комментарии.

Все функции синхронные (instaloader блокирующий) — бот вызывает их через
asyncio.to_thread. Instaloader сам делает паузы между запросами, чтобы не
получить блокировку; дополнительно мы ограничиваем объём выборки.
"""
from __future__ import annotations

import json
import logging
import re
import statistics
import threading
import time
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from itertools import islice

import instaloader
from instaloader import exceptions as ie
from pydantic import BaseModel, Field

from config import DATA_DIR, settings

log = logging.getLogger(__name__)

TRENDS_FILE = DATA_DIR / "trends.json"
PAINS_FILE = DATA_DIR / "pains.json"

_loader: instaloader.Instaloader | None = None
# Instaloader не потокобезопасен — все обращения к Instagram идут по очереди
ig_lock = threading.Lock()


class InstagramError(RuntimeError):
    """Понятная пользователю ошибка работы с Instagram."""


# ---------------------------------------------------------------- авторизация

def get_loader() -> instaloader.Instaloader:
    """Возвращает авторизованный Instaloader (сессия кэшируется в data/)."""
    global _loader
    if _loader is not None:
        return _loader

    loader = instaloader.Instaloader(
        download_pictures=False,
        download_videos=False,
        download_video_thumbnails=False,
        download_geotags=False,
        download_comments=False,
        save_metadata=False,
        compress_json=False,
        quiet=True,
        max_connection_attempts=3,
    )
    if settings.ig_login:
        session_file = DATA_DIR / f"session-{settings.ig_login}"
        try:
            loader.load_session_from_file(settings.ig_login, str(session_file))
            log.info("Instagram: сессия загружена из файла")
        except FileNotFoundError:
            try:
                loader.login(settings.ig_login, settings.ig_password)
                loader.save_session_to_file(str(session_file))
                log.info("Instagram: вход выполнен, сессия сохранена")
            except ie.TwoFactorAuthRequiredException as e:
                raise InstagramError(
                    "У аккаунта включена двухфакторная защита. Один раз войдите вручную: "
                    f"instaloader -l {settings.ig_login} --sessionfile {session_file}"
                ) from e
            except ie.BadCredentialsException as e:
                raise InstagramError("Неверный логин или пароль Instagram в .env") from e
            except ie.LoginException as e:
                raise InstagramError(f"Instagram не пустил аккаунт: {e}") from e
    else:
        log.warning("INSTAGRAM_LOGIN не задан — работаем анонимно, Instagram может ограничить доступ")
    _loader = loader
    return loader


def get_profile(username: str) -> instaloader.Profile:
    try:
        return instaloader.Profile.from_username(get_loader().context, username)
    except ie.ProfileNotExistsException as e:
        raise InstagramError(f"Профиль @{username} не найден") from e
    except ie.TooManyRequestsException as e:
        raise InstagramError("Instagram временно ограничил запросы. Попробуйте через 30–60 минут.") from e
    except ie.LoginRequiredException as e:
        raise InstagramError("Instagram требует вход. Заполните INSTAGRAM_LOGIN/PASSWORD в .env") from e
    except ie.ConnectionException as e:
        raise InstagramError(f"Ошибка соединения с Instagram: {e}") from e


def recent_posts(profile: instaloader.Profile, limit: int) -> list[instaloader.Post]:
    """Последние `limit` постов, отсортированные по дате (закреплённые не мешают)."""
    # Закреплённые посты идут первыми, поэтому берём с запасом и сортируем
    posts = list(islice(profile.get_posts(), limit + 3))
    posts.sort(key=lambda p: p.date_utc, reverse=True)
    return posts[:limit]


def post_views(post: instaloader.Post) -> int:
    if not post.is_video:
        return 0
    return int(post.video_play_count or post.video_view_count or 0)


def post_url(post: instaloader.Post) -> str:
    kind = "reel" if post.is_video else "p"
    return f"https://www.instagram.com/{kind}/{post.shortcode}/"


# ---------------------------------------------------------------- тренды

@dataclass
class TrendPost:
    account: str
    url: str
    date: str
    is_reel: bool
    likes: int
    comments: int
    views: int
    score: float          # во сколько раз выше медианы аккаунта
    metric: str           # по какой метрике «выстрелил»
    caption: str


def _median(values: list[int]) -> float:
    values = [v for v in values if v > 0]
    return statistics.median(values) if values else 0.0


def find_trends(competitors: list[str] | None = None) -> dict:
    """Ищет у конкурентов посты с аномально высокими просмотрами/лайками.

    Пост попадает в тренды, если его просмотры (для Reels) или лайки выше
    медианы по последним постам аккаунта в ANOMALY_FACTOR раз.
    """
    competitors = competitors or settings.competitors
    if not competitors:
        raise InstagramError("Список конкурентов пуст — заполните COMPETITORS в .env")

    trends: list[TrendPost] = []
    errors: list[str] = []
    with ig_lock:
        for username in competitors:
            try:
                profile = get_profile(username)
                posts = recent_posts(profile, settings.posts_per_competitor)
            except InstagramError as e:
                errors.append(str(e))
                continue
            except ie.InstaloaderException as e:
                errors.append(f"@{username}: {e}")
                continue

            med_likes = _median([p.likes for p in posts])
            med_views = _median([post_views(p) for p in posts if p.is_video])

            for p in posts:
                views = post_views(p)
                ratios = {}
                if med_views and views:
                    ratios["просмотры"] = views / med_views
                if med_likes:
                    ratios["лайки"] = p.likes / med_likes
                if not ratios:
                    continue
                metric, score = max(ratios.items(), key=lambda kv: kv[1])
                if score >= settings.anomaly_factor:
                    trends.append(TrendPost(
                        account=username,
                        url=post_url(p),
                        date=p.date_utc.strftime("%d.%m.%Y"),
                        is_reel=p.is_video,
                        likes=p.likes,
                        comments=p.comments,
                        views=views,
                        score=round(score, 1),
                        metric=metric,
                        caption=(p.caption or "")[:300],
                    ))
            time.sleep(2)  # дополнительная пауза между аккаунтами

    trends.sort(key=lambda t: t.score, reverse=True)
    result = {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "trends": [asdict(t) for t in trends],
        "errors": errors,
    }
    TRENDS_FILE.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def format_trends(result: dict, limit: int = 15) -> str:
    trends = result["trends"]
    lines = [f"🔥 <b>Тренды конкурентов</b> (порог: ×{settings.anomaly_factor} к медиане)\n"]
    if not trends:
        lines.append("Аномально популярных постов не нашлось — попробуйте снизить ANOMALY_FACTOR.")
    for i, t in enumerate(trends[:limit], 1):
        kind = "🎬 Reels" if t["is_reel"] else "🖼 Пост"
        stats = f"❤️ {_n(t['likes'])}  💬 {_n(t['comments'])}"
        if t["views"]:
            stats = f"👁 {_n(t['views'])}  " + stats
        lines.append(
            f"{i}. {kind} @{t['account']} · {t['date']}\n"
            f"   {stats}\n"
            f"   ×{t['score']} по метрике «{t['metric']}»\n"
            f"   {t['url']}"
        )
    if result.get("errors"):
        lines.append("\n⚠️ " + "\n⚠️ ".join(esc(e) for e in result["errors"]))
    return "\n".join(lines)


def _n(x: int) -> str:
    return f"{x:,}".replace(",", " ")


# ---------------------------------------------------------------- комментарии

@dataclass
class CommentItem:
    username: str
    text: str
    likes: int
    date: str


def fetch_comments(username: str, limit: int | None = None) -> tuple[str, list[CommentItem]]:
    """Выгружает до `limit` комментариев под последним постом аккаунта."""
    limit = limit or settings.comments_limit
    with ig_lock:
        profile = get_profile(username)
        posts = recent_posts(profile, 3)
        # Берём самый свежий пост, у которого вообще есть комментарии
        post = next((p for p in posts if p.comments > 0), posts[0] if posts else None)
        if post is None:
            raise InstagramError(f"У @{username} нет постов")
        items = []
        try:
            for c in islice(post.get_comments(), limit):
                items.append(CommentItem(
                    username=c.owner.username,
                    text=c.text,
                    likes=getattr(c, "likes_count", 0) or 0,
                    date=c.created_at_utc.strftime("%d.%m.%Y"),
                ))
        except ie.LoginRequiredException as e:
            raise InstagramError("Для чтения комментариев нужен вход — заполните INSTAGRAM_LOGIN") from e
        except ie.InstaloaderException as e:
            log.warning("Комментарии @%s выгружены частично: %s", username, e)
    return post_url(post), items


# Темы, о которых обычно спрашивают в тонировке. Ключ — тема, значение — корни слов.
PAIN_KEYWORDS: dict[str, list[str]] = {
    "Цена / сколько стоит": ["цен", "сколько", "стоим", "прайс", "₽", "руб", "дорог", "деше"],
    "Законность, ГОСТ, штрафы, ДПС": ["гост", "штраф", "дпс", "гаи", "закон", "замер", "лобов", "70%", "снимать"],
    "Светопропускаемость / какой % выбрать": ["процент", "%", "светопропуск", "затемн", "темн", "видно"],
    "Видимость ночью и безопасность": ["ночь", "ночью", "темнот", "видимост", "парков", "зеркал"],
    "Качество: пузыри, отслоение, пыль": ["пузыр", "отслаив", "отклеи", "пыл", "сорин", "морщ", "брак", "криво"],
    "Гарантия и срок службы плёнки": ["гарант", "сколько прослуж", "выгора", "срок", "лет"],
    "Какая плёнка / бренд / атермалка": ["плёнк", "пленк", "атерм", "хамелеон", "бренд", "марк", "llumar", "3m"],
    "Жара и солнце в салоне": ["жар", "солнц", "нагрев", "уф", "ультрафиол", "лето"],
    "Сроки: сколько по времени": ["сколько времен", "час", "быстро", "долго", "за день"],
    "Запись, адрес, график": ["запис", "адрес", "где", "график", "телефон", "директ", "свобод"],
    "Съёмная / силиконовая тонировка": ["съемн", "съёмн", "силикон", "статическ"],
    "Фары и оптика": ["фар", "оптик", "фонар"],
}

QUESTION_WORDS = ("?", "сколько", "как ", "какой", "какая", "какую", "где", "можно", "почем", "почём", "а если", "подскаж")


def analyze_comments_keywords(comments: list[CommentItem]) -> dict:
    """Простой анализ без LLM: считаем темы по ключевым словам."""
    counter: Counter[str] = Counter()
    examples: dict[str, str] = {}
    questions = []
    for c in comments:
        text = c.text.lower()
        if any(w in text for w in QUESTION_WORDS):
            questions.append(c.text)
        for topic, roots in PAIN_KEYWORDS.items():
            if any(r in text for r in roots):
                counter[topic] += 1
                examples.setdefault(topic, c.text[:150])
    return {
        "method": "keywords",
        "topics": [
            {"topic": t, "count": n, "example": examples[t]} for t, n in counter.most_common()
        ],
        "questions": questions[:10],
        "summary": "",
    }


class PainTopic(BaseModel):
    topic: str = Field(description="Короткое название темы/боли на русском")
    count: int = Field(description="Сколько комментариев относится к теме")
    example: str = Field(description="Показательная цитата из комментариев")


class CommentsReport(BaseModel):
    topics: list[PainTopic] = Field(description="Темы и боли, от самых частых к редким")
    questions: list[str] = Field(description="До 10 самых частых вопросов аудитории, переформулированных кратко")
    summary: str = Field(description="Вывод в 2–3 предложениях: что волнует аудиторию и как это использовать в контенте")


async def analyze_comments_llm(comments: list[CommentItem]) -> dict | None:
    from llm import ask_structured

    text = "\n".join(f"- {c.text}" for c in comments)
    report = await ask_structured(
        system=(
            "Ты маркетолог-аналитик студии тонировки автомобилей. "
            "Анализируешь комментарии в Instagram, чтобы понять вопросы и боли аудитории. "
            "Игнорируй спам, эмодзи без текста и отметки друзей."
        ),
        prompt=f"Вот комментарии под постом студии тонировки:\n{text}\n\nСгруппируй их по темам и болям.",
        schema=CommentsReport,
    )
    if report is None:
        return None
    return {"method": "llm", **report.model_dump()}


async def analyze_comments(comments: list[CommentItem]) -> dict:
    """Анализ через Claude, если есть ключ; иначе — по ключевым словам."""
    result = None
    if comments and settings.llm_enabled:
        result = await analyze_comments_llm(comments)
    return result or analyze_comments_keywords(comments)


def save_pains(reports: list[dict]) -> None:
    """Сохраняет отчёты, заменяя старые отчёты по тем же аккаунтам."""
    previous = (load_cached(PAINS_FILE) or {}).get("reports", [])
    fresh = {r["account"] for r in reports}
    reports = [r for r in previous if r["account"] not in fresh] + reports
    PAINS_FILE.write_text(
        json.dumps({"collected_at": datetime.now(timezone.utc).isoformat(), "reports": reports},
                   ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def format_pains(account: str, post: str, total: int, report: dict) -> str:
    method = "Claude" if report["method"] == "llm" else "ключевые слова"
    lines = [f"💬 <b>@{account}</b> — {total} комм. под {post}\n<i>Анализ: {method}</i>\n",
             "<b>Что чаще всего спрашивают / боли:</b>"]
    if not report["topics"]:
        lines.append("— явных тем не найдено")
    for t in report["topics"][:8]:
        lines.append(f"• {esc(t['topic'])} — {t['count']}\n   «{esc(t['example'])}»")
    if report.get("questions"):
        lines.append("\n<b>Вопросы:</b>")
        lines += [f"❓ {esc(q[:150])}" for q in report["questions"][:5]]
    if report.get("summary"):
        lines.append(f"\n<b>Вывод:</b> {esc(report['summary'])}")
    return "\n".join(lines)


def esc(s: str) -> str:
    return re.sub(r"[<>&]", lambda m: {"<": "&lt;", ">": "&gt;", "&": "&amp;"}[m.group()], s)


def load_cached(path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return None
