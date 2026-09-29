"""Генерация готовых к съёмке сценариев Reels в стиле ХАМ AUTO.

Качество сценариев держится на трёх файлах, которые можно править без кода:
* style_guide.md — правила стиля (7 законов, архетипы, панчлайны, красные линии);
* examples.md — ваши эталоны «нравится / не нравится» и реальные фразы клиентов;
* data/feedback.json — оценки 👍/👎, которые вы ставите идеям прямо в боте.
"""
from __future__ import annotations

import json
import random
import uuid
from datetime import datetime, timezone

from pydantic import BaseModel, Field

from config import BASE_DIR, BRAND_CONTEXT, DATA_DIR, settings
from instagram_parser import PAINS_FILE, TRENDS_FILE, esc, load_cached

STYLE_FILE = BASE_DIR / "style_guide.md"
EXAMPLES_FILE = BASE_DIR / "examples.md"
FEEDBACK_FILE = DATA_DIR / "feedback.json"
LAST_IDEAS_FILE = DATA_DIR / "last_ideas.json"

BASE_HASHTAGS = ["#тонировкауфа", "#тонировка", "#уфа", "#хамавто", "#xamauto", "#тонировкаавто"]


class ContentIdea(BaseModel):
    title: str = Field(description="Короткое название ролика")
    archetype: str = Field(description="Архетип из style_guide: А1–А6 с названием, например «А3 Скетч-конфликт»")
    duration: str = Field(description="Хронометраж, например «25 с»")
    cast: str = Field(description="Локация и кто в кадре, например «бокс, вечер · Артур, клиент»")
    screen_text: str = Field(description="Текст на экране в первую секунду — крупно, цепляет без звука")
    lines: list[str] = Field(
        description="Готовые к съёмке строки с таймкодами: «0:01 КЛИЕНТ: реплика», «[склейка]», "
                    "«ПЛАШКА: ...». Реплики 4–7 слов, максимум 12."
    )
    shot_list: list[str] = Field(description="Шот-лист: 4–6 коротких пунктов, что снять")
    sound: str = Field(description="Звук: что писать петличкой, где музыка")
    caption: str = Field(description="Подпись к посту: 1–2 строки + повод переслать или сохранить")
    hashtags: list[str] = Field(description="8–12 хэштегов на русском, с #")
    why: str = Field(description="Одной строкой: почему этот архетип и на какой тренд/боль опирается")


class ContentPlan(BaseModel):
    ideas: list[ContentIdea] = Field(description="Ровно 5 сценариев разных архетипов")


# ---------------------------------------------------------------- контекст

def _read(path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return ""


def _collect_context() -> tuple[list[dict], list[dict]]:
    trends = (load_cached(TRENDS_FILE) or {}).get("trends", [])[:10]
    topics: list[dict] = []
    for r in (load_cached(PAINS_FILE) or {}).get("reports", []):
        topics += r.get("report", {}).get("topics", [])
    # Сливаем одинаковые темы из разных аккаунтов
    merged: dict[str, dict] = {}
    for t in topics:
        m = merged.setdefault(t["topic"], {**t, "count": 0})
        m["count"] += t["count"]
    return trends, sorted(merged.values(), key=lambda t: t["count"], reverse=True)


def _feedback_text(limit: int = 6) -> str:
    items = (load_cached(FEEDBACK_FILE) or {}).get("items", [])
    liked = [i for i in items if i["vote"] == "up"][-limit:]
    disliked = [i for i in items if i["vote"] == "down"][-limit:]
    parts = []
    if liked:
        parts.append("Сценарии, которые владелец ОДОБРИЛ (пиши в этом духе):\n" +
                     "\n\n".join(_idea_as_text(i["idea"]) for i in liked))
    if disliked:
        parts.append("Сценарии, которые владелец ОТКЛОНИЛ (так не пиши):\n" +
                     "\n".join(f"- {i['idea']['title']} ({i['idea']['archetype']}): "
                               f"{' / '.join(i['idea']['lines'][:3])}" for i in disliked))
    return "\n\n".join(parts)


def _idea_as_text(idea: dict) -> str:
    return f"{idea['title']} · {idea['archetype']}\n" + "\n".join(idea["lines"])


# ---------------------------------------------------------------- генерация

async def generate_ideas(n: int = 5) -> list[ContentIdea]:
    trends, pains = _collect_context()
    ideas = None
    if settings.llm_enabled:
        ideas = await _generate_llm(trends, pains, n)
    return ideas or _generate_templates(n)


async def _generate_llm(trends: list[dict], pains: list[dict], n: int) -> list[ContentIdea] | None:
    from llm import ask_structured

    trends_txt = "\n".join(
        f"- {'Reels' if t['is_reel'] else 'пост'}, ×{t['score']} к медиане, подпись: {t['caption'][:200]!r}"
        for t in trends
    ) or "нет данных"
    pains_txt = "\n".join(f"- {p['topic']} ({p['count']} упоминаний), пример: {p['example']!r}"
                          for p in pains[:10]) or "нет данных"
    feedback = _feedback_text()

    system = (
        "Ты сценарист коротких вертикальных видео для студии тонировки. Пишешь готовые к съёмке "
        "сценарии, которые досматривают, пересылают друзьям и сохраняют.\n\n"
        f"{BRAND_CONTEXT}\n\n{_read(STYLE_FILE)}\n\n{_read(EXAMPLES_FILE)}"
    )
    plan = await ask_structured(
        system=system,
        prompt=(
            f"Сегодня {datetime.now():%d.%m.%Y}.\n\n"
            f"Ролики конкурентов, которые «выстрелили» (бери механику и тему, конкурентов не упоминай):\n"
            f"{trends_txt}\n\n"
            f"Вопросы и боли аудитории из комментариев (реальные фразы — лучший материал для реплик):\n"
            f"{pains_txt}\n\n"
            f"{feedback}\n\n"
            f"Напиши {n} сценариев Reels разных архетипов. Перед выдачей проверь каждый: первая реплика — "
            f"конфликт; самая длинная реплика ≤ 12 слов; панч не позже 5-й секунды и дальше каждые 3–5 с; "
            f"финал — удар, не мораль; есть цифры; ключевые фразы продублированы текстом на экране; "
            f"красные линии соблюдены. Слабый сценарий перепиши, прежде чем отдать."
        ),
        schema=ContentPlan,
        effort="high",
    )
    return plan.ideas[:n] if plan else None


# Запасные сценарии для режима без Claude API — уже в стиле бренда
TEMPLATES: list[dict] = [
    dict(title="Потемнее", archetype="А3 Скетч-конфликт", duration="20 с", cast="бокс · Артур, клиент",
         screen_text="«СДЕЛАЙТЕ ПОТЕМНЕЕ»",
         lines=["0:00 КЛИЕНТ: Сделайте потемнее.", "0:02 АРТУР: Свет выключить?", "0:04 КЛИЕНТ: Плёнку. Потемнее.",
                "0:06 АРТУР: Пятёрка.", "0:08 КЛИЕНТ: А меня видно будет?", "0:10 АРТУР: Тебя — нет.",
                "0:12 КЛИЕНТ: А мне дорогу?", "0:14 АРТУР: …Днём езди.", "      ПЛАШКА: Пятёрка на заднюю — от 5000 ₽"],
         shot_list=["Средний план: клиент у стекла", "Крупно: Артур не отрывается от раскроя",
                    "Пауза-реакция клиента", "Финал: готовая машина снаружи"],
         sound="Петличка на обоих, музыка только на плашке", caption="Скинь другу, который просит «потемнее» 😏",
         why="Буквальность + абсурдное решение, вечная боль «какой процент»"),
    dict(title="Прайс без скидок", archetype="А2 Абсурдный прайс", duration="18 с", cast="ресепшн · Камилла, клиент",
         screen_text="«А СКИДКА БУДЕТ?»",
         lines=["0:00 КЛИЕНТ: Полный круг сколько?", "0:02 КАМИЛЛА: Девять тысяч.", "0:03 КЛИЕНТ: А скидка?",
                "0:05 КАМИЛЛА: Была. В двадцать втором.", "0:07 КЛИЕНТ: А если сам плёнку принесу?",
                "0:09 КАМИЛЛА: Тогда двенадцать.", "0:11 КЛИЕНТ: Почему дороже?!",
                "0:13 КАМИЛЛА: Смотреть больно будет.", "      ПЛАШКА: Полный круг от 9000 ₽ · гарантия год"],
         shot_list=["Камилла за стойкой, не поднимает глаз", "Крупно лицо клиента на «двенадцать»",
                    "Вставка: плёнка в рулоне", "Финал: Камилла пьёт кофе"],
         sound="Петличка, тишина на паузах", caption="Сохрани прайс, чтобы не спрашивать 😉",
         why="Обесценивание + конкретные цифры — вопрос цены в каждом комменте"),
    dict(title="Десять вопросов", archetype="А1 Пулемёт вопросов", duration="30 с", cast="бокс · Артур, Дэн за кадром",
         screen_text="10 ВОПРОСОВ · 10 ОТВЕТОВ",
         lines=["0:00 ДЭН: Пятёрка на лобовое?", "0:02 АРТУР: Штраф.", "0:04 ДЭН: А если быстро ездить?",
                "0:06 АРТУР: Дорогой штраф.", "0:08 ДЭН: Пузыри будут?", "0:10 АРТУР: Не у меня.",
                "0:12 ДЭН: Сколько по времени?", "0:14 АРТУР: Кофе, два раза.", "0:16 ДЭН: Ночью видно?",
                "0:18 АРТУР: Через пятнадцать — да.", "0:20 ДЭН: Самый тупой вопрос?",
                "0:22 АРТУР: «А снять можно будет?»", "0:24 ДЭН: А можно?", "0:26 АРТУР: …Следующий.",
                "      ПЛАШКА: Задай свой вопрос в комментах"],
         shot_list=["Статичный кадр, Артур работает ракелем", "Вопросы — текстом на экране",
                    "Финальная пара — крупный план"],
         sound="Дэн за кадром на отдельный микрофон, ритм 2–3 с на пару", caption="Какой вопрос задать в следующем выпуске?",
         why="Пулемёт закрывает сразу 5 болей из комментариев и провоцирует новые вопросы"),
    dict(title="Реклама не получилась", archetype="А4 Закулисье съёмки", duration="35 с", cast="бокс, свет · все трое",
         screen_text="СНИМАЕМ РЕКЛАМУ. ДУБЛЬ 7",
         lines=["0:00 ДЭН: Тестим новый формат. Мотор.", "0:02 АРТУР: Тонировка… от пяти тысяч…",
                "0:04 ДЭН: Живее!", "      [склейка]", "0:06 КАМИЛЛА: Стильно и… что там дальше?",
                "0:09 ДЭН: Честно!", "0:10 КАМИЛЛА: Честно — не помню.", "      [склейка]",
                "0:13 АРТУР: Гарантия год. Всё.", "0:15 ДЭН: Стоп, снято.", "0:17 КАМИЛЛА: Это вся реклама?",
                "0:19 АРТУР: Зато честно.", "      ПЛАШКА: ХАМ AUTO · Менделеева 137к1"],
         shot_list=["Хлопушка/телефон с «дубль 7»", "Неудачные дубли с джамп-катами",
                    "Общий план команды", "Финал: Артур уходит работать"],
         sound="Живой звук, без музыки до плашки", caption="Лучшая реклама, которую мы смогли снять",
         why="Самоирония продаёт без рекламы, знакомит с героями"),
    dict(title="Причина в конце", archetype="А5 Экспертный монолог с приманкой", duration="40 с",
         cast="бокс · Артур", screen_text="ПОЧЕМУ ПЛЁНКА ПУЗЫРИТСЯ — В КОНЦЕ",
         lines=["0:00 АРТУР: Почему у соседа пузыри — скажу в конце.", "0:03 АРТУР: Стекло моем дважды.",
                "0:06 АРТУР: Раствор — не вода из-под крана.", "0:09 АРТУР: Раскрой по стеклу, не на глаз.",
                "0:13 АРТУР: Выгонка — от центра к краю.", "0:17 АРТУР: Сушка — сутки стекло не опускать.",
                "0:21 АРТУР: А пузыри у соседа…", "0:23 АРТУР: …потому что клеил сосед.",
                "      ПЛАШКА: Гарантия год · пузыри переклеим бесплатно"],
         shot_list=["Крупно: мойка стекла", "Раствор в пульверизаторе", "Раскрой ножом",
                    "Ракель, выгонка", "Финал: взгляд в камеру"],
         sound="Петличка + звук ракеля, музыка тихо", caption="Сохрани, чтобы проверить мастера",
         why="Приманка держит досмотр, советы дают сохранения"),
]


def _generate_templates(n: int) -> list[ContentIdea]:
    picked = random.sample(TEMPLATES, k=min(n, len(TEMPLATES)))
    hashtags = BASE_HASHTAGS + ["#тонировкастекол", "#автоуфа"]
    return [ContentIdea(**t, hashtags=hashtags) for t in picked]


# ---------------------------------------------------------------- оценки

def remember_ideas(ideas: list[ContentIdea]) -> list[str]:
    """Сохраняет выданные идеи и возвращает их короткие id для кнопок 👍/👎."""
    stored = (load_cached(LAST_IDEAS_FILE) or {}).get("ideas", {})
    ids = []
    for idea in ideas:
        idea_id = uuid.uuid4().hex[:8]
        stored[idea_id] = idea.model_dump()
        ids.append(idea_id)
    stored = dict(list(stored.items())[-100:])  # храним последние 100
    LAST_IDEAS_FILE.write_text(json.dumps({"ideas": stored}, ensure_ascii=False, indent=2), encoding="utf-8")
    return ids


def save_feedback(idea_id: str, vote: str) -> bool:
    idea = (load_cached(LAST_IDEAS_FILE) or {}).get("ideas", {}).get(idea_id)
    if idea is None:
        return False
    data = load_cached(FEEDBACK_FILE) or {"items": []}
    data["items"] = [i for i in data["items"] if i.get("id") != idea_id]
    data["items"].append({"id": idea_id, "vote": vote, "idea": idea,
                          "at": datetime.now(timezone.utc).isoformat()})
    data["items"] = data["items"][-200:]
    FEEDBACK_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return True


# ---------------------------------------------------------------- вывод

def format_idea(i: int, idea: ContentIdea) -> str:
    lines = "\n".join(esc(line) for line in idea.lines)
    shots = "\n".join(f"• {esc(s)}" for s in idea.shot_list)
    return (
        f"<b>{i}. {esc(idea.title)}</b>\n"
        f"{esc(idea.archetype)} · {esc(idea.duration)} · {esc(idea.cast)}\n\n"
        f"🎣 На экране: <b>{esc(idea.screen_text)}</b>\n\n"
        f"<pre>{lines}</pre>\n"
        f"🎥 Шот-лист:\n{shots}\n"
        f"🔊 {esc(idea.sound)}\n\n"
        f"✍️ Подпись: {esc(idea.caption)}\n"
        f"{' '.join(idea.hashtags)}\n\n"
        f"🧠 <i>{esc(idea.why)}</i>"
    )


def header(title: str) -> str:
    mode = "" if settings.llm_enabled else (
        "\n⚠️ <i>Шаблонный режим: без ANTHROPIC_API_KEY бот показывает заготовки. "
        "Чтобы Claude писал новые сценарии под ваши тренды и вкус — добавьте ключ в .env.</i>"
    )
    return f"<b>{title}</b>\n{datetime.now():%d.%m.%Y}{mode}\n\nОценивайте сценарии 👍/👎 — бот учтёт это в следующих."
