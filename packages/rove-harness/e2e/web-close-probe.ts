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
const LOOK_MS = 60_000
const TRIES = Number(process.env.TRIES ?? 0)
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
  const heard = new Set<string>()
  const listen = () => {
    for (const line of (document.body?.innerText ?? "").slice(0, 20_000).split("\n")) {
      if (line.length > 300 || !/could not be read|not stored yet|older text|copy before it/i.test(line) || heard.has(line)) continue
      heard.add(line)
      say(`notice on the page: ${line}`)
    }
  }
  const listening = setInterval(listen, 500)
  setTimeout(() => { listen(); clearInterval(listening); if (heard.size === 0) say("no notice about unsaved text in the first 15 s") }, 15_000)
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
const kind = process.env.ROVE_WALK_BROWSER === "chromium" ? chromium : webkit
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
  const full = `early ${word}`
  const look = async (name: string) => {
    which = name
    const page = { it: undefined as Page | undefined }
    if (process.env.CRASH?.split(" ").includes(name)) setTimeout(() => { note("killing the web pages on purpose"); Bun.spawnSync(["pkill", "-9", "WPEWebProcess"]) }, 1200)
    const got = (p: Page) => { page.it = p }
    context.once("page", got)
    const seen = (async () => {
      const again = await openEditor(context, at, path)
      note(`${name}: the editor is there`)
      await again.shows("early ", 8000)
      const back = await startOf(again.page)
      note(`${name}: opened again: back ${JSON.stringify(back)}, editor begins ${JSON.stringify((await again.text()).slice(0, 24))}, page says "${await said(again.page)}"`)
      const kept = await inside(again.page)
      note(`${name}: localStorage: ${kept.here.join("; ") || "nothing"} | IndexedDB: ${kept.there}`)
      if (/could not look/.test(kept.there)) throw new Error("storage not read")
      return { again, back }
    })()
    const late = Bun.sleep(LOOK_MS).then(() => { throw new Error(`no answer in ${LOOK_MS / 1000} s`) })
    void Bun.sleep(6000).then(async () => { if (page.it) note(`${name}: 6 s after opening, page says "${await said(page.it)}"`) }).catch(() => {})
    const end = await Promise.race([seen, late]).catch((err) => String(err).split("\n")[0]?.slice(0, 120) ?? "?")
    context.off("page", got)
    if (typeof end !== "string") return end
    seen.catch(() => {})
    const now = page.it ? await Promise.race([startOf(page.it), Bun.sleep(2000).then(() => "no answer")]) : "no page"
    note(`${name}: DID NOT COME BACK: ${end}; the editor now begins ${JSON.stringify(now.slice(0, 24))}`)
    return { stuck: page.it }
  }
  const first = await look("new")
  let after = first
  if ("stuck" in first) {
    void first.stuck?.close().catch(() => {})
    await Bun.sleep(1000)
    after = await look("third")
  }
  const how2 = first === after ? "" : "REOPENING DID NOT COME BACK, "
  const word1 = asked ? "asked" : "NOT ASKED"
  if ("stuck" in after) return `${word1}, ${how2}TWICE: counts as LOST`
  const { again: two, back } = after
  let same = 0
  while (same < full.length && back[same] === full[same]) same++
  const ago = same >= full.length ? null : same < 6 ? 9000 : Math.round(left - (typed[same - 6]?.at ?? 0))
  if (ago !== null && first === after) await (async () => {
    await two.shows("early ", 20_000)
    note(`20 s later: ${JSON.stringify(await startOf(two.page))}`)
    await two.reload()
    await two.shows("early ", 20_000)
    note(`after one more reload: ${JSON.stringify(await startOf(two.page))}`)
  })().catch((err) => note(`the extra reload broke: ${String(err).split("\n")[0]}`))
  if (ago !== null) worst[asked ? "asked" : "unasked"] = Math.max(worst[asked ? "asked" : "unasked"], ago)
  return `${word1}, ${how2}${ago === null ? "whole" : `LOST ${full.length - same} letters, the oldest typed ${same < 6 ? "over 8 s" : `${ago} ms`} before closing`}`
}

const worst = { asked: 0, unasked: 0 }
const tally = new Map<string, number>()
const size = /[ce]$/.test(mbText) ? `${mb}M chars${mbText.endsWith("e") ? " English" : ""}${taken === "0" ? "" : `, ${taken}M taken by others`}` : `${mb} MB`
const busy = Array.from({ length: Number(hogs) * cpus().length }, () => Bun.spawn(["sh", "-c", "while :; do :; done"], { stdout: "ignore" }))
const until480 = performance.now() + 370_000
let valid = 0
for (let n = 1; valid < rounds && n <= (TRIES || rounds * 2) && performance.now() < until480; n++) {
  const lines: string[] = []
  const began = performance.now()
  const note = (s: string) => void lines.push(`    ${String(Math.round(performance.now() - began)).padStart(6)} ${s}`)
  const context = await kind.launchPersistentContext(await mkdtemp(join(tmpdir(), "rove-close-")), WIDE)
  note("the browser keeps its data on disk")
  note(`round starts at ${new Date().toISOString()}`)
  const end = await round(n, context, note).catch((err) => `BROKEN ${String(err).split("\n")[0]?.slice(0, 160)}`)
  await context.close().catch(() => {})
  const key = end.startsWith("BROKEN") ? "broken" : end.replace(/ \d+ letters.*/, "")
  const back2 = end.includes("DID NOT COME BACK, ") && !/NOT ASKED.*LOST|over 8 s|TWICE/.test(end)
  if (key !== "broken" && !back2) valid++
  tally.set(key, (tally.get(key) ?? 0) + 1)
  console.log(`CLOSE ${ver} ${size} busy ${hogs} wait ${wait} ${how} round ${n}: ${end}`)
  for (const l of lines) console.log(l)
}
console.log(`TALLY ${ver} ${size} busy ${hogs} wait ${wait} ${how}: valid ${valid}; oldest lost unasked ${worst.unasked} ms, asked ${worst.asked} ms; ${[...tally].map(([k, v]) => `${k} x${v}`).join(", ")}`)
for (const one of busy) one.kill()
await stopBridge(bridge)
stopHome(home)
await release(root, false)
console.log(`RAN ${valid} valid of ${rounds}`)
process.exit((valid < rounds && !TRIES) || [...tally.keys()].some((k) => k.includes("LOST")) ? 1 : 0)
