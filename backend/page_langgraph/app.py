from pathlib import Path

from fastapi import FastAPI
from ag_ui_agentspec.agent import AgentSpecAgent
from ag_ui_agentspec.endpoint import add_agentspec_fastapi_endpoint

# Your Agent Spec config, as a JSON or YAML string
agentspec_json = Path("agent.json").read_text()

app = FastAPI()
agent = AgentSpecAgent(agentspec_json, runtime="langgraph")
add_agentspec_fastapi_endpoint(app, agentspec_agent=agent, path="/")

# Doc: Agent Spec LangGraph Integration with AG-UI, step 1 "backend/app.py" (verbatim).
# CHANGED: kept in backend/page_langgraph/ (the WayFlow page has its own backend/app.py, same name). The
# process runs in backend/, so Path("agent.json") is backend/agent.json. Mounted by backend/main.py at
# /langgraph on :8371 instead of `uvicorn backend.app:app --reload --port 8000` (never 8000).
