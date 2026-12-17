"""Hermes Dashboard — agent half.

The visible feature lives in ``desktop/plugin.js`` (sidebar entry + page). This
package is the agent-side anchor so ``hermes plugins install`` treats the repo
as a unified plugin; backend features (tools, ``dashboard/plugin_api.py``) can
be added here later.
"""


def register(ctx):  # noqa: D401 - Hermes plugin entry point
    """Nothing to register on the agent side yet."""
    return None
