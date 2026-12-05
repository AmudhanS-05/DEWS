"""LangGraph Studio entry point for the advisory graph.

    pip install -U "langgraph-cli[inmem]"
    langgraph dev                      # from the repository root; reads langgraph.json and .env

Studio then opens at https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024 . Pick the graph
"dews_advisory" and submit an input such as {"alert_id": "08156800|minor|2023-10-26T06:00:00Z", "force": true}
(force re-runs an alert that already has an agents' draft). PostgreSQL must be running: each run reads and writes the
same tables as `python -m agentic_ai.run`, and its steps also appear on the console's Agents tab.

The graph is built per run (a factory), because every run gets its own Run log object; the nodes call the LLM through
agentic_ai/llm.py, so Studio shows the nodes, the state and the tool calls, not a LangChain model picker.
"""
from __future__ import annotations

import uuid

from agentic_ai.env import load_env

load_env()

from agentic_ai import graph as g, mcp_client  # noqa: E402
from agentic_ai.db import connect, ensure_schema  # noqa: E402
from agentic_ai.tools import Tools  # noqa: E402


def make_graph(config=None):
    from agentic_ai import tracing
    tracing.configure()               # same LangSmith project as agentic_ai.run (dews-agents), not "default"
    try:
        conn = connect()
        ensure_schema(conn)
        tools = mcp_client.wrap(Tools(conn))
    except Exception as e:  # noqa: BLE001 - Studio can still draw the graph; a run then fails at the first tool call
        print(f"studio: PostgreSQL not reachable ({type(e).__name__}); the graph is drawn but runs need the database")
        tools = None
    run = g.Run(tools, "studio-" + uuid.uuid4().hex[:8], "")
    return g.build_graph(tools, run)
