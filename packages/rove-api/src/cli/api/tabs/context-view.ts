import { TASK_ACTIVITY_STATES, type TaskActivityState } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { type TaskActivitySignal, type TaskGroup, taskGroupOf } from "@sma1lboy/rove-core/lib/node/task-group.ts"
import { rollupPr } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { AttentionInboxItem, Gate } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

const CONTEXT_NOTE_CAP = 15

export const CONTEXT_TASK_LIMIT = 20

export interface ContextNote {
  readonly id: number
  readonly at: string
  readonly text: string
  readonly author: string
}

interface ContextTask {
  readonly taskId: string
  readonly title: string
  readonly branch: string
  readonly group: TaskGroup
  readonly rank: number
  readonly activity: { readonly state: string; readonly forMs: number } | null
  readonly checkState?: string
  readonly pr?: number
  readonly report?: SerializedTask["report"]
  readonly progress?: SerializedTask["progress"]
}

export interface ContextPayload {
  readonly repo: string
  readonly at: string
  readonly tasks: readonly ContextTask[]
  readonly omittedTasks?: number
  readonly attention: readonly AttentionInboxItem[]
  readonly gates: readonly Gate[]
  readonly notes: readonly ContextNote[]
}

export interface ActivityEntry {
  readonly state: string
  readonly at: number
}

export interface ContextInput {
  readonly repo: string
  readonly tasks: readonly SerializedTask[]
  readonly activity: Readonly<Record<string, ActivityEntry>> | null
  readonly liveTaskIds: ReadonlySet<string> | null
  readonly attention: readonly AttentionInboxItem[]
  readonly notes: readonly ContextNote[]
  readonly gates: readonly Gate[]
  readonly now: number
  readonly limit: number
}

export function buildContext(input: ContextInput): ContextPayload {
  const rows: Array<ContextTask & { readonly at: number }> = []
  for (const task of input.tasks) {
    const entry = input.activity?.[task.id]
    const activity: TaskActivitySignal | null =
      entry && (TASK_ACTIVITY_STATES as readonly string[]).includes(entry.state)
        ? { state: entry.state as TaskActivityState, at: entry.at }
        : null
    const { group, rank } = taskGroupOf({
      task,
      activity,
      tabAlive: input.liveTaskIds ? input.liveTaskIds.has(task.id) : null,
      now: input.now,
    })
    const pr = rollupPr(task)
    rows.push({
      taskId: task.id,
      title: task.title,
      branch: task.branch,
      group,
      rank,
      activity: activity ? { state: activity.state, forMs: Math.max(0, input.now - activity.at) } : null,
      ...(pr ? { checkState: pr.checkState } : {}),
      ...(pr?.number !== undefined ? { pr: pr.number } : {}),
      ...(task.report ? { report: task.report } : {}),
      ...(task.progress ? { progress: task.progress } : {}),
      at: activity?.at ?? 0,
    })
  }
  rows.sort((a, b) => a.rank - b.rank || b.at - a.at)
  const kept = rows.slice(0, input.limit).map(({ at: _at, ...row }) => row)
  const omitted = rows.length - kept.length
  return {
    repo: input.repo,
    at: new Date(input.now).toISOString(),
    tasks: kept,
    ...(omitted > 0 ? { omittedTasks: omitted } : {}),
    attention: input.attention,
    gates: input.gates,
    notes: input.notes.slice(0, CONTEXT_NOTE_CAP),
  }
}

function age(ms: number): string {
  const m = Math.floor(ms / 60_000)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`
}

function shortId(id: string): string {
  return id.slice(-6)
}

export function renderContext(payload: ContextPayload): string {
  const now = Date.parse(payload.at)
  const lines = [`repo ${payload.repo} · ${payload.tasks.length} tasks · ${payload.attention.length} in the inbox`]
  if (payload.tasks.length === 0) lines.push("  (no tasks)")
  for (const task of payload.tasks) {
    const bits: string[] = []
    if (task.activity) bits.push(`${task.activity.state} ${age(task.activity.forMs)}`)
    if (task.checkState) bits.push(`ci:${task.checkState}`)
    if (task.pr !== undefined) bits.push(`PR#${task.pr}`)
    if (task.progress && (!task.report || Date.parse(task.progress.at) > Date.parse(task.report.at))) {
      bits.push(`now: “${task.progress.note}” ${age(Math.max(0, now - Date.parse(task.progress.at)))} ago`)
    } else if (task.report?.summary) bits.push(`“${task.report.summary}”`)
    else if (task.report) bits.push("reported")
    lines.push(
      `  ${task.group.padEnd(16)} ${shortId(task.taskId)}  ${task.title}${task.branch ? ` [${task.branch}]` : ""}${
        bits.length > 0 ? ` — ${bits.join(" · ")}` : ""
      }`,
    )
  }
  if (payload.omittedTasks) lines.push(`  (+${payload.omittedTasks} quieter tasks not shown — raise --limit)`)
  if (payload.attention.length > 0) {
    lines.push(`inbox (${payload.attention.length} unhandled):`)
    for (const item of payload.attention)
      lines.push(`  ${item.state}  ${item.taskId ? shortId(item.taskId) : "routine"}`)
  }
  if (payload.gates.length > 0) {
    lines.push(`open decisions (${payload.gates.length}, answer with \`gate-answer\`):`)
    for (const gate of payload.gates) {
      const opts = gate.options.map((o) => `${o.key}${o.key === gate.recommended ? "*" : ""}`).join("/")
      lines.push(`  ${gate.id}  ${shortId(gate.taskId)}  ${gate.question}${opts ? ` [${opts}]` : ""}`)
    }
  }
  if (payload.notes.length > 0) {
    lines.push(`field notes (${payload.notes.length}, newest first):`)
    for (const note of payload.notes) lines.push(`  #${note.id} ${note.text}`)
  }
  return lines.join("\n")
}
