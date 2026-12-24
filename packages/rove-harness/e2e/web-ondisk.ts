import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { WIDE, openEditor, until, utf8 } from "./files/edge-page.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const [way = "A", data = "disk", roundsText = "10"] = process.argv.slice(2)
const rounds = Number(roundsText)
const REPO = resolve(import.meta.dirname, "../../..")
const LOOK_MS = 60_000
const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const BEFORE = CHINESE.repeat(Math.floor((10 * 1024 * 1024 - 4096) / Buffer.byteLength(CHINESE)))
const WORD = "typed "
const WHOLE = WORD + BEFORE

const watch = () => {
  if (window !== window.top) return
  const say = (s: string) => console.log(`@${Math.round(performance.now())} ${s}`)
  const drafts = new WeakSet<IDBTransaction>()
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore["put"]>) {
    const tx = this.transaction
    if (this.transaction.db.name === "rove.web.longDrafts" && this.name === "parts" && !drafts.has(tx)) {
      drafts.add(tx)
      say("draft write begins")
      tx.addEventListener("complete", () => say("draft write complete"))
      tx.addEventListener("abort", () => say("draft write stopped"))
    }
    return put.apply(this, args)
  }
  for (const kind of ["beforeunload", "pagehide"]) window.addEventListener(kind, () => say(kind), true)
  const heard = new Set<string>()
  const listening = setInterval(() => {
    for (const line of (document.body?.innerText ?? "").slice(0, 20_000).split("\n")) {
      if (line.length > 300 || !/could not be read|not stored yet|copy before it/i.test(line) || heard.has(line)) continue
      heard.add(line)
      say(`notice on the page: ${line}`)
    }
  }, 500)
  setTimeout(() => clearInterval(listening), 20_000)
}

const inside = (page: Page) =>
  Promise.race([
    page.evaluate(async () => {
      const here = Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft ")).map((k) => { const v = localStorage.getItem(k) ?? ""; return `${v.length} chars` })
      const db = await new Promise<IDBDatabase>((done, fail) => { const o = indexedDB.open("rove.web.longDrafts", 1); o.onupgradeneeded = () => { for (const s of ["heads", "parts", "marks"]) o.result.createObjectStore(s) }; o.onsuccess = () => done(o.result); o.onerror = () => fail(o.error) })
      const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error) })
      const tx = db.transaction(["heads", "parts"])
      const keys = (await ask(tx.objectStore("heads").getAllKeys())) as unknown as [string, number][]
      const all: string[] = []
      for (const [slot, n] of keys) {
        const text = ((await ask(tx.objectStore("parts").getAll(IDBKeyRange.bound([slot, n], [slot, n, []])))) as string[]).join("")
        all.push(`${text.length} chars ${JSON.stringify(text.slice(0, 10))}`)
      }
      db.close()
      return `localStorage ${here.join(", ") || "no draft"} | IndexedDB ${all.join("; ") || "no draft"}`
    }).catch((err) => `could not look: ${String(err).split("\n")[0]}`),
    Bun.sleep(15_000).then(() => "could not look: no answer in 15 s"),
  ])

const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(REPO, "packages/rove")
const home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
const task = idOf("Dark mode for settings page")
const dir = await worktree(home, task)
const bridge = await startBridge(home)
const at = { url: bridge.url, task, other: idOf("Fix login redirect loop") }

const parentsOf = () => {
  const rows = Bun.spawnSync(["ps", "-eo", "pid=,ppid=,args="]).stdout.toString().trim().split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l) ?? [])
  return rows.map(([, pid, parent, args]) => ({ pid: Number(pid), parent: Number(parent), args: args ?? "" }))
}
const storagePid = (): number[] => {
  const rows = parentsOf()
  const mine = new Set([process.pid])
  for (let more = true; more; ) {
    more = false
    for (const { pid, parent } of rows) if (mine.has(parent) && !mine.has(pid)) more = Boolean(mine.add(pid))
  }
  return rows.filter(({ pid, args }) => mine.has(pid) && /WPENetworkProcess/.test(args.split(" ")[0] ?? "")).map(({ pid }) => pid)
}
const isStorage = (pid: number) => {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("WPENetworkProcess")
  } catch {
    return false
  }
}

type Open = { context: BrowserContext; close: () => Promise<void> }
async function shut(context: BrowserContext, folder: string): Promise<void> {
  const table = () => Bun.spawnSync(["ps", "-eo", "pid=,ppid=,args="]).stdout.toString().trim().split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l) ?? []).map(([, pid, parent, args]) => ({ pid: Number(pid), parent: Number(parent), args: args ?? "" }))
  const under = (roots: number[]) => {
    const rows = table()
    const all = new Set(roots)
    for (let more = true; more; ) {
      more = false
      for (const { pid, parent } of rows) if (all.has(parent) && !all.has(pid)) more = Boolean(all.add(pid))
    }
    return all
  }
  const mine = under([process.pid])
  const browser = under(table().filter(({ pid, args }) => mine.has(pid) && args.includes(folder)).map(({ pid }) => pid))
  const names = new Map(table().filter(({ pid }) => browser.has(pid)).map(({ pid, args }) => [pid, args]))
  const ended = await Promise.race([context.close().then(() => true, () => true), Bun.sleep(15_000).then(() => false)])
  if (ended) return
  const left = table().filter(({ pid, args }) => names.get(pid) === args)
  for (const { pid } of left) try { process.kill(pid, "SIGKILL") } catch {}
  note(`the browser did NOT close normally in 15 s, killed ${left.map(({ pid, args }) => `${args.split(" ")[0]?.split("/").pop()} ${pid}`).join(", ") || "nothing, all were gone"}`)
  await Bun.sleep(1000)
}

async function start(folder: string): Promise<Open> {
  if (data === "disk") {
    const context = await webkit.launchPersistentContext(folder, WIDE)
    await context.addInitScript(watch)
    return { context, close: () => shut(context, folder) }
  }
  const browser: Browser = await webkit.launch()
  const context = await browser.newContext(WIDE)
  await context.addInitScript(watch)
  return { context, close: () => browser.close() }
}
const newFolder = () => mkdtemp(join(tmpdir(), "rove-ondisk-"))
const startOf = async (page: Page) => (await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).innerText()).slice(0, 16)

let lines: string[] = []
let began = 0
const note = (s: string) => {
  const line = `    ${String(Math.round(performance.now() - began)).padStart(6)} ${new Date().toISOString().slice(11, 23)} ${s}`
  lines.push(line)
  console.log(`LIVE ${line}`)
}

async function look(context: BrowserContext, path: string, name: string): Promise<"there" | "LOST" | "stuck"> {
  let page: Page | undefined
  const got = (p: Page) => { page = p; p.on("crash", () => note(`${name}: the page CRASHED`)) }
  context.once("page", got)
  const seen = (async () => {
    const again = await openEditor(context, at, path)
    note(`${name}: the editor is there, begins ${JSON.stringify(await startOf(again.page))}`)
    const kept = await inside(again.page)
    note(`${name}: ${kept}`)
    const shown = await again.shows(WORD, 20_000)
    note(`${name}: the editor begins ${JSON.stringify(await startOf(again.page))}, storage now: ${await inside(again.page)}`)
    const saved = shown && (await until(async () => (await utf8(path)) === WHOLE, 60_000))
    note(`${name}: ${WORD.trim()} in the editor: ${shown}, the whole text saved to the file by itself: ${saved}`)
    if (!shown && kept.startsWith("could not look")) throw new Error("storage not read")
    return shown && saved ? "there" as const : "LOST" as const
  })()
  seen.catch(() => {})
  const end = await Promise.race([seen, Bun.sleep(LOOK_MS + 60_000).then(() => { throw new Error("no answer in 120 s") })]).catch((err) => { note(`${name}: DID NOT COME BACK: ${String(err).split("\n")[0]}`); return "stuck" as const })
  context.off("page", got)
  if (end === "stuck") void page?.close().catch(() => {})
  return end
}

async function round(n: number): Promise<string> {
  const path = join(dir, `ondisk-${way}-${n}.txt`)
  await writeFile(path, BEFORE)
  const open = await start(await newFolder())
  const { context } = open
  try {
    let onStored = () => {}
    let typedAll = false
    let writing = false
    context.on("console", (m) => {
      const text = m.text()
      if (!text.startsWith("@")) return
      note(`page ${text}`)
      if (text.endsWith("draft write begins")) writing = typedAll
      if (text.endsWith("draft write complete") && writing) onStored()
    })
    const one = await openEditor(context, at, path)
    const pids = storagePid()
    note(`network process of this browser: ${pids.join(" ") || "none found"}`)
    const pid = pids[0] ?? 0
    if (pids.length !== 1) return `INVALID: ${pids.length} network processes`
    const kill = () => {
      const same = isStorage(pid)
      if (same) process.kill(pid, "SIGKILL")
      note(same ? `KILLED network process ${pid}` : `network process ${pid} was already gone, nothing killed`)
      killed = same
    }
    let killed = false
    const stored = new Promise<boolean>((done) => {
      onStored = () => {
        onStored = () => {}
        if (way === "A") kill()
        done(true)
      }
      setTimeout(() => done(false), 40_000)
    })
    await one.cut(true)
    await one.page.locator("[data-text-editor] .cm-content").filter({ visible: true }).click({ position: { x: 60, y: 12 } })
    await one.page.keyboard.press("ControlOrMeta+Home")
    await one.page.keyboard.type(WORD)
    typedAll = true
    note(`typed ${JSON.stringify(WORD)}`)
    if (way === "C") {
      let asked = false
      one.page.once("dialog", (d) => { asked = true; note("asked, staying"); void d.dismiss().catch(() => {}) })
      await one.page.close({ runBeforeUnload: true })
      await until(() => asked || one.page.isClosed(), 5000)
      if (!asked) return `INVALID: the first close did not ask`
    }
    if (!(await stored)) return "INVALID: the timeline never said stored"
    if (way !== "A") {
      await Bun.sleep(5000)
      note(`before ${way === "B" ? "the kill" : "closing"}: ${await inside(one.page)}`)
    }
    if (way === "B") kill()
    if (way !== "C" && !killed) return "INVALID: nothing was killed"
    if (way === "C") {
      let asked = false
      one.page.once("dialog", (d) => { asked = true; note("ASKED"); void d.accept().catch(() => {}) })
      await one.page.close({ runBeforeUnload: true })
      const shut = await until(() => one.page.isClosed(), 10_000)
      note(`closed: ${shut}, asked: ${asked}, network process ${pid} ${isStorage(pid) ? "is running" : "IS GONE"}`)
    } else {
      await one.page.close()
      note("page closed")
    }
    let end = await look(context, path, "second")
    if (end === "stuck") {
      await Bun.sleep(1000)
      end = await look(context, path, "third")
      if (end === "stuck") end = "LOST"
      else note("the second opening did not come back, the third did")
    }
    note(`network process now: ${storagePid().join(" ") || "none"}`)
    return end === "there" ? "there, whole" : "LOST"
  } finally {
    await Promise.race([open.close().catch(() => {}), Bun.sleep(25_000)])
  }
}

async function configured(): Promise<boolean> {
  const path = join(dir, "ondisk-check.txt")
  await writeFile(path, BEFORE)
  const folder = await newFolder()
  const first = await start(folder)
  const one = await openEditor(first.context, at, path)
  await one.cut(true)
  await one.type(WORD, "Home")
  const had = await until(async () => (await inside(one.page)).includes(`${WHOLE.length} chars`), 30_000)
  note(`stored: ${had}: ${await inside(one.page)}`)
  await first.close()
  await Bun.sleep(1000)
  note(`network processes after closing the whole browser: ${storagePid().join(" ") || "none"}`)
  const second = await start(folder)
  const end = await look(second.context, path, "browser started again")
  await second.close().catch(() => {})
  return had && end === "there"
}

let valid = 0
let lost = 0
let good = true
if (data === "disk") {
  began = performance.now()
  good = await configured().catch((err) => { note(`broke: ${String(err).split("\n")[0]}`); return false })
  console.log(`CONFIG the data is ${good ? "really on disk: read after the whole browser was closed" : "NOT ON DISK, the rounds below were not run"}`)
  for (const l of lines) console.log(l)
}
const stop = performance.now() + 560_000
for (let n = 1; good && valid < rounds && n <= rounds * 2 && performance.now() < stop; n++) {
  lines = []
  began = performance.now()
  const end = await round(n).catch((err) => `INVALID: ${String(err).split("\n")[0]?.slice(0, 160)}`)
  if (!end.startsWith("INVALID")) valid++
  if (end === "LOST") lost++
  console.log(`ROUND ${way} ${data} ${n}: ${end}`)
  for (const l of lines) console.log(l)
  if (lost > 0 && data === "disk") break
}
console.log(`TOTAL ${way} ${data}: valid ${valid} of ${rounds}, lost ${lost}`)
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(good && valid === rounds && lost === 0 ? 0 : 1)
