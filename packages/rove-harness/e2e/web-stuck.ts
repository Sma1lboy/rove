import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, type Page, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { WIDE, openEditor, until } from "./files/edge-page.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const [ver = "?", roundsText = "5", how = "close"] = process.argv.slice(2)
const rounds = Number(roundsText)
const REPO = resolve(import.meta.dirname, "../../..")
const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const sized = (mb: number) => CHINESE.repeat(Math.floor((mb * 1024 * 1024 - 4096) / Buffer.byteLength(CHINESE)))
const TEXT = sized(25)
const OTHER = `另一份大文件\n${sized(10)}`
const SMALL = "另一份小文件\n"
const STUCK_FOR_MS = 120_000

const watch = () => {
  if (window !== window.top) return
  const say = (s: string) => console.log(`@${Math.round(performance.now())} ${s}`)
  const reads = IDBDatabase.prototype.transaction
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
    const tx = reads.apply(this, args)
    if (this.name === "rove.web.longDrafts" && (args[1] ?? "readonly") === "readonly") {
      say("read begins")
      tx.addEventListener("complete", () => say("read complete"))
    }
    return tx
  } as IDBDatabase["transaction"]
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
      const here = Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft ")).map((k) => { const v = localStorage.getItem(k) ?? ""; return `${k.split(/[\\/\0 ]/).pop()} ${v.length} chars ${v.slice(0, 24)}` })
      const db = await new Promise<IDBDatabase>((done, fail) => { const o = indexedDB.open("rove.web.longDrafts", 1); o.onupgradeneeded = () => { for (const s of ["heads", "parts", "marks"]) o.result.createObjectStore(s) }; o.onsuccess = () => done(o.result); o.onerror = () => fail(o.error) })
      const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error) })
      const tx = db.transaction(["heads", "parts"])
      const keys = (await ask(tx.objectStore("heads").getAllKeys())) as unknown as [string, number][]
      const all: string[] = []
      for (const [slot, n] of keys) {
        const text = ((await ask(tx.objectStore("parts").getAll(IDBKeyRange.bound([slot, n], [slot, n, []])))) as string[]).join("")
        all.push(`${String(slot).split(/[\\/\0 ]/).pop()} ${text.length} chars ${JSON.stringify(text.slice(0, 10))}`)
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
const pidsOf = (what: RegExp): number[] => {
  const rows = parentsOf()
  const mine = new Set([process.pid])
  for (let more = true; more; ) {
    more = false
    for (const { pid, parent } of rows) if (mine.has(parent) && !mine.has(pid)) more = Boolean(mine.add(pid))
  }
  return rows.filter(({ pid, args }) => mine.has(pid) && what.test(args.split(" ")[0] ?? "")).map(({ pid }) => pid)
}
type Reads = { began: number[]; done: number; crashed?: number }
const reads = new WeakMap<Page, Reads>()
const crashes: number[] = []
const readsOf = (p: Page): Reads => {
  const seen = reads.get(p) ?? { began: [], done: 0 }
  reads.set(p, seen)
  return seen
}
const waited = (r: Reads) => {
  if (r.began.length === 0) return "no read had begun"
  if (r.done >= r.began.length) return `all ${r.done} reads had finished`
  const s = (((r.crashed ?? performance.now()) - (r.began[0] as number)) / 1000).toFixed(1)
  return `${r.done} of ${r.began.length} reads finished, the first began ${s} s before`
}
const how2 = (r: Reads) => (r.crashed ? `page crashed, ${waited(r)}` : `page alive, ${waited(r)}`)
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
  const context = await webkit.launchPersistentContext(folder, WIDE)
  await context.addInitScript(watch)
  context.on("console", (m) => {
    if (!m.text().startsWith("@")) return
    note(`page ${m.text()}`)
    const seen = m.page() && readsOf(m.page() as Page)
    if (seen && m.text().endsWith("read begins")) seen.began.push(performance.now())
    if (seen && m.text().endsWith("read complete")) seen.done++
    if (m.text().endsWith("draft write begins")) onWrite()
  })
  context.on("page", (p) => p.on("crash", () => {
    const seen = readsOf(p)
    seen.crashed = performance.now()
    crashes.push(seen.crashed)
    note(`a page CRASHED, ${waited(seen)}`)
  }))
  return { context, close: () => shut(context, folder) }
}
const newFolder = () => mkdtemp(join(tmpdir(), "rove-ondisk-"))
const startOf = async (page: Page) => (await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).innerText()).slice(0, 16)

let onWrite = () => {}
let lines: string[] = []
let began = 0
const note = (s: string) => {
  const line = `    ${String(Math.round(performance.now() - began)).padStart(6)} ${new Date().toISOString().slice(11, 23)} ${s}`
  lines.push(line)
  console.log(`LIVE ${line}`)
}

type Seen = "whole" | "early" | "LOST" | "stuck"
const within = <T,>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => Promise.race([work, Bun.sleep(ms).then(() => otherwise)])

let detail = ""
async function look(context: BrowserContext, path: string, name: string): Promise<Seen> {
  const before = new Set(context.pages())
  const work = (async (): Promise<Seen> => {
    const again = await openEditor(context, at, path)
    const quick = await again.shows("early ", 6000)
    note(`${name}: the editor begins ${JSON.stringify(await startOf(again.page))}`)
    const kept = await inside(again.page)
    note(`${name}: ${kept}`)
    const shown = quick || (await again.shows("early ", 5000))
    const start = await startOf(again.page)
    if (shown) return start.startsWith("early late ") ? "whole" : "early"
    return kept.startsWith("could not look") ? "stuck" : "LOST"
  })().catch((err): Seen => { note(`${name}: broke: ${String(err).split("\n")[0]?.slice(0, 140)}`); return "stuck" })
  const end = await within(work, 60_000, "stuck" as Seen)
  const mine = context.pages().filter((page) => !before.has(page)).map((page) => how2(readsOf(page))).join("; ")
  detail = end === "stuck" ? ` (${mine || "page gone"})` : ""
  note(`${name}: ${end}${detail}`)
  for (const page of context.pages()) if (!before.has(page)) await within(page.close().catch(() => {}), 3000, undefined)
  return end
}

async function another(context: BrowserContext, file: string, text: string, name: string): Promise<string> {
  const path = join(dir, file)
  await writeFile(path, text)
  const before = new Set(context.pages())
  const work = (async () => {
    const from = lines.length
    const blank = await context.newPage()
    await blank.route("**/blank-for-the-probe", (one) => one.fulfill({ contentType: "text/html", body: "blank" }))
    await blank.goto(new URL("/blank-for-the-probe", at.url).href)
    await blank.evaluate(() => localStorage.removeItem("rove.web.panels"))
    await blank.close()
    const asked0 = performance.now()
    const one = await openEditor(context, at, path)
    const start = await startOf(one.page)
    const tabs = await one.page.evaluate(() => localStorage.getItem("rove.web.panels") ?? "")
    const named = [...tabs.matchAll(/file:([^"]+)/g)].map((m) => m[1]?.split("/").pop()).join(", ")
    const ms = Math.round(performance.now() - asked0)
    const title = await one.page.getByText(file).filter({ visible: true }).count()
    note(`${name}: opened after ${ms} ms, panel holds ${named}, ${file} is on the page ${title} times, the editor begins ${JSON.stringify(start)}`)
    if (!start.startsWith(text.slice(0, 5)) || !named.split(", ").includes(file)) return `WRONG FILE OPENED, not counted: ${JSON.stringify(start)}`
    await one.cut(true)
    await one.type("other ", "Home")
    await Bun.sleep(12_000)
    const small = await within(one.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft ")).some((k) => localStorage.getItem(k)?.includes('"text":"other ')) ), 5000, false)
    const everything = await inside(one.page)
    note(`${name}: ${everything}`)
    const said = await one.page.locator("output").filter({ visible: true, hasText: "Not stored yet" }).isVisible()
    let asked = false
    one.page.once("dialog", (d) => { asked = true; void d.accept().catch(() => {}) })
    await one.page.close({ runBeforeUnload: true })
    await until(() => one.page.isClosed(), 8000)
    const false0 = lines.slice(from).some((l) => l.includes("could not be read"))
    return `${named}, open after ${ms} ms, told "could not be read": ${false0}, in localStorage: ${small}, in the long storage: ${everything.includes("could not look") ? "not readable" : everything.split("IndexedDB")[1]?.includes('"other ')}, the page says it is not stored: ${said}, closing asked: ${asked}`
  })().catch((err) => `broke: ${String(err).split("\n")[0]?.slice(0, 140)}`)
  const got = await within(work, 80_000, "no answer in 80 s")
  const fell = context.pages().filter((page) => !before.has(page) && readsOf(page).crashed).map((page) => how2(readsOf(page))).join("; ")
  const end = fell ? `${got} (${fell})` : got
  note(`${name}: ${end}`)
  return end
}

const stillThere = (pids: readonly number[]) =>
  Bun.spawnSync(["ps", "-o", "pid=,stat=,wchan:24=,args=", "-p", pids.join(",")]).stdout.toString().trim().split("\n").filter(Boolean).map((l) => l.trim().slice(0, 70)).join(" | ") || "all gone"

async function control(): Promise<boolean> {
  lines = []
  began = performance.now()
  const open = await start(await newFolder())
  const one = await openEditor(open.context, at, join(dir, "control-first.txt"))
  await one.page.close()
  const big = await another(open.context, "control-10.txt", OTHER, "control, 10 MB")
  const small = await another(open.context, "control-small.txt", SMALL, "control, small")
  await within(open.close().catch(() => {}), 25_000, undefined)
  console.log(`CONTROL ${ver}, nothing crashed: 10 MB file: ${big}; a small file: ${small}`)
  for (const l of lines) console.log(l)
  return big.startsWith("control-10.txt,") && small.startsWith("control-small.txt,")
}

async function round(n: number): Promise<string> {
  const path = join(dir, `stuck-${n}.txt`)
  await writeFile(path, TEXT)
  const folder = await newFolder()
  let open = await start(folder)
  try {
    const { context } = open
    const one = await openEditor(context, at, path)
    note(`web processes: ${pidsOf(/WPEWebProcess/).join(" ")}, network process: ${pidsOf(/WPENetworkProcess/).join(" ")}`)
    await one.cut(true)
    await one.type("early ", "Home")
    note("typed early")
    await Bun.sleep(8000)
    let crashMain = () => {}
    const writing = new Promise<boolean>((done) => {
      onWrite = () => {
        if (how === "close") return
        onWrite = () => {}
        const pids = pidsOf(/WPEWebProcess/)
        for (const pid of pids) process.kill(pid, how === "abort" ? "SIGABRT" : "SIGKILL")
        note(`sent ${how} to the web pages while the draft was being stored: ${pids.join(" ")}`)
        done(true)
      }
      if (ver === "main") crashMain = () => setTimeout(() => onWrite(), 1400)
      setTimeout(() => done(false), 20_000)
    })
    await one.page.keyboard.type("late ").catch(() => {})
    note("typed late")
    if (how !== "close") crashMain()
    const old = pidsOf(/WPEWebProcess/)
    note(`web processes before closing: ${old.join(" ")}`)
    let word = "the page crashed while saving"
    if (how === "close") {
      let asked = false
      one.page.once("dialog", (d) => { asked = true; note("ASKED, leaving"); void d.accept().catch(() => {}) })
      await one.page.close({ runBeforeUnload: true })
      const shut = await until(() => one.page.isClosed(), 15_000)
      note(`closed: ${shut}`)
      word = asked ? "asked" : "NOT ASKED"
    } else {
      if (!(await writing)) return "INVALID: no write began"
      await within(one.page.close().catch(() => {}), 3000, undefined)
      await Bun.sleep(1000)
    }
    const reopened = performance.now()
    note(`old web processes now: ${stillThere(old)}`)
    const first = await look(context, path, "opened again")
    note(`old web processes after reopening: ${stillThere(old)}`)
    if (first !== "stuck") {
      const big = how === "close" ? "" : `; another 10 MB file: ${await another(context, `other-10-${n}.txt`, OTHER, "another file, 10 MB")}`
      return `${word}, ${first}${big}; a small file: ${await another(context, `other-small-${n}.txt`, SMALL, "another file, small")}`
    }
    const firstHow = detail
    note(`network process now: ${pidsOf(/WPENetworkProcess/).join(" ") || "none"}`)
    const large = await another(context, `other-10-${n}.txt`, OTHER, "another file, 10 MB")
    const small = await another(context, `other-small-${n}.txt`, SMALL, "another file, small")
    await Bun.sleep(Math.max(0, STUCK_FOR_MS - (performance.now() - reopened)))
    const broken = crashes.filter((at) => at > reopened)
    const full = broken.length === 0 ? "waited in full" : `NOT waited in full, pages crashed ${broken.map((at) => ((at - reopened) / 1000).toFixed(0)).join(", ")} s after reopening`
    note(`old web processes after 2 min: ${stillThere(old)}`)
    const later = await look(context, path, "after 2 min")
    note(`old web processes after the later look: ${stillThere(old)}`)
    const laterHow = detail
    let last = later
    if (later === "stuck") {
      await within(open.close().catch(() => {}), 25_000, undefined)
      await Bun.sleep(1500)
      note(`the whole browser is closed, processes left: ${[...pidsOf(/WPENetworkProcess/), ...pidsOf(/WPEWebProcess/)].join(" ") || "none"}`)
      open = await start(folder)
      last = await look(open.context, path, "browser started again")
    }
    return `${word}, STUCK${firstHow}; after 2 min, ${full}: ${later}${laterHow}${later === "stuck" ? `; browser started again: ${last}` : ""}; another 10 MB file: ${large}; a small file: ${small}`
  } finally {
    await within(open.close().catch(() => {}), 25_000, undefined)
  }
}

const tally = new Map<string, number>()
let valid = 0
await writeFile(join(dir, "control-first.txt"), "first\n")
const works = await control().catch((err) => { console.log(`CONTROL broke: ${String(err).split("\n")[0]}`); for (const l of lines) console.log(l); return false })
if (!works) console.log("TOTAL the probe does not open the other files: no rounds run")
const stop = performance.now() + (works ? 480_000 : 0)
for (let n = 1; valid < rounds && n <= rounds * 2 && performance.now() < stop; n++) {
  lines = []
  began = performance.now()
  note(`round starts at ${new Date().toISOString()}`)
  const end = await round(n).catch((err) => `INVALID: ${String(err).split("\n")[0]?.slice(0, 160)}`)
  if (!end.startsWith("INVALID")) valid++
  const key = end.split(";")[0]?.slice(0, 40) ?? ""
  tally.set(key, (tally.get(key) ?? 0) + 1)
  console.log(`ROUND ${ver} ${how} ${n}: ${end}`)
  for (const l of lines) console.log(l)
}
console.log(`TOTAL ${ver} ${how}: valid ${valid} of ${rounds}: ${[...tally].map(([k, v]) => `${k} x${v}`).join(", ")}`)
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(valid === rounds ? 0 : 1)
