import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { userInfo } from "node:os"
import { join } from "node:path"

const SET = process.env.PHONE_SET
const ID = process.env.PHONE_ID as string
const SAFARI = "com.apple.mobilesafari"
const SIM_WAIT_MS = 5 * 60_000
const INJECT = readFileSync(join(import.meta.dirname, "inject.js"), "utf8")
type Said = Record<string, unknown> & { boot: string; walk: number }
type Helpers = {
  sleep(ms: number): Promise<void>
  all(q: Query): HTMLElement[]
  find(q: Query, ms?: number): Promise<HTMLElement>
  press(q: Query, ms?: number): Promise<void>
  fill(q: Query, value: string): Promise<HTMLInputElement>
  source(): Promise<any>
  typeHere(text: string): Promise<void>
  errors(): string[]
}
export type Query = string | { css: string; name?: string; text?: string; nth?: number; last?: boolean }

export class Stopped extends Error {}

export function sim(...args: string[]): string {
  const got = spawnSync("xcrun", ["simctl", ...(SET ? ["--set", SET] : []), ...args], { encoding: "utf8", timeout: SIM_WAIT_MS })
  if (got.error) throw new Stopped(`simctl ${args[0]} did not answer: ${got.error.message}`)
  return got.stdout
}
export const bootPhone = () => {
  sim("boot", ID)
  sim("bootstatus", ID, "-b")
  const { devices } = JSON.parse(sim("list", "devices", "--json")) as { devices: Record<string, { udid: string; name: string; state: string; deviceTypeIdentifier: string }[]> }
  for (const [runtime, list] of Object.entries(devices))
    for (const one of list) if (one.udid === ID) return { runtime: runtime.split(".").at(-1), type: one.deviceTypeIdentifier.split(".").at(-1), state: one.state }
  throw new Stopped("the phone is not in the list")
}
export const stopPhone = () => sim("shutdown", ID)
export const picture = (path: string) => void sim("io", ID, "screenshot", path)
export const closeSafari = () => void sim("terminate", ID, SAFARI)

export function processes(): Record<"WebContent" | "GPU" | "Safari", number[]> {
  const rows = spawnSync("ps", ["-axww", "-o", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n").flatMap((raw) => {
    const m = /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(raw)
    return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), line: m[3] as string }] : []
  })
  const root = rows.find((one) => one.line.includes("launchd_sim") && one.line.includes(ID))?.pid
  const of = (part: RegExp) => rows.filter((one) => (root === undefined ? one.line.includes(".simruntime/") : one.ppid === root) && part.test(one.line)).map((one) => one.pid)
  return { WebContent: of(/\/com\.apple\.WebKit\.WebContent( |$)/), GPU: of(/\/com\.apple\.WebKit\.GPU( |$)/), Safari: of(/\/MobileSafari( |$)/) }
}

const folders = [join(userInfo().homedir, "Library/Logs/DiagnosticReports"), ...(SET ? [join(SET, ID, "data/Library/Logs/CrashReporter")] : [])]
export function crashReports(since: number): string[] {
  return folders.flatMap((folder) => {
    if (!existsSync(folder)) return []
    return readdirSync(folder)
      .filter((name) => /WebKit|WebContent|Safari/.test(name) && /\.(ips|crash)$/.test(name))
      .map((name) => join(folder, name))
      .filter((path) => statSync(path).mtimeMs >= since && readFileSync(path, "utf8").includes("CoreSimulator"))
  })
}

const RELOAD = /(?<![\w$.])(?:window\.|globalThis\.)?location\.reload\(\)/g
export function phoneOn(address: string, traceAt: string) {
  const trace = (what: string, more: unknown) => appendFileSync(traceAt, `${new Date().toISOString().slice(11, 23)} ${what} ${JSON.stringify(more)?.slice(0, 1500)}\n`)
  const up = new URL(address)
  let walk = 0
  let seed: Record<string, string> | null = null
  let boot = ""
  let boots = 0
  let wanted = 0
  let asked = 0
  let reloads = 0
  let agent = ""
  const extra: string[] = []
  const strays: { path: string; dest: string | null; click: string; after: number }[] = []
  let click = { on: "", at: 0 }
  let give: ((job: object) => void) | null = null
  let queued: object | null = null
  const answers = new Map<number, (said: Said) => void>()
  const sockets = new Set<{ close(): void }>()

  const own = async (path: string, said: Said): Promise<Response> => {
    if (path === "/__note") {
      trace("page", said)
      return Response.json({})
    }
    if (said.walk !== walk) return Response.json({ old: true })
    if (path === "/__boot") {
      trace("START", { ...said, start: boots + 1, wanted, sameAsBefore: said.boot === boot })
      if (said.boot === boot) return Response.json({})
      boots++
      boot = said.boot
      agent = String(said.agent)
      give = null
      queued = null
      console.log(`  · started ${boots} of ${wanted}: ${said.from}, preview worker ${said.sw}, ${said.size}`)
      if (boots > wanted) extra.push(`start ${boots}, only ${wanted} asked for (${said.from}), carries walk reload "${said.number}", Rove's marks ${JSON.stringify(said.marks)}`)
    } else if (said.boot !== boot) return Response.json({ old: true })
    else if (path === "/__say") answers.get(said.id as number)?.(said)
    else {
      if (queued) {
        const job = queued
        queued = null
        return Response.json(job)
      }
      const job = await new Promise<object>((done) => {
        const timer = setTimeout(() => take({}), 8000)
        const take = (job: object) => {
          clearTimeout(timer)
          if (give === take) give = null
          done(job)
        }
        give = take
      })
      return Response.json(job)
    }
    return Response.json({})
  }

  const server = Bun.serve<{ far: WebSocket; wait: (string | Uint8Array)[] }>({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    async fetch(req, server) {
      const url = new URL(req.url)
      if (url.pathname.startsWith("/__") && !url.pathname.startsWith("/__port")) return own(url.pathname, (await req.json()) as Said)
      const dest = req.headers.get("sec-fetch-dest")
      if (!url.pathname.startsWith("/__port") && dest !== "document" && req.headers.get("upgrade") !== "websocket" && (dest === "iframe" || (req.headers.get("accept") ?? "").startsWith("text/html"))) {
        strays.push({ path: url.pathname, dest, click: click.on, after: Date.now() - click.at })
        console.log(`  · a frame asked Rove itself for a page: ${JSON.stringify(strays.at(-1))}`)
      }
      if (url.pathname === "/") trace("asked for the page", { url: url.search, dest, mode: req.headers.get("sec-fetch-mode"), cache: req.headers.get("cache-control"), referer: req.headers.get("referer"), purpose: req.headers.get("purpose") ?? req.headers.get("x-purpose") ?? req.headers.get("sec-purpose") })
      const headers = new Headers(req.headers)
      headers.set("host", up.host)
      if (headers.has("origin")) headers.set("origin", up.origin)
      headers.delete("accept-encoding")
      if (req.headers.get("upgrade") === "websocket") {
        const offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((one) => one.trim()).filter(Boolean)
        const far = new WebSocket(`ws://${up.host}${url.pathname}${url.search}`, { protocols: offered, headers: { origin: up.origin, cookie: req.headers.get("cookie") ?? "" } } as never)
        far.binaryType = "arraybuffer"
        const answer = offered.length ? { "sec-websocket-protocol": offered.find((one) => !one.startsWith("rove.bearer.")) as string } : undefined
        return server.upgrade(req, { data: { far, wait: [] }, headers: answer }) ? undefined : new Response("no", { status: 400 })
      }
      const got = await fetch(`${up.origin}${url.pathname}${url.search}`, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(), redirect: "manual" })
      const out = new Headers(got.headers)
      out.delete("content-encoding")
      out.delete("content-length")
      if (/^\/assets\/.+\.js$/.test(url.pathname) && got.ok) return new Response((await got.text()).replace(RELOAD, (call) => `(window.__reloads?.(),${call})`), { status: got.status, headers: out })
      if (url.pathname !== "/" || !(got.headers.get("content-type") ?? "").includes("text/html")) return new Response(got.body, { status: got.status, headers: out })
      out.set("content-security-policy", `connect-src 'self' ws://localhost:${server.port} blob: data:`)
      out.set("cache-control", "no-store")
      const mine = `<script>${INJECT.replace("__AT__", () => JSON.stringify({ walk, seed }).replaceAll("<", "\\u003c"))}</script>`
      if (url.searchParams.get("walk") === String(walk)) seed = null
      return new Response((await got.text()).replace("<head>", () => `<head>${mine}`), { status: got.status, headers: out })
    },
    websocket: {
      maxPayloadLength: 256 * 1024 * 1024,
      backpressureLimit: 512 * 1024 * 1024,
      open(ws) {
        sockets.add(ws)
        const { far, wait } = ws.data
        far.onopen = () => {
          for (const m of wait.splice(0)) far.send(m)
        }
        far.onmessage = (e) => void ws.send(typeof e.data === "string" ? e.data : new Uint8Array(e.data as ArrayBuffer))
        far.onclose = () => ws.close()
      },
      message(ws, m) {
        const { far, wait } = ws.data
        if (far.readyState === 1) far.send(m)
        else wait.push(m as string)
      },
      close(ws) {
        sockets.delete(ws)
        ws.data.far.close()
      },
    },
  })

  const guard = () => {
    if (extra.length) throw new Stopped(`the page started again by itself: ${extra.join("; ")}`)
  }
  const started = async (ms: number) => {
    for (const end = Date.now() + ms; boots < wanted; await Bun.sleep(50)) if (Date.now() > end) throw new Error(`the page did not start within ${ms} ms`)
    guard()
  }
  const run = async <A, T>(fn: (arg: A, h: Helpers) => T | Promise<T>, arg?: A, ms = 30_000): Promise<T> => {
    guard()
    const id = ++asked
    const job = { id, src: fn.toString(), arg }
    trace("job", { id, arg })
    const said = new Promise<Said>((done) => answers.set(id, done))
    if (give) give(job)
    else queued = job
    const late = Bun.sleep(ms).then(() => null)
    for (;;) {
      const got = await Promise.race([said, late, Bun.sleep(250).then(() => undefined)])
      guard()
      if (got === undefined) continue
      answers.delete(id)
      if (got === null) throw new Error(`the page gave no answer within ${ms} ms`)
      if (got.error) throw new Error(String(got.error))
      return got.value as T
    }
  }
  return {
    run,
    guard,
    counts: () => ({ boots, wanted }),
    forget: () => {
      extra.length = 0
      boots = 0
      wanted = 0
    },
    agent: () => agent,
    strays,
    clicks: (on: string) => {
      click = { on, at: Date.now() }
      trace("press in the preview", on)
    },
    async open(storage: Record<string, string>): Promise<void> {
      closeSafari()
      await Bun.sleep(800)
      walk++
      seed = storage
      boot = ""
      boots = 0
      wanted = 1
      sim("openurl", ID, `http://localhost:${server.port}/?walk=${walk}${up.hash}`)
      await started(90_000)
    },
    async reload(): Promise<void> {
      wanted++
      const number = `walk-reload-${++reloads}`
      trace("the walk asks for a reload", { number, wanted })
      await run((number) => void setTimeout(() => {
        window.name = number
        ;(window as unknown as { __note(what: string, more: string): void }).__note("the walk reloads", number)
        location.reload()
      }, 60), number)
      await started(60_000)
    },
    async startsAgain(ms: number): Promise<boolean> {
      for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (boots > wanted) return true
      return false
    },
    stop: () => server.stop(true),
  }
}
export type Phone = ReturnType<typeof phoneOn>
