# hermes-dashboard-plugins

A Hermes Agent plugin that adds a **Dashboard** entry to the desktop app's sidebar.
Clicking it opens the Dashboard page (gateway, model, profile and agent status for now;
more widgets will follow).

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
| `__init__.py` | Agent half; empty `register(ctx)` for now, the place for future tools/backends |
| `desktop/plugin.js` | Desktop half: sidebar nav row, `/hermes-dashboard` route, ⌘K "Open Dashboard" |

`desktop/plugin.js` is plain ESM loaded uncompiled by the app: write UI with `jsx()` calls and
import only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`.

## Develop

```bash
hermes plugins validate .
```
