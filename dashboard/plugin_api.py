"""Dashboard API for the Hermes Dashboard plugin, mounted at ``/api/plugins/hermes-dashboard``.

The desktop half (``desktop/plugin.js``) reads and edits the News Feed through these routes.
Core imports this file standalone, so the shared store is loaded by path.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field


def _load_store():
    name = f"{__name__}_news_store"
    if name in sys.modules:
        return sys.modules[name]
    path = Path(__file__).resolve().parent.parent / "news_store.py"
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load news_store from {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(name, None)
        raise
    return module


store = _load_store()
router = APIRouter()


class AgentBody(BaseModel):
    sources: list[str] = Field(default_factory=list)
    schedule: str = "every 3h"


@router.get("/news")
def get_news(limit: int = 100, agent: str | None = None):
    return {"agents": store.list_agents(), "articles": store.list_articles(limit=limit, agent=agent)}


@router.put("/news/agents/{name}")
def put_agent(name: str, body: AgentBody):
    try:
        return store.upsert_agent(name, body.sources, body.schedule)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/news/agents/{name}")
def delete_agent(name: str, clear: bool = False):
    removed = store.remove_agent(name)
    cleared = store.clear_articles(name) if clear else 0
    return {"removed": removed, "cleared": cleared}


@router.delete("/news/articles/{article_id}")
def delete_article(article_id: int):
    if not store.delete_article(article_id):
        raise HTTPException(status_code=404, detail="article not found")
    return {"deleted": True}


@router.delete("/news/articles")
def clear_articles(agent: str | None = None):
    return {"cleared": store.clear_articles(agent)}
