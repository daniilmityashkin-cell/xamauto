"""Telegram-бот управления продвижением ХАМ AUTO в Instagram.

Запуск:  python bot.py
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.exceptions import TelegramUnauthorizedError
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    CallbackQuery,
    FSInputFile,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
)
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

import analytics
import content_generator as cg
import instagram_parser as ip
from config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("bot")

BTN_TRENDS = "🔥 Собрать тренды"
BTN_COMMENTS = "💬 Спарсить комментарии"
BTN_PLAN = "💡 Сгенерировать контент-план"
BTN_ANALYTICS = "📊 Скачать аналитику"

MENU = ReplyKeyboardMarkup(
    keyboard=[
        [KeyboardButton(text=BTN_TRENDS), KeyboardButton(text=BTN_COMMENTS)],
        [KeyboardButton(text=BTN_PLAN), KeyboardButton(text=BTN_ANALYTICS)],
    ],
    resize_keyboard=True,
)

router = Router()
# Бот отвечает только администраторам из ADMIN_CHAT_IDS
router.message.filter(F.from_user.id.in_(settings.admin_ids))
router.callback_query.filter(F.from_user.id.in_(settings.admin_ids))

# Одна тяжёлая задача за раз, чтобы не злить Instagram параллельными запросами
busy = asyncio.Lock()


async def send_long(message: Message, text: str) -> None:
    """Telegram ограничивает сообщение 4096 символами — режем по строкам."""
    chunk = ""
    for line in text.split("\n"):
        if len(chunk) + len(line) + 1 > 4000:
            await message.answer(chunk, disable_web_page_preview=True)
            chunk = ""
        chunk += line + "\n"
    if chunk.strip():
        await message.answer(chunk, disable_web_page_preview=True)


async def run_heavy(message: Message, status: str, func, *args):
    """Выполняет блокирующую функцию в потоке с сообщением «подождите»."""
    if busy.locked():
        await message.answer("⏳ Уже выполняю другую задачу, подождите немного.")
        return None
    async with busy:
        note = await message.answer(status)
        try:
            return await asyncio.to_thread(func, *args)
        except ip.InstagramError as e:
            await message.answer(f"⚠️ {ip.esc(str(e))}")
        except Exception:
            log.exception("Ошибка в задаче %s", getattr(func, "__name__", func))
            await message.answer("❌ Что-то пошло не так. Подробности в логах бота.")
        finally:
            await note.delete()
    return None


# ---------------------------------------------------------------- команды

@router.message(CommandStart())
@router.message(Command("help"))
async def cmd_start(message: Message) -> None:
    llm = "Claude API ✅" if settings.llm_enabled else "ключевые слова и шаблоны (ANTHROPIC_API_KEY не задан)"
    await message.answer(
        "Привет! Я бот продвижения <b>ХАМ AUTO</b> в Instagram.\n\n"
        f"{BTN_TRENDS} — посты конкурентов с аномально высокими просмотрами/лайками\n"
        f"{BTN_COMMENTS} — что спрашивают и какие боли у аудитории\n"
        f"{BTN_PLAN} — 5 готовых тем с планом и хэштегами\n"
        f"{BTN_ANALYTICS} — статистика @{settings.my_instagram} в Excel\n\n"
        f"Конкуренты: {', '.join('@' + c for c in settings.competitors) or 'не заданы'}\n"
        f"Анализ: {llm}\n"
        f"Идеи приходят каждый день в {settings.daily_ideas_time} ({settings.timezone}).",
        reply_markup=MENU,
    )


@router.message(F.text == BTN_TRENDS)
@router.message(Command("trends"))
async def on_trends(message: Message) -> None:
    result = await run_heavy(message, "🔎 Смотрю последние посты конкурентов… Это займёт 1–3 минуты.",
                             ip.find_trends)
    if result:
        await send_long(message, ip.format_trends(result))


@router.message(F.text == BTN_COMMENTS)
@router.message(Command("comments"))
async def on_comments(message: Message) -> None:
    buttons = [[InlineKeyboardButton(text=f"@{c}", callback_data=f"comments:{c}")]
               for c in settings.competitors]
    buttons.append([InlineKeyboardButton(text="📋 Все конкуренты", callback_data="comments:*")])
    buttons.append([InlineKeyboardButton(text=f"🏠 Мой профиль @{settings.my_instagram}",
                                         callback_data=f"comments:{settings.my_instagram}")])
    await message.answer("Чьи комментарии разобрать?",
                         reply_markup=InlineKeyboardMarkup(inline_keyboard=buttons))


@router.callback_query(F.data.startswith("comments:"))
async def on_comments_pick(callback: CallbackQuery) -> None:
    await callback.answer()
    target = callback.data.split(":", 1)[1]
    accounts = settings.competitors if target == "*" else [target]
    message = callback.message

    reports = []
    for account in accounts:
        fetched = await run_heavy(message, f"📥 Выгружаю комментарии @{account}…", ip.fetch_comments, account)
        if not fetched:
            continue
        post, comments = fetched
        report = await ip.analyze_comments(comments)
        reports.append({"account": account, "post": post, "report": report})
        await send_long(message, ip.format_pains(account, post, len(comments), report))
    if reports:
        ip.save_pains(reports)
        await message.answer("✅ Боли сохранены — они будут учтены в контент-плане.")


@router.message(F.text == BTN_PLAN)
@router.message(Command("plan"))
async def on_plan(message: Message) -> None:
    note = await message.answer("✍️ Пишу сценарии на основе трендов, болей аудитории и ваших оценок… (до минуты)")
    try:
        ideas = await cg.generate_ideas()
    finally:
        await note.delete()
    if not (ip.load_cached(ip.TRENDS_FILE) or ip.load_cached(ip.PAINS_FILE)):
        await message.answer("ℹ️ Трендов и комментариев ещё нет — идеи общие. "
                             "Нажмите «Собрать тренды» и «Спарсить комментарии» для точных идей.")
    await send_ideas(message.bot, message.chat.id, ideas, "💡 Сценарии Reels")


async def send_ideas(bot: Bot, chat_id: int, ideas: list, title: str) -> None:
    """Отправляет сценарии по одному, под каждым — кнопки оценки."""
    await bot.send_message(chat_id, cg.header(title))
    for i, (idea, idea_id) in enumerate(zip(ideas, cg.remember_ideas(ideas)), 1):
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="👍 Снимаем", callback_data=f"fb:up:{idea_id}"),
            InlineKeyboardButton(text="👎 Мимо", callback_data=f"fb:down:{idea_id}"),
        ]])
        await bot.send_message(chat_id, cg.format_idea(i, idea), reply_markup=kb)


@router.callback_query(F.data.startswith("fb:"))
async def on_feedback(callback: CallbackQuery) -> None:
    _, vote, idea_id = callback.data.split(":", 2)
    if cg.save_feedback(idea_id, vote):
        await callback.answer("Запомнил 👍 — буду писать в этом духе" if vote == "up"
                              else "Запомнил 👎 — так больше не пишу")
        await callback.message.edit_reply_markup(reply_markup=None)
    else:
        await callback.answer("Этот сценарий уже устарел", show_alert=True)


@router.message(F.text == BTN_ANALYTICS)
@router.message(Command("analytics"))
async def on_analytics(message: Message) -> None:
    stats = await run_heavy(message, f"📊 Собираю статистику @{settings.my_instagram}…", analytics.collect_stats)
    if not stats:
        return
    path = await asyncio.to_thread(analytics.build_excel, stats)
    await message.answer(analytics.format_summary(stats["info"]))
    await message.answer_document(FSInputFile(path), caption="Отчёт по Instagram")


@router.message()
async def fallback(message: Message) -> None:
    await message.answer("Выберите действие в меню 👇", reply_markup=MENU)


# ---------------------------------------------------------------- расписание

async def send_daily_ideas(bot: Bot) -> None:
    """Каждый день: обновляем тренды (если устарели) и присылаем 5 идей."""
    cached = ip.load_cached(ip.TRENDS_FILE)
    stale = True
    if cached:
        age = datetime.now(timezone.utc) - datetime.fromisoformat(cached["collected_at"])
        stale = age.total_seconds() > 20 * 3600
    if stale and settings.competitors and not busy.locked():
        async with busy:
            try:
                await asyncio.to_thread(ip.find_trends)
            except Exception as e:  # тренды — не критично, идеи всё равно отправим
                log.warning("Не удалось обновить тренды для рассылки: %s", e)

    ideas = await cg.generate_ideas()
    for chat_id in settings.admin_ids:
        try:
            await send_ideas(bot, chat_id, ideas, "☀️ Сценарии на сегодня")
        except Exception:
            log.exception("Не удалось отправить идеи в чат %s", chat_id)


async def main() -> None:
    if not settings.bot_token:
        raise SystemExit("Заполните TELEGRAM_BOT_TOKEN в файле .env")
    if not settings.admin_ids:
        raise SystemExit("Заполните ADMIN_CHAT_IDS в файле .env (ваш Telegram ID, узнать у @userinfobot)")

    bot = Bot(settings.bot_token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    try:
        me = await bot.get_me()
    except TelegramUnauthorizedError:
        await bot.session.close()
        raise SystemExit(
            "Telegram не принял TELEGRAM_BOT_TOKEN. Возьмите актуальный токен у @BotFather, "
            "вставьте его в .env, сохраните файл и запустите бота заново."
        )
    if me.id in settings.admin_ids:
        log.warning("В ADMIN_CHAT_IDS указан ID самого бота (%s) — нужен ваш личный ID из @userinfobot", me.id)
    log.info("Подключён бот @%s", me.username)
    dp = Dispatcher()
    dp.include_router(router)

    hour, minute = (int(x) for x in settings.daily_ideas_time.split(":"))
    scheduler = AsyncIOScheduler(timezone=settings.timezone)
    scheduler.add_job(send_daily_ideas, CronTrigger(hour=hour, minute=minute), args=[bot],
                      id="daily_ideas", misfire_grace_time=3600)
    scheduler.start()

    log.info("Бот запущен. Ежедневные идеи в %s (%s)", settings.daily_ideas_time, settings.timezone)
    try:
        await dp.start_polling(bot)
    finally:
        scheduler.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
