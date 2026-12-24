import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { cpus, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { WIDE, openEditor, until } from "./files/edge-page.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const sizes = process.argv.slice(3).map(Number)
const hogs = Number(process.argv[2])
const MB = 1024 * 1024
const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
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
const startOf = async (page: Page) => (await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).innerText().catch(() => "?")).split("第")[0] ?? ""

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


type Leave = { ms: number; asks: boolean }
const leave = (page: Page) => page.evaluate(() => {
  const event = new Event("beforeunload", { cancelable: true })
  const start = performance.now()
  dispatchEvent(event)
  return { ms: Math.round((performance.now() - start) * 10) / 10, asks: event.defaultPrevented }
}) as Promise<Leave>
const busy = Array.from({ length: hogs * cpus().length }, () => Bun.spawn(["sh", "-c", "while :; do :; done"], { stdout: "ignore" }))
console.log(`${cpus().length} cores, ${busy.length} busy loops`)
let bad = 0
for (const chars of sizes) {
  const path = join(dir, `answer-${chars}.txt`)
  await writeFile(path, CHINESE.repeat(Math.floor(chars / CHINESE.length)))
  const said: string[] = []
  const answers: Leave[] = []
  const ends: string[] = []
  try {
    const context = await browser.newContext(WIDE)
    await context.addInitScript(watch)
    context.on("console", (m) => /localStorage/.test(m.text()) && said.push(m.text().replace(/^@\d+ localStorage /, "")))
    const one = await openEditor(context, at, path)
    await one.cut(true)
    await one.type("a", "Home")
    for (let i = 0; i < 12; i++) {
      await Bun.sleep(i % 3 === 0 ? 4000 : 300)
      await one.page.keyboard.type("b")
      answers.push(await leave(one.page))
    }
    await context.close()
  } catch (err) { ends.push(`BROKEN ${String(err).split("\n")[0]?.slice(0, 120)}`) }
  for (let n = 0; n < 4; n++) {
    const context = await browser.newContext(WIDE)
    try {
      const one = await openEditor(context, at, path)
      await one.cut(true)
      await one.type("early ", "Home")
      await Bun.sleep(8000)
      await one.page.keyboard.type("late ")
      let asked = false
      one.page.once("dialog", (d) => { asked = true; void d.accept().catch(() => {}) })
      await one.page.close({ runBeforeUnload: true })
      await until(() => one.page.isClosed(), 15_000)
      const two = await openEditor(context, at, path)
      await two.shows("early ", 15_000)
      const back = await startOf(two.page)
      if (!asked && back !== "early late ") bad++
      ends.push(`${asked ? "asked" : "UNASKED"} ${back === "early late " ? "whole" : `back ${JSON.stringify(back.slice(0, 20))}`}`)
    } catch (err) { ends.push(`BROKEN ${String(err).split("\n")[0]?.slice(0, 120)}`) }
    await context.close().catch(() => {})
  }
  const ms = answers.map((a) => a.ms).sort((a, b) => a - b)
  console.log(`ANSWER ${(chars / 1e6).toFixed(2)}M chars, busy ${hogs}: middle ${ms[ms.length >> 1]} ms, worst ${ms.at(-1)} ms, asked ${answers.filter((a) => a.asks).length} of ${answers.length} | all ${ms.join(" ")}`)
  console.log(`  localStorage: ${[...new Set(said.map((l) => l.replace(/ in .*/, "")))].slice(0, 4).join("; ")} | ms ${said.map((l) => / in ([\d.]+)/.exec(l)?.[1]).join(" ")}`)
  console.log(`  real closes: ${ends.join(", ")}`)
}
for (const one of busy) one.kill()
await browser.close().catch(() => {})
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(bad ? 1 : 0)
