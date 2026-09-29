"""Генерация 5 тем для постов/Reels на основе трендов и болей аудитории."""
from __future__ import annotations

import random
from datetime import datetime

from pydantic import BaseModel, Field

from config import BRAND_CONTEXT, settings
from instagram_parser import PAINS_FILE, TRENDS_FILE, esc, load_cached

BASE_HASHTAGS = ["#тонировкауфа", "#тонировка", "#уфа", "#хамавто", "#xamauto", "#тонировкаавто"]


class ContentIdea(BaseModel):
    title: str = Field(description="Тема ролика/поста")
    format: str = Field(description="Формат: Reels-скетч, Reels-эксперт, закулисье, карусель, сторис и т.п.")
    hook: str = Field(description="Первая фраза или текст на экране в первые 2 секунды")
    script: list[str] = Field(description="Краткий сценарий: 3–6 шагов/кадров")
    cta: str = Field(description="Призыв к действию в конце")
    hashtags: list[str] = Field(description="8–12 хэштегов на русском, с #")
    why: str = Field(description="На какой тренд или боль аудитории опирается идея")


class ContentPlan(BaseModel):
    ideas: list[ContentIdea] = Field(description="Ровно 5 идей")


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


async def generate_ideas(n: int = 5) -> list[ContentIdea]:
    trends, pains = _collect_context()
    ideas = None
    if settings.llm_enabled:
        ideas = await _generate_llm(trends, pains, n)
    return ideas or _generate_templates(pains, n)


async def _generate_llm(trends: list[dict], pains: list[dict], n: int) -> list[ContentIdea] | None:
    from llm import ask_structured

    trends_txt = "\n".join(
        f"- @{t['account']}: {'Reels' if t['is_reel'] else 'пост'}, ×{t['score']} к медиане, "
        f"подпись: {t['caption'][:200]!r}"
        for t in trends
    ) or "нет данных"
    pains_txt = "\n".join(f"- {p['topic']} ({p['count']} упоминаний), пример: {p['example']!r}"
                          for p in pains[:10]) or "нет данных"

    plan = await ask_structured(
        system=f"Ты SMM-стратег и сценарист коротких видео для студии тонировки.\n\n{BRAND_CONTEXT}",
        prompt=(
            f"Сегодня {datetime.now():%d.%m.%Y}.\n\n"
            f"Посты конкурентов, которые «выстрелили» (используй только механику и тему, "
            f"не упоминай конкурентов):\n{trends_txt}\n\n"
            f"Вопросы и боли аудитории из комментариев:\n{pains_txt}\n\n"
            f"Придумай {n} готовых тем для постов/Reels ХАМ AUTO. Каждая идея должна закрывать "
            f"реальную боль или повторять механику тренда в нашем стиле. Соблюдай красные линии бренда."
        ),
        schema=ContentPlan,
    )
    return plan.ideas[:n] if plan else None


# Шаблоны для режима без LLM: тема боли → готовая идея
TEMPLATES: dict[str, dict] = {
    "Цена / сколько стоит": dict(
        title="Абсурдный прайс: за что на самом деле платит клиент",
        format="Reels-скетч", hook="«Девять тысяч за плёнку?!» — «Нет. За то, что её не видно.»",
        script=["Клиент возмущается ценой полного круга", "Артур молча показывает: мойка, раскрой, сушка — цифрами",
                "Камилла закатывает глаза", "Финал: готовая машина, клиент молчит"],
        cta="Прайс в закрепе, считаем стоимость в директ за 5 минут"),
    "Законность, ГОСТ, штрафы, ДПС": dict(
        title="Что по ГОСТу можно клеить на передние стёкла",
        format="Reels-эксперт", hook="«Передние — не темнее 70%. Остальное — как хотите.»",
        script=["Артур у машины, коротко: требования к светопропускаемости", "Какие стёкла можно тонировать без ограничений",
                "Какие плёнки подойдут на передние", "Итог одной фразой"],
        cta="Сохрани, чтобы не спорить в курилке"),
    "Светопропускаемость / какой % выбрать": dict(
        title="5%, 15%, 35%, 75% — как выглядит каждая плёнка",
        format="Reels-сравнение", hook="«Выбери свой процент за 10 секунд»",
        script=["Четыре одинаковых стекла с разной плёнкой", "Вид снаружи днём", "Вид изнутри", "Артур называет свой выбор"],
        cta="Напиши в комментариях свой процент"),
    "Видимость ночью и безопасность": dict(
        title="Тест: как видно из салона ночью через 5% и 15%",
        format="Reels-тест", hook="«Ночью через пятёрку видно? Проверяем.»",
        script=["Ночная парковка, камера изнутри", "Сравнение с открытым окном", "Зеркала и задний ход", "Честный вывод"],
        cta="Сомневаешься в проценте — приезжай, покажем вживую"),
    "Качество: пузыри, отслоение, пыль": dict(
        title="Откуда берутся пузыри и почему у нас их нет",
        format="Закулисье", hook="«Вот так клеить нельзя.»",
        script=["Крупно: мойка и обезжиривание стекла", "Раскрой по лекалу", "Выгонка воды", "Финальный осмотр с фонарём"],
        cta="Гарантия 1 год — пузыри переклеим бесплатно"),
    "Гарантия и срок службы плёнки": dict(
        title="Сколько живёт тонировка и что убивает её быстрее",
        format="Reels-эксперт", hook="«Три ошибки, после которых плёнку придётся менять»",
        script=["Опустил стекло в первые дни", "Мыл абразивом", "Клеил в гараже", "Как правильно"],
        cta="Сохрани памятку после тонировки"),
    "Жара и солнце в салоне": dict(
        title="Тепловизор: салон с тонировкой и без",
        format="Reels-эксперимент", hook="«+15 градусов разницы. Смотри.»",
        script=["Две машины на солнце", "Замер температуры руля и сидений", "Реакция Камиллы на горячую кожу", "Вывод"],
        cta="Запишись до жары — окна в графике есть"),
    "Запись, адрес, график": dict(
        title="Как до нас доехать и записаться за 30 секунд",
        format="Сторис + Reels", hook="«Менделеева 137к1. Второй этаж. Заблудиться невозможно.»",
        script=["Дорога от въезда до бокса от первого лица", "Работаем 08:00–23:00", "Запись через директ/Telegram"],
        cta="Пиши «ХОЧУ» в директ — подберём время"),
}

GENERIC = [
    dict(title="Пулемёт вопросов мастеру тонировки", format="Reels-пулемёт",
         hook="«10 вопросов — 10 ответов. Время пошло.»",
         script=["Дэн за кадром быстро задаёт вопросы", "Артур отвечает одним словом или цифрой", "Последний вопрос — с подвохом"],
         cta="Какой вопрос задать в следующем выпуске?"),
    dict(title="До / после: тонировка за один день", format="Reels-showcase",
         hook="«Утром — аквариум. Вечером — вот.»",
         script=["Машина до", "Таймлапс работы", "Выезд из бокса", "Медленный проход камерой"],
         cta="Хочешь так же — пиши в директ"),
    dict(title="Артур vs Камилла: кто быстрее", format="Reels-скетч",
         hook="«Спорим, я закончу раньше?»",
         script=["Спор на кофе", "Параллельный монтаж работы", "Неожиданный финал"],
         cta="Ставь 🔥 если болеешь за Артура"),
    dict(title="Разбор фото подписчика: что не так с его тонировкой", format="Карусель",
         hook="«Прислали на разбор. Больно смотреть.»",
         script=["Фото проблемы", "Три ошибки", "Как должно быть", "Сколько стоит исправить"],
         cta="Присылай своё фото в директ — разберём"),
]


def _generate_templates(pains: list[dict], n: int) -> list[ContentIdea]:
    picked: list[tuple[dict, str]] = []
    for p in pains:
        if p["topic"] in TEMPLATES and len(picked) < n:
            picked.append((TEMPLATES[p["topic"]], f"Боль из комментариев: «{p['topic']}» ({p['count']} упоминаний)"))
    rest = [t for t in list(TEMPLATES.values()) + GENERIC if all(t is not x for x, _ in picked)]
    random.shuffle(rest)
    for t in rest[: n - len(picked)]:
        picked.append((t, "Вечнозелёная тема для студии тонировки"))
    return [ContentIdea(**t, hashtags=BASE_HASHTAGS + ["#тонировкастекол", "#автоуфа"], why=why)
            for t, why in picked]


def format_ideas(ideas: list[ContentIdea], title: str = "💡 Контент-план: 5 идей") -> list[str]:
    """Возвращает список сообщений (по одному на идею + заголовок) для Telegram."""
    messages = [f"<b>{title}</b>\n{datetime.now():%d.%m.%Y}"]
    for i, idea in enumerate(ideas, 1):
        script = "\n".join(f"  {k}. {esc(s)}" for k, s in enumerate(idea.script, 1))
        messages.append(
            f"<b>{i}. {esc(idea.title)}</b>\n"
            f"📌 Формат: {esc(idea.format)}\n"
            f"🎣 Хук: {esc(idea.hook)}\n"
            f"🎬 Сценарий:\n{script}\n"
            f"📣 CTA: {esc(idea.cta)}\n"
            f"🧠 <i>{esc(idea.why)}</i>\n\n"
            f"{' '.join(idea.hashtags)}"
        )
    return messages
