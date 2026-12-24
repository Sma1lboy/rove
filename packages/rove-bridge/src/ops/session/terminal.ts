import { randomBytes, randomUUID } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { savedTabEngine } from "@sma1lboy/rove-api/cli/api/tabs/tab-respawn.ts"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { refreshBotFiles } from "@sma1lboy/rove-core/bots/session.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { followUpsPath, keepsFollowUp, takeFollowUp } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { handOver } from "@sma1lboy/rove-core/engine/headless/hand-over.ts"
import {
  defersOpenCard,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { openQuestion } from "@sma1lboy/rove-core/engine/headless/question.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { giveBackDocNote, takeDocNote } from "@sma1lboy/rove-core/engine/hooks/doc-note.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import {
  type ChatForkPlan,
  liveSourceProtocol,
  planWorktreeHandoff,
} from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { buildHandoffPrompt } from "@sma1lboy/rove-core/engine/session/session-handoff.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import { buildPRPrompt, unreadPRPrompt } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { requireMachine, withRepoThere } from "@sma1lboy/rove-core/machines/forward.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-lifecycle.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  AT_MENU,
  type SerializedTask,
  mayHaveLanded,
  refusedAtMenu,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { SEND_UNKNOWN, type SentNote, claimSend, noteSend } from "@sma1lboy/rove-daemon/daemon/infra/sent-once.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { BridgeError, optBool, optInt, optStr, str } from "../../transport/protocol.ts"
import { sessionHome } from "../api.ts"
import {
  absPath,
  codeWorktree,
  flag,
  optText,
  sendReason,
  tabId,
  taskId,
  taskOrigin,
  taskWorktree,
  text,
} from "../args.ts"
import { type AttachmentDeps, attachmentOps } from "../files/attachments.ts"
import { promptOn, remoteRepoRef, taskOpDeps } from "../tasks/tasks-shared.ts"
import type { Args, BridgeApi, OpContext, OpTable } from "../types.ts"

const MAX_ATTEMPTS = 5

const PROMPT_MAX = 100_000

const TAIL_CHARS = 8_000

export interface TerminalOpDeps extends AttachmentDeps {
  readTab(taskId: string, tabId: string): TerminalTab | undefined
  planHandoff(
    active: TerminalTab,
    source: VendorId,
    worktree: string,
    taskTitle?: string,
    review?: boolean,
    origin?: TranscriptOrigin,
  ): Promise<ChatForkPlan>
  prPrompt(worktree: string): Promise<string>
}

const realDeps: TerminalOpDeps = {
  attachmentsDir: promptAttachmentsDir,
  now: () => new Date(),
  nonce: () => randomBytes(4).toString("hex"),
  writeFile(path, bytes) {
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 })
    writeFileSync(path, bytes, { mode: 0o600 })
  },
  sendToMachine: (alias, path) => sendFileToMachine(requireMachine(alias), path),
  readTab(task, tab) {
    const snapshot = loadStateFile()[terminalTabsKey(task)] as { tabs?: TerminalTab[] } | undefined
    return snapshot?.tabs?.find((t) => t.id === tab)
  },
  planHandoff: planWorktreeHandoff,
  prPrompt: buildPRPrompt,
}

function gitRef(args: Args, name: string): string {
  const v = args[name]
  const ok =
    typeof v === "string" &&
    v.length <= 200 &&
    /^[A-Za-z0-9][A-Za-z0-9._/@+-]*$/.test(v) &&
    !v.includes("..") &&
    !v.includes("//") &&
    !v.endsWith("/") &&
    !v.endsWith(".") &&
    !v.endsWith(".lock") &&
    !v.includes("@{")
  if (!ok) throw new BridgeError("BAD_ARGS", `${name} is not a branch name`)
  return v
}

function engineId(args: Args, name = "engine"): string | undefined {
  const v = optStr(args, name)
  if (v === undefined) return undefined
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(v)) throw new BridgeError("BAD_ARGS", `${name} is not an engine id`)
  return v
}

function tabTitle(args: Args): string {
  const title = text(args, "title", 80).trim()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(title)) throw new BridgeError("BAD_ARGS", "title must be one line")
  return title
}

async function runTabForkTask(a: Args, api: BridgeApi) {
  const count = optInt(a, "count", 1, MAX_ATTEMPTS) ?? 1
  const source = a.source === undefined || a.source === null ? undefined : taskId(a, "source")
  const code = source === undefined ? undefined : api.codeOf?.(source)
  const away = source === undefined || code ? undefined : api.machineOf?.(source)
  const repo = away || code ? "" : absPath(a, "repo")
  const baseBranch = gitRef(a, "baseBranch")
  const prompt = text(a, "prompt", PROMPT_MAX)
  const engine = engineId(a)
  const remember = () => {
    if (engine && !away) taskOpDeps.rememberEngine(engine)
  }
  const title = optText(a, "title", 200)
  type Added = { taskId?: string; groupId?: string; tasks?: ReadonlyArray<{ taskId: string }> }
  const tail = [flag("prompt", prompt), ...(engine ? [flag("command", engine)] : [])]
  const forkFrom = count === 1 && a.forkFrom !== undefined && a.forkFrom !== null ? taskId(a, "forkFrom") : undefined
  let forkRefused: string | undefined
  if (forkFrom) {
    try {
      const res = await api.verb<Added>(
        "add",
        [flag("fork", forkFrom), flag("title", title ?? deriveTitleFromPrompt(prompt)), ...tail],
        away,
      )
      if (res.taskId) {
        remember()
        return { taskIds: [res.taskId], forked: true }
      }
    } catch (err) {
      if (!(err instanceof BridgeError) || err.code !== "FORK_UNSUPPORTED") throw err
      forkRefused = err.message.replace("FORK_UNSUPPORTED: ", "")
    }
  }
  const place = code
    ? [
        flag("repo", (await codeWorktree<SerializedTask>(api, source as string)).task.repo),
        flag("workspace-on", code.machine),
      ]
    : [flag("repo", away ? remoteRepoRef(a) : repo)]
  const argv = [...place, flag("base-branch", baseBranch), ...tail]
  if (title) argv.push(flag("title", title))
  if (count > 1) argv.push(flag("count", count))
  const add = () => api.verb<Added>("add", argv, away)
  const res = await (away || code ? withRepoThere(add) : add())
  const taskIds = res.tasks ? res.tasks.map((t) => t.taskId) : res.taskId ? [res.taskId] : []
  if (taskIds.length === 0) throw new BridgeError("ADD_FAILED", "no task was created")
  remember()
  return {
    taskIds,
    ...(count > 1 && res.groupId ? { groupId: res.groupId } : {}),
    ...(forkRefused ? { forkRefused } : {}),
  }
}

async function runTabHandoff(deps: TerminalOpDeps, a: Args, api: BridgeApi) {
  const id = taskId(a)
  const tab = tabId(a)
  const { task, worktree } = await taskWorktree<SerializedTask>(api, id)
  const active = deps.readTab(id, tab) ?? ({ ...initialTabs().tabs[0], id: tab } as TerminalTab)
  const tabVendor = ((active.kind === "engine" ? active.vendor : undefined) ?? task.vendor) as VendorId
  const source = liveSourceProtocol(active, tabVendor)
  const review = optBool(a, "review")
  const plan = await deps.planHandoff(active, source, worktree, task.title, review, taskOrigin(api, task))
  if (plan.kind === "no-transcript" && plan.unmatched) return { kind: plan.kind, engine: plan.engine }
  if (plan.kind !== "handoff" && active.kind === "engine") {
    const reply = await api
      .verb<{ terminal?: { tail?: readonly string[] } }>("read-output", [
        flag("task-id", id),
        flag("tab", tab),
        flag("source", "terminal"),
      ])
      .catch(() => null)
    const tail = (reply?.terminal?.tail ?? []).join("\n").trim().slice(-TAIL_CHARS)
    if (tail) {
      const fromEngine = engineDisplayName(source)
      const prompt = buildHandoffPrompt({
        fromEngine,
        worktree,
        terminalTail: tail,
        ...(task.title ? { taskTitle: task.title } : {}),
      })
      return { kind: "handoff", prompt }
    }
  }
  return plan.kind === "handoff"
    ? { kind: "handoff", prompt: plan.prompt }
    : plan.kind === "no-transcript"
      ? { kind: plan.kind, engine: plan.engine }
      : { kind: plan.kind }
}

async function sendDirect(a: Args, prompt: string, bot: boolean, { api, streams }: OpContext, began: () => void) {
  if (a.tabId === undefined || a.tabId === null) return null
  const id = taskId(a)
  const tab = tabId(a)
  const live = api.machineOf?.(id) ? null : readHeadlessLive(headlessLivePath(id, tab))
  const { ask } = a
  const waits = a.followUp === true && a.queue !== true && live?.followUps === true
  if (typeof ask === "string" && a.aside !== true && live && (waits || !live.took) && ask !== openQuestion(live.ask))
    throw new BridgeError("QUESTION_CHANGED", "the question on screen changed before this message arrived")
  if (waits) {
    const token = text(a, "once", 200)
    began()
    if (!live.followUpsKept)
      sendHeadlessControl(headlessControlPath(id, tab), { op: "follow-up", id: token, text: prompt })
    else if ((await handOver(id, tab, { op: "follow-up", id: token, text: prompt })) !== "taken")
      throw new BridgeError("UNCONFIRMED", "the session did not say whether it took this message", { spent: true })
    return { delivered: true, followUp: token }
  }
  if (defersOpenCard(live) && !live?.took) {
    began()
    sendHeadlessControl(headlessControlPath(id, tab), {
      op: "reply",
      text: prompt,
      own: true,
      ...(a.aside === true ? { ask: "" } : typeof ask === "string" ? { ask } : {}),
    })
    return { delivered: true }
  }
  const stream = `${id}::${tab}`
  const terminal = streams?.get(stream)
  const task = api.localTask?.(id)
  if (!terminal || !task || bot || live || a.queue || a.followUp || typeof a.terminalEngine !== "string") return null
  if (prompt.includes("\x1b")) throw new BridgeError("BAD_ARGS", "unexpected terminal escape in prompt")
  const engine = text(a, "terminalEngine", 128)
  began()
  const askDocs = (name: "doc.notice", payload: Record<string, unknown>) => api.rpc(name, payload)
  const news = await takeDocNote(askDocs, { taskId: id, tabId: tab, engine }, prompt)
  const said = news?.text ? `${news.text}\n\n${prompt}` : prompt
  let sent: boolean
  try {
    sent = await terminal.submit(stream, said, engine, savedTabEngine(task, tab))
  } catch (err) {
    if (mayHaveLanded(err)) throw err
    await giveBackDocNote(askDocs, news)
    if (refusedAtMenu(err)) throw new BridgeError(AT_MENU, (err as Error).message)
    return { delivered: false, reason: err instanceof Error ? err.message : String(err) }
  }
  if (!sent) await giveBackDocNote(askDocs, news)
  if (!sent) throw new BridgeError("NO_ENGINE_TAB", "the session ended before this message went in")
  return { delivered: true }
}

function writtenFor(a: Args, api: BridgeApi): string[] {
  const id = taskId(a)
  if (a.aside === true || a.tabId === undefined || a.tabId === null || api.machineOf?.(id)) return []
  if (!readHeadlessLive(headlessLivePath(id, tabId(a)))?.took) return []
  return [flag("ask", typeof a.ask === "string" ? a.ask || "none" : "any")]
}

interface VerbReply {
  readonly delivered?: boolean
  readonly queued?: boolean
  readonly queueId?: unknown
  readonly position?: unknown
  readonly reason?: unknown
  readonly targetDetail?: unknown
}

async function pastOlderDaemon(a: Args, prompt: string, once: string | undefined): Promise<VerbReply> {
  const outcome = await handOver(taskId(a), tabId(a), {
    id: once ?? randomUUID(),
    text: prompt,
    own: true,
    ...(typeof a.ask === "string" ? { ask: a.ask } : {}),
  })
  if (outcome === "refused")
    throw new BridgeError("QUESTION_CHANGED", "the question on screen changed before this message arrived")
  if (outcome === "unknown")
    throw new BridgeError("UNCONFIRMED", "the session did not say whether it took this message")
  return { delivered: true }
}

async function sendByVerb(a: Args, prompt: string, api: BridgeApi) {
  const argv = [flag("task-id", taskId(a)), "--plain", flag("prompt", prompt)]
  if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
  if (a.queue === true) argv.push("--queue")
  const once = typeof a.once === "string" && a.once !== "" ? a.once : undefined
  const written = writtenFor(a, api)
  const res = await api.verb<VerbReply>("send", [...argv, ...written], undefined, once).catch((err) => {
    if (written.length > 0 && err instanceof BridgeError && err.code === "BAD_FLAG" && err.message.includes("--ask"))
      return pastOlderDaemon(a, prompt, once)
    throw err
  })
  if (res.queued === true) return { delivered: false, queued: true, queueId: res.queueId, position: res.position }
  if (res.delivered === true) return { delivered: true }
  return { delivered: false, reason: sendReason(res.targetDetail ?? res.reason) ?? "not confirmed" }
}

export async function runTabSend(a: Args, ctx: OpContext) {
  const id = taskId(a)
  const typed = text(a, "prompt", PROMPT_MAX)
  const once = typeof a.once === "string" && a.once !== "" ? a.once : undefined
  const before = once === undefined ? null : claimSend("bridge", once)
  const tab = once !== undefined && a.tabId != null && !ctx.api.machineOf?.(id) ? tabId(a) : null
  const asleep = tab !== null && !readHeadlessLive(headlessLivePath(id, tab))
  const kept = tab !== null && once !== undefined && keepsFollowUp(followUpsPath(id, tab), once)
  if (kept && !asleep) return { delivered: true, followUp: once }
  const waited = asleep && (before?.result as { followUp?: string } | undefined)?.followUp !== undefined
  if (before?.result && !waited) return before.result
  const taken = kept && takeFollowUp(followUpsPath(id, tab), once)
  if (!taken && (waited || before?.step === "direct"))
    throw new BridgeError("UNCONFIRMED", SEND_UNKNOWN, { spent: true })
  const note = (what: SentNote | null) => once !== undefined && noteSend("bridge", once, what)
  let step = taken ? "verb" : before?.step
  try {
    const bot = listBots().find((row) => row.taskId === id)
    if (bot) refreshBotFiles(bot)
    const machine = ctx.api.machineOf?.(id)
    const prompt = machine === undefined ? typed : await promptOn(machine, typed, (path) => !taskOpDeps.isHere(path))
    const direct = step
      ? null
      : await sendDirect(a, prompt, bot !== undefined, ctx, () => {
          step = "direct"
          note({ step })
        })
    if (!direct) {
      step = "verb"
      note({ step })
    }
    const result = direct ?? (await sendByVerb(a, prompt, ctx.api))
    note({ step, result })
    return result
  } catch (err) {
    if (err instanceof ApiError && mayHaveLanded(err)) throw new BridgeError(err.code, err.message, { spent: true })
    if (step !== "verb") note(null)
    throw err
  }
}

async function runTabStates(a: Args, api: BridgeApi) {
  const id = taskId(a)
  const machine = api.machineOf?.(id)
  if (machine !== undefined) {
    const { tasks } = await api.rpc<{ tasks: Record<string, TaskStatus> }>("status.list", {}, machine)
    const there = Object.entries(tasks[id]?.tabs ?? {}).flatMap(([tab, { state, since }]) =>
      state ? [[tab, { state, at: since }]] : [],
    )
    return { tabs: Object.fromEntries(there) }
  }
  const res = await api.rpc<{
    activity?: { tabs?: Record<string, Record<string, { state?: unknown; at?: unknown }>> }
  }>("debug.inspect")
  const tabs: Record<string, { state: string; at: number }> = {}
  for (const [tab, entry] of Object.entries(res?.activity?.tabs?.[id] ?? {})) {
    if (typeof entry?.state === "string" && typeof entry.at === "number") {
      tabs[tab] = { state: entry.state, at: entry.at }
    }
  }
  return { tabs }
}

async function runTabInterrupt(a: Args, api: BridgeApi) {
  if (a.followUp !== undefined) {
    const id = taskId(a)
    const tab = tabId(a)
    if (!readHeadlessLive(headlessLivePath(id, tab))?.followUps)
      throw new BridgeError("NOT_FOUND", "no headless session on this tab")
    sendHeadlessControl(headlessControlPath(id, tab), { op: "send-now", id: text(a, "followUp", 200) })
    return {}
  }
  const argv = [flag("task-id", taskId(a))]
  if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
  await api.verb("interrupt", argv)
  return {}
}

async function runTabRequestPR(deps: TerminalOpDeps, a: Args, api: BridgeApi) {
  const id = taskId(a)
  const { task, worktree, away } = await codeWorktree<SerializedTask>(api, id)
  const prompt = away ? unreadPRPrompt(task.branch) : await deps.prPrompt(worktree)
  const argv = [flag("task-id", id), "--plain", flag("prompt", prompt)]
  if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
  await api.verb("send", argv)
  return {}
}

async function heldHome(a: Args, api: BridgeApi): Promise<string | undefined> {
  if (a.taskId === undefined && api.anyMachine?.() === false) return undefined
  return await sessionHome(api, taskId(a))
}

export function terminalOps(deps: TerminalOpDeps = realDeps): OpTable {
  return {
    "tab.states": {
      kind: "read",
      destructive: false,
      wraps: "daemon RPC debug.inspect (activity.tabs of one task)",
      run: (a, { api }) => runTabStates(a, api),
    },
    "tab.rename": {
      kind: "write",
      destructive: false,
      wraps: "rove api update --tab",
      async run(a, { api }) {
        await api.verb("update", [flag("task-id", taskId(a)), flag("tab", tabId(a)), flag("title", tabTitle(a))])
        return {}
      },
    },
    "tab.interrupt": {
      kind: "write",
      destructive: false,
      wraps: "rove api interrupt, or send-now for a pending headless follow-up",
      run: (a, { api }) => runTabInterrupt(a, api),
    },
    "tab.forkTask": {
      kind: "write",
      destructive: false,
      wraps: "rove api add --fork (one attempt, from the task's branch), else --base-branch (--count for attempts)",
      run: (a, { api }) => runTabForkTask(a, api),
    },
    "tab.handoff": {
      kind: "read",
      destructive: false,
      wraps: "planWorktreeHandoff, else rove api read-output --source terminal (handoff prompt)",
      run: (a, { api }) => runTabHandoff(deps, a, api),
    },
    "tab.requestPR": {
      kind: "write",
      destructive: false,
      wraps: "buildPRPrompt + rove api send --plain",
      run: (a, { api }) => runTabRequestPR(deps, a, api),
    },
    "tab.send": {
      kind: "write",
      destructive: false,
      wraps:
        "An attached terminal composer with bracketed paste ready writes directly to its stream. Otherwise refreshBotFiles (a bot's AGENTS.md and skills, rewritten when this Rove's differ) + rove api send --plain [--queue] (a message typed in the page's composer, pasted and submitted by the engine's own composer; with `queue`, held for a busy tab until its turn ends). A bot followUp uses its once key to wait in the headless host for the next turn. A headless tab showing a question or approval card, whose host keeps cards (defersCards), takes the message through sendHeadlessControl instead: a question takes the message as its answer and closes, an approval stays open as an Inbox decision, and the agent reads the message now, queued or not; an older host gets the held send. With `ask` (the id of the question the page showed, empty for none) a headless tab showing another question refuses with QUESTION_CHANGED; without it the message goes to whatever is open. `aside` marks a message that is not an answer (a card button, review notes, an Inbox reply): it is never refused, and an open question stays in the Inbox",
      run: (a, ctx) => runTabSend(a, ctx),
    },
    "queue.list": {
      kind: "read",
      destructive: false,
      wraps: "rove api queue-list --task-id (prompts held for a busy tab, oldest first)",
      run: (a, { api }) => api.verb("queue-list", [flag("task-id", taskId(a))]),
    },
    "queue.edit": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-edit --id --prompt (rewrite a held prompt in place)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb(
          "queue-edit",
          [flag("id", id), flag("prompt", str(a, "text"))],
          await sessionHome(api, taskId(a)),
        )
      },
    },
    "queue.cancel": {
      kind: "write",
      destructive: false,
      wraps:
        "rove api queue-cancel --id (take back a held prompt before it is pasted). With `followUp`, `id` is a bot follow-up's once key and it is taken out of its stopped host's file",
      async run(a, { api }) {
        if (a.followUp === true) {
          const [task, tab] = [taskId(a), tabId(a)]
          const live = readHeadlessLive(headlessLivePath(task, tab))
          return { cancelled: !live && takeFollowUp(followUpsPath(task, tab), text(a, "id", 200)) }
        }
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-cancel", [flag("id", id)], await heldHome(a, api))
      },
    },
    "queue.send": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-send --id (send a held prompt whose session has gone quiet without ending its turn)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-send", [flag("id", id)], await heldHome(a, api))
      },
    },
    ...attachmentOps(deps),
  }
}

export const TERMINAL_OPS: OpTable = terminalOps()
