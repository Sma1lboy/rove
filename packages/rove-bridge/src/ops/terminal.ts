import { randomBytes } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { terminalTabsKey } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { refreshBotFiles } from "@sma1lboy/rove-core/bots/session.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import {
  defersOpenCard,
  headlessControlPath,
  headlessLivePath,
  readHeadlessLive,
  sendHeadlessControl,
} from "@sma1lboy/rove-core/engine/headless/live.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import {
  type ChatForkPlan,
  liveSourceProtocol,
  planWorktreeHandoff,
} from "@sma1lboy/rove-core/engine/session-handoff-plan.ts"
import { buildHandoffPrompt } from "@sma1lboy/rove-core/engine/session-handoff.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/task-transcript.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import { buildPRPrompt } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import { requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { initialTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-lifecycle.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { BridgeError, optBool, optInt, optStr, str } from "../protocol.ts"
import { absPath, flag, optText, sendReason, tabId, taskId, text } from "./args.ts"
import { type AttachmentDeps, attachmentOps } from "./attachments.ts"
import { taskOpDeps } from "./tasks-shared.ts"
import type { Args, OpTable } from "./types.ts"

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

async function worktreeOf(api: { verb<T>(n: string, a: readonly string[]): Promise<T> }, id: string) {
  const res = await api.verb<{ task: SerializedTask }>("get-task", [flag("task-id", id)])
  if (!res.task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${id} has no worktree yet`)
  return { task: res.task, worktree: res.task.worktreePath }
}

export function terminalOps(deps: TerminalOpDeps = realDeps): OpTable {
  return {
    "tab.states": {
      kind: "read",
      destructive: false,
      wraps: "daemon RPC debug.inspect (activity.tabs of one task)",
      async run(a, { api }) {
        const id = taskId(a)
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
      },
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
      async run(a, { api }) {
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
      },
    },

    "tab.forkTask": {
      kind: "write",
      destructive: false,
      wraps: "rove api add --fork (one attempt, from the task's branch), else --base-branch (--count for attempts)",
      async run(a, { api }) {
        const count = optInt(a, "count", 1, MAX_ATTEMPTS) ?? 1
        const repo = absPath(a, "repo")
        const baseBranch = gitRef(a, "baseBranch")
        const prompt = text(a, "prompt", PROMPT_MAX)
        const engine = engineId(a)
        const title = optText(a, "title", 200)
        type Added = { taskId?: string; groupId?: string; tasks?: ReadonlyArray<{ taskId: string }> }
        const tail = [flag("prompt", prompt), ...(engine ? [flag("command", engine)] : [])]
        const forkFrom =
          count === 1 && a.forkFrom !== undefined && a.forkFrom !== null ? taskId(a, "forkFrom") : undefined
        let forkRefused: string | undefined
        if (forkFrom) {
          try {
            const res = await api.verb<Added>("add", [
              flag("fork", forkFrom),
              flag("title", title ?? deriveTitleFromPrompt(prompt)),
              ...tail,
            ])
            if (res.taskId) {
              if (engine) taskOpDeps.rememberEngine(engine)
              return { taskIds: [res.taskId], forked: true }
            }
          } catch (err) {
            if (!(err instanceof BridgeError) || err.code !== "FORK_UNSUPPORTED") throw err
            forkRefused = err.message.replace("FORK_UNSUPPORTED: ", "")
          }
        }
        const argv = [flag("repo", repo), flag("base-branch", baseBranch), ...tail]
        if (title) argv.push(flag("title", title))
        if (count > 1) argv.push(flag("count", count))
        const res = await api.verb<Added>("add", argv)
        const taskIds = res.tasks ? res.tasks.map((t) => t.taskId) : res.taskId ? [res.taskId] : []
        if (taskIds.length === 0) throw new BridgeError("ADD_FAILED", "no task was created")
        if (engine) taskOpDeps.rememberEngine(engine)
        return {
          taskIds,
          ...(count > 1 && res.groupId ? { groupId: res.groupId } : {}),
          ...(forkRefused ? { forkRefused } : {}),
        }
      },
    },

    "tab.handoff": {
      kind: "read",
      destructive: false,
      wraps: "planWorktreeHandoff, else rove api read-output --source terminal (handoff prompt)",
      async run(a, { api }) {
        const id = taskId(a)
        const tab = tabId(a)
        const { task, worktree } = await worktreeOf(api, id)
        const active = deps.readTab(id, tab) ?? ({ ...initialTabs().tabs[0], id: tab } as TerminalTab)
        const tabVendor = ((active.kind === "engine" ? active.vendor : undefined) ?? task.vendor) as VendorId
        const source = liveSourceProtocol(active, tabVendor)
        const review = optBool(a, "review")
        const plan = await deps.planHandoff(active, source, worktree, task.title, review, task)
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
      },
    },

    "tab.requestPR": {
      kind: "write",
      destructive: false,
      wraps: "buildPRPrompt + rove api send --plain",
      async run(a, { api }) {
        const id = taskId(a)
        const { worktree } = await worktreeOf(api, id)
        const argv = [flag("task-id", id), "--plain", flag("prompt", await deps.prPrompt(worktree))]
        if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
        await api.verb("send", argv)
        return {}
      },
    },

    "tab.send": {
      kind: "write",
      destructive: false,
      wraps:
        "An attached terminal composer with bracketed paste ready writes directly to its stream. Otherwise refreshBotFiles (a bot's AGENTS.md and skills, rewritten when this Rove's differ) + rove api send --plain [--queue] (a message typed in the page's composer, pasted and submitted by the engine's own composer; with `queue`, held for a busy tab until its turn ends). A bot followUp uses its once key to wait in the headless host for the next turn. A headless tab showing a question or approval card, whose host keeps cards (defersCards), takes the message through sendHeadlessControl instead: a question takes the message as its answer and closes, an approval stays open as an Inbox decision, and the agent reads the message now, queued or not; an older host gets the held send",
      async run(a, { api, streams }) {
        const id = taskId(a)
        const bot = listBots().find((row) => row.taskId === id)
        if (bot) refreshBotFiles(bot)
        const prompt = text(a, "prompt", PROMPT_MAX)
        const argv = [flag("task-id", id), "--plain", flag("prompt", prompt)]
        if (a.tabId !== undefined && a.tabId !== null) {
          const tab = tabId(a)
          const live = api.machineOf?.(id) ? null : readHeadlessLive(headlessLivePath(id, tab))
          if (a.followUp === true && live?.followUps && a.queue !== true) {
            const token = text(a, "once", 200)
            sendHeadlessControl(headlessControlPath(id, tab), { op: "follow-up", id: token, text: prompt })
            return { delivered: true, followUp: token }
          }
          if (defersOpenCard(live)) {
            sendHeadlessControl(headlessControlPath(id, tab), { op: "reply", text: prompt, own: true })
            return { delivered: true }
          }
          const stream = `${id}::${tab}`
          const terminal = streams?.get(stream)
          if (terminal && !bot && !live && !a.queue && !a.followUp && typeof a.terminalEngine === "string") {
            if (prompt.includes("\x1b")) throw new BridgeError("BAD_ARGS", "unexpected terminal escape in prompt")
            const engine = text(a, "terminalEngine", 128)
            try {
              await terminal.submit(stream, prompt, engine)
              return { delivered: true }
            } catch (err) {
              return { delivered: false, reason: err instanceof Error ? err.message : String(err) }
            }
          }
          argv.push(flag("tab", tab))
        }
        if (a.queue === true) argv.push("--queue")
        const res = await api.verb<{
          delivered?: boolean
          queued?: boolean
          queueId?: unknown
          position?: unknown
          reason?: unknown
          targetDetail?: unknown
        }>("send", argv)
        if (res.queued === true) return { delivered: false, queued: true, queueId: res.queueId, position: res.position }
        if (res.delivered === true) return { delivered: true }
        return { delivered: false, reason: sendReason(res.targetDetail ?? res.reason) ?? "not confirmed" }
      },
    },

    "queue.list": {
      kind: "read",
      destructive: false,
      wraps: "rove api queue-list --task-id (prompts held for a busy tab, oldest first)",
      async run(a, { api }) {
        return await api.verb("queue-list", [flag("task-id", taskId(a))])
      },
    },

    "queue.edit": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-edit --id --prompt (rewrite a held prompt in place)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-edit", [flag("id", id), flag("prompt", str(a, "text"))])
      },
    },

    "queue.cancel": {
      kind: "write",
      destructive: false,
      wraps: "rove api queue-cancel --id (take back a held prompt before it is pasted)",
      async run(a, { api }) {
        const id = str(a, "id")
        if (!/^q-\d+$/.test(id)) throw new BridgeError("BAD_ARGS", "id must look like q-N")
        return await api.verb("queue-cancel", [flag("id", id)])
      },
    },

    ...attachmentOps(deps),
  }
}

export const TERMINAL_OPS: OpTable = terminalOps()
