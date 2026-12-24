import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { cpus, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { WIDE, openEditor, until } from "./files/edge-page.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const [ver = "?", mbText = "2.4", waitText = "0", roundsText = "5", how = "pause", hogs = "0", taken = "0"] = process.argv.slice(2)
const [mb, wait, rounds] = [Number(mbText.replace(/[ce]$/, "")), Number(waitText), Number(roundsText)]
const MB = 1024 * 1024
const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const ENGLISH = "@ 000000 line of a plain English text, not a short one\n"
const REPO = resolve(import.meta.dirname, "../../..")

const watch = () => {
  if (window !== window.top) return
  const say = (s: string) => console.log(`@${Math.round(performance.now())} ${s}`)
  let n = 0
  const transaction = IDBDatabase.prototype.transaction
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
    const tx = transaction.apply(this, args)
    if (this.name !== "rove.web.longDrafts") return tx
    const id = ++n
    const at = performance.now()
    say(`tx${id} ${args[1] ?? "readonly"} begins`)
    for (const kind of ["complete", "abort", "error"]) tx.addEventListener(kind, () => say(`tx${id} ${kind} after ${Math.round(performance.now() - at)} ms`))
    return tx
  } as IDBDatabase["transaction"]
  const setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (key, value) {
    if (!key.startsWith("rove.web.textDraft ")) return setItem.call(this, key, value)
    const at = performance.now()
    try {
      setItem.call(this, key, value)
      say(`localStorage took ${value.length} chars in ${(performance.now() - at).toFixed(1)} ms`)
    } catch (err) {
      say(`localStorage refused ${value.length} chars in ${(performance.now() - at).toFixed(1)} ms`)
      throw err
    }
  }
  window.addEventListener("keydown", (e) => {
    const at = performance.now()
    setTimeout(() => say(`key ${JSON.stringify(e.key)} held the page ${(performance.now() - at).toFixed(1)} ms`))
  }, true)
  for (const kind of ["beforeunload", "pagehide"]) {
    let at = 0
    window.addEventListener(kind, () => { at = performance.now(); say(`${kind} starts`) }, true)
    window.addEventListener("load", () => window.addEventListener(kind, () => say(`${kind} handlers done after ${(performance.now() - at).toFixed(1)} ms`)))
  }
}

const inside = (page: Page) =>
  page.evaluate(async () => {
    const here = Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft ")).map((k) => { const v = localStorage.getItem(k) ?? ""; return `${v.length} chars ${JSON.stringify(/"text":"(.{0,16})/.exec(v)?.[1] ?? "")}` })
    const names = (await indexedDB.databases?.())?.map((d) => d.name) ?? []
    if (!names.includes("rove.web.longDrafts")) return { here, there: "no database" }
    const db = await new Promise<IDBDatabase>((done, fail) => { const o = indexedDB.open("rove.web.longDrafts"); o.onsuccess = () => done(o.result); o.onerror = () => fail(o.error) })
    const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error) })
    const at = performance.now()
    const tx = db.transaction(["heads", "parts"])
    const keys = await ask(tx.objectStore("heads").getAllKeys()) as unknown as [string, number][]
    const heads = await ask(tx.objectStore("heads").getAll()) as { chars: number }[]
    const first: string[] = []
    for (const [slot, n] of keys) first.push(String(await ask(tx.objectStore("parts").get([slot, n, 0]))).slice(0, 11))
    const parts = (await ask(tx.objectStore("parts").getAllKeys())).length
    db.close()
    return { here, there: `${keys.map(([, n], i) => `at ${n}: ${heads[i]?.chars} chars ${JSON.stringify(first[i])}`).join("; ") || "no drafts"}, ${parts} parts, looked up in ${Math.round(performance.now() - at)} ms` }
  }).catch((err) => ({ here: [], there: `could not look: ${String(err).split("\n")[0]}` }))

const said = (page: Page) => page.evaluate(() => document.body.innerText.split("\n").filter((l) => /draft|stored|unsaved|not saved|older|could not/i.test(l)).slice(0, 5).join(" | ")).catch(() => "?")
const startOf = async (page: Page) => (await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).innerText().catch(() => "?")).split(/[第@]/)[0] ?? ""

const copyMs = (page: Page) => page.evaluate(() => {
  const content = document.querySelector("[data-text-editor] .cm-content") as unknown as Record<string, { root?: { view?: unknown }; view?: unknown } | undefined>
  const tile = content?.cmTile ?? content?.cmView
  const view = (tile?.root?.view ?? tile?.view) as { state: { doc: { toString(): string } } } | undefined
  if (!view) return "no editor found"
  return Array.from({ length: 4 }, () => { const at = performance.now(); view.state.doc.toString().charCodeAt(5); return (performance.now() - at).toFixed(1) }).join(" ") + " ms"
}).catch((err) => String(err).split("\n")[0])

const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(REPO, "packages/rove")
const home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
const task = idOf("Dark mode for settings page")
const dir = await worktree(home, task)
const bridge = await startBridge(home)
const browser = await (process.env.ROVE_WALK_BROWSER === "chromium" ? chromium : webkit).launch()
const at = { url: bridge.url, task, other: idOf("Fix login redirect loop") }

async function round(n: number, context: BrowserContext, note: (s: string) => void): Promise<string> {
  const path = join(dir, `close-${n}.txt`)
  await writeFile(path, mbText.endsWith("e") ? ENGLISH.repeat(Math.floor((mb * 1e6) / ENGLISH.length)) : CHINESE.repeat(mbText.endsWith("c") ? Math.floor((mb * 1e6) / CHINESE.length) : Math.floor((mb * MB - 4096) / Buffer.byteLength(CHINESE))))
  await context.addInitScript(watch)
  if (taken !== "0") await context.addInitScript((chars) => {
    if (window === window.top && !localStorage.getItem("filler")) localStorage.setItem("filler", "第".repeat(chars))
  }, Number(taken) * 1e6)
  let which = "old"
  context.on("console", (m) => m.text().startsWith("@") && note(`${which} page ${m.text()}`))
  context.on("page", (p) => p.on("crash", () => note(`${which} page CRASHED`)))
  const one = await openEditor(context, at, path)
  await one.cut(true)
  await one.type("early ", "Home")
  note("typed early")
  await Bun.sleep(8000)
  note(`before typing late: page says "${await said(one.page)}"`)
  note(`one copy of the whole text: ${await copyMs(one.page)}`)
  await Bun.sleep(1000)
  const typed: { key: string; at: number }[] = []
  const word = how === "steady" ? "abcdefghijklmnopqrstuvwxyz" : "late "
  for (const key of word) {
    typed.push({ key, at: performance.now() })
    await one.page.keyboard.type(key)
    if (how === "steady") await Bun.sleep(150)
  }
  note(`typed ${JSON.stringify(word)}`)
  if (how.startsWith("gap")) { await Bun.sleep(Number(how.slice(3))); note("closing now") }
  let asked = false
  one.page.once("dialog", async (dialog) => {
    asked = true
    note("ASKED")
    await Bun.sleep(wait)
    note("pressing Leave")
    await dialog.accept().catch(() => {})
  })
  const left = performance.now()
  await one.page.close({ runBeforeUnload: true })
  const shut = await until(() => one.page.isClosed(), 15_000)
  note(`closed: ${shut}`)
  which = "new"
  const two = await openEditor(context, at, path)
  await two.shows("early ", 8000)
  let back = await startOf(two.page)
  note(`opened again: back ${JSON.stringify(back)}, page says "${await said(two.page)}"`)
  const kept = await inside(two.page)
  note(`localStorage: ${kept.here.join("; ") || "nothing"} | IndexedDB: ${kept.there}`)
  const full = `early ${word}`
  if (back !== full) {
    await two.shows("early ", 20_000)
    note(`20 s later: ${JSON.stringify(await startOf(two.page))}`)
    await two.reload()
    await two.shows("early ", 20_000)
    note(`after one more reload: ${JSON.stringify(await startOf(two.page))}`)
  }
  let same = 0
  while (same < full.length && back[same] === full[same]) same++
  const ago = same >= full.length ? null : same < 6 ? 9000 : Math.round(left - (typed[same - 6]?.at ?? 0))
  if (ago !== null) worst[asked ? "asked" : "unasked"] = Math.max(worst[asked ? "asked" : "unasked"], ago)
  return `${asked ? "asked" : "NOT ASKED"}, ${ago === null ? "whole" : `LOST ${full.length - same} letters, the oldest typed ${same < 6 ? "over 8 s" : `${ago} ms`} before closing`}`
}

const worst = { asked: 0, unasked: 0 }
const tally = new Map<string, number>()
const size = /[ce]$/.test(mbText) ? `${mb}M chars${mbText.endsWith("e") ? " English" : ""}${taken === "0" ? "" : `, ${taken}M taken by others`}` : `${mb} MB`
const busy = Array.from({ length: Number(hogs) * cpus().length }, () => Bun.spawn(["sh", "-c", "while :; do :; done"], { stdout: "ignore" }))
const until480 = performance.now() + 370_000
let valid = 0
for (let n = 1; valid < rounds && n <= rounds * 2 && performance.now() < until480; n++) {
  const lines: string[] = []
  const began = performance.now()
  const note = (s: string) => void lines.push(`    ${String(Math.round(performance.now() - began)).padStart(6)} ${s}`)
  const context = await browser.newContext(WIDE)
  const end = await round(n, context, note).catch((err) => `BROKEN ${String(err).split("\n")[0]?.slice(0, 160)}`)
  await context.close().catch(() => {})
  const key = end.startsWith("BROKEN") ? "broken" : end.replace(/ \d+ letters.*/, "")
  if (key !== "broken") valid++
  tally.set(key, (tally.get(key) ?? 0) + 1)
  console.log(`CLOSE ${ver} ${size} busy ${hogs} wait ${wait} ${how} round ${n}: ${end}`)
  if (n === 1 || how.startsWith("gap") || !end.endsWith("whole")) for (const l of lines) console.log(l)
}
console.log(`TALLY ${ver} ${size} busy ${hogs} wait ${wait} ${how}: valid ${valid}; oldest lost unasked ${worst.unasked} ms, asked ${worst.asked} ms; ${[...tally].map(([k, v]) => `${k} x${v}`).join(", ")}`)
for (const one of busy) one.kill()
await browser.close().catch(() => {})
await stopBridge(bridge)
stopHome(home)
await release(root, false)
console.log(`RAN ${valid} valid of ${rounds}`)
process.exit(valid < rounds || [...tally.keys()].some((k) => k.includes("LOST")) ? 1 : 0)
