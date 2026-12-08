import { basename } from "node:path"
import type { ContextPayload } from "@sma1lboy/rove-api/cli/api/context-view.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/types.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts"
import { AGENT_TITLE, type AgentControl, agentPrompt } from "./agent.ts"
import { head, renderStatus, shortId } from "./format.ts"
import { answeredReply, parseAnswer, renderGates } from "./gates.ts"
import type { NotifyingRoutine } from "./routines.ts"

export interface TaskRef {
  readonly id: string
  readonly title: string
  readonly repo: string
}

export type AgentFailureState = "dead" | "rate_limited" | "error" | "permission_needed"

export interface AgentStatus {
  readonly state: "running" | "idle" | "turn_complete" | AgentFailureState
  readonly at?: number
  readonly detail?: string
}

export interface RoveOps {
  status(repo: string | null): Promise<ContextPayload & { gatesUnreadable?: boolean }>
  tasks(): Promise<readonly TaskRef[]>
  repos(): Promise<readonly string[]>
  send(
    taskId: string,
    tab: string | undefined,
    prompt: string,
  ): Promise<{ readonly tab?: string; readonly started?: boolean }>
  add(repo: string, prompt: string): Promise<{ readonly taskId: string }>
  gates(): Promise<readonly Gate[]>
  answerGate(gateId: string, answer: { option?: string; text?: string }): Promise<{ readonly delivered: boolean }>
  clearReport(deliveryId: string): Promise<void>
  notifyingRoutineRuns(): Promise<readonly NotifyingRoutine[]>
  openAgentTask(dir: string, title: string): Promise<{ readonly taskId: string }>
  markConnector(taskId: string): Promise<void>
  newConversation(taskId: string, prompt: string): Promise<{ readonly tab: string }>
  taskRunning(taskId: string): Promise<boolean>
  agentStatus?(taskId: string, tab?: string): Promise<AgentStatus | null>
}

export interface AgentBinding {
  readonly taskId: string
  readonly tab?: string
}

const MIN_ID_CHARS = 4
const TAB_RE = /^tab-\d+$/

export const HELP_TEXT = [
  "Rove commands:",
  "status — what needs you, what's running",
  "status <repo> — one repo only",
  "send <id> <text> — message a task's agent",
  "send <id> tab-2 <text> — a specific tab",
  "add <repo> <prompt> — start a new task",
  "gates — open decisions waiting on you",
  "answer g-12 <key> [note] — answer one",
  "answer g-12 - <text> — free-text answer",
  "clear d-41 — dismiss an unreported-tick flag (status lists them)",
  "<id> is the 6-char code from status.",
].join("\n")

type Resolved<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reply: string }

function resolveTask(tasks: readonly TaskRef[], ref: string): Resolved<TaskRef> {
  const needle = ref.toLowerCase()
  const exact = tasks.find((t) => t.id.toLowerCase() === needle)
  if (exact) return { ok: true, value: exact }
  if (needle.length < MIN_ID_CHARS)
    return { ok: false, reply: `"${ref}" is too short — use the 6-char code from status.` }
  const hits = tasks.filter((t) => t.id.toLowerCase().endsWith(needle))
  if (hits.length === 1 && hits[0]) return { ok: true, value: hits[0] }
  if (hits.length === 0) return { ok: false, reply: `No task ending in "${ref}". Send "status" for the list.` }
  return {
    ok: false,
    reply: [`"${ref}" matches ${hits.length} tasks:`, ...hits.slice(0, 5).map((t) => `• ${t.id} ${t.title}`)].join(
      "\n",
    ),
  }
}

function resolveRepo(repos: readonly string[], ref: string): Resolved<string> {
  const unique = [...new Set(repos)]
  const exact = unique.find((r) => r === ref)
  if (exact) return { ok: true, value: exact }
  const hits = unique.filter((r) => basename(r).toLowerCase() === ref.toLowerCase())
  if (hits.length === 1 && hits[0]) return { ok: true, value: hits[0] }
  const names = unique.map((r) => basename(r)).sort()
  if (hits.length === 0)
    return {
      ok: false,
      reply: names.length > 0 ? `No repo "${ref}". Known: ${names.join(", ")}` : `No repo "${ref}" — none saved yet.`,
    }
  return { ok: false, reply: [`"${ref}" names ${hits.length} repos; use the full path:`, ...hits].join("\n") }
}

function failure(err: unknown): string {
  if (err instanceof ApiError) return `Failed (${err.code}): ${err.message}`
  return `Failed: ${err instanceof Error ? err.message : String(err)}`
}

export function formatAgentBlocked(status: AgentStatus): string | null {
  const note = status.detail?.trim()
  const suffix = note ? `: ${note}` : ""
  switch (status.state) {
    case "dead":
      return `The agent stopped before replying${suffix}. Send another message to restart it, or /new for a fresh conversation.`
    case "rate_limited":
      return `The agent hit its usage limit and cannot reply right now${suffix}.`
    case "error":
      return `The agent hit an error and could not reply${suffix}. Send /new to start a fresh conversation.`
    case "permission_needed":
      return `The agent is waiting for approval in Rove before it can continue${suffix}.`
    default:
      return null
  }
}

export interface InboundResult {
  readonly reply: string
  readonly agentTaskId?: string
  readonly agentTab?: string
  readonly prompt?: string
  readonly said?: string
}

export async function handleInbound(
  text: string,
  ops: RoveOps,
  agent: AgentControl | null,
  sender?: string,
): Promise<InboundResult> {
  const trimmed = text.trim()
  if (!agent) return { reply: await handleCommand(trimmed, ops) }
  if (trimmed.startsWith("/")) {
    const command = trimmed.slice(1)
    const [word, rest] = head(command)
    if (word.toLowerCase() !== "new") return { reply: await handleCommand(command, ops, true) }
    try {
      const firstMessage = rest.trim() || undefined
      const prompt = firstMessage && agentPrompt(firstMessage, sender)
      const next = await agent.startNew(prompt)
      return {
        reply: `New conversation (#${next.conversations.length}). Earlier ones stay in Rove's ${AGENT_TITLE} project.`,
        ...(prompt
          ? { agentTaskId: next.taskId, agentTab: next.tab, prompt: agent.opening(prompt), said: firstMessage }
          : {}),
      }
    } catch (err) {
      return { reply: failure(err) }
    }
  }
  try {
    const prompt = agentPrompt(trimmed, sender)
    const { agent: live, created } = await agent.current(prompt)
    if (created)
      return { reply: "", agentTaskId: live.taskId, agentTab: live.tab, prompt: agent.opening(prompt), said: trimmed }
    const result = await ops.send(live.taskId, live.tab, prompt)
    return {
      reply: result.started ? "The agent was not running; started it again, it will reply here." : "",
      agentTaskId: live.taskId,
      agentTab: result.tab ?? live.tab,
      prompt,
      said: trimmed,
    }
  } catch (err) {
    return { reply: `${failure(err)}\nYour message did not reach the agent. Send /status for commands.` }
  }
}

export async function handleCommand(text: string, ops: RoveOps, agentBound = false): Promise<string> {
  const [word, rest] = head(text)
  try {
    switch (word.toLowerCase()) {
      case "":
      case "help":
      case "h":
      case "?":
      case "帮助":
        return agentBound
          ? `${HELP_TEXT}\nPut / in front of a command (/status). /new starts a new conversation; anything else goes to your agent.`
          : HELP_TEXT

      case "status":
      case "s":
      case "ls":
      case "状态": {
        if (!rest.trim()) return renderStatus(await ops.status(null))
        const repo = resolveRepo(await ops.repos(), rest.trim())
        return repo.ok ? `${basename(repo.value)}: ${renderStatus(await ops.status(repo.value))}` : repo.reply
      }

      case "send": {
        const [ref, afterRef] = head(rest)
        let [tab, prompt] = head(afterRef)
        if (!TAB_RE.test(tab)) {
          prompt = afterRef
          tab = ""
        }
        if (!ref || !prompt.trim()) return "Usage: send <id> [tab-N] <text>"
        const task = resolveTask(await ops.tasks(), ref)
        if (!task.ok) return task.reply
        const result = await ops.send(task.value.id, tab || undefined, prompt.trim())
        const where = result.tab ?? tab
        return `Sent to ${shortId(task.value.id)} ${task.value.title}${where ? ` (${where})` : ""}${
          result.started ? " — started a new engine" : ""
        }.`
      }

      case "add":
      case "new": {
        const [repoRef, prompt] = head(rest)
        if (!repoRef || !prompt.trim()) return "Usage: add <repo> <prompt>"
        const repo = resolveRepo(await ops.repos(), repoRef)
        if (!repo.ok) return repo.reply
        const { taskId } = await ops.add(repo.value, prompt.trim())
        return `Started task ${shortId(taskId)} in ${basename(repo.value)}. I'll message you when it needs you.`
      }

      case "gates":
      case "decisions":
      case "决定": {
        const [gates, tasks] = await Promise.all([ops.gates(), ops.tasks()])
        return renderGates(gates, new Map(tasks.map((t) => [t.id, t.title])))
      }

      case "answer":
      case "回答": {
        const parsed = parseAnswer(rest, await ops.gates())
        if (!parsed.ok) return parsed.reply
        const { gate, option, text } = parsed.answer
        const { delivered } = await ops.answerGate(gate.id, {
          ...(option ? { option } : {}),
          ...(text ? { text } : {}),
        })
        return answeredReply(parsed.answer, delivered)
      }

      case "clear":
      case "清除": {
        const [ref] = head(rest)
        if (!ref || !/^d-\d+$/i.test(ref)) return "Usage: clear d-N — the delivery id from status"
        await ops.clearReport(ref.toLowerCase())
        return `Cleared ${ref.toLowerCase()}. That task can be ticked again.`
      }

      default:
        return `Unknown command "${word}".\n${HELP_TEXT}`
    }
  } catch (err) {
    return failure(err)
  }
}
