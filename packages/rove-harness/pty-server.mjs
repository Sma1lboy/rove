
import { createServer } from "node:http"
import { spawn } from "node-pty"
import { WebSocketServer } from "ws"
import { allowedHostForBindHost, originAllowed } from "./origin-policy.mjs"
import { ptyRequestAuthorized } from "./pty-auth.mjs"
import { ptyEnv } from "./pty-env.mjs"
import { createScreen } from "./pty-screen.mjs"
import { createScrollback } from "./pty-scrollback.mjs"
import { watchParent } from "./pty-parent-watch.mjs"
import { createPtySessionManager } from "./pty-session-lifecycle.mjs"
import { createSpecFetcher } from "./pty-spec.mjs"
import { createCast } from "./pty-cast.mjs"
import { createHarnessThemeWatcher } from "./pty-theme.mjs"
import { killPtyTree } from "./pty-tree-kill.mjs"

const PORT = Number.parseInt(process.env.ROVE_PTY_PORT ?? "5175", 10)
const SCROLLBACK_CAP = 256 * 1024
const HEALTH_PATH = "/__rove_harness"
const HEALTH_MARKER = "rove-harness"
const HOST = process.env.ROVE_WEB_HOST?.trim() || "127.0.0.1"
const ALLOWED_HOST = allowedHostForBindHost(HOST)

const fetchSpec = createSpecFetcher()
const themeWatcher = createHarnessThemeWatcher()
const themeStreams = new Set()

const ptySessions = createPtySessionManager({
  fetchSpec,
  spawnPty: spawn,
  terminatePty: killPtyTree,
  createScrollback,
  scrollbackCap: SCROLLBACK_CAP,
  env: ptyEnv,
  createCast: process.env.ROVE_PTY_CAST === "1" ? createCast : null,
  createScreen,
})

function ptyRouteDenial(req, url) {
  if (!originAllowed(req.headers.origin, { allowedHost: ALLOWED_HOST })) return 403
  return ptyRequestAuthorized(req.headers, url) ? null : 401
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  if (url.pathname === HEALTH_PATH) {
    res.writeHead(200, { "content-type": "text/plain" })
    res.end(HEALTH_MARKER)
    return
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    })
    res.end()
    return
  }
  if (req.method === "POST" && url.pathname === "/pty/send") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    let body = ""
    req.on("data", (c) => {
      body += c
    })
    req.on("end", async () => {
      let tab
      let taskId
      let text
      try {
        ;({ tab, taskId, text } = JSON.parse(body || "{}"))
      } catch {
      }
      const respond = (status, payload) => {
        res.writeHead(status, {
          "content-type": "application/json",
          "access-control-allow-origin": "*",
        })
        res.end(JSON.stringify(payload))
      }
      if (typeof tab !== "string" || !tab || typeof text !== "string" || !text) {
        respond(400, { sent: false, error: "tab and text are required" })
        return
      }
      let result
      try {
        result = await ptySessions.sendText({
          tabId: tab,
          taskId: typeof taskId === "string" && taskId ? taskId : null,
          text,
        })
      } catch (err) {
        respond(500, { sent: false, error: `failed to start engine: ${err?.message ?? err}` })
        return
      }
      if (!result.sent) {
        respond(404, { sent: false, error: "no such tab" })
        return
      }
      respond(200, { sent: true, spawned: result.spawned })
    })
    return
  }
  if (req.method === "GET" && url.pathname === "/pty/screen") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    const pending = ptySessions.readScreen(url.searchParams.get("tab") ?? "")
    if (!pending) {
      res.writeHead(404, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: "no such tab" }))
      return
    }
    pending.then((snap) => {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify(snap))
    })
    return
  }
  if (req.method === "POST" && url.pathname === "/pty/keys") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    let body = ""
    req.on("data", (c) => {
      body += c
    })
    req.on("end", () => {
      let tab
      let data
      try {
        ;({ tab, data } = JSON.parse(body || "{}"))
      } catch {
      }
      const ok = typeof tab === "string" && typeof data === "string" && data !== "" && ptySessions.sendKeys(tab, data)
      res.writeHead(ok ? 200 : 404, { "content-type": "application/json" })
      res.end(JSON.stringify({ sent: ok }))
    })
    return
  }
  if (req.method === "POST" && url.pathname === "/pty/mark") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    let body = ""
    req.on("data", (c) => {
      body += c
    })
    req.on("end", () => {
      let tab
      let label
      try {
        ;({ tab, label } = JSON.parse(body || "{}"))
      } catch {
      }
      const ok = typeof tab === "string" && typeof label === "string" && ptySessions.markCast(tab, label)
      res.writeHead(ok ? 200 : 404, { "content-type": "application/json" })
      res.end(JSON.stringify({ marked: ok }))
    })
    return
  }
  if (req.method === "GET" && url.pathname === "/pty/theme") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    res.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    })
    res.end(JSON.stringify(themeWatcher.read()))
    return
  }
  if (req.method === "GET" && url.pathname === "/pty/theme/stream") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    })
    res.write(`data: ${JSON.stringify(themeWatcher.read())}\n\n`)
    const unsubscribe = themeWatcher.subscribe((_snapshot, json) => {
      if (!res.writableEnded) res.write(`data: ${json}\n\n`)
    })
    const cleanup = () => {
      unsubscribe()
      themeStreams.delete(closeStream)
    }
    const closeStream = () => {
      cleanup()
      if (!res.writableEnded) res.end()
    }
    themeStreams.add(closeStream)
    req.on("close", cleanup)
    res.on("close", cleanup)
    return
  }
  if (req.method === "GET" && url.pathname === "/pty/cast") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    const cast = ptySessions.takeCast(url.searchParams.get("tab") ?? "")
    res.writeHead(cast === null ? 404 : 200, { "content-type": "application/x-asciicast" })
    res.end(cast ?? "")
    return
  }
  if (req.method === "POST" && url.pathname === "/pty/close") {
    const denial = ptyRouteDenial(req, url)
    if (denial) {
      res.writeHead(denial)
      res.end()
      return
    }
    let body = ""
    req.on("data", (c) => {
      body += c
    })
    req.on("end", () => {
      let tab
      try {
        tab = JSON.parse(body || "{}").tab
      } catch {
      }
      const ok = tab ? ptySessions.closeSession(tab) : false
      res.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
      })
      res.end(JSON.stringify({ closed: ok }))
    })
    return
  }
  res.writeHead(404)
  res.end()
})

const wss = new WebSocketServer({
  server,
  path: "/pty",
  verifyClient: ({ origin, req }) =>
    originAllowed(origin, { allowedHost: ALLOWED_HOST }) &&
    ptyRequestAuthorized(req.headers, new URL(req.url ?? "/", "http://localhost")),
})

wss.on("connection", (ws, req) => {
  const url = new URL(req.url ?? "/", "http://localhost")
  const tabId = url.searchParams.get("tab")
  const taskId = url.searchParams.get("taskId")
  const cols = Number.parseInt(url.searchParams.get("cols") ?? "80", 10) || 80
  const rows = Number.parseInt(url.searchParams.get("rows") ?? "24", 10) || 24
  const mode = url.searchParams.get("mode") === "shell" ? "shell" : "engine"

  if (!tabId || !taskId) {
    ws.close(1008, "missing tab/taskId")
    return
  }

  void (async () => {
    try {
      await ptySessions.attachSocket({ ws, tabId, taskId, mode, cols, rows })
    } catch (err) {
      if (ws.readyState === ws.OPEN) {
        ws.send(`\r\nfailed to start ${mode}: ${err?.message ?? err}\r\n`)
        ws.close(1011, "spawn failed")
      }
      return
    }
  })()
})

server.listen(PORT, HOST, () => {
  process.stdout.write(`Rove PTY server listening on ${HOST}:${server.address().port}\n`)
})

let stopping = false
const shutdown = () => {
  if (stopping) return
  stopping = true
  stopParentWatch()
  for (const closeStream of [...themeStreams]) closeStream()
  themeWatcher.close()
  ptySessions.shutdown()
  for (const ws of wss.clients) ws.terminate()
  wss.close()
  server.close()
  server.closeAllConnections()
  process.stdin.destroy()
  process.exitCode = 0
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
const stopParentWatch = watchParent({ onGone: shutdown })
if (process.env.ROVE_PTY_PARENT_PIPE === "1") {
  process.stdin.once("end", shutdown)
  process.stdin.resume()
}
