# ADDED: the LangGraph and WayFlow pages read `agent.json` ("Your Agent Spec config, as a JSON or YAML
# string") but never give one. This writes a minimal Agent Spec config with pyagentspec, built the
# same way as the Tool Call Rendering page's agent.py (OpenAiCompatibleConfig + Agent + AgentSpecSerializer).
# Run before the servers: start-all.sh does `uv run python make_agent_json.py`.
from pathlib import Path

from pyagentspec.agent import Agent
from pyagentspec.llms import OpenAiCompatibleConfig
from pyagentspec.serialization import AgentSpecSerializer

llm = OpenAiCompatibleConfig(
    name="my_llm",
    model_id="gpt-6-luna",  # the docs' own model (Copilot Runtime page's BuiltInAgent; the Angular pages give no Agent Spec model), unchanged
    url="https://api.openai.com/v1",
)
agent = Agent(
    name="my_agent",
    llm_config=llm,
    system_prompt="You are a helpful assistant.",
)
json_config = AgentSpecSerializer().to_json(agent)
for target in (Path("agent.json"),):
    target.write_text(json_config)
print("agent.json written")
