"""Тонкая обёртка над Claude API: запрос → проверенный pydantic-объект.

Если ANTHROPIC_API_KEY не задан или запрос не удался, функции возвращают None,
и вызывающий модуль переключается на анализ по ключевым словам / шаблоны.
"""
from __future__ import annotations

import logging
from typing import TypeVar

import anthropic
from pydantic import BaseModel

from config import settings

log = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

_client: anthropic.AsyncAnthropic | None = None


def _get_client() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
    return _client


async def ask_structured(system: str, prompt: str, schema: type[T], effort: str = "medium") -> T | None:
    """Отправляет запрос и возвращает ответ, провалидированный по схеме `schema`."""
    if not settings.llm_enabled:
        return None
    try:
        response = await _get_client().beta.messages.parse(
            model=settings.claude_model,
            max_tokens=16000,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_format=schema,
            output_config={"effort": effort},
            # Если модель откажется отвечать, API сам повторит запрос на запасной модели
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.RateLimitError:
        log.warning("Claude API: превышен лимит запросов, используем запасной режим")
        return None
    except anthropic.APIStatusError as e:
        log.warning("Claude API вернул ошибку %s: %s", e.status_code, e.message)
        return None
    except anthropic.APIConnectionError:
        log.warning("Claude API недоступен (нет соединения)")
        return None

    if response.stop_reason == "refusal" or response.parsed_output is None:
        log.warning("Claude не вернул результат (stop_reason=%s)", response.stop_reason)
        return None
    return response.parsed_output
