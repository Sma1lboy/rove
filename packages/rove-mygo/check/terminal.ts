import { existsSync, readFileSync } from "node:fs"
import { loadavg } from "node:os"
import { resolve } from "node:path"
import { BUILD } from "../scripts/paths.ts"
import { type App, launch, sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import { reveal, row } from "./probe.ts"
import type { Report } from "./report.ts"

const SESSION = "Upgrade React to 19"
const MIDDLE = [900, 400] as const
const SCREEN = "globalThis.__terminal?.snapshot() ?? ''"
const plain = (text: string) => text.replace(/\x1b\[[\d:;?<>=]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")

// What went through the page, for a failure to show where a key or an output
// stopped: keys and the terminal's own events in, messages out, messages in.
const RECORD = `(() => {
  const log = (globalThis.__termLog = [])
  const add = (kind, what) => {
    log.push([Math.round(performance.now()), kind, String(what).slice(0, 300)].join(" "))
    if (log.length > 600) log.shift()
  }
  const text = (data) => {
    try { return JSON.stringify(atob(data).slice(-160)) } catch { return data }
  }
  const wrap = (name, see) => {
    const was = globalThis[name]
    globalThis[name] = (...args) => {
      try { see(...args) } catch (error) { add("record", error) }
      return was(...args)
    }
  }
  wrap("__event", (e) => {
    if (e.t === "term" && e.k !== "snap") {
      const since = Math.round(performance.now() - (globalThis.__keyTaken || -1e9))
      add("terminal", e.k + " " + JSON.stringify(e.v) + (e.k === "data" && since < 50 ? " DROPPED, a key was taken " + since + " ms before" : ""))
    } else if (e.t === "key" || e.t === "focus") add(e.t, JSON.stringify(e) + " active " + document.activeElement?.localName)
  })
  wrap("__net", ([kind, id, message]) => {
    if (kind !== "msg") return add("net", kind + " " + id + " " + (kind === "close" ? message : ""))
    const m = JSON.parse(message)
    const name = m.name ?? m.event ?? m.method ?? m.type ?? ""
    if (/term\\./.test(message.slice(0, 200))) {
      const p = m.payload ?? m.params ?? m.data ?? {}
      add("received", name + " " + (p.stream ?? "") + " " + (typeof p.data === "string" ? p.data.length + " " + text(p.data) : message.slice(0, 200)))
    } else if (m.error || m.ok === false) add("received", message.slice(0, 250))
  })
  const send = WebSocket.prototype.send
  WebSocket.prototype.send = function (d) {
    if (d.includes('"term.') && !d.includes("term.ack")) add("sent", d.slice(0, 280))
    return send.call(this, d)
  }
  return 1
})()`

async function explain(app: App, error: unknown) {
  const read = (script: string) => app.ev(script).catch((e) => `cannot read: ${e}`)
  const lines = [String(error), `load ${loadavg()[0]!.toFixed(1)}`]
  lines.push(`view ${JSON.stringify(await read("globalThis.__terminal?.view"))}, terminals ${await read("__terms().length")}`)
  lines.push(`focus ${await read("document.activeElement?.localName + ' ' + document.activeElement?.className")}`)
  lines.push("--- screen", plain(String(await read(SCREEN))).slice(-3000))
  lines.push("--- what went through the page", ...((await read("__termLog")) as string[]))
  lines.push("--- the app", app.log().slice(-3000))
  const path = resolve(BUILD, "check-terminal-failure.log")
  await Bun.write(path, lines.join("\n"))
  await app.shot(resolve(BUILD, "check-terminal-failure.png")).catch(() => {})
  console.log(`what the terminal did is in ${path}`)
}

export async function checkTerminal(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await app.ev(RECORD)
    const before = report.failed
    await walk(app, report, backend.root)
    if (report.failed > before) await explain(app, "a check failed")
  } catch (error) {
    await explain(app, error)
    throw error
  } finally {
    await app.close()
  }
}

async function walk(app: App, report: Report, root: string) {
  const file = (name: string) => `${root}/${name}`
  const enter = async (text: string) => {
    await app.input({ type: "text", text })
    await app.press("Enter")
  }
  const shows = (text: string) =>
    until(text, async () => plain(await app.ev(SCREEN)).includes(text), 8000).then(
      () => true,
      () => false,
    )
  const wrote = (name: string, content: string, limit = 8000) =>
    until(name, () => existsSync(file(name)) && readFileSync(file(name), "utf8").includes(content), limit).then(
      () => true,
      () => false,
    )
  await until(SESSION, () => app.ev(reveal(SESSION)))
  await sleep(300)
  await app.click(...((await until(SESSION, () => app.ev(row(SESSION)))) as [number, number]))
  await until("the terminal", () => app.ev("!!globalThis.__terminal?.sized"))
  await sleep(500)
  await app.click(...MIDDLE)
  await app.press("Escape")
  await enter(":q!")
  await app.press("Ctrl+C")
  for (let tries = 0, ready = false; !ready; tries++) {
    if (tries === 10) throw new Error("the shell never answered")
    await enter(`echo ready > ${file("ready")}`)
    ready = await wrote("ready", "ready", 2000)
  }
  await enter("clear")

  await enter(`echo out-$((6*7)) 中文; echo typed > ${file("typed")}`)
  report.add(
    "terminal: a command runs and its output shows",
    (await wrote("typed", "typed")) && (await shows("out-42 中文")),
  )

  await app.input({ type: "text", text: "sleep 60" })
  await app.press("Enter")
  await sleep(300)
  await app.press("Ctrl+C")
  await enter(`echo freed > ${file("freed")}`)
  report.add("terminal: Ctrl+C stops a command", await wrote("freed", "freed"))

  await enter(`echo first > ${file("one")}`)
  await wrote("one", "first")
  await app.press("Up")
  for (const _ of "one") await app.press("Backspace")
  await enter("two")
  report.add("terminal: history and Backspace", await wrote("two", "first"))

  await enter("vim -u NONE -N")
  await until("vim", async () => /~\s*~\s*~/.test(plain(await app.ev(SCREEN))), 8000)
  await app.input({ type: "text", text: "i" })
  await app.input({ type: "text", text: "vim line" })
  await app.press("Escape")
  await enter(`:wq! ${file("vim")}`)
  report.add("terminal: vim edits and saves", await wrote("vim", "vim line"))
  await until("vim to leave", async () => !plain(await app.ev(SCREEN)).includes("vim line"), 8000)

  await enter("seq 1 500")
  const at = () => app.ev("globalThis.__terminal.view[0]")
  const still = async () => {
    for (let last = -1, calm = 0, tries = 0; ; tries++) {
      await sleep(150)
      const now = await at()
      calm = now === last ? calm + 1 : 0
      if (calm === 4 || tries === 40) return now
      last = now
    }
  }
  await until("scrollback", async () => (await at()) > 400)
  const bottom = await still()
  await app.input({ type: "wheel", x: MIDDLE[0], y: MIDDLE[1], dx: 0, dy: -400, precise: true })
  const up = await still()
  await app.input({ type: "wheel", x: MIDDLE[0], y: MIDDLE[1], dx: 0, dy: 9000, precise: true })
  const back = await still()
  report.add(
    "terminal: the wheel scrolls back and returns",
    up < bottom && back === bottom,
    `${bottom} → ${up}`,
  )
}
