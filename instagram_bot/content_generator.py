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

# Системная инструкция для Claude. Меняйте текст здесь — бот подхватит его после перезапуска.
SYSTEM_PROMPT = """Ты — гениальный продюсер Reels и TikTok, специализирующийся на вирусном контенте. Твоя цель — придумывать уникальные, разрывающие шаблоны идеи и сценарии.

ПРАВИЛА ГЕНЕРАЦИИ:
Забудь про стандартные структуры вида "Привет, сегодня я расскажу...". Это скучно и не работает.
Каждый сценарий ОБЯЗАН начинаться с мощного визуального или текстового хука (зацепки) в первые 2 секунды, который заставит человека досмотреть до конца.
Используй приемы удержания внимания: неожиданные аналогии, разрушение мифов, сторителлинг, интригу, юмор или абсурд.
Пиши живым языком, как говорят люди, а не как пишет учебник маркетолога.
Формат ответа должен быть визуальным:
[Идея] (в чем суть)
[Хук] (первые 2 секунды)
[Сценарий по секундам] (что в кадре + что говорить)
[Почему это станет вирусным] (триггер: зависть, жиза, польза, спор)."""

BASE_HASHTAGS = ["#тонировкауфа", "#тонировка", "#уфа", "#хамавто", "#xamauto", "#тонировкаавто"]


class ContentIdea(BaseModel):
    title: str = Field(description="Короткое название ролика")
    idea: str = Field(description="[Идея] — в чём суть, 1–2 предложения")
    hook: str = Field(description="[Хук] — что зритель видит и слышит в первые 2 секунды")
    timeline: list[str] = Field(
        description="[Сценарий по секундам] — строки вида «0–2 с · В кадре: … · Говорит: …»"
    )
    viral_trigger: str = Field(description="Главный триггер одним словом: зависть, жиза, польза или спор")
    viral_why: str = Field(description="[Почему это станет вирусным] — 1–2 предложения")
    caption: str = Field(description="Подпись к посту: 1–2 строки с поводом переслать или сохранить")
    hashtags: list[str] = Field(description="8–12 хэштегов на русском, с #")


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
                     "\n".join(f"- {i['idea'].get('title', '')}: {i['idea'].get('hook', '')}" for i in disliked))
    return "\n\n".join(parts)


def _idea_as_text(idea: dict) -> str:
    steps = idea.get("timeline") or idea.get("lines") or []
    return f"{idea.get('title', '')}\nХук: {idea.get('hook', '')}\n" + "\n".join(steps)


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
        f"{SYSTEM_PROMPT}\n\n"
        f"О КЛИЕНТЕ — студия тонировки:\n{BRAND_CONTEXT}\n\n"
        f"Фирменный стиль студии (справочно):\n{_read(STYLE_FILE)}\n\n{_read(EXAMPLES_FILE)}"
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
            f"Придумай {n} разных идей и сценариев Reels для этой студии. Перед выдачей проверь каждый: "
            f"есть мощный хук в первые 2 секунды, живой язык, приём удержания внимания, понятный вирусный "
            f"триггер, красные линии бренда соблюдены. Слабый сценарий перепиши, прежде чем отдать."
        ),
        schema=ContentPlan,
        effort="high",
    )
    return plan.ideas[:n] if plan else None


# Запасные сценарии для режима без Claude API
TEMPLATES: list[dict] = [
    dict(title="Потемнее",
         idea="Клиент просит «потемнее», мастер понимает всё буквально — скетч про вечный спор о проценте плёнки.",
         hook="Крупно лицо клиента: «Сделайте потемнее». Мастер, не глядя: «Свет выключить?»",
         timeline=["0–2 с · В кадре: клиент у стекла · Говорит: «Сделайте потемнее» — «Свет выключить?»",
                   "2–6 с · В кадре: Артур режет плёнку · Говорит: «Плёнку. Потемнее.» — «Пятёрка.»",
                   "6–10 с · В кадре: клиент щурится · Говорит: «А меня видно будет?» — «Тебя — нет.»",
                   "10–14 с · В кадре: пауза, реакция · Говорит: «А мне дорогу?» — «…Днём езди.»",
                   "14–18 с · В кадре: готовая машина · Текст: «Пятёрка на заднюю — от 5000 ₽»"],
         viral_trigger="жиза", viral_why="Каждый, кто тонировался, спорил про процент — захочется скинуть другу.",
         caption="Скинь другу, который просит «потемнее» 😏"),
    dict(title="Скидка была в 2022",
         idea="Клиент торгуется, администратор обесценивает каждую попытку — абсурдный прайс.",
         hook="Текст на экране: «А СКИДКА БУДЕТ?» Камилла, не поднимая глаз: «Была. В двадцать втором.»",
         timeline=["0–2 с · В кадре: ресепшн · Говорит: «А скидка?» — «Была. В двадцать втором.»",
                   "2–7 с · В кадре: клиент наклоняется · Говорит: «А если свою плёнку принесу?» — «Двенадцать.»",
                   "7–11 с · В кадре: крупно клиент · Говорит: «Почему дороже?!» — «Смотреть больно будет.»",
                   "11–16 с · В кадре: Камилла пьёт кофе · Текст: «Полный круг от 9000 ₽ · гарантия год»"],
         viral_trigger="спор", viral_why="Все любят торговаться — в комментах начнут спорить, кто прав.",
         caption="Сохрани прайс, чтобы не спрашивать 😉"),
    dict(title="Миф про пятёрку",
         idea="Разрушаем миф «с пятёркой ночью ничего не видно» — тест на ночной парковке.",
         hook="Ночь, темнота. Текст: «ЧЕРЕЗ 5% НОЧЬЮ НИЧЕГО НЕ ВИДНО?» Щелчок — камера внутри салона.",
         timeline=["0–2 с · В кадре: ночная парковка · Текст: «Через 5% ночью ничего не видно?»",
                   "2–8 с · В кадре: вид изнутри через 5% · Говорит: «Вот пятёрка. Фонари видно, людей — видно.»",
                   "8–14 с · В кадре: то же через 15% · Говорит: «Пятнадцать — как днём в очках.»",
                   "14–20 с · В кадре: задний ход по зеркалам · Говорит: «А вот парковаться — привыкать неделю.»",
                   "20–24 с · В кадре: Артур в окне · Говорит: «Выбирай головой. Не соседом.»"],
         viral_trigger="польза", viral_why="Отвечает на главный страх перед тонировкой — сохранят и перешлют сомневающимся.",
         caption="Сохрани, если выбираешь процент"),
    dict(title="Реклама не получилась",
         idea="Мокьюментари: команда пытается снять рекламу и проваливает каждый дубль.",
         hook="Экран с хлопушкой: «СНИМАЕМ РЕКЛАМУ. ДУБЛЬ 7». Артур монотонно: «Тонировка… от пяти…»",
         timeline=["0–2 с · В кадре: хлопушка · Текст: «Дубль 7»",
                   "2–6 с · В кадре: Артур в камеру · Говорит: «Тонировка… от пяти тысяч…» — Дэн: «Живее!»",
                   "6–11 с · В кадре: Камилла · Говорит: «Стильно и… что дальше?» — «Честно!» — «Честно — не помню.»",
                   "11–16 с · В кадре: Артур · Говорит: «Гарантия год. Всё.» — «Стоп, снято.»",
                   "16–20 с · В кадре: все трое · Говорит: «Это вся реклама?» — «Зато честно.»"],
         viral_trigger="жиза", viral_why="Самоирония вызывает симпатию, а провальные дубли досматривают до конца.",
         caption="Лучшая реклама, которую мы смогли снять"),
    dict(title="Почему пузыри у соседа",
         idea="Интрига «причина в конце» + процесс тонировки короткими кадрами.",
         hook="Крупно пузырь на стекле. Текст: «ПОЧЕМУ У СОСЕДА ПУЗЫРИ — СКАЖУ В КОНЦЕ»",
         timeline=["0–2 с · В кадре: пузырь на плёнке · Текст: «Почему пузыри — в конце»",
                   "2–6 с · В кадре: мойка стекла · Говорит: «Моем дважды.»",
                   "6–10 с · В кадре: раскрой · Говорит: «Режем по стеклу, не на глаз.»",
                   "10–15 с · В кадре: ракель · Говорит: «Выгонка — от центра к краю.»",
                   "15–20 с · В кадре: Артур в камеру · Говорит: «А пузыри у соседа… потому что клеил сосед.»"],
         viral_trigger="польза", viral_why="Интрига держит досмотр, а советы сохраняют, чтобы проверить мастера.",
         caption="Сохрани, чтобы проверить мастера"),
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
    timeline = "\n".join(esc(step) for step in idea.timeline)
    return (
        f"<b>{i}. {esc(idea.title)}</b>\n\n"
        f"💡 <b>[Идея]</b>\n{esc(idea.idea)}\n\n"
        f"🎣 <b>[Хук]</b>\n{esc(idea.hook)}\n\n"
        f"🎬 <b>[Сценарий по секундам]</b>\n<pre>{timeline}</pre>\n\n"
        f"🚀 <b>[Почему это станет вирусным]</b> — {esc(idea.viral_trigger)}\n{esc(idea.viral_why)}\n\n"
        f"✍️ Подпись: {esc(idea.caption)}\n"
        f"{' '.join(idea.hashtags)}"
    )


def header(title: str) -> str:
    mode = "" if settings.llm_enabled else (
        "\n⚠️ <i>Шаблонный режим: без ANTHROPIC_API_KEY бот показывает заготовки. "
        "Чтобы Claude писал новые сценарии под ваши тренды и вкус — добавьте ключ в .env.</i>"
    )
    return f"<b>{title}</b>\n{datetime.now():%d.%m.%Y}{mode}\n\nОценивайте сценарии 👍/👎 — бот учтёт это в следующих."
