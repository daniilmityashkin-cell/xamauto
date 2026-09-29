"""Аналитика своего профиля и выгрузка в Excel.

Источники данных:
* instaloader — подписчики, лайки, комментарии, просмотры Reels (работает всегда);
* Instagram Graph API (если заданы IG_GRAPH_TOKEN и IG_USER_ID) — настоящие охваты.
Без Graph API охват оценивается по просмотрам Reels; для фото он недоступен.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import requests
from openpyxl import load_workbook
from openpyxl.chart import LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from config import DATA_DIR, settings
from instagram_parser import get_profile, ig_lock, post_url, post_views, recent_posts

log = logging.getLogger(__name__)

HISTORY_FILE = DATA_DIR / "followers_history.csv"
POSTS_LIMIT = 30


# ---------------------------------------------------------------- Graph API

def _graph(path: str, **params) -> dict | None:
    url = f"https://graph.facebook.com/{settings.graph_api_version}/{path}"
    try:
        r = requests.get(url, params={**params, "access_token": settings.ig_graph_token}, timeout=20)
        r.raise_for_status()
        return r.json()
    except requests.RequestException as e:
        log.warning("Graph API %s: %s", path, e)
        return None


def graph_media_reach() -> dict[str, int]:
    """shortcode → охват поста (только при настроенном Graph API)."""
    if not settings.graph_enabled:
        return {}
    media = _graph(f"{settings.ig_user_id}/media", fields="id,permalink", limit=POSTS_LIMIT) or {}
    reach: dict[str, int] = {}
    for m in media.get("data", []):
        ins = _graph(f"{m['id']}/insights", metric="reach") or {}
        for item in ins.get("data", []):
            if item.get("name") == "reach" and item.get("values"):
                shortcode = m["permalink"].rstrip("/").split("/")[-1]
                reach[shortcode] = int(item["values"][0].get("value", 0))
    return reach


def graph_account_reach(days: int = 7) -> int | None:
    """Суммарный охват аккаунта за `days` дней (только Graph API)."""
    if not settings.graph_enabled:
        return None
    until = datetime.now(timezone.utc)
    since = until - timedelta(days=days)
    data = _graph(
        f"{settings.ig_user_id}/insights",
        metric="reach", period="day", metric_type="total_value",
        since=int(since.timestamp()), until=int(until.timestamp()),
    )
    try:
        return int(data["data"][0]["total_value"]["value"])
    except (TypeError, KeyError, IndexError, ValueError):
        return None


# ---------------------------------------------------------------- сбор

def collect_stats(username: str | None = None) -> dict:
    username = username or settings.my_instagram
    with ig_lock:
        profile = get_profile(username)
        followers = profile.followers
        posts = recent_posts(profile, POSTS_LIMIT)
        info = {
            "username": username,
            "full_name": profile.full_name,
            "followers": followers,
            "following": profile.followees,
            "posts_total": profile.mediacount,
        }
    reach_map = graph_media_reach()

    rows = []
    for p in posts:
        views = post_views(p)
        interactions = p.likes + p.comments
        reach = reach_map.get(p.shortcode)
        rows.append({
            "Дата": p.date_utc.replace(tzinfo=None),
            "Тип": "Reels" if p.is_video else ("Карусель" if p.typename == "GraphSidecar" else "Фото"),
            "Лайки": p.likes,
            "Комментарии": p.comments,
            "Просмотры": views or None,
            "Охват": reach if reach is not None else (views or None),
            "ER, %": round(interactions / followers * 100, 2) if followers else 0.0,
            "Подпись": (p.caption or "").replace("\n", " ")[:120],
            "Ссылка": post_url(p),
        })
    df = pd.DataFrame(rows)

    week_ago = datetime.now() - timedelta(days=7)
    week = df[df["Дата"] >= week_ago] if not df.empty else df
    top3 = week.sort_values("ER, %", ascending=False).head(3) if not week.empty else week

    history = _update_history(followers)
    info.update({
        "avg_er": round(df["ER, %"].mean(), 2) if not df.empty else 0.0,
        "avg_er_week": round(week["ER, %"].mean(), 2) if not week.empty else 0.0,
        "avg_likes": round(df["Лайки"].mean(), 1) if not df.empty else 0.0,
        "avg_comments": round(df["Комментарии"].mean(), 1) if not df.empty else 0.0,
        "posts_week": len(week),
        "reach_week": _week_reach(week),
        "reach_source": "Graph API" if settings.graph_enabled else "оценка по просмотрам Reels",
        "followers_delta_7d": _delta(history, 7),
    })
    return {"info": info, "posts": df, "top3": top3, "history": history}


def _week_reach(week: pd.DataFrame) -> int | str:
    if settings.graph_enabled:
        reach = graph_account_reach(7)
        if reach is not None:
            return reach
        return "нет данных Graph API"
    return int(week["Просмотры"].fillna(0).sum()) if not week.empty else 0


def _update_history(followers: int) -> pd.DataFrame:
    """Сохраняет число подписчиков раз в день, чтобы видеть динамику."""
    today = datetime.now().strftime("%Y-%m-%d")
    if HISTORY_FILE.exists():
        hist = pd.read_csv(HISTORY_FILE)
    else:
        hist = pd.DataFrame(columns=["Дата", "Подписчики"])
    hist = hist[hist["Дата"] != today]
    hist = pd.concat([hist, pd.DataFrame([{"Дата": today, "Подписчики": followers}])], ignore_index=True)
    hist = hist.sort_values("Дата")
    hist.to_csv(HISTORY_FILE, index=False)
    return hist


def _delta(hist: pd.DataFrame, days: int) -> int | None:
    if len(hist) < 2:
        return None
    cutoff = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")
    old = hist[hist["Дата"] <= cutoff]
    base = old.iloc[-1] if not old.empty else hist.iloc[0]
    return int(hist.iloc[-1]["Подписчики"]) - int(base["Подписчики"])


# ---------------------------------------------------------------- Excel

HEADER_FILL = PatternFill("solid", fgColor="0A0A0A")   # монохром в цветах бренда
HEADER_FONT = Font(bold=True, color="F5F5F5")
ZEBRA_FILL = PatternFill("solid", fgColor="F2F2F2")
THIN = Side(style="thin", color="C9C9C9")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def build_excel(stats: dict, path: Path | None = None) -> Path:
    info = stats["info"]
    path = path or DATA_DIR / f"analytics_{info['username']}_{datetime.now():%Y-%m-%d}.xlsx"

    delta = info["followers_delta_7d"]
    summary = pd.DataFrame([
        ("Аккаунт", f"@{info['username']}"),
        ("Дата отчёта", datetime.now().strftime("%d.%m.%Y %H:%M")),
        ("Подписчики", info["followers"]),
        ("Прирост за 7 дней", delta if delta is not None else "нет истории (появится завтра)"),
        ("Подписки", info["following"]),
        ("Всего публикаций", info["posts_total"]),
        ("Публикаций за неделю", info["posts_week"]),
        ("Охват за неделю", info["reach_week"]),
        ("Источник охвата", info["reach_source"]),
        ("ER за неделю, %", info["avg_er_week"]),
        (f"ER за последние {POSTS_LIMIT} постов, %", info["avg_er"]),
        ("Среднее лайков на пост", info["avg_likes"]),
        ("Среднее комментариев на пост", info["avg_comments"]),
    ], columns=["Показатель", "Значение"])

    with pd.ExcelWriter(path, engine="openpyxl") as xw:
        summary.to_excel(xw, sheet_name="Сводка", index=False)
        stats["top3"].to_excel(xw, sheet_name="Топ-3 за неделю", index=False)
        stats["posts"].to_excel(xw, sheet_name="Все посты", index=False)
        stats["history"].to_excel(xw, sheet_name="Подписчики", index=False)

    wb = load_workbook(path)
    for ws in wb.worksheets:
        _style_sheet(ws)
    _add_followers_chart(wb["Подписчики"])
    wb.save(path)
    return path


def _style_sheet(ws) -> None:
    for cell in ws[1]:
        cell.fill, cell.font, cell.border = HEADER_FILL, HEADER_FONT, BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 28
    ws.freeze_panes = "A2"

    headers = [c.value for c in ws[1]]
    for r, row in enumerate(ws.iter_rows(min_row=2), start=2):
        for cell in row:
            cell.border = BORDER
            cell.alignment = Alignment(vertical="center", wrap_text=headers[cell.column - 1] == "Подпись")
            if r % 2 == 0:
                cell.fill = ZEBRA_FILL
            header = headers[cell.column - 1]
            if header == "Дата" and isinstance(cell.value, datetime):
                cell.number_format = "DD.MM.YYYY HH:MM"
            elif header in ("Лайки", "Комментарии", "Просмотры", "Охват", "Подписчики"):
                cell.number_format = "#,##0"
            elif header == "Ссылка" and cell.value:
                cell.hyperlink = cell.value
                cell.font = Font(color="2A2A2A", underline="single")

    widths = {"Подпись": 50, "Ссылка": 42, "Показатель": 34, "Значение": 30, "Дата": 18}
    for i, h in enumerate(headers, start=1):
        ws.column_dimensions[get_column_letter(i)].width = widths.get(h, 14)
    if ws.max_row > 1:
        ws.auto_filter.ref = ws.dimensions


def _add_followers_chart(ws) -> None:
    if ws.max_row < 3:
        return
    chart = LineChart()
    chart.title = "Динамика подписчиков"
    chart.y_axis.title = "Подписчики"
    chart.height, chart.width = 8, 18
    data = Reference(ws, min_col=2, min_row=1, max_row=ws.max_row)
    cats = Reference(ws, min_col=1, min_row=2, max_row=ws.max_row)
    chart.add_data(data, titles_from_data=True)
    chart.set_categories(cats)
    chart.series[0].graphicalProperties.line.solidFill = "0A0A0A"
    ws.add_chart(chart, "D2")


def format_summary(info: dict) -> str:
    delta = info["followers_delta_7d"]
    delta_txt = f" ({delta:+d} за 7 дн.)" if delta is not None else ""
    return (
        f"📊 <b>Аналитика @{info['username']}</b>\n"
        f"👥 Подписчики: {info['followers']}{delta_txt}\n"
        f"📝 Публикаций за неделю: {info['posts_week']}\n"
        f"👁 Охват за неделю: {info['reach_week']} <i>({info['reach_source']})</i>\n"
        f"💥 ER за неделю: {info['avg_er_week']}%\n"
        f"Полный отчёт — в файле ниже 👇"
    )
