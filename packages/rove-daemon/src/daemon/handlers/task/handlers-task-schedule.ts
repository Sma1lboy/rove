import { isAbsolute } from "node:path"
import type { ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import { startScheduledNow } from "../../quota/scheduled-start.ts"
import type { PendingClone, PendingStartCreate, PendingStartsStore } from "../../stores/pending-starts-store.ts"
import { optionalBoolean, optionalString, requireString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

const PROMPT_MAX = 20_000

export function parseScheduledStart(raw: unknown): { at: string; prompt: string } {
  const payload = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const at = requireString(payload, "at")
  const prompt = requireString(payload, "prompt")
  if (prompt.length > PROMPT_MAX) throw new Error(`prompt is longer than ${PROMPT_MAX} characters`)
  const when = Date.parse(at)
  if (!Number.isFinite(when)) throw new Error("at must be an ISO-8601 time")
  return { at: new Date(when).toISOString(), prompt }
}

function parseCreate(raw: unknown, launch: boolean): PendingStartCreate {
  const create = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  if (create.via === "dir") {
    const vendor = optionalString(create, "vendor")
    const model = optionalString(create, "model")
    const effort = optionalString(create, "effort")
    return {
      via: "dir",
      dir: requireString(create, "dir"),
      project: optionalBoolean(create, "project") === true,
      ...(vendor ? { vendor } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
    }
  }
  if (create.via !== "add") throw new Error("create.via must be add or dir")
  const params = create.params
  if (typeof params !== "object" || params === null || Array.isArray(params))
    throw new Error("create.params must be an object")
  const flags = params as Record<string, unknown>
  for (const [flag, value] of Object.entries(flags)) {
    const scalar = typeof value === "string" || typeof value === "boolean" || typeof value === "number"
    if (!scalar && !(Array.isArray(value) && value.every((v) => typeof v === "string")))
      throw new Error(`create.params.${flag} must be a string, number, boolean or string list`)
  }
  const runsNow = ["prompt", "prompt-file", "start", "worktree-only", "count", ...(launch ? [] : ["agents"])].find(
    (f) => f in flags,
  )
  if (runsNow) throw new Error(`create.params.${runsNow} does not belong in a pending start`)
  return { via: "add", params: flags as ApiParams }
}

function parseClones(raw: unknown): PendingClone[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 8) throw new Error("clones must be a list of at most 8")
  return raw.map((c) => {
    const entry = typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {}
    const dir = requireString(entry, "dir")
    if (!isAbsolute(dir)) throw new Error("clones[].dir must be an absolute path")
    return { url: requireString(entry, "url"), dir }
  })
}

function pendingOf(ctx: { readonly pendingStarts?: PendingStartsStore }): PendingStartsStore {
  if (!ctx.pendingStarts) throw new Error("this daemon keeps no pending starts")
  return ctx.pendingStarts
}

export const SCHEDULE_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "pendingStart.add",
    async handle(payload, ctx) {
      const { at, prompt } = parseScheduledStart(payload)
      const launch = optionalBoolean(payload, "launch") === true
      const create = parseCreate(payload.create, launch)
      const title = (optionalString(payload, "title") ?? "").slice(0, 200)
      const repo = requireString(payload, "repo")
      const clones = parseClones(payload.clones)
      const start = await pendingOf(ctx).add({
        at,
        prompt,
        title,
        repo,
        create,
        ...(launch ? { launch } : {}),
        ...(clones.length > 0 ? { clones } : {}),
      })
      return { id: start.id, at: start.at }
    },
  },
  {
    name: "pendingStart.list",
    async handle(_payload, ctx) {
      const store = ctx.pendingStarts
      const starts = (store?.listed() ?? []).map((start) => ({
        ...start,
        title: start.title || ctx.runtime.placeholderTaskTitle,
      }))
      return { starts, started: Object.fromEntries(store?.started ?? []) }
    },
  },
  {
    name: "pendingStart.cancel",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      const store = pendingOf(ctx)
      const start = store.get(id)
      if (store.running.has(id)) store.canceled.add(id)
      store.aborts.get(id)?.abort()
      if (!(await store.remove(id))) throw new Error(`NOT_SCHEDULED: no pending start ${id}`)
      if (start?.sandbox) await ctx.runtime.closeSandbox?.(start.sandbox).catch(() => undefined)
      return {}
    },
  },
  {
    name: "pendingStart.retry",
    async handle(payload, ctx) {
      const id = requireString(payload, "id")
      if (!(await pendingOf(ctx).retry(id))) throw new Error(`NOT_FAILED: pending start ${id} has not failed`)
      return {}
    },
  },
  {
    name: "task.scheduleStart",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      const schedule = parseScheduledStart(payload)
      const task = ctx.orch.getTask(taskId)
      if (!task) throw new Error(`task not found: ${taskId}`)
      if (task.prompt) throw new Error("ALREADY_STARTED: this task already has its first message")
      await ctx.orch.setScheduledStart(taskId, schedule)
      return { taskId, at: schedule.at }
    },
  },
  {
    name: "task.cancelScheduledStart",
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (!ctx.orch.getTask(taskId)) throw new Error(`task not found: ${taskId}`)
      await ctx.orch.setScheduledStart(taskId, null)
      return {}
    },
  },
  {
    name: "task.startScheduledNow",
    blocking: true,
    async handle(payload, ctx) {
      const taskId = requireString(payload, "taskId")
      if (!ctx.orch.getTask(taskId)?.scheduledStart) throw new Error("NOT_SCHEDULED: this task has no scheduled start")
      const outcome = await startScheduledNow({ orch: ctx.orch, runtime: ctx.runtime, link: ctx.selfLink }, taskId)
      return { outcome }
    },
  },
]
