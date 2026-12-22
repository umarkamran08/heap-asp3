# FINDINGS: Agent Spec, Angular

Open doc defects on the Angular section of the Agent Spec docs. Built 2026-12-02 without a local probe (owner): statuses are anchored on the QA team's testing doc (Openspec (Angular) table); pages with no team row are set from the rendered doc and the published adapter source (`ag_ui_agentspec` 0.2.0), plus direct requests to the harness agent server. To be confirmed by the first CI run.

Stack: @copilotkit/angular 0.7.0, @copilotkit/runtime 1.93.1, @copilotkit/voice 1.93.1, @angular/core 22.3.4 · ag-ui-agent-spec 0.2.0, pyagentspec 26.3.1, langgraph 1.2.25, wayflowcore 26.1.2, fastapi 0.166.0 (backend/uv.lock, Python 3.13) · Node 26.7.0, npm 12 · Windows 11 Pro · docs https://docs.copilotkit.ai/angular/agent-spec, snapshot 2026-12-09

**Adapter behaviour behind most entries below.** `AgentSpecAgent.run` hands the runtimes only `RunAgentInput.messages` (`runtimes/langgraph_runner.py`, `runtimes/wayflow_runner.py`); `tools`, `context` and `state` are never read, and `message_content.content_to_text` keeps only text parts. Checked on the harness server (`POST 8371/langgraph/` with a `requestApproval` tool, a context entry and `state.priority = "high"`): the agent answered "NO TOOL. I can't see the app state, so I don't know your name or the priority." Agent Spec tools must be declared in the Agent Spec config (`ClientTool` / `ServerTool`; LangGraph page: "Frontend tools (Agent Spec `ClientTool`) run in the browser"); no Angular page shows one.

## Dev blockers

### [Multimodal Attachments](https://docs.copilotkit.ai/angular/agent-spec/multimodal-attachments)

**#12 The Agent Spec backend drops every image / document part, and the page never says so.**
- **Doc:** "Multimodal input sends image or document content parts with the user's message." and "The selected model and backend must support each content type you allow."
- **Result:** the chart image is attached and sent, the agent never gets it: it invents an answer about the chart (2026-12-10: 'New orders in manufacturing', Q3) or says it can't see any chart. Backend log: `[AG-UI Agent Spec] Skipping non-text 'image' content part in message …: the Agent Spec runtimes accept text content only.`
- **Cause:** `ag_ui_agentspec/message_content.py` `content_to_text()` keeps only `text` parts; both runners call it on every user message (`runtimes/langgraph_runner.py:48`, `runtimes/wayflow_runner.py:30,53,70`). `ag-ui-agent-spec` 0.2.0 is PyPI latest. No Agent Spec backend can take attachments, and the page (under `/angular/agent-spec/`) only gives the generic "backend must support" line.
- **Runs:** failed 2026-12-06 (r47692859515) and the 2026-12-07 probe (2/2); the 2026-12-02 and 2026-12-07 (r47790892136) passes were reply guesses: the backend log shows the image dropped in that take too.

### [HITL Overview](https://docs.copilotkit.ai/angular/agent-spec/human-in-the-loop)

**#2 The decision tool never reaches the Agent Spec agent, and no Agent Spec `ClientTool` is given.**
- **Doc:** "There is no handler. CopilotKit supplies one that waits for respond, returns the decision to the agent, and continues the run." The page registers `requestApproval` with `registerHumanInTheLoop` only.
- **Result (expected):** the approval card never appears; the agent answers in text. The tool is sent in the run's `tools`, which the adapter drops; the page never shows the `ClientTool` an Agent Spec agent needs.

### [MCP Apps](https://docs.copilotkit.ai/angular/agent-spec/generative-ui/mcp-apps)

**#3 The MCP app tools never reach the Agent Spec agent.**
- **Doc:** "MCP resource and tool requests travel through the selected AG-UI agent."
- **Result (expected):** no MCP app renders; the agent answers in text. The runtime's MCP Apps middleware adds the server's UI tools to the run's `tools` (`@ag-ui/mcp-apps-middleware`), which the Agent Spec adapter drops. The page also never names an MCP app server (the runtime `mcpApps` config is only in the Copilot Runtime guide; harness: the public Excalidraw MCP server).

### [Open Generative UI](https://docs.copilotkit.ai/angular/agent-spec/generative-ui/open-generative-ui)

**#4 Only the frontend config is shown; the runtime `openGenerativeUI` flag is never shown, and the Agent Spec agent never gets the UI tool.**
- **Doc:** "An openGenerativeUI object opts the frontend into the built-in sandboxed renderer." and `provideCopilotKit({ …, openGenerativeUI: { sandboxFunctions: [setDashboardFilter] } })`.
- **Result (expected):** no sandbox iframe appears, only text. The runtime option that turns the middleware on is never shown or linked (same defect as on the Google Antigravity Angular page, confirmed there by CI), and its tool would travel in the run's `tools`, which Agent Spec drops.

### [Shared State](https://docs.copilotkit.ai/angular/agent-spec/shared-state)

**#5 The agent never sees state written with `agent.setState`.**
- **Doc:** "Click Mark high priority, then ask the agent for the current priority. It answers "high"."
- **Result (expected):** the panel shows `Priority: high`, but the agent can't tell the priority. The adapter never reads `RunAgentInput.state`; the page has no Agent Spec note (the React Native Agent Spec pages say shared state is not available for Agent Spec).

### [Agent Read-Only Context](https://docs.copilotkit.ai/angular/agent-spec/shared-state/agent-readonly)

**#6 `connectAgentContext` values never reach the Agent Spec agent.**
- **Doc:** "Use connectAgentContext for values such as the signed-in user's name, selected record, timezone, or current screen."
- **Result (expected):** asked for the name, timezone and selected record, the agent doesn't know them. The adapter never reads `RunAgentInput.context`.

### [Pausing the Agent for Input](https://docs.copilotkit.ai/angular/agent-spec/human-in-the-loop/useInterrupt)

**#7 No Agent Spec backend that pauses is shown, and Agent Spec emits no interrupts.**
- **Doc:** "When the backend agent pauses for input, injectInterrupt gives you a typed controller for the pending decision." and `injectInterrupt<ReviewRequest>("default")`.
- **Result (expected):** the `default` agent (the LangGraph page's Agent Spec agent) never pauses, so the panel never appears. The adapter has no interrupt path; the React Native HITL page says "Agent Spec agents have no interrupts".

### [Headless Interrupts](https://docs.copilotkit.ai/angular/agent-spec/human-in-the-loop/headless)

**#8 No Agent Spec interrupt backend is shown, and the `ticketing` agent is registered nowhere.**
- **Doc:** "When the backend agent emits an AG-UI interrupt, the agent store already holds the pending decision." and `injectAgentStore("ticketing")`.
- **Result (expected):** no pending decision ever appears; Approve / Reject never show. Harness: `ticketing` mapped to the LangGraph page's agent (`CHANGED:` in `frontend/server.ts`).

### [Frontend Tools](https://docs.copilotkit.ai/angular/agent-spec/frontend-tools)

**#11 The frontend tool never reaches the Agent Spec agent, and no Agent Spec `ClientTool` is given.**
- **Doc:** "Frontend tools let an agent call code inside the user's browser." and `registerFrontendTool(createBackgroundTool(background))`.
- **Result:** asked for a sunset gradient background, `change_background` never runs and the background stays the same; the agent answers in text (it asks for an image to edit). The tool travels in the run's `tools`, which the adapter drops; the page never shows the `ClientTool` an Agent Spec agent needs. Team had ✅; confirmed by CI 2026-12-02.

### [Components as Tools](https://docs.copilotkit.ai/angular/agent-spec/generative-ui/tool-based)

**#19 `show_incident` never reaches the Agent Spec agent, though the page says the agent needs no change.**
- **Doc:** "There is no handler, and nothing changes in your agent. The tool is declared by the frontend and forwarded over AG-UI, so this works the same behind a Python agent as a TypeScript one."
- **Result:** asked for incident INC-4711, no incident card renders; the agent answers in text. The adapter drops the run's `tools`, so an Agent Spec agent does need a change (a `ClientTool`), which the page denies. Team had ✅; confirmed by CI 2026-12-02.

### [Tool Call Rendering](https://docs.copilotkit.ai/angular/agent-spec/generative-ui/tool-rendering)

**#20 `getWeather` never reaches the Agent Spec agent, so the weather card never shows.**
- **Doc:** "Ask the agent for the weather in Paris. The weather card shows "Loading weather for Paris", then the city and the tool result."
- **Result:** asked for the weather in Paris, no weather card (not even the loading state); the agent answers in text. The tool is registered in the browser only and the adapter drops the run's `tools`; no Agent Spec `ClientTool` is shown. Team had ✅; confirmed by CI 2026-12-02.

### [WebMCP](https://docs.copilotkit.ai/angular/agent-spec/webmcp)

**#21 The CopilotKit agent never calls `searchOrders`.**
- **Doc:** "That line is the full integration. Your agent calls the tool as before. Any browser agent that supports WebMCP can now call it too, with the same handler." (page rewritten 2026-12-09, same claim; the Angular snippet now sets `webmcp: true`)
- **Result:** asked the CopilotKit agent for shipped orders, `searchOrders` is never called; the agent says it can't access the order history. The adapter drops the run's `tools`. The browser-agent path (`document.modelContext`) is not available in the CI browser and is not judged here. Team had ✅; confirmed by CI 2026-12-02.

**#22 "Expose every tool": `defaultWebMCPTools` is not an option of the Angular `provideCopilotKit` (added to the page 2026-12-04).**
- **Doc:** `provideCopilotKit({ runtimeUrl: "/api/copilotkit", defaultWebMCPTools: true })` in `src/app/app.config.ts`.
- **Result:** with `@copilotkit/angular` 0.6.0 (npm latest) the snippet fails to compile: TS2353 "'defaultWebMCPTools' does not exist in type 'CopilotKitConfig'" (`frontend/doc-verbatim/webmcp/app.config.ts`); the provider also never passes it to `CopilotKitCore`, so the setting has no effect on Angular. Not in the clip (the clip shows #21).

### [A2UI](https://docs.copilotkit.ai/angular/agent-spec/generative-ui/a2ui)

**#9 No backend configuration for Agent Spec (already reported by the team).**
- **Doc:** `a2ui: { catalog: productCatalog, … }`; "A catalog is required: without one, A2UI stays off even when the runtime enables it, and CopilotKit logs a warning."
- **Result (expected):** no A2UI surface renders. `productCatalog` is never defined (harness: `basicCatalog`), and the runtime's A2UI middleware works through the `render_a2ui` tool and the catalog schema in `context`, both of which the Agent Spec adapter drops.

## Minor notes

- [LangGraph](https://docs.copilotkit.ai/angular/agent-spec/langgraph) / [WayFlow](https://docs.copilotkit.ai/angular/agent-spec/wayflow): "Create the UI with `npx copilotkit@latest create`", but the command's framework list has no Agent Spec (CLI 5.1.0, 2026-12-21). The same step also offers the Agent Spec starter, so nobody is stuck.
- #1 Quickstart: the "Connect the selected agent backend" step is a callout only; the linked Copilot Runtime guide shows a Next.js route and sends Express / Node users back to the quickstart. No Node runtime server and no Agent Spec agent on the page (harness: `frontend/server.ts`, `ADDED:`, with an `HttpAgent` to the LangGraph page's `backend/app.py`). `HttpAgent` comes from `@ag-ui/client`, which the install step never adds.
- #13 Agent Spec LangGraph / WayFlow: `backend/app.py` reads `agent.json`, which neither page gives (harness: `backend/make_agent_json.py`, `ADDED:`); the UI step is the Next.js starter (`pnpm dev`, `http://localhost:3000`) on an Angular page.
- #14 Voice: the backend setup link leads to the React voice page; `transcriptionService` moves to the Angular runtime as is.
- #15 Headless Threads: `selectedThreadId` is never defined (add a signal); the list needs CopilotKit Intelligence.
- #16 Threads Drawer: needs CopilotKit Intelligence (threads license).
- #17 Prebuilt Components: the page's `AppComponent` mounts `copilot-popup` and `copilot-sidebar` together; `agentId="support"` is used without saying it must be registered in the runtime.
- #18 WebMCP: `searchOrders` is never defined (TS2304).
- #23 WebMCP "Expose every tool" (`webmcp: false`): the snippet is a bare React `useFrontendTool({...})` call on the Angular page (since 2026-12-09 with no file name, no imports); `deleteOrder` is never defined. Kept verbatim in `frontend/doc-verbatim/webmcp/DeleteOrder.tsx`.
- Frontend Tools: no imports; `BackgroundToolArgs` and `resolveGradient` are never defined. Components as Tools: no imports and no host component.
- Tool Call Rendering: the handler fetches `/api/weather`, a placeholder the page doesn't provide.
- MCP Apps, Open Generative UI: `runtimeUrl: "/api/copilotkit"` assumes a same-origin runtime the Angular setup doesn't have.
- "Next steps" links drop `/agent-spec` (e.g. `/angular/prebuilt-components`).
- Sub-Agents: links to `/angular/agent-spec/shared-state/streaming`, which 404s (dead link, drift check 2026-12-07).

## Build-only

## Resolved on @copilotkit/angular 0.7.0

Kept for history (owner, 2026-12-08). Headless UI works on 0.7.0 and is ✅.

#### [Headless UI](https://docs.copilotkit.ai/angular/agent-spec/custom-look-and-feel/headless-ui)

**#10 With today's packages the page's `runAgent({ agent })` line fails to compile.**
- **Doc:** `await this.copilotKit.core.runAgent({ agent });`
- **Error:** `ng serve` / `tsc -p tsconfig.app.json`: `TS2739: Type 'AbstractAgent' is missing the following properties from type 'AbstractAgent': _threadId, _maxEnforcedEntries, maxEnforcedEntries` (checked locally 2026-12-02).
- **Cause:** `@copilotkit/angular` 0.6.0 pins `@ag-ui/client` 1.0.2 exactly, while `@copilotkit/core` 1.91.0 (what the quickstart's unversioned install gives today) uses 1.0.5, so two `AbstractAgent` types meet on this line.
- **Confirmed by harness:** a HARNESS cast (`agent: agent as any`) on that line lets the rest of the app compile.
- **Resolved:** compiles verbatim on 0.7.0 (CI run 47994827909); HARNESS cast removed.
