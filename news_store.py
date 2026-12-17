"""News feed store for the Hermes Dashboard plugin.

One SQLite file shared by every agent (profile) on this machine, so the
dashboard shows a single feed no matter which agent delivered an article:
``<hermes root>/plugin-data/hermes-dashboard/news.db``.

Two tables:
- ``feed_agents``: which agents deliver to the feed, their sources and schedule.
- ``articles``: title + link only (no summaries), one row per URL.

Used by the agent tools (``__init__.py``) and the dashboard API
(``dashboard/plugin_api.py``); keep it free of Hermes imports beyond
``hermes_constants`` so both can load it standalone.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

PLUGIN_NAME = "hermes-dashboard"
MAX_ARTICLES = 500  # oldest rows beyond this are pruned
MAX_PER_CALL = 50
_TRACKING_PREFIXES = ("utm_", "mc_", "fbclid", "gclid", "igshid", "ref_src")

_lock = threading.Lock()


def _db_path() -> Path:
    try:
        from hermes_constants import get_default_hermes_root

        root = Path(get_default_hermes_root())
    except Exception:  # pragma: no cover - outside Hermes (tests)
        root = Path.home() / ".hermes"
    folder = root / "plugin-data" / PLUGIN_NAME
    folder.mkdir(parents=True, exist_ok=True)
    return folder / "news.db"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_db_path(), timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL")
    except sqlite3.DatabaseError:
        pass
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS feed_agents (
            name TEXT PRIMARY KEY,
            sources TEXT NOT NULL DEFAULT '[]',
            schedule TEXT NOT NULL DEFAULT 'every 3h',
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS articles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT '',
            agent TEXT NOT NULL DEFAULT '',
            published TEXT NOT NULL DEFAULT '',
            added_at REAL NOT NULL
        );
        CREATE INDEX IF NOT EXISTS articles_added ON articles(added_at DESC);
        """
    )
    return conn


@contextmanager
def _db():
    """A connection that commits on success and is always closed."""
    conn = _connect()
    try:
        with conn:
            yield conn
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def normalize_url(url: str) -> str | None:
    """A clean http(s) URL without tracking parameters or fragment, else ``None``."""
    if not isinstance(url, str):
        return None
    url = url.strip()
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
             if not k.lower().startswith(_TRACKING_PREFIXES)]
    return urlunsplit((parts.scheme, parts.netloc.lower(), parts.path or "/", urlencode(query), ""))


def _clean_text(value, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())[:limit]


def _clean_sources(sources) -> list[str]:
    if isinstance(sources, str):
        sources = sources.splitlines()
    if not isinstance(sources, list):
        return []
    seen: list[str] = []
    for item in sources:
        text = _clean_text(item, 500)
        if text and text not in seen:
            seen.append(text)
    return seen[:50]


def _agent_row(row: sqlite3.Row) -> dict:
    try:
        sources = json.loads(row["sources"])
    except ValueError:
        sources = []
    return {"name": row["name"], "sources": sources, "schedule": row["schedule"],
            "created_at": row["created_at"]}


# ---------------------------------------------------------------------------
# Agents
# ---------------------------------------------------------------------------


def list_agents() -> list[dict]:
    with _lock, _db() as conn:
        rows = conn.execute("SELECT * FROM feed_agents ORDER BY created_at").fetchall()
    return [_agent_row(r) for r in rows]


def get_agent(name: str) -> dict | None:
    with _lock, _db() as conn:
        row = conn.execute("SELECT * FROM feed_agents WHERE name = ?", (name,)).fetchone()
    return _agent_row(row) if row else None


def upsert_agent(name: str, sources, schedule: str | None = None) -> dict:
    name = _clean_text(name, 128)
    if not name:
        raise ValueError("agent name is required")
    clean = _clean_sources(sources)
    schedule = _clean_text(schedule or "every 3h", 64) or "every 3h"
    with _lock, _db() as conn:
        conn.execute(
            """INSERT INTO feed_agents(name, sources, schedule, created_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(name) DO UPDATE SET sources = excluded.sources, schedule = excluded.schedule""",
            (name, json.dumps(clean), schedule, time.time()),
        )
    return {"name": name, "sources": clean, "schedule": schedule}


def remove_agent(name: str) -> bool:
    with _lock, _db() as conn:
        return conn.execute("DELETE FROM feed_agents WHERE name = ?", (name,)).rowcount > 0


# ---------------------------------------------------------------------------
# Articles
# ---------------------------------------------------------------------------


def add_articles(agent: str, articles) -> dict:
    """Store *articles* (``[{title, url, source?, published?}]``); duplicates by URL are skipped."""
    agent = _clean_text(agent, 128)
    if not isinstance(articles, list):
        raise ValueError("articles must be a list of {title, url}")
    added, skipped, invalid = 0, 0, 0
    now = time.time()
    with _lock, _db() as conn:
        for index, item in enumerate(articles[:MAX_PER_CALL]):
            if not isinstance(item, dict):
                invalid += 1
                continue
            url = normalize_url(item.get("url", ""))
            title = _clean_text(item.get("title"), 300)
            if not url or not title:
                invalid += 1
                continue
            source = _clean_text(item.get("source"), 120) or (urlsplit(url).hostname or "")
            published = _clean_text(item.get("published"), 64)
            cursor = conn.execute(
                """INSERT OR IGNORE INTO articles(url, title, source, agent, published, added_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                # Keep the agent's ranking order: earlier items sort as newer.
                (url, title, source, agent, published, now - index * 0.001),
            )
            if cursor.rowcount:
                added += 1
            else:
                skipped += 1
        conn.execute(
            "DELETE FROM articles WHERE id NOT IN (SELECT id FROM articles ORDER BY added_at DESC LIMIT ?)",
            (MAX_ARTICLES,),
        )
    return {"added": added, "duplicates": skipped, "invalid": invalid}


def list_articles(limit: int = 100, agent: str | None = None) -> list[dict]:
    limit = max(1, min(int(limit or 100), MAX_ARTICLES))
    with _lock, _db() as conn:
        if agent:
            rows = conn.execute(
                "SELECT * FROM articles WHERE agent = ? ORDER BY added_at DESC LIMIT ?", (agent, limit)
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM articles ORDER BY added_at DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


def known_urls(agent: str, limit: int = 200) -> list[str]:
    with _lock, _db() as conn:
        rows = conn.execute(
            "SELECT url FROM articles WHERE agent = ? ORDER BY added_at DESC LIMIT ?", (agent, limit)
        ).fetchall()
    return [r["url"] for r in rows]


def delete_article(article_id: int) -> bool:
    with _lock, _db() as conn:
        return conn.execute("DELETE FROM articles WHERE id = ?", (int(article_id),)).rowcount > 0


def clear_articles(agent: str | None = None) -> int:
    with _lock, _db() as conn:
        if agent:
            return conn.execute("DELETE FROM articles WHERE agent = ?", (agent,)).rowcount
        return conn.execute("DELETE FROM articles").rowcount
