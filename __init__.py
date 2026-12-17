"""Hermes Dashboard — agent half.

Gives agents two tools so they can fill the dashboard's News Feed:

- ``news_feed_sources``: the sources the user set for this agent on the dashboard,
  plus the URLs it already delivered (so it doesn't repeat itself).
- ``news_feed_add``: add articles (title + link only) to the feed.

A routine created from the dashboard runs the agent on a schedule with a prompt
that tells it to use these two tools. The UI lives in ``desktop/plugin.js``; the
dashboard reads the feed through ``dashboard/plugin_api.py``.
"""

from __future__ import annotations

import json

from . import news_store

TOOLSET = "dashboard_news"


def _result(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False)


def _sources(args: dict, **_kwargs) -> str:
    agent = str((args or {}).get("agent") or "").strip()
    if not agent:
        return _result({"error": "Pass your feed agent name as `agent`."})
    entry = news_store.get_agent(agent)
    if entry is None:
        return _result({"error": f"'{agent}' is not a News Feed agent. Add it on the Hermes dashboard first."})
    return _result({
        "agent": agent,
        "sources": entry["sources"],
        "already_delivered": news_store.known_urls(agent, limit=100),
    })


def _add(args: dict, **_kwargs) -> str:
    args = args or {}
    agent = str(args.get("agent") or "").strip()
    if not agent:
        return _result({"error": "Pass your feed agent name as `agent`."})
    if news_store.get_agent(agent) is None:
        return _result({"error": f"'{agent}' is not a News Feed agent. Add it on the Hermes dashboard first."})
    try:
        outcome = news_store.add_articles(agent, args.get("articles"))
    except ValueError as exc:
        return _result({"error": str(exc)})
    return _result({"agent": agent, **outcome})


_SOURCES_SCHEMA = {
    "name": "news_feed_sources",
    "description": (
        "Get the sources (websites, RSS feeds or topics) the user picked for you on the Hermes dashboard's "
        "News Feed, and the article URLs you already delivered."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "agent": {"type": "string", "description": "Your feed agent name, as given in the routine prompt."},
        },
        "required": ["agent"],
    },
}

_ADD_SCHEMA = {
    "name": "news_feed_add",
    "description": (
        "Add articles to the Hermes dashboard's News Feed. Each article is only a title and its link — no "
        "summary. Use real article URLs you actually opened or saw listed. Duplicate URLs are ignored. "
        "Order the list from most to least relevant."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "agent": {"type": "string", "description": "Your feed agent name, as given in the routine prompt."},
            "articles": {
                "type": "array",
                "maxItems": news_store.MAX_PER_CALL,
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string", "description": "The article's headline."},
                        "url": {"type": "string", "description": "Direct link to the article (http/https)."},
                        "source": {"type": "string", "description": "Publication or site name."},
                        "published": {"type": "string", "description": "Publication date if known (ISO 8601)."},
                    },
                    "required": ["title", "url"],
                },
            },
        },
        "required": ["agent", "articles"],
    },
}


def register(ctx):
    ctx.register_tool(
        name="news_feed_sources", toolset=TOOLSET, schema=_SOURCES_SCHEMA, handler=_sources,
        description=_SOURCES_SCHEMA["description"], emoji="\U0001f4f0",
    )
    ctx.register_tool(
        name="news_feed_add", toolset=TOOLSET, schema=_ADD_SCHEMA, handler=_add,
        description=_ADD_SCHEMA["description"], emoji="\U0001f4f0",
    )
