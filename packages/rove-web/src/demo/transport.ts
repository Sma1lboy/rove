import { previewScheduleWith } from "@sma1lboy/rove-core/automations/cron-core.ts"
import fixture from "../../../rove-ios/Sources/RoveMobile/Demo/demo-fixture.json"
import type { RelayTransport } from "../relay-transport.ts"
import bots from "./bots-fixture.json"
import extras from "./web-fixture.json"

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const ops: Obj = { ...(fixture as unknown as Obj), ...(extras as unknown as Obj) }

const isObj = (v: Json | undefined): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v)

const also = (key: string, field: string, more: Json[]): void => {
  const entry = ops[key]
  if (isObj(entry) && Array.isArray(entry[field])) ops[key] = { ...entry, [field]: [...entry[field], ...more] }
}
if (new URLSearchParams(globalThis.location?.search).has("bots")) {
  const extra = bots as unknown as { tasks: Json[]; gates: Json[]; routines: Json[]; tabs: Obj; ops: Obj }
  also("tasks.subscribe", "tasks", [
    ...extra.tasks,
    {
      id: "T-SETUP",
      kind: "task",
      status: "backlog",
      repo: "/work/payments-api",
      label: "Prepare payment retries",
      title: "Prepare payment retries",
      noWorktree: true,
      branch: "fix/payment-retries",
    },
    {
      id: "T-MERGED",
      kind: "task",
      status: "done",
      repo: "/work/payments-api",
      title: "Update invoice labels",
      label: "Update invoice labels",
      branch: "fix/invoice-labels",
      changes: { added: 0, deleted: 0 },
      pr: { number: 82, lifecycle: "merged", url: "https://github.com/example/payments-api/pull/82" },
    },
  ])
  also("tasks.subscribe", "gates", extra.gates)
  also("routine.list", "automations", extra.routines)
  if (isObj(ops["task.tabs"])) ops["task.tabs"] = { ...ops["task.tabs"], ...extra.tabs, "T-MERGED": { tabs: [] } }
  Object.assign(ops, extra.ops)
}

function base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)))
}

function resolve(value: Json, now: number): Json {
  if (Array.isArray(value)) return value.map((v) => resolve(v, now))
  if (!isObj(value)) return value
  const minutes = value.$ago_min ?? value.$in_min
  if (typeof minutes === "number") {
    const at = now + (value.$ago_min === undefined ? 1 : -1) * minutes * 60_000
    return value.$as === "ms" ? at : new Date(at).toISOString()
  }
  if (typeof value.$b64 === "string") return base64(value.$b64)
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, now)]))
}

export function answer(op: string, args: Obj = {}, now = Date.now()): Json {
  if (op === "tasks.tabs" && Array.isArray(args.taskIds)) {
    const tabsByTask: Obj = {}
    for (const id of args.taskIds) {
      if (typeof id !== "string") continue
      const reply = answer("task.tabs", { taskId: id }, now)
      tabsByTask[id] = isObj(reply) && Array.isArray(reply.tabs) ? reply.tabs : []
    }
    return { tabsByTask }
  }
  if (op === "prefs.set" && isObj(ops["prefs.get"]) && isObj(ops["prefs.get"].prefs) && typeof args.key === "string") {
    ops["prefs.get"].prefs[args.key] = args.value ?? null
    return { prefs: ops["prefs.get"].prefs }
  }
  const byBot = ops["bots.routines"]
  if (
    op === "routine.create" &&
    isObj(byBot) &&
    typeof args.targetTask === "string" &&
    typeof args.schedule === "string"
  ) {
    const bot = byBot[args.targetTask] ?? { automations: [] }
    if (isObj(bot) && Array.isArray(bot.automations)) {
      const preview = previewScheduleWith(args.schedule, now, (key) => key, "en-US")
      if (preview.kind !== "ok") return {}
      const row = {
        id: `demo-${args.targetTask}-${bot.automations.length}`,
        repo: args.repo,
        name: args.name,
        prompt: args.prompt,
        schedule: args.schedule,
        enabled: true,
        nextRunAt: new Date(preview.nextRunMs).toISOString(),
        target: { kind: "existing-tab", taskId: args.targetTask, tabId: args.targetTab },
      }
      bot.automations.push(row)
      byBot[args.targetTask] = bot
      also("routine.list", "automations", [row])
      return { automation: row }
    }
  }
  const chat = ops["connectors.chat"]
  if (op === "connectors.chatUpdate" && "botTaskId" in args && isObj(chat) && Array.isArray(chat.connectors)) {
    for (const row of chat.connectors) if (isObj(row) && row.id === args.id) row.botTaskId = args.botTaskId ?? null
    return {}
  }
  let entry: Json = ops[op] ?? {}
  if (isObj(entry) && typeof entry.$same_as === "string") entry = ops[entry.$same_as] ?? {}
  if (isObj(entry) && entry.$by !== undefined) {
    const fields = Array.isArray(entry.$by) ? entry.$by : [entry.$by]
    entry = entry[fields.map((f) => String(args[String(f)] ?? "")).join(":")] ?? entry["*"] ?? {}
  }
  return resolve(entry, now)
}

class DemoSocket {
  static readonly OPEN = 1
  readyState = 0
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: ((ev: Event) => void) | null = null

  constructor() {
    Reflect.set(globalThis, "__roveDemo", {
      answer,
      push: (event: string, data: Json) => this.onmessage?.({ data: JSON.stringify({ event, data }) }),
    })
    queueMicrotask(() => {
      this.readyState = 1
      this.onopen?.(new Event("open"))
      if (new URLSearchParams(location.search).has("bots"))
        this.onmessage?.({ data: JSON.stringify({ event: "mods", data: extras["mods.demo"] }) })
    })
  }

  send(data: string): void {
    const { id, op, args } = JSON.parse(data) as { id: number; op: string; args?: Obj }
    if (op === "task.openScratch" && args?.title === "Review checkout") {
      const error = { code: "SESSION_FAILED", message: "Engine unavailable" }
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, ok: false, error }) }))
      return
    }
    const delay = op === "task.ensureWorktree" && args?.taskId === "T-SETUP" ? 5000 : 0
    setTimeout(() => this.onmessage?.({ data: JSON.stringify({ id, ok: true, result: answer(op, args) }) }), delay)
  }

  close(): void {
    this.readyState = 3
  }
}

export const demoTransport: RelayTransport = {
  fetch: async (path) => (path === "/auth" ? Response.json({ open: true }) : Response.json({}, { status: 404 })),
  WebSocket: DemoSocket as unknown as RelayTransport["WebSocket"],
}
