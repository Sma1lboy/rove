import type { ChannelPayloads } from "../daemon/contracts/protocol.ts"
import type { SerializedTask } from "../daemon/contracts/protocol.ts"
import type { ChannelEvent } from "../daemon/runtime/event-bus.ts"
import type { ModEventName } from "./manifest.ts"
import { bornWithWorktree, diffTask } from "./task-diff.ts"

export interface ModEvent {
  readonly event: ModEventName
  readonly taskId?: string
  readonly task?: Pick<SerializedTask, "id" | "title" | "repo" | "branch" | "worktreePath" | "vendor" | "status">
  readonly vendor?: string
  readonly tabId?: string
  readonly sessionId?: string
  readonly detail?: Record<string, unknown>
  readonly at: number
}

export function lifecycleEventFor(kind: string, detail?: { waiting?: string }): ModEventName | undefined {
  switch (kind) {
    case "session-start":
      return "session.start"
    case "session-end":
      return "session.end"
    case "turn-start":
      return "turn.prompt"
    case "turn-complete":
      return "turn.complete"
    case "turn-failed":
      return "turn.failed"
    case "turn-interrupted":
      return "turn.interrupted"
    case "awaiting-input":
      return detail?.waiting === "input" ? "attention.question" : "attention.permission"
    case "tool-pre":
      return "tool.pre"
    case "tool-post":
      return "tool.post"
    case "tool-failed":
      return "tool.failed"
    case "pre-compact":
      return "context.pre-compact"
    case "post-compact":
      return "context.post-compact"
    case "subagent-start":
      return "subagent.start"
    case "subagent-stop":
      return "subagent.stop"
    default:
      return undefined
  }
}

type EngineState = ChannelPayloads["engine-state"]

const AGENT_EVENT_BY_STATE: Partial<Record<EngineState["state"], ModEventName>> = {
  turn_complete: "agent.turn-complete",
  permission_needed: "agent.permission-needed",
  rate_limited: "agent.rate-limited",
  error: "agent.error",
  running: "agent.running",
  idle: "agent.idle",
}

function taskContext(task: SerializedTask | undefined): ModEvent["task"] {
  if (!task) return undefined
  const { id, title, repo, branch, worktreePath, vendor, status } = task
  return { id, title, repo, branch, worktreePath, vendor, status }
}

function filedAt(items: ChannelPayloads["attention.inbox"]["items"]): Map<string, number> {
  const at = new Map<string, number>()
  for (const item of items)
    for (const tab of [item.tabId ?? "", ""]) {
      const key = `${item.taskId}\0${tab}`
      at.set(key, Math.max(at.get(key) ?? 0, item.at))
    }
  return at
}

export class ModEventReducer {
  private tasks: Map<string, SerializedTask> | undefined
  private filed: Map<string, number> | undefined
  private readonly agentState = new Map<string, EngineState["state"]>()
  private readonly limitedSince = new Map<string, number>()
  private readonly tabbed = new Set<string>()
  private readonly now: () => number

  constructor(now: () => number = Date.now) {
    this.now = now
  }

  contextFor(taskId: string): ModEvent["task"] {
    return taskContext(this.tasks?.get(taskId))
  }

  reduce(event: ChannelEvent): ModEvent[] {
    switch (event.channel) {
      case "task.snapshot":
        return this.reduceTasks((event.payload as ChannelPayloads["task.snapshot"]).tasks)
      case "engine-state":
        return this.reduceEngine(event.payload as EngineState)
      case "attention.inbox":
        this.filed ??= filedAt((event.payload as ChannelPayloads["attention.inbox"]).items)
        return []
      default:
        return []
    }
  }

  private reduceTasks(tasks: SerializedTask[]): ModEvent[] {
    const next = new Map(tasks.map((t) => [t.id, t]))
    const prev = this.tasks
    this.tasks = next
    if (!prev) return []
    const at = this.now()
    const out: ModEvent[] = []
    for (const [id, task] of next) {
      const before = prev.get(id)
      if (before === task) continue
      if (!before) {
        out.push({ event: "task.created", taskId: id, task: taskContext(task), at })
        if (bornWithWorktree(task)) out.push({ event: "worktree.created", taskId: id, task: taskContext(task), at })
        continue
      }
      const diff = diffTask(before, task)
      if (!diff) continue
      const ctx = taskContext(task)
      if (diff.fields.length > 0) {
        out.push({
          event: "task.changed",
          taskId: id,
          task: ctx,
          detail: { fields: diff.fields, from: diff.from, to: diff.to },
          at,
        })
      }
      if (diff.prChanged) {
        out.push({
          event: "task.pr-changed",
          taskId: id,
          task: ctx,
          detail: {
            ...(before.prStatus !== undefined ? { from: before.prStatus } : {}),
            ...(task.prStatus !== undefined ? { to: task.prStatus } : {}),
          },
          at,
        })
      }
      if (diff.worktreeCreated) out.push({ event: "worktree.created", taskId: id, task: ctx, at })
    }
    for (const [id, task] of prev) {
      if (!next.has(id)) out.push({ event: "task.deleted", taskId: id, task: taskContext(task), at })
    }
    return out
  }

  private reduceEngine(payload: EngineState): ModEvent[] {
    const key = `${payload.taskId}\0${payload.tabId ?? ""}`
    const prev = this.agentState.get(key)
    this.agentState.set(key, payload.state)
    if (prev === payload.state) return []
    const event = AGENT_EVENT_BY_STATE[payload.state]
    if (!event) return []
    const at = this.now()
    const base = {
      taskId: payload.taskId,
      task: taskContext(this.tasks?.get(payload.taskId)),
      ...(payload.tabId ? { tabId: payload.tabId } : {}),
      at,
    }
    const heard = payload.at !== undefined && payload.at <= (this.filed?.get(key) ?? -1)
    const out: ModEvent[] = heard ? [] : [{ event, ...base }]
    const recovered = this.trackRateLimit(key, payload, at)
    if (recovered !== undefined) {
      out.push({
        event: "agent.rate-limit-recovered",
        ...base,
        detail: { limitedAt: new Date(recovered).toISOString(), limitedForMs: at - recovered },
      })
    }
    return out
  }

  private trackRateLimit(key: string, payload: EngineState, at: number): number | undefined {
    if (payload.tabId) this.tabbed.add(payload.taskId)
    else if (this.tabbed.has(payload.taskId)) return undefined
    if (payload.state === "rate_limited") {
      if (!this.limitedSince.has(key)) this.limitedSince.set(key, at)
      return undefined
    }
    if (payload.state !== "turn_complete") return undefined
    const since = this.limitedSince.get(key)
    if (since === undefined) return undefined
    this.limitedSince.delete(key)
    return since
  }
}
