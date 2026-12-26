// Fake `rove --web` bridge shared by both clients for the perf comparison.
// Serves the production rove-web bundle over HTTP and the rove.v1 protocol on /ws.
import { readFile, stat } from "node:fs/promises"
import { extname, join, normalize } from "node:path"

export const PERF_TASKS = 300
export const LONG_MESSAGES = 1500
export const DIFF_LINES = 8000

type Block = { type: string; text?: string }
type Message = { role: string; index: number; timestamp: string; blocks: Block[] }
type Task = Record<string, unknown>
type Tab = {
  id: string
  kind: string
  title: string
  engineName: string
  engineProtocol: string
  alive: boolean
  engineAlive: boolean
  hasChat?: boolean
  status?: Record<string, unknown>
}
type TermSession = {
  stream: string
  task: string
  tab: string
  cols: number
  rows: number
  attached: Set<unknown>
  unacked: number
  pending: string[]
  acked: number
  sent: number
  bulkBytes: number
  bulkDone: boolean
  bulkResolve?: () => void
}

const MAIN_TASKS = [
  ["long", "Long conversation 1500", "/r/acme-web"],
  ["short", "Short session", "/r/acme-api"],
  ["terminal", "Terminal output", "/r/acme-api"],
  ["diff", "Large diff 8000 lines", "/r/acme-web"],
  ["empty", "Empty session", "/r/acme-web"],
] as const

export const TASKS: Task[] = [
  ...Array.from(MAIN_TASKS, ([id, title], i) => ({
    id,
    title,
    label: title,
    branch: `perf-${id}`,
    repo: id === "short" || id === "terminal" ? "/r/acme-api" : "/r/acme-web",
    kind: "task",
    status: "in_progress",
    group: "working",
    rank: i,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    engine: { id: "claude", name: "Claude", protocol: "claude" },
    changes: id === "diff" ? { added: 4000, deleted: 4000, ahead: 0, behind: 0 } : undefined,
  })),
  ...Array.from({ length: PERF_TASKS }, (_, i) => ({
    id: `s${String(i + 1).padStart(3, "0")}`,
    title: `Session ${String(i + 1).padStart(3, "0")}`,
    label: `Session ${String(i + 1).padStart(3, "0")}`,
    branch: `perf-session-${i + 1}`,
    repo: `/r/project-${i % 4}`,
    kind: "task",
    status: "in_progress",
    group: "working",
    rank: 10 + i,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    engine: { id: "claude", name: "Claude", protocol: "claude" },
  })),
]

const TABS: Record<string, Tab[]> = {
  long: [{ id: "tab-1", kind: "engine", title: "Claude", engineName: "Claude", engineProtocol: "claude", alive: true, engineAlive: true, hasChat: true }],
  short: [{ id: "tab-1", kind: "engine", title: "Claude", engineName: "Claude", engineProtocol: "claude", alive: true, engineAlive: true, hasChat: true }],
  diff: [{ id: "tab-1", kind: "engine", title: "Claude", engineName: "Claude", engineProtocol: "claude", alive: true, engineAlive: true, hasChat: true }],
  empty: [],
  terminal: [{ id: "tab-1", kind: "shell", title: "Shell", engineName: "", engineProtocol: "", alive: true, engineAlive: true, hasChat: false }],
}

function msg(i: number, role: string, text: string): Message {
  return { role, index: i, timestamp: "", blocks: [{ type: "text", text }] }
}

function longChat(): Message[] {
  return Array.from({ length: LONG_MESSAGES }, (_, i) =>
    i % 2 === 0
      ? msg(i, "user", `[M${i}] Question ${i}: how should this part work?`)
      : msg(
          i,
          "assistant",
          `[M${i}] Reply ${i}\n\nThis paragraph exists to give the transcript real height and wrapping, with **bold**, \`inline code\`, and Chinese 中文混排.\n\n- point one\n- point two\n\n\`\`\`ts\nexport const item${i} = ${i}\n\`\`\``,
        ),
  )
}

const CHATS: Record<string, Message[]> = {
  long: longChat(),
  short: [msg(0, "user", "[M-SHORT-USR] Short question"), msg(1, "assistant", "[M-SHORT-AST] Short answer")],
  diff: [msg(0, "user", "[M-DIFF] Show the diff"), msg(1, "assistant", "[M-DIFF-A] Open the changes panel.")],
  empty: [],
}

function diff8000(): string {
  const rows: string[] = ["diff --git a/src/app/big.ts b/src/app/big.ts", "--- a/src/app/big.ts", "+++ b/src/app/big.ts"]
  let oldLine = 1
  let newLine = 1
  rows.push(`@@ -${oldLine},${DIFF_LINES / 2} +${newLine},${DIFF_LINES / 2} @@`)
  let added = 0
  let deleted = 0
  while (added + deleted < DIFF_LINES) {
    if (added < DIFF_LINES / 2 && (added <= deleted || deleted >= DIFF_LINES / 2)) {
      rows.push(`+export const diffLine${rows.length} = "value ${rows.length}"`)
      added++
    } else {
      rows.push(`-export const diffLineOld${rows.length} = "value ${rows.length}"`)
      deleted++
    }
  }
  return rows.join("\n")
}

const DIFF = diff8000()

const CLAUDE = {
  name: "claude",
  bundled: true,
  light: {
    text: "#1A1917", background: "#FAF9F5", textMuted: "#5E5953", backgroundPanel: "#F0EEE6", backgroundElement: "#EAE7DF",
    backgroundMenu: "#E2DED4", border: "#D9D5CC", borderActive: "#8D877D", borderSubtle: "#EAE7DF",
    primary: "#B5532F", secondary: "#B85F3D", accent: "#CC785C", error: "#AD2F36", warning: "#8A6220", success: "#2E7C4C", info: "#1B6CC0",
    diffAdded: "#2E7C4C", diffRemoved: "#AD2F36", diffLineNumber: "#8D877D",
    syntaxComment: "#8D877D", syntaxString: "#2E7C4C", syntaxKeyword: "#B5532F", syntaxNumber: "#A65A2E", syntaxFunction: "#1B6CC0", syntaxOperator: "#B85F3D", syntaxType: "#7C5CBF",
  },
  dark: {
    text: "#EAE7DF", background: "#141413", textMuted: "#A9A39A", backgroundPanel: "#1A1917", backgroundElement: "#2B2A27",
    backgroundMenu: "#33312E", border: "#3A3835", borderActive: "#75706A", borderSubtle: "#2B2A27",
    primary: "#CC785C", secondary: "#D4967E", accent: "#CC785C", error: "#EC6F74", warning: "#E8C96B", success: "#9ACA86", info: "#61AAF2",
    diffAdded: "#9ACA86", diffRemoved: "#EC6F74", diffLineNumber: "#6B665F",
    syntaxComment: "#6B665F", syntaxString: "#9ACA86", syntaxKeyword: "#CC785C", syntaxNumber: "#D97757", syntaxFunction: "#61AAF2", syntaxOperator: "#D4967E", syntaxType: "#9B87F5",
  },
}

const PREF_BASE = {
  locale: "en",
  themeMode: "dark",
  themeLight: "claude",
  themeDark: "claude",
  focusAccent: "primary",
  monoFont: "",
  uiFont: "",
  uiFontSize: 14,
  termFontSize: 15,
  termFontWeight: 400,
  termLineHeight: 115,
  termLetterSpacing: 0,
  termEngine: "xterm",
  termEngineNoticeSeen: true,
  scrollbackRows: 1000,
  fontLigatures: false,
  railRowHeight: 32,
  railSort: "recent",
  railGroup: "project",
  usageShow: "used",
  statusGlyph: "dots",
  statusMark: "both",
  colorblind: "off",
  transparent: false,
  toast: false,
  sound: false,
  finishedAlerts: false,
  sessionWave: false,
  railFoldShowsActive: true,
}

export interface BridgeHandle {
  readonly url: string
  readonly port: number
  readonly close: () => void
  readonly control: {
    stream: (task: string, chunks: number, ms: number, totalChars?: number) => Promise<{ chunks: number; chars: number }>
    termAttach: (task: string, tab: string) => Promise<{ stream: string }>
    termBulk: (stream: string, lines: number) => Promise<{ bytes: number; chunks: number; ms: number }>
    termStatus: (stream: string) => { acked: number; sent: number; unacked: number; pending: number; done: boolean }
    log: () => string[]
  }
}

function contentType(path: string): string {
  switch (extname(path)) {
    case ".html": return "text/html; charset=utf-8"
    case ".js": return "text/javascript; charset=utf-8"
    case ".css": return "text/css; charset=utf-8"
    case ".json": return "application/json"
    case ".svg": return "image/svg+xml"
    case ".woff2": return "font/woff2"
    case ".woff": return "font/woff"
    case ".png": return "image/png"
    case ".jpg": return "image/jpeg"
    case ".wasm": return "application/wasm"
    default: return "application/octet-stream"
  }
}

export async function startPerfBridge(opts: { port: number; webDist: string }): Promise<BridgeHandle> {
  const log: string[] = []
  const record = (line: string) => {
    log.push(line)
    if (log.length > 4000) log.splice(0, 1000)
  }
  const subs = new Map<unknown, Map<string, string | undefined>>()
  const sessions = new Map<string, TermSession>()

  const push = (ws: unknown, event: string, data: unknown) => {
    try {
      ;(ws as { send: (s: string) => void }).send(JSON.stringify({ event, data }))
    } catch {}
  }

  function sessionOf(task: string, tab: string): TermSession {
    const stream = `${task}::${tab}`
    let s = sessions.get(stream)
    if (!s) {
      s = { stream, task, tab, cols: 100, rows: 30, attached: new Set(), unacked: 0, pending: [], acked: 0, sent: 0, bulkBytes: 0, bulkDone: true }
      sessions.set(stream, s)
    }
    return s
  }

  function flush(s: TermSession) {
    while (s.pending.length > 0 && s.unacked < 2_000_000) {
      const data = s.pending.shift()!
      s.unacked += data.length
      s.sent += data.length
      for (const ws of s.attached) push(ws, "term.data", { stream: s.stream, data })
    }
    if (s.bulkBytes > 0 && s.pending.length === 0 && s.unacked === 0) {
      s.bulkDone = true
      s.bulkResolve?.()
      s.bulkResolve = undefined
    }
  }

  function pushData(s: TermSession, text: string) {
    s.pending.push(Buffer.from(text, "utf8").toString("base64"))
    flush(s)
  }

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: opts.port,
    idleTimeout: 120,
    async fetch(req, srv) {
      const u = new URL(req.url)
      const p = u.pathname
      if (p === "/ws") {
        return srv.upgrade(req, { headers: { "Sec-WebSocket-Protocol": "rove.v1" } }) ? undefined : new Response("no", { status: 400 })
      }
      if (p === "/ctl/log") return Response.json(log.slice(-200))
      if (p === "/auth") return Response.json({ open: true })
      if (p === "/login") return Response.json({ password: false })
      if (p === "/ctl/term-status") {
        const s = sessionOf(u.searchParams.get("task") ?? "", u.searchParams.get("tab") ?? "tab-1")
        return Response.json({ acked: s.acked, sent: s.sent, unacked: s.unacked, pending: s.pending.length, done: s.bulkDone })
      }
      if (p === "/ctl/term-bulk") {
        const task = u.searchParams.get("task") ?? "terminal"
        const tab = u.searchParams.get("tab") ?? "tab-1"
        const lines = Number(u.searchParams.get("lines") ?? "200000")
        const s = sessionOf(task, tab)
        const start = performance.now()
        s.pending = []
        s.unacked = 0
        s.acked = 0
        s.sent = 0
        s.bulkBytes = 1
        s.bulkDone = false
        let bytes = 0
        let chunks = 0
        const chunkLines = 512
        const parts: string[] = []
        for (let i = 0; i < lines; i++) {
          parts.push(`\x1b[3${i % 7}m${String(i).padStart(6, " ")}\x1b[0m output line ${i} · 中文宽字符 · ${"x".repeat(40)}`)
          if (parts.length === chunkLines || i === lines - 1) {
            const text = `${parts.join("\r\n")}\r\n`
            parts.length = 0
            const b64 = Buffer.from(text, "utf8").toString("base64")
            bytes += b64.length
            chunks++
            s.pending.push(b64)
          }
        }
        const done = new Promise<void>((resolve) => {
          s.bulkResolve = resolve
        })
        flush(s)
        if (s.bulkDone) {
          return Response.json({ bytes, chunks, ms: performance.now() - start })
        }
        let timer: ReturnType<typeof setTimeout> | undefined
        const timeout = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 120_000)
        })
        await Promise.race([done, timeout])
        if (timer) clearTimeout(timer)
        s.bulkDone = true
        s.bulkBytes = 0
        return Response.json({ bytes, chunks, ms: performance.now() - start })
      }
      if (p === "/ctl/stream") {
        const task = u.searchParams.get("task") ?? "long"
        const chunks = Number(u.searchParams.get("chunks") ?? "45")
        const ms = Number(u.searchParams.get("ms") ?? "33")
        const totalChars = Number(u.searchParams.get("chars") ?? "9000")
        const all = CHATS[task] ?? (CHATS[task] = [])
        const m = msg(all.length, "assistant", "")
        all.push(m)
        const full = Array.from({ length: 30 }, (_, i) => `Streaming paragraph ${i} with **markdown**, code \`x=${i}\`, and enough text to wrap over lines in the transcript.`).join("\n\n").slice(0, totalChars)
        for (let i = 1; i <= chunks; i++) {
          m.blocks[0].text = full.slice(0, Math.ceil((full.length * i) / chunks))
          for (const [ws, subscribed] of subs) {
            if (subscribed.has(task)) {
              const tab = subscribed.get(task)
              push(ws, "transcript.update", {
                taskId: task,
                ...(tab ? { tab } : {}),
                source: "history",
                history: { sessionId: task, messages: [m], firstIndex: m.index, totalMessages: all.length },
                cursor: `c${all.length}`,
              })
            }
          }
          await Bun.sleep(ms)
        }
        return Response.json({ chunks, chars: full.length })
      }
      if (p === "/" || !extname(p)) {
        try {
          const body = await readFile(join(opts.webDist, "index.html"))
          return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } })
        } catch {
          return new Response("rove-web dist not built: " + opts.webDist, { status: 503 })
        }
      }
      const rel = normalize(p).replace(/^\/+/, "")
      if (rel.startsWith("..")) return new Response("no", { status: 400 })
      const file = join(opts.webDist, rel)
      try {
        await stat(file)
        return new Response(await readFile(file), { headers: { "content-type": contentType(file) } })
      } catch {
        try {
          return new Response(await readFile(join(opts.webDist, "index.html")), { headers: { "content-type": "text/html; charset=utf-8" } })
        } catch {
          return new Response("not found", { status: 404 })
        }
      }
    },
    websocket: {
      open(ws) {
        subs.set(ws, new Map())
      },
      close(ws) {
        subs.delete(ws)
        for (const s of sessions.values()) s.attached.delete(ws)
      },
      async message(ws, raw) {
        const req = JSON.parse(String(raw)) as { id?: number; op: string; args?: Record<string, unknown> }
        const id = req.id
        const op = req.op
        const a = req.args ?? {}
        const ok = (result: unknown) => {
          if (id !== undefined) ws.send(JSON.stringify({ id, ok: true, result }))
        }
        const fail = (code: string, message: string) => {
          if (id !== undefined) ws.send(JSON.stringify({ id, ok: false, error: { code, message } }))
        }
        const t = String(a.taskId ?? "")
        if (op !== "term.ack" && op !== "term.input") record(op)
        switch (op) {
          case "hello":
            return ok({ protocol: 1, roveVersion: "perf", host: "perf-mac", name: "Perf Mac", inputOnce: true })
          case "prefs.get":
            return ok({ prefs: PREF_BASE, options: {}, info: { editorCustomSet: false, worktreeCustomPath: "" }, glyphSets: {}, themes: [CLAUDE] })
          case "prefs.set":
            if (typeof a.key === "string" && typeof a.value === "number") (PREF_BASE as Record<string, unknown>)[a.key] = a.value
            return ok({})
          case "engines.list":
            return ok({
              engines: [
                {
                  id: "claude",
                  name: "Claude",
                  protocol: "claude",
                  enabled: true,
                  installed: true,
                  ready: true,
                  acceptsModel: true,
                  models: [{ id: "claude-sonnet-5", name: "Sonnet" }],
                  effortLevels: ["low", "medium", "high"],
                },
              ],
              preferred: "claude",
            })
          case "machines.list":
            return ok({ machines: [{ alias: "local", hostLabel: "Local", state: "ready", version: "1.0.0" }], sandboxes: [] })
          case "repos.list":
            return ok({ repos: ["/r/acme-web", "/r/acme-api"] })
          case "fs.subdirs":
            return ok({ base: "/tmp", home: "/tmp", names: [], git: [], dir: null })
          case "github.repos":
            return ok({ repos: [], reason: "" })
          case "machines.repos":
            return ok({ repos: [] })
          case "builtinMods.list":
            return ok({ mods: [] })
          case "space.list":
            return ok({ spaces: [] })
          case "pairing.pending":
            return ok({ pending: [], pushed: false })
          case "pendingStart.list":
            return ok({ starts: [] })
          case "connectors.chat":
            return ok({ connectors: [] })
          case "theme.packages":
            return ok({ dir: "", active: null, light: "", dark: "", packs: [], errors: [] })
          case "theme.hosted":
            return ok({ themes: [] })
          case "theme.taskColors":
            return ok({})
          case "theme.terminals":
            return ok({})
          case "auth.status":
            return ok({ mode: "open", modes: ["open"], hasPassword: false, minPassword: 8 })
          case "background.list":
            return ok({ commands: [] })
          case "routine.list":
            return ok({ routines: [] })
          case "review.queue":
            return ok({ items: [] })
          case "voice.status":
            return ok({ ready: false, state: "idle" })
          case "inbox.status":
            return ok({ unread: 0 })
          case "skill.missing":
            return ok({ engines: [] })
          case "daemon.info":
            return ok({ version: "perf", commit: "perf", startedAt: "2026-01-01T00:00:00Z" })
          case "tasks.subscribe":
            return ok({ rev: 1, tasks: TASKS, gates: [], attention: [] })
          case "tasks.list":
            return ok({ rev: 1, tasks: TASKS, gates: [], attention: [] })
          case "task.get": {
            const hit = TASKS.find((x) => x.id === t)
            return ok({ task: hit ?? null })
          }
          case "task.tabs":
            return ok({ tabs: TABS[t] ?? [] })
          case "tasks.tabs":
            return ok({
              tabsByTask: Object.fromEntries(((a.taskIds as string[] | undefined) ?? []).map((id) => [id, TABS[id] ?? []])),
            })
          case "output.read": {
            if (a.source === "terminal") {
              return ok({
                taskId: t,
                source: "terminal",
                terminal: { tail: ["$ echo ready", "ready"], truncated: false, live: false, exit: null, tab: String(a.tab ?? "tab-1") },
                cursor: null,
                olderCursor: null,
              })
            }
            const all = CHATS[t] ?? []
            const from = typeof a.cursor === "string" && a.cursor.startsWith("o") ? Number(a.cursor.slice(1)) : all.length
            const limit = Number(a.limit ?? 50)
            const start = t === "long" && !a.cursor ? 0 : Math.max(0, from - limit)
            return ok({
              source: "history",
              history: { sessionId: t, messages: all.slice(start, from), firstIndex: start, totalMessages: all.length },
              cursor: `c${from}`,
              olderCursor: start > 0 ? `o${start}` : null,
            })
          }
          case "transcript.subscribe": {
            const tab = typeof a.tab === "string" && a.tab !== "" ? a.tab : undefined
            subs.get(ws)?.set(t, tab)
            return ok({ streaming: false })
          }
          case "transcript.unsubscribe":
            subs.get(ws)?.delete(t)
            return ok({})
          case "tab.send":
            return ok({ delivered: true, queued: false })
          case "ui.viewing":
            return ok({})
          case "term.attach": {
            const tab = String(a.tabId ?? "tab-1")
            const s = sessionOf(t, tab)
            if (typeof a.cols === "number") s.cols = a.cols
            if (typeof a.rows === "number") s.rows = a.rows
            s.attached.add(ws)
            const replay = Buffer.from(`\x1b[2J\x1b[H\x1b[32m$\x1b[0m perf terminal ${t}/${tab} ${s.cols}x${s.rows}\r\n$ `, "utf8").toString("base64")
            return ok({ stream: s.stream, alive: true, replay, cols: s.cols, rows: s.rows })
          }
          case "term.resize": {
            const s = sessions.get(String(a.stream ?? ""))
            if (!s) return fail("NOT_ATTACHED", "not attached")
            if (typeof a.cols === "number") s.cols = a.cols
            if (typeof a.rows === "number") s.rows = a.rows
            return ok({})
          }
          case "term.input": {
            const s = sessions.get(String(a.stream ?? ""))
            if (!s || !s.attached.has(ws)) return fail("NOT_ATTACHED", "not attached")
            const data = String(a.data ?? "")
            const text = data.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
            if (text === "\r" || text === "\n") pushData(s, "\r\n$ ")
            else if (text !== "") pushData(s, text.replace(/\r/g, "\r\n"))
            return ok({})
          }
          case "term.ack": {
            const s = sessions.get(String(a.stream ?? ""))
            if (s) {
              const chars = Number(a.chars ?? 0)
              s.unacked = Math.max(0, s.unacked - chars)
              s.acked += chars
              flush(s)
            }
            return ok({})
          }
          case "term.colors":
            return ok({})
          case "term.detach": {
            const s = sessions.get(String(a.stream ?? ""))
            s?.attached.delete(ws)
            return ok({})
          }
          case "diff.files":
            return ok({
              base: "main",
              files: [{ path: "src/app/big.ts", status: "modified", added: DIFF_LINES / 2, deleted: DIFF_LINES / 2, scope: "working" }],
            })
          case "diff.file":
            return ok({ kind: "diff", text: DIFF, turn: null })
          case "diff.refs":
            return ok({ branches: [], remotes: [], tags: [], commits: [], turns: [] })
          case "files.list":
            return ok({ files: [], truncated: false, replyKey: "", root: "/r/acme-web", unchanged: true })
          case "review.list":
            return ok({ notes: [] })
          case "usage.get":
            return ok({ usage: [] })
          default:
            return ok({})
        }
      },
    },
  })

  const port = server.port ?? opts.port
  const control: BridgeHandle["control"] = {
    async stream(task, chunks, ms, totalChars = 9000) {
      const res = await fetch(`http://127.0.0.1:${port}/ctl/stream?task=${encodeURIComponent(task)}&chunks=${chunks}&ms=${ms}&chars=${totalChars}`)
      return (await res.json()) as { chunks: number; chars: number }
    },
    async termAttach(task, tab) {
      return { stream: `${task}::${tab}` }
    },
    async termBulk(stream, lines) {
      const [task, tab] = stream.split("::")
      const res = await fetch(`http://127.0.0.1:${port}/ctl/term-bulk?task=${encodeURIComponent(task ?? "")}&tab=${encodeURIComponent(tab ?? "tab-1")}&lines=${lines}`)
      return (await res.json()) as { bytes: number; chunks: number; ms: number }
    },
    termStatus(stream) {
      const s = sessions.get(stream)
      return { acked: s?.acked ?? 0, sent: s?.sent ?? 0, unacked: s?.unacked ?? 0, pending: s?.pending.length ?? 0, done: s?.bulkDone ?? true }
    },
    log: () => log,
  }

  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    close: () => server.stop(true),
    control,
  }
}
