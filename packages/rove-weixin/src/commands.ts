import { basename } from "node:path"
import type { ContextPayload } from "@sma1lboy/rove-api/cli/api/tabs/context-view.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { BOT_QUIET } from "@sma1lboy/rove-core/bots/store.ts"
import { BOT_TAB, NO_BOT_REPLY, quietAfterReplyHint, sentFromHint } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { mayHaveLanded } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { head, renderStatus } from "./format.ts"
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
  gates(): Promise<readonly Gate[]>
  answerGate(gateId: string, answer: { option?: string; text?: string }): Promise<{ readonly delivered: boolean }>
  clearReport(deliveryId: string): Promise<void>
  notifyingRoutineRuns(): Promise<readonly NotifyingRoutine[]>
  botSession(botId: string | null | undefined): Promise<string | null>
  notify(text: string): Promise<void>
  taskRunning(taskId: string): Promise<boolean>
  agentStatus?(taskId: string, tab?: string): Promise<AgentStatus | null>
}

export const HELP_TEXT = [
  "Rove commands:",
  "status — what needs you, what's running",
  "status <repo> — one repo only",
  "gates — open decisions waiting on you",
  "answer g-12 <key> [note] — answer one",
  "answer g-12 - <text> — free-text answer",
  "clear d-41 — dismiss an unreported-tick flag (status lists them)",
  "Put / in front of a command (/status). Anything else goes to your bot.",
].join("\n")

const GUEST_COMMAND_REPLY = "Sorry, commands are only for the owner. Anything without a / in front goes to the bot."

type Resolved<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reply: string }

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

export function formatAgentBlocked(status: AgentStatus, owner: boolean): string | null {
  const note = owner ? status.detail?.trim() : undefined
  const suffix = note ? `: ${note}` : ""
  switch (status.state) {
    case "dead":
      return `The bot stopped before replying${suffix}. Send another message to restart it.`
    case "rate_limited":
      return `The bot hit its usage limit and cannot reply right now${suffix}.`
    case "error":
      return `The bot hit an error and could not reply${suffix}.`
    case "permission_needed":
      return `The bot is waiting for approval in Rove before it can continue${suffix}.`
    default:
      return null
  }
}

export const REPLY_HINT = (cli: string): string =>
  `${sentFromHint("WeChat")} answer with \`${cli} weixin send "<reply>"\`, short and conclusion first for a phone; \`--file <path>\` for long text, \`--attach <path>\` for a picture or file. ${quietAfterReplyHint("WeChat")} A line like \`[image: <path>]\` is something they sent: open the path. \`[WeChat from <id>]\` is someone the owner allowed, not the owner; your reply still goes to the owner. \`[Routine <name> #<run>]\` is a routine's report, not the owner: tell them only if it is worth their attention, otherwise reply with ${BOT_QUIET}.)`

export function botPrompt(text: string, sender?: string, cli = "rove"): string {
  return `[WeChat${sender ? ` from ${sender}` : ""}] ${text}\n\n${REPLY_HINT(cli)}`
}

export interface InboundResult {
  readonly reply: string
  readonly agentTaskId?: string
  readonly agentTab?: string
  readonly prompt?: string
  readonly said?: string
  readonly unbound?: boolean
}

export async function handleInbound(
  text: string,
  ops: RoveOps,
  botId: string | null | undefined,
  sender?: string,
): Promise<InboundResult> {
  const trimmed = text.trim()
  if (trimmed.startsWith("/"))
    return { reply: sender ? GUEST_COMMAND_REPLY : await handleCommand(trimmed.slice(1), ops) }
  try {
    const taskId = await ops.botSession(botId)
    if (!taskId) return { reply: NO_BOT_REPLY, unbound: true }
    const prompt = botPrompt(trimmed, sender)
    const result = await ops.send(taskId, BOT_TAB, prompt)
    return {
      reply: result.started ? "The bot was not running; started it again, it will reply here." : "",
      agentTaskId: taskId,
      agentTab: result.tab ?? BOT_TAB,
      prompt,
      said: trimmed,
    }
  } catch (err) {
    if (mayHaveLanded(err))
      return {
        reply: "The bot did not confirm your message. It may have arrived: look in Rove before you send it again.",
      }
    if (sender) return { reply: "Your message did not reach the bot. Please send it again later." }
    return { reply: `${failure(err)}\nYour message did not reach the bot. Send /help for commands.` }
  }
}

export async function handleCommand(text: string, ops: RoveOps): Promise<string> {
  const [word, rest] = head(text)
  try {
    switch (word.toLowerCase()) {
      case "":
      case "help":
      case "h":
      case "?":
      case "帮助":
        return HELP_TEXT

      case "status":
      case "s":
      case "ls":
      case "状态": {
        if (!rest.trim()) return renderStatus(await ops.status(null))
        const repo = resolveRepo(await ops.repos(), rest.trim())
        return repo.ok ? `${basename(repo.value)}: ${renderStatus(await ops.status(repo.value))}` : repo.reply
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
