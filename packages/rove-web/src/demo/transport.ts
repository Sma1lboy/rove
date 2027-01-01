import type { SessionTask } from "@sma1lboy/rove-core/usage-stats/by-session.ts"
import fixture from "../../../rove-ios/Sources/RoveMobile/Demo/demo-fixture.json"
import { sessionStarting } from "../new-session/opening-session.ts"
import type { RelayTransport } from "../relay/relay-transport.ts"
import { demoNoBoard, demoNoWorkspace } from "./bare.ts"
import { demoBlocks, demoBlocksSetup } from "./blocks.ts"
import bots from "./bots-fixture.json"
import { demoImageReply } from "./demo-images.ts"
import { demoMediaReply } from "./demo-media.ts"
import { demoDocs } from "./docs.ts"
import { demoBrowse, demoFile, demoFind, demoSearch, demoTextFile } from "./files.ts"
import { demoFollowUps, demoLiveHooks } from "./follow-ups.ts"
import { demoGates } from "./gates.ts"
import { demoKanban } from "./group-archive.ts"
import { demoGroups } from "./groups.ts"
import { LONG_CHAT, longChatAdd, longChatRead, longChatSay, quietEnd, quietStart } from "./long-chat.ts"
import { moreSessions } from "./more-sessions.ts"
import { demoMove } from "./moves.ts"
import { demoNewChat, demoUpdating } from "./new-chat.ts"
import { createDemoPose } from "./poses.ts"
import { demoRoutinePreview, demoRoutineWrite } from "./routines.ts"
import { demoSpaces, spaceNews } from "./spaces.ts"
import { demoOutcomes, demoReceipt, demoUsageSessions, demoUsageStats } from "./usage-stats.ts"
import extras from "./web-fixture.json"
import { demoWidgets } from "./widgets.ts"
type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }
const ops: Obj = { ...(fixture as unknown as Obj), ...(extras as unknown as Obj) }
const isObj = (v: Json | undefined): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v)

const also = (key: string, field: string, more: Json[]): void => {
  const entry = ops[key]
  if (isObj(entry) && Array.isArray(entry[field])) ops[key] = { ...entry, [field]: [...entry[field], ...more] }
}
const query = new URLSearchParams(globalThis.location?.search)
demoBlocksSetup(ops)
const botTurns = [
  { taskId: "B-MOMO", tabId: "tab-1", state: "turn_complete", at: Date.now() - 2, unread: false },
  { taskId: "B-MOMO", tabId: "tab-2", state: "turn_complete", at: Date.now() - 1, unread: true },
  { taskId: "B-IRIS", tabId: "tab-1", state: "turn_complete", at: Date.now(), unread: true },
]
const unreadDemo = query.has("unread") && query.has("bots")
const staleDemo = { on: query.has("stale") }
const longDemo = query.has("long") && query.has("bots")
const lag = Number(query.get("lag")) || 0
also("tasks.subscribe", "tasks", moreSessions)
if (query.has("bots")) {
  const extra = bots as unknown as { tasks: Json[]; routines: Json[]; tabs: Obj; ops: Obj }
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
      startsAt: { $ago_min: -30 },
    },
    {
      id: "T-OPENING",
      kind: "task",
      status: "in_progress",
      repo: "/work/payments-api",
      label: "Add retry backoff",
      title: "Add retry backoff",
      branch: "feat/retry-backoff",
      changes: { added: 0, deleted: 0, ahead: 0, behind: 0 },
      createdAt: new Date().toISOString(),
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
  const questions = demoGates(bots.gates, query)
  also("tasks.subscribe", "gates", questions.gates as unknown as Json[])
  also("tasks.subscribe", "attention", questions.attention)
  also("routine.list", "automations", extra.routines)
  if (isObj(ops["task.tabs"]))
    ops["task.tabs"] = { ...ops["task.tabs"], ...extra.tabs, "T-MERGED": { tabs: [] }, "T-OPENING": { tabs: [] } }
  sessionStarting("T-OPENING")
  if (isObj(ops["diff.files"]))
    ops["diff.files"] = { ...ops["diff.files"], "T-OPENING": { files: [] }, "T-MERGED": { files: [] } }
  Object.assign(ops, extra.ops)
  if (query.has("updating")) demoUpdating(ops)
  if (unreadDemo && isObj(ops["task.tabs"])) {
    const yuzu = extra.tasks.find((task) => isObj(task) && task.id === "B-MOMO")
    const first = bots.tabs["B-MOMO"].tabs[0]
    if (isObj(yuzu) && first) {
      also("tasks.subscribe", "tasks", [
        {
          ...yuzu,
          id: "B-IRIS",
          repo: "/bots/iris",
          title: "Iris",
          label: "Iris",
          rowStatus: { kind: "unseen", state: "turn_complete", since: { $ago_min: 1, $as: "ms" } },
          botSaid: { text: "Rain starts at noon.", fresh: true },
        },
      ])
      also("tasks.subscribe", "attention", botTurns)
      ops["task.tabs"]["B-MOMO"] = { tabs: [first, { ...first, id: "tab-2", title: "Coffee" }] }
      ops["task.tabs"]["B-IRIS"] = { tabs: [first] }
      if (isObj(ops["output.read"]))
        ops["output.read"]["B-IRIS"] = {
          source: "history",
          vendor: "claude",
          running: false,
          history: {
            totalMessages: 1,
            limited: false,
            messages: [
              {
                role: "assistant",
                timestamp: { $ago_min: 1 },
                blocks: [{ type: "text", text: "Rain starts at noon." }],
              },
            ],
          },
        }
    }
  }
}

if (query.has("cloud")) {
  const away = new Set(["B-ALFRED", "B-W2", "B-W3", "T-OPENING", "T-MERGED"])
  const list = ops["tasks.subscribe"]
  if (isObj(list) && Array.isArray(list.tasks))
    ops["tasks.subscribe"] = {
      ...list,
      tasks: list.tasks.map((t) => (isObj(t) && away.has(String(t.id)) ? { ...t, workspaceOn: "studio" } : t)),
    }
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
    if (value.$as === "ms") return at
    const day = new Date(at)
    const pad = (n: number): string => String(n).padStart(2, "0")
    if (value.$as === "day") return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
    return day.toISOString()
  }
  if (typeof value.$b64 === "string") return base64(value.$b64)
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, now)]))
}

function firstOpened(): number {
  const key = "rove.demo.openedAt"
  const now = Date.now()
  try {
    const kept = Number(sessionStorage.getItem(key))
    if (kept) return kept
    sessionStorage.setItem(key, String(now))
  } catch {}
  return now
}
const openedAt = firstOpened()

const placed = new Set<string>()

export function answer(op: string, args: Obj = {}, now = Date.now()): Json {
  const follow = demoFollowUps(op, args)
  if (follow !== undefined) return follow
  const block = demoBlocks(op, args, (taskId) => {
    const all = ops["task.tabs"]
    const one = isObj(all) ? (all[taskId] ?? all["*"]) : null
    return isObj(one) && Array.isArray(one.tabs) ? one.tabs : []
  })
  if (block !== undefined) return block
  if (
    op.startsWith("bots.group") ||
    op.startsWith("bots.board") ||
    op.startsWith("bots.offer") ||
    op === "bots.handOff" ||
    op.startsWith("bots.owner")
  )
    return demoGroups(op, args) as unknown as Json
  const none = demoNoBoard(op, args)
  if (none) return none as unknown as Json
  if (query.has("archive") && ["builtinMods.list", "repos.list", "issue.repos", "issue.list"].includes(op))
    return demoKanban(op, args) as unknown as Json
  if (op.startsWith("doc.")) return demoDocs(op, args, now) as unknown as Json
  if (op.startsWith("space.") && !placed.has(op)) return demoSpaces(op, args) as Json
  if (op.startsWith("widgets.")) return demoWidgets(op, args) as unknown as Json
  const image = demoImageReply(op, args)
  if (image) return image
  const file = placed.has(op) ? null : demoFile(op, args)
  if (file) return file as unknown as Json
  const media = placed.has(op) ? null : demoMediaReply(op, args)
  if (media) return media
  if (op === "usage.stats") return demoUsageStats(now) as unknown as Json
  if (op === "usage.receipt") return demoReceipt(now) as unknown as Json
  if (op === "usage.outcomes") return demoOutcomes(now) as unknown as Json
  if (op === "usage.sessions") {
    const { tasks, archived } = ops["tasks.subscribe"] as unknown as Record<string, SessionTask[] | undefined>
    return demoUsageSessions(now, [...(tasks ?? []), ...(archived ?? [])]) as unknown as Json
  }
  if (op === "tab.send" && /^\/clear\b/i.test(String(args.prompt ?? "").trim())) return { delivered: true }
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
  if (op === "files.text" || op === "files.save") return demoTextFile(op, args) as unknown as Json
  if (op === "files.browse") return demoBrowse(args) as unknown as Json
  if (op === "files.search") return demoSearch(args).end as unknown as Json
  if (op === "files.find") {
    const listed = answer("files.list", { taskId: args.taskId ?? null }, now)
    return demoFind(
      args,
      isObj(listed) && Array.isArray(listed.files) ? (listed.files as string[]) : [],
    ) as unknown as Json
  }
  const files = ops["bots.files"]
  if (op === "bots.fileSave" && isObj(files) && typeof args.taskId === "string") {
    const bot = files[args.taskId]
    if (isObj(bot) && isObj(bot.files) && args.file === "MEMORY.md" && typeof args.text === "string") {
      const current = bot.files[args.file] ?? ""
      if (args.expected !== current) return { conflict: current }
      bot.files[args.file] = args.text
      return {}
    }
  }
  if (op === "tab.close" && typeof args.taskId === "string") {
    const box = ops["task.tabs"]
    const one = isObj(box) ? (box[args.taskId] ?? box["*"]) : null
    if (isObj(box) && isObj(one) && Array.isArray(one.tabs))
      box[args.taskId] = { ...one, tabs: one.tabs.filter((tab) => !isObj(tab) || tab.id !== args.tabId) }
    return {}
  }
  if (op === "tab.new" && typeof args.taskId === "string") {
    const box = ops["task.tabs"]
    const taskId = args.taskId
    const kind = typeof args.kind === "string" ? args.kind : "engine"
    if (isObj(box)) {
      const current = isObj(box[taskId]) && Array.isArray(box[taskId].tabs) ? (box[taskId].tabs as Obj[]) : []
      const id = `tab-${current.length + 1}`
      const tab: Obj = {
        id,
        kind,
        title: kind === "shell" ? "shell" : "session",
        alive: true,
        engineAlive: true,
        conversation: null,
        status: { kind: "idle", since: 0, alive: true, restored: false, tracked: false },
      }
      box[taskId] = { tabs: [...current, tab] }
      return { tabId: id }
    }
  }
  const subscribed = ops["tasks.subscribe"]
  if ((op === "task.startScheduledNow" || op === "task.cancelScheduledStart") && typeof args.taskId === "string") {
    const row =
      isObj(subscribed) && Array.isArray(subscribed.tasks)
        ? subscribed.tasks.find((task) => isObj(task) && task.id === args.taskId)
        : undefined
    if (isObj(row)) Reflect.deleteProperty(row, "startsAt")
    return {}
  }
  if (isObj(subscribed) && demoMove(op, args, subscribed)) return {}
  if (op === "task.syncBase") return { baseRef: "main", alreadyCurrent: false }
  if (op === "mcp.configure" && isObj(ops["mcp.status"])) {
    const mcp: Obj = { ...ops["mcp.status"], ...args }
    if ("enabled" in args) {
      mcp.running = args.enabled === true
      mcp.port = args.enabled ? mcp.configuredPort : null
      mcp.endpointUrl = args.enabled ? `http://${String(mcp.host)}:${String(mcp.configuredPort)}/mcp` : null
    }
    ops["mcp.status"] = mcp
    return mcp
  }
  if (op === "auth.setMode" && isObj(ops["auth.status"])) {
    if (typeof args.mode === "string") ops["auth.status"].mode = args.mode
    if (args.mode === "password" && typeof args.password === "string" && args.password.length > 0)
      ops["auth.status"].hasPassword = true
    return {}
  }
  if (op === "keybindings.set" && isObj(ops["keybindings.get"])) {
    const keys = ops["keybindings.get"]
    const id = String(args.id ?? "")
    if (id === "prefix.key" && isObj(keys.prefix)) {
      const strokes = Array.isArray(args.direct)
        ? args.direct
        : args.direct === "default"
          ? ["ctrl+a"]
          : keys.prefix.firstStrokes
      if (Array.isArray(strokes)) keys.prefix = { ...keys.prefix, key: strokes[0] ?? null, firstStrokes: strokes }
    } else if (id) {
      const rows = Array.isArray(keys.rows) ? keys.rows.filter(isObj) : []
      const existing = rows.find((row) => row.id === id)
      const next: Obj = {
        id,
        keys: !("direct" in args) ? (existing?.keys ?? []) : Array.isArray(args.direct) ? args.direct : [],
        ...(Array.isArray(args.prefix)
          ? { prefixKeys: args.prefix }
          : existing?.prefixKeys
            ? { prefixKeys: existing.prefixKeys }
            : {}),
      }
      keys.rows =
        args.direct === "default" && args.prefix === "default"
          ? rows.filter((row) => row.id !== id)
          : [...rows.filter((row) => row.id !== id), next]
    }
    return { lines: [] }
  }
  if (op === "engines.settings" || op === "engine.setDefault" || op === "engine.setIcon") {
    if (
      op === "engine.setDefault" &&
      isObj(ops["engines.settings"]) &&
      Array.isArray(ops["engines.settings"].engines)
    ) {
      const id = String(args.id ?? "")
      ops["engines.settings"].defaultId = id
      ops["engines.settings"].engines = ops["engines.settings"].engines.map((row) =>
        isObj(row) ? { ...row, isDefault: row.id === id } : row,
      )
      return { id }
    }
    if (op === "engine.setIcon" && isObj(ops["engines.list"]) && Array.isArray(ops["engines.list"].engines)) {
      const id = String(args.id ?? "")
      const image = typeof args.image === "string" && args.image ? args.image : null
      ops["engines.list"].engines = ops["engines.list"].engines.map((row) => {
        if (!isObj(row) || row.id !== id) return row
        if (!image) {
          const rest = { ...row }
          Reflect.deleteProperty(rest, "icon")
          return rest
        }
        return {
          ...row,
          icon: { viewBox: isObj(row.icon) ? row.icon.viewBox : "0 0 14 14", paths: [], image },
        }
      })
      return { id }
    }
  }
  if (op === "bots.endpointSet" && isObj(ops["bots.endpoint"])) {
    const next: Obj = { ...ops["bots.endpoint"] }
    if (typeof args.baseUrl === "string") next.baseUrl = args.baseUrl
    if (typeof args.model === "string") next.model = args.model
    if (typeof args.token === "string") next.keyHint = args.token ? `…${args.token.slice(-4)}` : (next.keyHint ?? "")
    ops["bots.endpoint"] = next
    return next
  }
  if (op === "engine.setUp" || op === "engine.takeOut") {
    const settings = ops["engines.settings"]
    for (const row of isObj(settings) && Array.isArray(settings.engines) ? settings.engines : [])
      if (isObj(row) && (args.all === true || row.id === args.id))
        row.setUp = { state: op === "engine.setUp" ? "in" : "out" }
    return {}
  }
  if (op === "engine.install") return { error: null }
  if (op === "bots.roleSave") {
    const role = {
      id: typeof args.id === "string" && args.id ? args.id : "role-demo-1",
      name: typeof args.name === "string" ? args.name : "Demo role",
      purpose: typeof args.purpose === "string" ? args.purpose : "",
    }
    ops["bots.roles"] = { roles: [role] }
    return { role, roles: [role] }
  }
  if (op === "voice.configure" && isObj(ops["voice.status"]) && isObj(ops["voice.status"].setup)) {
    const setup = ops["voice.status"].setup
    if (typeof args.backend === "string") setup.backend = args.backend
    if (typeof args.baseURL === "string" || typeof args.model === "string") {
      const cloud = isObj(setup.cloud) ? setup.cloud : {}
      setup.cloud = {
        baseURL:
          typeof args.baseURL === "string" ? args.baseURL : typeof cloud.baseURL === "string" ? cloud.baseURL : "",
        model: typeof args.model === "string" ? args.model : typeof cloud.model === "string" ? cloud.model : "",
        hasKey: true,
      }
    }
    return ops["voice.status"]
  }
  if (op === "inbox.tokenAdd" && isObj(ops["inbox.status"]) && isObj(ops["inbox.status"].address)) {
    const id = `tok-${String((Array.isArray(ops["inbox.status"].tokens) ? ops["inbox.status"].tokens.length : 0) + 1)}`
    const token = `rove_inbox_demo_${id}`
    const address = ops["inbox.status"].address
    const made: Obj = {
      id,
      name: typeof args.name === "string" ? args.name : "New channel",
      token,
      url: String(address.url ?? ""),
      recipient: String(address.recipient ?? ""),
      command: `rove inbox --token ${token}`,
      prompt: `Use the Rove inbox key ${token}`,
    }
    if (Array.isArray(ops["inbox.status"].tokens))
      ops["inbox.status"].tokens.push({ id, name: made.name, agent: false, routineId: null, lastUsedAt: null })
    return made
  }
  if (op === "gate.answer" && isObj(subscribed)) {
    const ids = Array.isArray(args.gateIds) ? args.gateIds : [args.gateId]
    const other = (row: Json) => !isObj(row) || !(ids.includes(row.id) || ids.includes(row.gateId))
    for (const field of ["gates", "attention"]) {
      const rows = subscribed[field]
      if (Array.isArray(rows)) subscribed[field] = rows.filter(other)
    }
    return { delivered: true }
  }
  const chosen = ops["session.model"]
  if (op === "tab.setEngine" && isObj(chosen)) {
    const id = String(args.taskId)
    const model: Obj =
      typeof args.model === "string" ? { model: args.model, pinned: args.model, source: "configured" } : {}
    const effort: Obj = typeof args.effort === "string" ? { effort: args.effort } : {}
    chosen[id] = { ...(isObj(chosen[id]) ? chosen[id] : {}), ...model, ...effort }
    return { applied: "now" }
  }
  if (op === "gate.skip" || op === "gate.unskip") return { delivered: true }
  if (op === "attention.update" && isObj(subscribed) && Array.isArray(subscribed.attention)) {
    const same = (row: Json): boolean => {
      if (!isObj(row)) return false
      if (args.gateId) return row.gateId === args.gateId
      return row.episodeKey === args.key && row.at === args.at
    }
    if (args.action === "handle") {
      subscribed.attention = subscribed.attention.filter((row) => !same(row))
    } else {
      const change: Record<string, Json> | null =
        args.action === "later"
          ? { later: true }
          : args.action === "restore"
            ? { later: false }
            : args.action === "read"
              ? { unread: false }
              : null
      if (change)
        subscribed.attention = subscribed.attention.map((row) => (same(row) ? { ...(row as Obj), ...change } : row))
    }
    return { updated: true }
  }
  const routines = ops["routine.list"]
  if (isObj(routines) && Array.isArray(routines.automations)) {
    const made = demoRoutineWrite(op, args, routines.automations, now)
    if (made) return made
  }
  const chat = ops["connectors.chat"]
  if (op === "connectors.chatUpdate" && "botTaskId" in args && isObj(chat) && Array.isArray(chat.connectors)) {
    const rows = isObj(subscribed) && Array.isArray(subscribed.tasks) ? subscribed.tasks : []
    const bot = rows.find((row) => isObj(row) && row.id === args.botTaskId)
    for (const row of chat.connectors)
      if (isObj(row) && row.id === args.id)
        Object.assign(row, { botTaskId: args.botTaskId ?? null, botName: isObj(bot) ? (bot.label ?? null) : null })
    return {}
  }
  const github = ops["github.status"]
  if (op === "github.logout" && isObj(github) && isObj(github.status)) {
    ops["github.status"] = { status: { ...github.status, account: null, login: null } }
    return { ok: true, result: null }
  }
  if (op === "e2b.connect" || op === "e2b.disconnect") {
    const on = op === "e2b.connect"
    const status = { ...(isObj(ops["e2b.status"]) ? ops["e2b.status"] : {}), key: on ? "saved" : null }
    ops["e2b.status"] = status
    return status
  }
  if (op === "daytona.connect" || op === "daytona.disconnect") {
    const on = op === "daytona.connect"
    const status = {
      ...(isObj(ops["daytona.status"]) ? ops["daytona.status"] : {}),
      key: on ? "saved" : null,
      size: "medium",
    }
    ops["daytona.status"] = status
    return status
  }
  if (op === "daytona.size" && isObj(ops["daytona.status"])) {
    ops["daytona.status"] = { ...ops["daytona.status"], size: args.size }
    return ops["daytona.status"]
  }
  if ((op === "e2b.github" || op === "daytona.github") && isObj(ops[`${op.split(".")[0]}.status`])) {
    const key = `${op.split(".")[0]}.status`
    ops[key] = { ...(ops[key] as Obj), github: args.allow }
    return ops[key]
  }
  if (op === "bots.chatNew") return demoNewChat(ops, args) as Json
  if (longDemo && op === "output.read" && args.taskId === LONG_CHAT.taskId)
    return longChatRead(args.cursor) as unknown as Json
  let entry: Json = ops[op] ?? {}
  if (isObj(entry) && typeof entry.$same_as === "string") entry = ops[entry.$same_as] ?? {}
  if (op === "output.read" && args.taskId === "B-ALFRED" && args.tab === "tab-2" && ops["bots.routines"])
    entry = bots.weeklyConversation
  if (op === "output.read" && ops["bots.routines"])
    entry = (bots.conversations as unknown as Obj)[String(args.taskId)] ?? entry
  if (op === "routine.runs" && args.id === "r-b3" && ops["bots.routines"])
    entry = { runs: bots.weeklyRuns as unknown as Json }
  if (op === "routine.runs" && isObj(entry) && Array.isArray(entry.runs))
    entry = { runs: entry.runs.filter((run) => isObj(run) && run.automationId === args.id) }
  if (op === "routine.preview") entry = demoRoutinePreview(String(args.schedule), now)
  if (isObj(entry) && entry.$by !== undefined) {
    const fields = Array.isArray(entry.$by) ? entry.$by : [entry.$by]
    entry = entry[fields.map((f) => String(args[String(f)] ?? "")).join(":")] ?? entry["*"] ?? {}
  }
  if (op === "tasks.subscribe" && isObj(entry) && entry.attention)
    entry = { ...entry, attention: resolve(entry.attention, openedAt) }
  if (op === "tasks.subscribe" && isObj(entry)) entry = demoNoWorkspace(entry) as unknown as Json
  if (op === "tasks.subscribe" && isObj(entry) && args.builtinMods === true)
    entry = { ...entry, builtinMods: (answer("builtinMods.list") as Obj).mods ?? [] }
  return resolve(entry, now)
}

export const demoPose = createDemoPose(ops)

export type DemoLoad = "live" | "slow" | "hold" | "fail"
const LOAD_KEY = "rove.demo.load"
const SLOW_MS = 1500
const SHELL_OPS = new Set([
  "hello",
  "tasks.subscribe",
  "tasks.tabs",
  "task.tabs",
  "prefs.get",
  "prefs.set",
  "keybindings.get",
  "builtinMods.list",
  "ui.viewing",
  "output.read",
  "queue.list",
])
const KEPT_PREFIXES = [
  "rove.web.reply.",
  "rove.web.context",
  "rove.web.botPanel.",
  "rove.web.transcript",
  "rove.web.engines",
]
const held: { send: () => void; fail: () => void }[] = []
const reads = { count: 0, at: {} as Record<string, number> }
const loadWatchers = new Set<() => void>()

export const demoLoad = {
  get: (): DemoLoad | null => sessionStorage.getItem(LOAD_KEY) as DemoLoad | null,
  set(mode: DemoLoad): void {
    sessionStorage.setItem(LOAD_KEY, mode)
    if (mode !== "hold") for (const one of held.splice(0)) (mode === "fail" ? one.fail : one.send)()
    for (const tell of loadWatchers) tell()
  },
  watch(tell: () => void): () => void {
    loadWatchers.add(tell)
    return () => loadWatchers.delete(tell)
  },
  forget(): void {
    for (const store of [localStorage, sessionStorage])
      for (const key of Object.keys(store))
        if (KEPT_PREFIXES.some((prefix) => key.startsWith(prefix))) store.removeItem(key)
    location.reload()
  },
}

function paced(op: string, send: () => void, delay: number, fail: () => void, more = false): void {
  const mode = SHELL_OPS.has(op) && !more ? "live" : (demoLoad.get() ?? "live")
  if (mode === "fail") setTimeout(fail, delay)
  else if (mode === "hold") held.push({ send, fail })
  else setTimeout(send, mode === "slow" ? Math.max(delay, SLOW_MS) : Math.max(delay, lag))
}

class DemoSocket {
  static readonly OPEN = 1
  readyState = 0
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: ((ev: Event) => void) | null = null

  constructor() {
    Reflect.set(globalThis, "__roveDemo", {
      ...demoLiveHooks,
      answer,
      reads,
      load: demoLoad,
      pose: demoPose,
      stale: (on: boolean) => {
        staleDemo.on = on
      },
      put: (op: string, value: Json) => {
        ops[op] = value
        placed.add(op)
      },
      push: (event: string, data: Json) => this.onmessage?.({ data: JSON.stringify({ event, data }) }),
      drop: () => this.onclose?.(new Event("close")),
      say: (role: string, text: string) => this.said(role, text),
      quiet: (part: "start" | "end") => {
        const data = longChatAdd(() => (part === "start" ? quietStart(0) : quietEnd()))
        this.onmessage?.({ data: JSON.stringify({ event: "transcript.update", data }) })
      },
    })
    demoPose.watch(() =>
      this.onmessage?.({ data: JSON.stringify({ event: "tasks", data: answer("tasks.subscribe") }) }),
    )
    queueMicrotask(() => {
      this.readyState = 1
      this.onopen?.(new Event("open"))
      if (new URLSearchParams(location.search).has("bots"))
        this.onmessage?.({ data: JSON.stringify({ event: "mods", data: extras["mods.demo"] }) })
    })
  }

  send(data: string): void {
    const { id, op, args } = JSON.parse(data) as { id: number; op: string; args?: Obj }
    if (op === "output.read") {
      reads.count++
      reads.at[String(args?.taskId)] = performance.now()
    }
    if (op === "task.openScratch" && args?.title === "Review checkout") {
      const error = { code: "SESSION_FAILED", message: "Engine unavailable" }
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ id, ok: false, error }) }))
      return
    }
    if (unreadDemo && op === "ui.viewing") {
      const turn = botTurns.find((row) => row.taskId === args?.taskId && row.tabId === args?.tabId)
      if (turn?.unread) {
        turn.unread = false
        this.onmessage?.({ data: JSON.stringify({ event: "tasks", data: answer("tasks.subscribe") }) })
      }
    }
    const slow =
      (op === "task.ensureWorktree" && args?.taskId === "T-SETUP") ||
      (op === "context.usage" && new URLSearchParams(location.search).has("slowContext"))
    const delay = slow ? 5000 : 0
    const error = { code: "DEMO_FAILED", message: "the demo bridge refused this read" }
    paced(
      op,
      () => {
        let result: Json
        try {
          if (op === "update.restart") staleDemo.on = false
          result = op === "update.restart" ? {} : answer(op, args)
          if (op === "daemon.info" && staleDemo.on && isObj(result))
            result = { ...result, stale: true, daemonVersion: "0.9.300" }
        } catch (err) {
          const code = (err as { code?: string }).code ?? "DEMO_FAILED"
          const refused = { code, message: err instanceof Error ? err.message : String(err) }
          this.onmessage?.({ data: JSON.stringify({ id, ok: false, error: refused }) })
          return
        }
        if (op === "files.search")
          this.onmessage?.({
            data: JSON.stringify({
              event: "op.progress",
              data: { id, line: JSON.stringify(demoSearch(args ?? {}).files) },
            }),
          })
        this.onmessage?.({ data: JSON.stringify({ id, ok: true, result }) })
        if (op === "tab.send" && /^\/clear\b/i.test(String(args?.prompt ?? "").trim())) this.cleared(args)
        if (longDemo && op === "tab.send" && args?.taskId === LONG_CHAT.taskId)
          this.said("user", String(args.prompt ?? ""))
        for (const told of spaceNews()) this.onmessage?.({ data: JSON.stringify(told) })
        const moved = op === "task.move" || op === "project.move"
        if (
          moved ||
          op === "bots.chatNew" ||
          op === "gate.answer" ||
          op === "gate.skip" ||
          op === "gate.unskip" ||
          op === "attention.update"
        )
          this.onmessage?.({ data: JSON.stringify({ event: "tasks", data: answer("tasks.subscribe") }) })
      },
      delay,
      () => this.onmessage?.({ data: JSON.stringify({ id, ok: false, error }) }),
      longDemo && op === "output.read" && !!args?.cursor,
    )
  }

  private cleared(args: Obj | undefined): void {
    const data = {
      taskId: args?.taskId,
      tab: args?.tabId,
      source: "history",
      reset: true,
      history: { messages: [] },
      cursor: "cleared",
      startedOver: true,
    }
    setTimeout(() => this.onmessage?.({ data: JSON.stringify({ event: "transcript.update", data }) }), 300)
  }

  private said(role: string, text: string): void {
    this.onmessage?.({ data: JSON.stringify({ event: "transcript.update", data: longChatSay(role, text) }) })
  }

  close(): void {
    this.readyState = 3
  }
}

export const demoTransport: RelayTransport = {
  fetch: async (path) => (path === "/auth" ? Response.json({ open: true }) : Response.json({}, { status: 404 })),
  WebSocket: DemoSocket as unknown as RelayTransport["WebSocket"],
}
