"""Настройки проекта: читаются из файла .env."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(exist_ok=True)

load_dotenv(BASE_DIR / ".env")


def _list(name: str) -> list[str]:
    raw = os.getenv(name, "")
    return [x.strip().lstrip("@") for x in raw.split(",") if x.strip()]


@dataclass(frozen=True)
class Settings:
    bot_token: str = os.getenv("TELEGRAM_BOT_TOKEN", "")
    admin_ids: list[int] = field(
        default_factory=lambda: [int(x) for x in _list("ADMIN_CHAT_IDS") if x.lstrip("-").isdigit()]
    )

    ig_login: str = os.getenv("INSTAGRAM_LOGIN", "")
    ig_password: str = os.getenv("INSTAGRAM_PASSWORD", "")
    my_instagram: str = os.getenv("MY_INSTAGRAM", "xam_auto_ufa").lstrip("@")
    competitors: list[str] = field(default_factory=lambda: _list("COMPETITORS"))

    ig_graph_token: str = os.getenv("IG_GRAPH_TOKEN", "")
    ig_user_id: str = os.getenv("IG_USER_ID", "")
    graph_api_version: str = os.getenv("GRAPH_API_VERSION", "v23.0")

    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "")
    claude_model: str = os.getenv("CLAUDE_MODEL", "claude-opus-5-5")

    timezone: str = os.getenv("TIMEZONE", "Asia/Yekaterinburg")
    daily_ideas_time: str = os.getenv("DAILY_IDEAS_TIME", "10:00")
    posts_per_competitor: int = int(os.getenv("POSTS_PER_COMPETITOR", "20"))
    anomaly_factor: float = float(os.getenv("ANOMALY_FACTOR", "2.0"))
    comments_limit: int = int(os.getenv("COMMENTS_LIMIT", "50"))

    @property
    def llm_enabled(self) -> bool:
        return bool(self.anthropic_api_key)

    @property
    def graph_enabled(self) -> bool:
        return bool(self.ig_graph_token and self.ig_user_id)


settings = Settings()

# Контекст бренда для генерации контента (из brand/brand.json основного репозитория)
BRAND_CONTEXT = """
Студия: ХАМ AUTO (XAM AUTO), тонировка автомобилей, г. Уфа, ул. Менделеева 137к1.
Слоган: «Стильно и честно». Работаем ежедневно 08:00–23:00. Гарантия 1 год.
Услуги: полный круг от 9000 ₽, задняя полусфера от 5000 ₽, передняя полусфера от 4000 ₽,
боковые стёкла от 2000 ₽, плёнка на фары 3500 ₽. Плёнки: 5%, 15%, 35%, 75%.
Аудитория: мужчины 18–40, Уфа.
Герои роликов: Артур — мастер тонировки (невозмутимый, отвечает коротко и цифрами);
Камилла — мастер по коже и салону (прямая, раздражается на Артура);
Дэн — оператор, за кадром.
Стиль: дерзкий, диалоговый, с юмором; визуал только монохром.
Красные линии: без мата; не называть конкурентов; не шутить про уход от ДПС;
не обещать замер тауметром и бронеплёнку (этого сейчас нет).
""".strip()
