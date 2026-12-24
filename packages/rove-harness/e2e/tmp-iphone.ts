import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = join(import.meta.dirname, "../../..")
const WHO = process.argv[2] as string
const root = await mkdtemp("/tmp/ip-")
const roveDir = join(REPO, "packages/rove")
const home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
const task = tasks.find((one) => one.title === "Dark mode for settings page")?.id as string
const dir = await worktree(home, task)
const bridge = await startBridge(home)
const up = new URL(bridge.url)
const line = "line 000000 城市 and enough other words to fill it\n"
const texts = { m3: line.repeat(Math.floor(3_000_000 / line.length)), m7: line.repeat(Math.floor(7_000_000 / line.length)) }
type Case = { file: string; size: keyof typeof texts; how: "reload" | "away" | "killed"; round: number }
const cases: Case[] = []
for (const size of ["m3", "m7"] as const) for (const how of ["reload", "away", "killed"] as const) for (let round = 1; round <= (how === "reload" ? 6 : 3); round++) cases.push({ size, how, round, file: `${size}-${how}-${round}.txt` })

let now: Case = cases[0] as Case
let phase = "type"
let off = false
let next: (got: Record<string, unknown>) => void = () => {}
const answer = (ms: number) => Promise.race([new Promise<Record<string, unknown>>((done) => { next = done }), Bun.sleep(ms).then(() => ({ timeout: true }) as Record<string, unknown>)])

const inject = () => `<script>(() => {
  const at = ${JSON.stringify({ task })}, file = ${JSON.stringify(now.file)}, phase = ${JSON.stringify(phase)}, how = ${JSON.stringify(now.how)}
  const say = (got) => fetch("/__say", { method: "POST", body: JSON.stringify(got), keepalive: true })
  addEventListener("error", (e) => say({ pageError: String(e.message) }))
  const tab = { id: "t1", urls: ["file:" + file], at: 0 }
  localStorage.setItem("rove.web.panels", JSON.stringify({ [at.task]: { columns: [{ kind: "browser", tabs: [tab], active: "t1", recent: ["t1"], next: 2 }], weights: {} } }))
  localStorage.setItem("rove.web.panelOpen", "1")
  localStorage.setItem("rove.web.phoneView", JSON.stringify({ [at.task + "::tab-1"]: "browser" }))
  localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [at.task + "\\0" + file]: 1 }))
  let done = false
  const tick = setInterval(async () => {
    const box = [...document.querySelectorAll("[data-text-editor] .cm-content")].find((el) => el.checkVisibility())
    if (!box) { const row = [...document.querySelectorAll("[data-row='" + at.task + "']")].find((el) => el.checkVisibility()); if (row && !done) row.click(); return }
    const view = box.cmTile?.root.view
    if (!view || view.state.doc.length < 1000 || done) return
    done = true; clearInterval(tick)
    if (phase === "type") {
      let asked = 0
      addEventListener("beforeunload", () => localStorage.setItem("asked", "1"))
      localStorage.removeItem("asked")
      await fetch("/__cut", { method: "POST" })
      await new Promise((r) => setTimeout(r, 300))
      for (const letter of "typed ") { view.dispatch({ changes: { from: view.state.selection.main.head, insert: letter }, selection: { anchor: view.state.selection.main.head + 1 }, userEvent: "input.type" }); await new Promise((r) => setTimeout(r, 60)) }
      if (how === "reload") { say({ typed: view.state.sliceDoc(0, 12) }); location.reload() }
      else say({ typed: view.state.sliceDoc(0, 12) })
    } else {
      await new Promise((r) => setTimeout(r, 1500))
      const note = [...document.querySelectorAll("output")].map((o) => o.textContent).join("|")
      say({ back: view.state.sliceDoc(0, 12), note, beforeunload: localStorage.getItem("asked"), local: Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft")).length })
    }
  }, 200)
})()</script>`

const sockets = new Set<{ close(): void }>()
const server = Bun.serve<{ far: WebSocket; wait: (string | Uint8Array)[] }>({
  port: 0,
  idleTimeout: 0,
  async fetch(req, server) {
    const url = new URL(req.url)
    if (url.pathname === "/__say") { const got = await req.json(); if (got.pageError) console.log("page error", got.pageError); else next(got); return new Response("ok") }
    if (url.pathname === "/__cut") { off = true; for (const one of sockets) one.close(); return new Response("ok") }
    const headers = new Headers(req.headers)
    headers.set("host", up.host); if (headers.has("origin")) headers.set("origin", up.origin); headers.delete("accept-encoding")
    if (req.headers.get("upgrade") === "websocket") {
      if (off) return new Response("off", { status: 503 })
      const far = new WebSocket(`ws://${up.host}${url.pathname}${url.search}`, { headers: { origin: up.origin, cookie: req.headers.get("cookie") ?? "" } } as never)
      far.binaryType = "arraybuffer"
      return server.upgrade(req, { data: { far, wait: [] } }) ? undefined : new Response("no", { status: 400 })
    }
    const got = await fetch(`${up.origin}${url.pathname}${url.search}`, { method: req.method, headers, body: req.method === "GET" ? undefined : await req.arrayBuffer(), redirect: "manual" })
    const out = new Headers(got.headers); out.delete("content-encoding"); out.delete("content-length"); out.delete("content-security-policy")
    if (!(got.headers.get("content-type") ?? "").includes("text/html")) return new Response(got.body, { status: got.status, headers: out })
    off = false
    out.set("cache-control", "no-store")
    return new Response((await got.text()).replace("<head>", () => `<head>${inject()}`), { status: got.status, headers: out })
  },
  websocket: {
    maxPayloadLength: 256 * 1024 * 1024,
    backpressureLimit: 512 * 1024 * 1024,
    open(ws) { sockets.add(ws); const { far, wait } = ws.data; far.onopen = () => { for (const m of wait.splice(0)) far.send(m) }; far.onmessage = (e) => void ws.send(typeof e.data === "string" ? e.data : new Uint8Array(e.data as ArrayBuffer)); far.onclose = () => ws.close() },
    message(ws, m) { const { far, wait } = ws.data; if (far.readyState === 1) far.send(m); else wait.push(m as string) },
    close(ws) { sockets.delete(ws); ws.data.far.close() },
  },
})
const link = `http://localhost:${server.port}${up.pathname}${up.search}${up.hash}`
const sim = (...args: string[]) => spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8" })
sim("boot", process.env.PHONE_ID as string)
console.log("booted", sim("bootstatus", process.env.PHONE_ID as string, "-b").status)
const tally: Record<string, string> = {}
for (const one of cases) {
  now = one
  phase = "type"
  const path = join(dir, one.file)
  await writeFile(path, texts[one.size])
  let wait = answer(90_000)
  sim("openurl", "booted", link)
  const typed = await wait
  if (!typed.typed) { console.log("IPHONE", WHO, one.file, "did not type", JSON.stringify(typed)); if (one === cases[0]) sim("io", "booted", "screenshot", "/tmp/first.png"); sim("terminate", "booted", "com.apple.mobilesafari"); continue }
  phase = "back"
  wait = answer(90_000)
  if (one.how !== "reload") {
    if (one.how === "killed") await Bun.sleep(4000)
    else { sim("launch", "booted", "com.apple.Preferences"); await Bun.sleep(3000) }
    sim("terminate", "booted", "com.apple.mobilesafari")
    await Bun.sleep(1000)
    sim("openurl", "booted", link)
  }
  const back = await wait
  let saved = false
  for (let i = 0; i < 60 && !saved; i++) { saved = readFileSync(path, "utf8") === `typed ${texts[one.size]}`; if (!saved) await Bun.sleep(250) }
  const there = String(back.back ?? "").startsWith("typed ")
  const key = `${one.size} ${one.how}`
  tally[key] = `${tally[key] ?? ""}${there && saved ? "✓" : "✗"}`
  console.log("IPHONE", WHO, one.file, JSON.stringify({ ...typed, ...back, saved, diskWhole: saved || readFileSync(path, "utf8") === texts[one.size] }))
  sim("terminate", "booted", "com.apple.mobilesafari")
}
console.log("IPHONE", WHO, "ALL", JSON.stringify(tally))
await stopBridge(bridge)
stopHome(home)
process.exit(0)
