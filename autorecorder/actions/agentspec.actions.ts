/**
 * Page actions for Agent Spec + Angular. Each drives the feature its doc page teaches and checks the
 * effect the page promises; a missing effect calls ctx.fail, so a broken page records as a
 * failing clip (with the failure terminal at the end) instead of a quiet pass.
 *
 * ❌/⚠️ pages (assignment.json) end with the level-1 tail: back to the doc, drag-select each
 * faulty snippet (FINDING_EVIDENCE), then the note pasted into Notepad (humanizeNote, via
 * writeFindingNote). ✅ pages are plain working takes (AUTORECORDER.md sections 2-3).
 */
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from 'playwright';

import { type ActionContext, type PageActionHandler } from '../core/types';
import { runStandardAction, sendPrompt, waitForAgentResponseCompletion } from '../core/actions';
import { sleep } from '../core/overlays/cursor';
import { mark } from '../core/timeline';
import { voiceGate, voiceHoldMs } from '../core/voice';
import { beforeNotepad, isFlowV2, showBuildError } from '../core/finding-flow';
import { registerDocEvidence } from '../core/doc-evidence';
import { loadFindings } from '../core/findings';
import { closeNotepad, openNotepad, typeInNotepad } from '../core/overlays/notepad';
import { humanizeNote } from '../core/overlays/note-style';
import { attachImage } from '../core/attach-file';
import { glideClick, glideTo, visibleWithin } from '../core/glide-click';
import { waitStep } from '../core/ui-log';
import { waitForUiOrRunEnd } from '../core/run-watch';

// ---------------------------------------------------------------------------------------------
// Findings shown in ❌/⚠️ clips: each page's `finding` record in assignment.json (core/findings.ts).
// `evidence[].text` is matched on the rendered doc page.
// ---------------------------------------------------------------------------------------------

export const { FINDING_NOTES, FINDING_EVIDENCE, KNOWN_ISSUE } = loadFindings();
// Doc step highlights these before the IDE; level-2 pages (KNOWN_ISSUE: A2UI) are skipped.
registerDocEvidence(FINDING_EVIDENCE, { skip: KNOWN_ISSUE });

const TYPING = { charDelayMs: 34, jitter: 0.65, thinkChance: 0.05 };

/** The Notepad note at the end of a ❌/⚠️ take, with its timeline marks. */
async function writeFindingNote(page: Page, note: string | undefined, fileName: string): Promise<void> {
  if (!note) return;
  await beforeNotepad(page); // v2 finding flow only (AUTORECORDER §2c): a server's error terminal before the note
  await voiceGate('notepad'); // the result line ends before Notepad opens
  mark('notepad');
  await openNotepad(page, fileName);
  await typeInNotepad(page, humanizeNote(note), TYPING);
  await closeNotepad(page, 4000);
  mark('notepad-closed');
}

/** Status per page from assignment.json: the Notepad tail runs only on ❌/⚠️ pages (AUTORECORDER.md section 3). */
function pageStatus(id: string): string {
  try {
    const a = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'assignment.json'), 'utf-8')) as { pages: { id: string; status?: string }[] };
    return a.pages.find((p) => p.id === id)?.status ?? '';
  } catch { return ''; }
}

async function writeFinding(page: Page, id: string, config: Parameters<PageActionHandler>[1]): Promise<void> {
  const st = pageStatus(id);
  if (!st.includes('❌') && !st.includes('⚠')) return; // ✅ take: no Notepad
  if (KNOWN_ISSUE.has(id)) return; // level 2 (already reported): the clip ends after the demo, no Notepad
  await writeFindingNote(page, FINDING_NOTES[id], `finding-${config.id}.txt`);
}

async function settle(page: Page, msgCount: number, ctx: ActionContext, quietMs = 3000): Promise<void> {
  try {
    // Page `timeouts` (pages.config.ts) apply here too, not only in runStandardAction.
    await waitForAgentResponseCompletion(page, quietMs, msgCount, undefined, { startTimeoutMs: ctx.timeouts.replyStartMs, streamTimeoutMs: ctx.timeouts.replyStreamMs });
  } catch (e) {
    ctx.warn(`Reply did not complete cleanly: ${String(e).slice(0, 160)}`);
  }
}

/**
 * Run a real command and append its output to a repo log (logs/<file>), so the failure terminal
 * at the end of the clip tails the real error. Never throws.
 */
function runToLog(root: string, file: string, cwd: string, cmd: string, args: string[]): Promise<void> {
  mkdirSync(join(root, 'logs'), { recursive: true });
  const log = join(root, 'logs', file);
  appendFileSync(log, `\n$ (cd ${cwd} && ${cmd} ${args.join(' ')})\n`);
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: join(root, cwd), timeout: 180000, shell: process.platform === 'win32' }, (_err, stdout, stderr) => {
      appendFileSync(log, `${stdout ?? ''}${stderr ?? ''}`);
      resolve();
    });
  });
}

const typecheck = (root: string, folder: string) =>
  runToLog(root, 'doc-typecheck.log', 'frontend', 'node', [
    'node_modules/typescript/bin/tsc',
    '-p',
    `doc-verbatim/${folder}/tsconfig.json`,
  ]);

// ---------------------------------------------------------------------------------------------
// ❌ / ⚠️ pages
// ---------------------------------------------------------------------------------------------

/** Quickstart: the chat answers, but only on the harness backend + runtime (FINDINGS.md #1). */
export const runQuickstartAction: PageActionHandler = async (page, config, root, ctx) => {
  try {
    await runStandardAction(page, config, root, ctx);
  } finally {
    await writeFinding(page, config.id, config);
  }
};

/** Voice and multimodal: attachments work; there is no mic (no transcription route shown). */
export const runVoiceAction: PageActionHandler = async (page, config, root, ctx) => {
  try {
    await attachImage(page, root);
    const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
    await settle(page, msgCount, ctx);
    const reply = (await page.locator('copilot-chat-assistant-message').last().innerText().catch(() => '')) || '';
    if (!/quarterly|revenue|q4/i.test(reply)) ctx.fail(`The agent did not read the attached chart: "${reply.slice(0, 160)}"`);
    const mic = page.locator('button[aria-label*="microphone" i], button[aria-label*="voice" i], button[aria-label*="record" i]');
    if ((await mic.count()) === 0) mark('error', 'no mic button in the composer');
    await glideTo(page, page.locator('copilot-chat-input, textarea').first(), 2500);
  } finally {
    await writeFinding(page, config.id, config);
  }
};

/** Shared state: the UI writes priority with agent.setState, then asks the agent what it is. */
export const runSharedStateAction: PageActionHandler = async (page, config, _root, ctx) => {
  const workspace = page.locator('app-workspace').first();
  await glideTo(page, workspace, 1500);
  await glideClick(page, page.getByRole('button', { name: 'Mark high priority' }).first());
  await sleep(2000);
  await glideTo(page, workspace, 1500);
  const msgCount = await sendPrompt(page, 'What is the priority set to right now?', { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const reply = (await page.locator('copilot-chat-assistant-message').last().innerText().catch(() => '')) || '';
  const sawPriority = /\bhigh\b/i.test(reply);
  if (!sawPriority) mark('error');
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  await writeFinding(page, config.id, config);
  if (!sawPriority) {
    ctx.fail(`The agent never saw the priority the app wrote with agent.setState: "${reply.slice(0, 160)}" (FINDINGS.md #5).`);
  }
};

/** HITL: the approval card appears, the user approves, the run resumes. */
export const runHitlAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const card = page.locator('app-approval-card').last();
  const shown = await card.waitFor({ state: 'visible', timeout: 90000 }).then(() => true).catch(() => false);
  if (!shown) {
    ctx.fail('The approval card never appeared: requestApproval was not called.');
    return;
  }
  await glideTo(page, card, 2000);
  await glideClick(page, card.getByRole('button', { name: 'Approve' }));
  await sleep(1500);
  await settle(page, msgCount, ctx);
  await sleep(2000);
};

/** Text of the last assistant message, optionally inside a scope selector (shared by the pages below). */
const lastReply = async (page: Page, scope?: string) =>
  ((await page.locator(scope ? scope + ' copilot-chat-assistant-message' : 'copilot-chat-assistant-message').last().innerText().catch(() => '')) || '').trim();

/** Frontend Tools: change_background must change the gradient behind the chat (FINDINGS.md #11). */
export const runFrontendToolsAction: PageActionHandler = async (page, config, _root, ctx) => {
  const host = page.locator('[data-testid="background-host"]').first();
  const before = await host.evaluate((el) => (el as HTMLElement).style.background).catch(() => '');
  // The run can end before sendPrompt returns, so the run-end watch starts before the send.
  const sinceT = Date.now();
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const changedP = page
    .waitForFunction(
      (prev) => (document.querySelector('[data-testid="background-host"]') as HTMLElement | null)?.style.background !== prev,
      before,
      { timeout: 90000 },
    )
    .then(() => true as const);
  const changed = !!(await waitForUiOrRunEnd(page, changedP, { timeoutMs: 90000, sinceT })).ui;
  await settle(page, msgCount, ctx);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  await finish(page, config, ctx, changed ? undefined : 'change_background never ran: the background did not change.');
  await sleep(1500);
};

/** Components as Tools: show_incident must render the incident card with the id (FINDINGS.md #19). */
export const runToolBasedAction: PageActionHandler = async (page, config, _root, ctx) => {
  // The run can end before sendPrompt returns, so the run-end watch starts before the send.
  const sinceT = Date.now();
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const card = page.locator('app-incident-card article').last();
  const shown = !!(await waitForUiOrRunEnd(page, card, { timeoutMs: 90000, sinceT })).ui;
  await settle(page, msgCount, ctx);
  if (!shown) {
    await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
    await finish(page, config, ctx, 'show_incident never rendered the incident card.');
    return;
  }
  const text = (await card.innerText().catch(() => '')) || '';
  await glideTo(page, card, 2500);
  await finish(page, config, ctx, /INC-4711/i.test(text) ? undefined : `The incident card rendered without the id: "${text.slice(0, 80)}"`);
};

/**
 * Tool Call Rendering: the weather card must show the city and the tool result (FINDINGS.md #20).
 * The page's handler fetches /api/weather, which the page never provides: ng serve answers with index.html.
 */
export const runToolRenderingAction: PageActionHandler = async (page, config, _root, ctx) => {
  // The run can end before sendPrompt returns, so the run-end watch starts before the send.
  const sinceT = Date.now();
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const card = page.locator('app-weather-card article').last();
  const shown = !!(await waitForUiOrRunEnd(page, card, { timeoutMs: 90000, sinceT })).ui;
  await settle(page, msgCount, ctx);
  if (!shown) {
    await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
    await finish(page, config, ctx, 'The weather card never reached "complete": getWeather did not render.');
    return;
  }
  const result = ((await card.locator('p').innerText().catch(() => '')) || '').trim();
  await glideTo(page, card, 2500);
  // ✅ + Note (owner, 2026-11-20): /api/weather is the reader's own placeholder endpoint; the card rendering is the feature.
  if (!result || /<!doctype html|<html/i.test(result)) ctx.warn(`Card rendered; tool result is not weather ("${result.slice(0, 60)}"): /api/weather is a placeholder the page doesn't provide.`);
  await sleep(1500);
};


/** Observed facts for a failure text: which runtime URLs the page called and what its /info says (no secrets). */
async function runtimeInfo(page: Page): Promise<string> {
  const urls = await page
    .evaluate(() => [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /:828\d\//.test(u)).map((u) => u.replace(/\?.*$/, '')))])
    .catch(() => [] as string[]);
  const base = (urls.find((u) => /\/api\/copilotkit/.test(u)) ?? '').replace(/(\/api\/copilotkit).*$/, '$1');
  let info = '';
  if (base) {
    info = await page
      .evaluate(async (u) => {
        try {
          const r = await fetch(`${u}/info`);
          const j: any = await r.json().catch(() => ({}));
          const pick = { status: r.status, audioFileTranscriptionEnabled: j.audioFileTranscriptionEnabled, threadEndpoints: j.threadEndpoints, a2ui: j.a2ui, mcpApps: j.mcpApps ?? j.mcpServers, agents: Object.keys(j.agents ?? {}) };
          return JSON.stringify(pick);
        } catch (e) { return `info fetch failed: ${String(e)}`; }
      }, base)
      .catch(() => '');
  }
  return `Runtime calls: ${urls.slice(0, 6).join(', ') || 'none'}; ${base || 'runtime'}/info: ${info || 'n/a'}`;
}

/** A2UI: ask for a catalog component; A2UI stays off without the never-defined catalog. */
export const runA2uiAction: PageActionHandler = async (page, config, root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const surface = page.locator('copilot-a2ui-surface, copilot-a2ui-activity-renderer, copilot-a2ui-tool-renderer');
  const rendered = await surface.first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
  const reply = await lastReply(page);
  if (reply) await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  if (!rendered) mark('error');
  await sleep(1500);
  await typecheck(root, 'a2ui');
  await writeFinding(page, config.id, config);
  if (!rendered) ctx.fail(`No A2UI surface rendered; the agent's reply text: "${reply.slice(0, 120)}". ${await runtimeInfo(page)}`);
};

/** MCP Apps: provideMCPApps() alone; the page gives no MCP server, so no app resource can come back. */
export const runMcpAppsAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const app = page.locator('copilot-mcp-apps-activity-renderer, copilot-mcp-apps-widget');
  const rendered = await app.first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
  const reply = await lastReply(page);
  if (reply) await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  if (!rendered) mark('error');
  await sleep(1500);
  await writeFinding(page, config.id, config);
  if (!rendered) ctx.fail(`No MCP app rendered; the agent's reply text: "${reply.slice(0, 120)}". ${await runtimeInfo(page)}`);
};

/** Open Generative UI: the sandboxed iframe must render; clicking a button calls setDashboardFilter. */
export const runOpenGenUiAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const sel = '[data-testid="open-generative-ui-final-sandbox"]';
  const frame = page.locator(sel).last();
  // 75 s: under the 90 s freeze limit (review 2026-11-18)
  const shown = await frame.waitFor({ state: 'visible', timeout: 75000 }).then(() => true).catch(() => false);
  await settle(page, msgCount, ctx, 5000);
  if (!shown) {
    mark('error');
    await writeFinding(page, config.id, config);
    ctx.fail(`No sandboxed UI rendered: "${(await lastReply(page)).slice(0, 120)}"`);
    return;
  }
  await glideTo(page, frame, 2000);
  const btn = page.frameLocator(sel).last().getByRole('button', { name: /open/i }).first();
  const clicked = await btn.click({ timeout: 10000 }).then(() => true).catch(() => false);
  await sleep(2000);
  const filter = await page.evaluate(() => sessionStorage.getItem('dashboard-filter')).catch(() => null);
  if (!clicked) ctx.warn('Could not click the Open button inside the sandbox.');
  else if (!filter) ctx.fail('Clicking a sandbox button never called setDashboardFilter (sessionStorage dashboard-filter is empty).');
};


/** Text of the popup's last reply, '' while there is none (never waits for one). */
const popupLastReply = async (page: Page) =>
  ((await page.locator('copilot-popup copilot-chat-assistant-message').allInnerTexts().catch(() => [] as string[])).at(-1) ?? '').trim();

export const runPrebuiltAction: PageActionHandler = async (page, config, _root, ctx) => {
  const inline = 'app-support-chat';
  // Shown only: the take's one message goes to the popup (owner, 2026-12-23: no extra model calls).
  if (!(await visibleWithin(page.locator(`${inline} textarea`).first(), 15000))) ctx.fail('The inline chat (agentId="support") did not render.');
  await glideTo(page, page.locator(inline).first(), 2500);
  mark('click', 'popup launcher');
  const launcher = page.locator('copilot-popup button[aria-label="Open Copilot chat"]').first();
  if ((await launcher.count()) === 0) {
    ctx.fail('No popup launcher button rendered.');
    return;
  }
  await glideClick(page, launcher).catch(async () => launcher.click({ force: true }));
  await sleep(1500);
  const popup = page.locator('copilot-popup [role="dialog"]').first();
  const sidebarClose = page.locator('copilot-sidebar header button[aria-label="Close Copilot sidebar"]').first();
  if (!(await popup.isVisible().catch(() => false)) && (await sidebarClose.isVisible().catch(() => false))) {
    // Both launchers sit on the same spot and the sidebar's is on top, so no mouse click reaches the
    // popup's (doc-caused, FINDINGS.md minor notes). The clip keeps that on screen, then opens the
    // popup the one way a reader still can: the keyboard (Shift+Tab to its launcher, Enter).
    mark('error', 'the sidebar opened instead of the popup');
    ctx.warn('Clicking the popup launcher opened the sidebar, not the popup: both launchers sit on the same bottom-right spot. The popup was then opened with the keyboard.');
    await sleep(2000);
    await glideClick(page, sidebarClose);
    await sleep(1200); // closing puts the focus on the sidebar's launcher; the popup's is the one before it
    await page.keyboard.press('Shift+Tab');
    await sleep(1200);
    const focused = await launcher.evaluate((el) => el === document.activeElement).catch(() => false);
    if (!focused) {
      ctx.fail('The popup launcher could not be reached: covered by the sidebar launcher, and Shift+Tab did not focus it.');
      return;
    }
    await page.keyboard.press('Enter');
    await sleep(1500);
  }
  if (!(await popup.isVisible().catch(() => false))) {
    mark('error', 'popup did not open');
    await sleep(2000);
    ctx.fail('The popup did not open.');
    return;
  }
  // The send button must be the popup's own: the default selector finds the inline chat's first, and
  // a click there lands on the popup's backdrop and closes it.
  await sendPrompt(page, config.prompt, {
    timeoutMs: 15000,
    inputSelector: 'copilot-popup textarea',
    submitSelector: 'copilot-popup button[aria-label="Send message"]',
  });
  let popupReply = '';
  for (let i = 0, stable = 0; i < 60 && stable < 3; i++) {
    await sleep(1000);
    const now = await popupLastReply(page);
    stable = now && now === popupReply ? stable + 1 : 0;
    popupReply = now;
  }
  if (!popupReply) ctx.fail('The popup opened but the message got no reply in the popup.');
  else await glideTo(page, page.locator('copilot-popup copilot-chat-assistant-message').last(), 3000);
};

/**
 * Multimodal attachments: attach the chart image, ask about it, the reply reads it.
 * The model can guess "Q4" without the image, so the backend log decides too: the Agent Spec
 * adapter logs every content part it drops (FINDINGS.md #12).
 */
export const runAttachmentsAction: PageActionHandler = async (page, config, root, ctx) => {
  const backendLog = join(root, 'logs', 'backend-8371.log');
  const logFrom = existsSync(backendLog) ? readFileSync(backendLog, 'utf-8').length : 0;
  await attachImage(page, root);
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const reply = await lastReply(page);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  const logNew = existsSync(backendLog) ? readFileSync(backendLog, 'utf-8').slice(logFrom) : '';
  const dropped = logNew.split('\n').find((l) => /Skipping non-text '(image|document)' content part/.test(l));
  const readIt = /quarterly|revenue|q4|300/i.test(reply);
  await finish(page, config, ctx,
    dropped ? `The backend dropped the attached image: ${dropped.trim().slice(0, 200)}`
    : !readIt ? `The agent did not read the attached chart: "${reply.slice(0, 160)}"` : undefined);
};

/**
 * Voice: the demo uses the real mic. The take's browser plays `fakeMicWav` (pages.config.ts) as the
 * microphone; click Transcribe, let the prompt play, click Finish, the runtime's transcription
 * service fills the composer, then send it and wait for the reply.
 */
export const runVoicePageAction: PageActionHandler = async (page, config, _root, ctx) => {
  const startBtn = page.locator('copilot-chat-input button[aria-label="Transcribe"]').first();
  const finishBtn = page.locator('copilot-chat-input button[aria-label="Finish"]').first();
  const input = page.locator('copilot-chat-input textarea').first();
  const hasMic = await startBtn.waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false);
  if (!hasMic) {
    mark('error', 'no mic button in the composer');
    ctx.fail(`No mic button in the composer. ${await runtimeInfo(page)}`);
    await writeFinding(page, config.id, config);
    return;
  }
  const msgCount = await page.locator('copilot-chat-assistant-message').count();
  await glideClick(page, startBtn);
  mark('action', 'mic on: speaking the prompt');
  await finishBtn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await sleep(5500); // the wav: 0.3 s lead-in, ~3.7 s of speech, then silence
  await glideClick(page, finishBtn);
  mark('action', 'mic off: transcribing');
  let text = '';
  const until = Date.now() + 45000;
  while (Date.now() < until && !text) {
    text = (await input.inputValue().catch(() => '')).trim();
    if (!text) await sleep(500);
  }
  console.log(`   🎙️ Transcribed: "${text}"`);
  if (!text) {
    mark('error', 'transcription left the composer empty');
    ctx.fail(`Nothing was transcribed into the composer. ${await runtimeInfo(page)}`);
    await writeFinding(page, config.id, config);
    return;
  }
  await glideTo(page, input, 1500);
  await page.keyboard.press('Enter');
  await settle(page, msgCount, ctx);
  const reply = (await page.locator('copilot-chat-assistant-message').last().innerText().catch(() => '')) || '';
  console.log(`   💬 Reply: "${reply.slice(0, 200)}"`);
  if (!reply.trim()) ctx.fail(`No reply to the transcribed prompt "${text}".`);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  await writeFinding(page, config.id, config);
};

/** CSS customization: user bubble blue (#2563eb), assistant bubble pale blue (#eff6ff). */
export const runCssAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const bg = (sel: string) =>
    page.locator(sel).last().evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => '');
  const user = await bg('.support-chat .copilotKitUserMessage');
  const assistant = await bg('.support-chat .copilotKitAssistantMessage');
  ctx.warn(`Computed backgrounds: user ${user}, assistant ${assistant}`);
  if (user !== 'rgb(37, 99, 235)') ctx.fail(`The user message is not restyled: background ${user || 'element missing'}`);
  if (assistant !== 'rgb(239, 246, 255)') ctx.fail(`The assistant message is not restyled: background ${assistant || 'element missing'}`);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  await sleep(3000); // hold on the styled reply so the clip doesn't stop mid-glide (end mark landed past the video, review 2026-11-18)
};

/** Slots: every assistant reply renders through the custom component ("Assistant" label). */
export const runSlotsAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await page.locator('app-custom-assistant-message').first().waitFor({ state: 'visible', timeout: 60000 }).catch(() => {});
  await settle(page, msgCount, ctx);
  await sleep(2000);
  const custom = page.locator('app-custom-assistant-message');
  const text = (await custom.last().innerText().catch(() => '')).trim();
  ctx.warn(`Custom message text: ${text.slice(0, 160)}`);
  if ((await custom.count()) === 0 || !/Assistant/.test(text)) ctx.fail('The reply did not render through CustomAssistantMessageComponent.');
  else if (text.replace(/^Assistant\s*/, '').trim() === '') ctx.fail('The custom assistant message rendered with no content.');
  else await glideTo(page, custom.last(), 2500);
};

/**
 * Threads Drawer, "list, switch": New Conversation empties the chat, then a click on the earlier
 * conversation brings its messages back. UI clicks only, no chat message. Returns what failed.
 */
async function switchInDrawer(page: Page, reply: string): Promise<string | undefined> {
  const drawer = page.locator('copilotkit-threads-drawer').first(); // Playwright reads its open shadow root
  // The conversation just held is the drawer's active row; its id finds it again among rows with the same name.
  const active = drawer.locator('li[data-thread-id][aria-selected="true"]').first();
  const id = await active.getAttribute('data-thread-id', { timeout: 15000 }).catch(() => null);
  if (!id) return 'The drawer does not list the conversation just held as the active one.';
  const messages = page.locator('copilot-chat-assistant-message');
  mark('click', 'New Conversation');
  await glideClick(page, drawer.locator('[part="new-thread-button"]').first());
  const emptied = await messages.first().waitFor({ state: 'detached', timeout: 10000 }).then(() => true).catch(() => false);
  await sleep(2500);
  if (!emptied) return 'New Conversation did not start an empty chat.';
  mark('click', 'earlier conversation');
  await glideClick(page, drawer.locator(`li[data-thread-id="${id}"]`).first());
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const want = flat(reply).slice(0, 40);
  let back = false;
  for (let i = 0; i < 40 && !back; i++) {
    await sleep(500);
    back = (await messages.allInnerTexts().catch(() => [] as string[])).some((t) => flat(t).includes(want));
  }
  if (!back) return 'Reopening the earlier conversation from the drawer did not bring its messages back.';
  await glideTo(page, messages.last(), 3500);
  return undefined;
}

/** Threads Drawer: the drawer lists the conversation next to the chat and switches between conversations. */
export const runThreadsDrawerAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  await sleep(3000);
  const drawer = page.locator('copilot-threads-drawer').first();
  // The drawer is a web component (shadow DOM) that may start collapsed behind a launcher: open it like a reader would.
  const opener = drawer.getByRole('button', { name: /open.*(thread|drawer|conversation)/i }).first();
  if (await opener.isVisible().catch(() => false)) {
    await glideClick(page, opener).catch(async () => opener.click({ force: true }).catch(() => {}));
    await sleep(2000);
  }
  // String body (not a closure): tsx's __name helper does not exist in the browser.
  const text = (
    await drawer
      .evaluate((el) => new Function('el', "const w=(n)=>n.nodeType===3?(n.textContent||''):[...((n.shadowRoot&&n.shadowRoot.childNodes)||[]),...n.childNodes].map(w).join(' ');return w(el);")(el) as string)
      .catch((e) => `evaluate failed: ${String(e).slice(0, 80)}`)
  ).replace(/\s+/g, ' ').trim();
  await glideTo(page, drawer, 2500);
  ctx.warn(`Drawer text: ${text.slice(0, 300).replace(/\s+/g, ' ')}`);
  const empty = !text || text.startsWith('evaluate failed');
  if (empty) mark('error', 'drawer renders empty: no list, no locked state');
  const reply = await lastReply(page);
  if (!reply) ctx.fail('No assistant reply in the chat (the run did not complete).');
  if (!empty && reply) {
    const problem = await switchInDrawer(page, reply);
    if (problem) {
      mark('error', problem);
      ctx.fail(problem);
    }
  }
  await writeFinding(page, config.id, config);
  if (empty) ctx.fail(`CopilotThreadsDrawer renders an empty panel: no thread list and no locked state. ${await runtimeInfo(page)}`);
};

/** Headless Threads: the injectThreads list shows the conversation. */
export const runHeadlessThreadsAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  if (!(await lastReply(page))) ctx.fail('No assistant reply in the chat (the run did not complete).');
  const list = page.locator('app-thread-list').first();
  // This take's chat is about otters; every earlier take asked for a tip, so the switch is visible.
  const mine = /otter/i;
  const listed = await visibleWithin(list.locator('button').filter({ hasText: mine }).first(), 20000);
  if (!listed) ctx.warn('The conversation just held is not in the thread list by its name.');
  await glideTo(page, list, 2500);
  let problem: string | undefined;
  if ((await list.locator('button').count()) <= 1) {
    problem = `injectThreads lists no conversation after a chat on agent "support": only the New conversation button. ${await runtimeInfo(page)}`;
  } else {
    // Reopen an older saved chat: UI click only, no chat message.
    const others = list.locator('button').filter({ hasNotText: /otter|new conversation|untitled|^\s*retry\s*$/i });
    const earlier = others.filter({ hasText: /learning/i }); // this page's own earlier takes
    const older = (await earlier.count()) > 0 ? earlier.first() : others.first();
    if ((await older.count()) === 0) {
      problem = 'No older saved chat in the thread list to open.';
    } else {
      const user = page.locator('copilot-chat-user-message');
      mark('click', 'older saved chat');
      await glideClick(page, older);
      const left = await user.filter({ hasText: mine }).first().waitFor({ state: 'hidden', timeout: 20000 }).then(() => true).catch(() => false);
      const loaded =
        left &&
        (await visibleWithin(user.filter({ hasText: /\S/ }).first(), 20000)) &&
        (await visibleWithin(page.locator('copilot-chat-assistant-message').filter({ hasText: /\S/ }).first(), 20000));
      if (!left) problem = 'Clicking an older saved chat did not switch the chat: the current messages stayed.';
      else if (!loaded) problem = 'Clicking an older saved chat did not load its messages.';
      else await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 3500);
    }
  }
  if (problem) {
    mark('error', problem);
    await sleep(2000);
  }
  await writeFinding(page, config.id, config);
  if (problem) ctx.fail(problem);
};

/** Ends a take: finding tail for ❌/⚠️ pages (FINDING_NOTES set), then fail if the check failed. */
async function finish(page: Page, config: Parameters<PageActionHandler>[1], ctx: ActionContext, failure?: string) {
  if (failure) mark('error');
  if (FINDING_NOTES[config.id]) await writeFinding(page, config.id, config);
  if (failure) ctx.fail(failure);
}

/** Shared State: click "Mark high priority" (agent.setState), ask the agent; the page says it answers "high". */
export const runSharedStatePageAction: PageActionHandler = async (page, config, _root, ctx) => {
  await glideClick(page, page.getByRole('button', { name: 'Mark high priority' }).first());
  await sleep(1500);
  const shown = await page.getByText('Priority: high').first().isVisible().catch(() => false);
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const reply = await lastReply(page);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  await finish(page, config, ctx,
    !shown ? 'The panel never showed "Priority: high" after the click.'
    : !/\bhigh\b/i.test(reply) ? `The agent did not answer "high" after agent.setState: "${reply.slice(0, 160)}"` : undefined);
};

/** Agent Read-Only Context: click "Use London time", ask; the agent should see Ada, Europe/London, record-42. */
export const runAgentReadonlyAction: PageActionHandler = async (page, config, _root, ctx) => {
  await glideClick(page, page.getByRole('button', { name: 'Use London time' }).first());
  await sleep(1500);
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const reply = await lastReply(page);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  const ok = /ada/i.test(reply) && /london/i.test(reply);
  if (ok && !/record-42/i.test(reply)) ctx.warn(`Reply did not name the selected record: "${reply.slice(0, 160)}"`);
  await finish(page, config, ctx, ok ? undefined : `The agent never saw the app context (Ada, Europe/London): "${reply.slice(0, 160)}"`);
};

/** HITL Overview: approval card appears in chat, Approve, the run continues. */
export const runHitlPageAction: PageActionHandler = async (page, config, _root, ctx) => {
  // The run can end before sendPrompt returns, so the run-end watch starts before the send
  // (without it the take froze ~90 s on a run that had already answered in text).
  const sinceT = Date.now();
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  const card = page.locator('app-approval-card').last();
  const shown = !!(await waitForUiOrRunEnd(page, card, { timeoutMs: 90000, sinceT })).ui;
  let resumed = false;
  let decisionLost = '';
  if (shown) {
    await glideTo(page, card, 2000);
    await glideClick(page, card.getByRole('button', { name: 'Approve' }));
    await settle(page, msgCount, ctx, 5000);
    resumed = (await card.getByRole('button', { name: 'Approve' }).count()) === 0 && (await lastReply(page)).length > 0;
    const r = await lastReply(page);
    if (resumed && !/approved/i.test(r)) { resumed = false; decisionLost = r.slice(0, 160); }
    await sleep(1500);
  } else {
    // Text-only reply: settle emits the clip's `result` mark (without it the result line was dropped).
    await settle(page, msgCount, ctx);
    await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  }
  await finish(page, config, ctx,
    !shown ? 'The approval card never appeared: requestApproval was not called.'
    : decisionLost ? `After Approve the agent never got { approved: true }: "${decisionLost}"` : !resumed ? 'After Approve the run did not continue.' : undefined);
};

/** useInterrupt / Headless Interrupts: the interrupt UI appears above the chat; resolve it; the run resumes. */
export const runInterruptAction: PageActionHandler = async (page, config, _root, ctx) => {
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  let decisionLost = '';
  const host = page.locator(config.id === 'use-interrupt' ? 'app-interrupt-panel section' : 'app-ticket-approval section').first();
  const shown = await waitStep(page, host, 'interrupt UI', { timeoutMs: 90000 });
  let resumed = false;
  if (shown) {
    await glideTo(page, host, 2000);
    const choice = host.getByRole('button').filter({ hasNotText: 'Cancel' });
    const hasChoice = (await choice.count()) > 0;
    if (config.id === 'use-interrupt' && !hasChoice) ctx.warn('The panel shows no choices (only Cancel): event.value has no title/choices.');
    const btn = config.id === 'use-interrupt' ? (hasChoice ? choice.first() : host.getByRole('button', { name: 'Cancel' })) : host.getByRole('button', { name: 'Approve' });
    await glideClick(page, btn);
    const gone = await host.waitFor({ state: 'hidden', timeout: 30000 }).then(() => true).catch(() => false);
    await settle(page, msgCount, ctx, 5000);
    resumed = gone && (await lastReply(page)).length > 0;
    const r = await lastReply(page);
    if (resumed && !/\bapprov|cancel|declin|reject|ship|\bhold\b/i.test(r)) decisionLost = r.slice(0, 160);
    if (resumed) await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  }
  await finish(page, config, ctx,
    !shown ? 'No interrupt UI appeared: the agent never paused.'
    : !resumed ? 'Resolving the interrupt did not resume the run.'
    : decisionLost ? `The run resumed but the agent never saw the decision: "${decisionLost}"` : undefined);
};

/** WebMCP: the CopilotKit agent calls searchOrders; also note whether document.modelContext exists. */
export const runWebmcpAction: PageActionHandler = async (page, config, _root, ctx) => {
  const hasMc = await page.evaluate(() => 'modelContext' in document).catch(() => false);
  if (!hasMc) ctx.warn('document.modelContext is not available in this browser (WebMCP needs the Chrome flag / origin trial); the mirror is not observable in the take.');
  const msgCount = await sendPrompt(page, config.prompt, { timeoutMs: 15000 });
  await settle(page, msgCount, ctx);
  const reply = await lastReply(page);
  await glideTo(page, page.locator('copilot-chat-assistant-message').last(), 2500);
  const calls = await page.evaluate(() => (window as unknown as { __searchOrdersCalls?: string[] }).__searchOrdersCalls ?? []).catch(() => [] as string[]);
  if (calls.length) ctx.warn(`searchOrders handler ran with: ${calls.join(', ')}`);
  // The WebMCP feature is the browser-agent path; the CopilotKit agent path is the Frontend Tools page's.
  if (!calls.length) ctx.fail("searchOrders was never called.");
  else if (!/ORD-1001/i.test(reply)) ctx.warn(`searchOrders ran but its result never reached the reply: "${reply.slice(0, 160)}"`);
  await finish(page, config, ctx);
};
