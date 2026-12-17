# hermes-dashboard-plugins

A Hermes Agent plugin that adds a **Dashboard** entry to the desktop app's sidebar.
The gear on the Dashboard opens an overview of widgets you can add.

## News Feed

A list of article links (title + link, no summaries) that your Hermes agents find in their sources.

1. On the News Feed widget, click **Agents**, pick an agent, and list its sources — websites,
   RSS feeds or topics, one per line — and how often it should run.
2. Saving creates a routine for that agent (`Dashboard News · <agent>`). Each run, the agent calls
   `news_feed_sources` to read its sources and `news_feed_add` to post the articles it picked.
3. Articles appear in the feed; click one to open it, or remove it with ✕.

The agent needs a model configured to run. The feed is stored in
`~/.hermes/plugin-data/hermes-dashboard/news.db`, shared by all agents.

## Install

```bash
hermes plugins install TOI-1452-b/hermes-dashboard-plugins --enable
```

Then, in the Hermes desktop app, open **Capabilities → Plugins** and switch **Dashboard** on
(a plugin's desktop half is opt-in). If the entry doesn't appear right away, run
**Reload desktop plugins** from ⌘K.

Update or remove:

```bash
hermes plugins update hermes-dashboard
hermes plugins remove hermes-dashboard
```

## Layout

| Path | What it is |
| --- | --- |
| `plugin.yaml` | Plugin manifest (`hermes-dashboard`) |
| `__init__.py` | Agent half: the `news_feed_sources` and `news_feed_add` tools |
| `news_store.py` | SQLite store for feed agents and articles |
| `dashboard/plugin_api.py` | Backend at `/api/plugins/hermes-dashboard/news` used by the desktop UI |
| `desktop/plugin.js` | Desktop half: sidebar entry, `/hermes-dashboard` page, widget picker, News Feed |

`desktop/plugin.js` is plain ESM loaded uncompiled by the app: write UI with `jsx()` calls and
import only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`.

## Develop

```bash
hermes plugins validate .
```
