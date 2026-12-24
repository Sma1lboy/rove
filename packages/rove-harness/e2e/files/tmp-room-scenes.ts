import { createHash } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { type EditorPage, PHONE, WIDE, openEditor, until } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const SHOTS = process.env.ROVE_FILES_SHOTS as string
const text = (chars: number, word: string) => {
  const line = `line 000000 ${word} and enough other words to fill it\n`
  return line.repeat(Math.ceil(chars / line.length)).slice(0, chars)
}
const MIXED = "城市"
const log = (what: string, got: unknown) => console.log("ROOM2", what, JSON.stringify(got))
const look = ({ page }: EditorPage) => page.evaluate(() => {
  const keys = Object.keys(localStorage)
  const isDraft = (k: string) => k.startsWith("rove.web.textDraft")
  const note = [...document.querySelectorAll("output")].filter((o) => o.checkVisibility()).map((o) => { const r = o.getBoundingClientRect(); return [o.textContent, Math.round(r.left), Math.round(r.right), Math.round(r.top), innerWidth, o.scrollWidth > o.clientWidth] })
  return { drafts: keys.filter(isDraft).map((k) => [k.split("\0").pop(), localStorage.getItem(k)?.length]), otherChars: keys.filter((k) => !isDraft(k)).reduce((n, k) => n + k.length + (localStorage.getItem(k)?.length ?? 0), 0), note }
})
const sha = async (path: string) => createHash("sha256").update(await readFile(path)).digest("hex")

const refuse = (name: string, how: typeof WIDE): Scene => [`room: note ${name}`, async ({ browser, at }, file) => {
  const path = await file(`note-${name}.txt`, text(3_000_000, MIXED))
  const before = await sha(path)
  const editor = await openEditor(await browser.newContext(how), at, path)
  await editor.cut(true)
  await editor.type(" two", "Home")
  await Bun.sleep(4000)
  log(`note ${name}`, await look(editor))
  await editor.page.screenshot({ path: `${SHOTS}/note-${name}.png` })
  let asked = ""
  let stay = true
  editor.page.on("dialog", (d) => { asked += `${d.type()} `; void (stay ? d.dismiss() : d.accept()) })
  await editor.page.evaluate(() => { setTimeout(() => location.reload(), 0) })
  await Bun.sleep(3000)
  log(`stay ${name}`, { asked, still: await editor.shows(" two", 1000) })
  stay = false
  await editor.cut(false)
  await editor.reload()
  log(`leave ${name}`, { asked, back: await editor.shows(" two", 10_000), diskSame: (await sha(path)) === before })
}]

const pair = (name: string, chars: number, word: string, filler = 0): Scene => [`room: pair ${name}`, async ({ browser, at }, file) => {
  const context = await browser.newContext(WIDE)
  const got = []
  for (const i of filler ? [1] : [1, 2]) {
    const path = await file(`pair-${name}-${i}.txt`, text(chars, word))
    const page = await context.newPage()
    if (i === 2) await page.addInitScript(() => { if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", "1"); localStorage.removeItem("rove.web.panels"); localStorage.removeItem("rove.web.fileEditing") } })
    if (filler) await page.addInitScript((n) => localStorage.setItem("rove.web.filler", "a".repeat(n)), filler)
    const editor = await openEditor(context, { ...at }, path, page.url() === "about:blank" ? await page.goto(at.url).then(() => page) : page).catch((err) => { log(`pair ${name} ${i} did not open`, String(err).slice(0, 200)); return null })
    if (!editor) continue
    await editor.cut(true)
    await editor.type(" two", "Home")
    await Bun.sleep(4000)
    got.push(await look(editor))
  }
  log(`pair ${name}`, got)
}]

const timed = (name: string, chars: number, word: string): Scene => [`room: time ${name}`, async ({ browser, at }, file) => {
  const path = await file(`time-${name}.txt`, text(chars, word))
  const editor = await openEditor(await browser.newContext(WIDE), at, path)
  let from = await sha(path)
  const once = []
  for (let i = 0; i < 3; i++) {
    await editor.type("x")
    const typed = Date.now()
    await until(async () => (await sha(path)) !== from, 60_000)
    once.push(Date.now() - typed)
    from = await sha(path)
    await Bun.sleep(1500)
  }
  const start = Date.now()
  let first = -1
  while (Date.now() - start < 15_000) {
    await editor.page.keyboard.type("y")
    await Bun.sleep(150)
    if (first < 0 && (await sha(path)) !== from) first = Date.now() - start
  }
  const stopped = Date.now()
  if (first < 0) await until(async () => (await sha(path)) !== from, 60_000)
  log(`time ${name}`, { savedAfterMs: once, typing15sFirstSaveMs: first, afterStopMs: Date.now() - stopped })
}]

const torn: Scene = ["room: torn", async ({ browser, at }, file) => {
  const seen = []
  for (let i = 0; i < 6; i++) {
    const before = text(10_000_000, MIXED)
    const path = await file(`torn-${i}.txt`, before)
    const old = await sha(path)
    const editor = await openEditor(await browser.newContext(WIDE), at, path)
    const saves: number[] = []
    editor.page.on("websocket", () => saves.push(1))
    await editor.type("x")
    await Bun.sleep(3000 + i * 150)
    await editor.page.close()
    const versions = new Set<string>()
    for (const end = Date.now() + 5000; Date.now() < end; ) versions.add(await sha(path))
    const want = createHash("sha256").update(`${before}x`).digest("hex")
    seen.push([...versions].map((v) => (v === old ? "old" : v === want ? "new" : "OTHER")))
    await writeFile(path, "")
  }
  log("torn", seen)
}]

const beside = (name: string, how: typeof WIDE, order: readonly ("big" | "small" | "stuff")[]): Scene => [`room2: ${name}`, async ({ browser, at }, file) => {
  const context = await browser.newContext(how)
  const open: { kind: string; editor: EditorPage; path: string; before: string }[] = []
  for (const kind of order) {
    const last = open.at(-1)?.editor.page
    if (kind === "stuff") {
      const left = await last?.evaluate(() => {
        let n = 0
        for (let step = 4_000_000; step >= 50; step = Math.floor(step / 2)) try { localStorage.setItem("rove.web.filler", "a".repeat(n + step)); n += step } catch {}
        return n
      })
      log(`${name} stuffed`, left)
      continue
    }
    await last?.evaluate(() => { localStorage.removeItem("rove.web.panels"); localStorage.removeItem("rove.web.fileEditing") })
    const path = await file(`${name.replace(/\W+/g, "-")}-${kind}-${open.length}.txt`, kind === "big" ? text(2_550_000, MIXED) : text(5_000, MIXED))
    const before = await sha(path)
    const editor = await openEditor(context, at, path)
    await editor.cut(true)
    await editor.type(" two", "Home")
    await Bun.sleep(4000)
    open.push({ kind, editor, path, before })
    log(`${name} after ${kind}`, await look(editor))
    if (kind === "small") await editor.page.screenshot({ path: `${SHOTS}/${name.replace(/\W+/g, "-")}.png` })
  }
  for (const { kind, editor, path, before } of open) {
    let asked = ""
    editor.page.on("dialog", (d) => { asked += `${d.type()} `; void d.accept() })
    const note = (await look(editor)).note
    const same = (await sha(path)) === before
    const mine = () => editor.page.evaluate((file) => Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft") && k.endsWith(`\0${file}`) && (localStorage.getItem(k) ?? "").includes(" two")).length, path.split("/").pop() as string)
    const draftBefore = await mine()
    await editor.page.addInitScript(([task, file]) => {
      if (window !== window.top) return
      const tab = { id: "t1", urls: [`file:${file}`], at: 0 }
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [{ kind: "browser", tabs: [tab], active: "t1", recent: ["t1"], next: 2 }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "browser" }))
      localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [`${task}\0${file}`]: 1 }))
    }, [at.task, path.split("/").pop() as string])
    await editor.cut(false)
    await editor.page.reload()
    const box = editor.page.locator("[data-text-editor] .cm-content").filter({ visible: true }).first()
    const row = editor.page.locator(`[data-row='${at.task}']`).filter({ visible: true }).first()
    await until(async () => (await box.isVisible()) || (await row.isVisible()), 15_000)
    if (!(await box.isVisible()) && (await row.isVisible())) await row.click().catch(() => {})
    const opened = await until(() => box.isVisible(), 15_000)
    const back = opened && (await until(() => box.innerText({ timeout: 500 }).then((t) => t.includes(" two"), () => false), 8_000))
    const onDisk = await until(async () => (await readFile(path, "utf8")).startsWith(" two"), 15_000)
    log(`${name} reload ${kind}`, { notStoredNote: note.some(([t]) => String(t).includes("Not stored")), draftBefore, asked, opened, back, onDisk, diskSameBefore: same })
  }
}]

export const ROOM2: readonly Scene[] = [
  beside("big then small", WIDE, ["big", "small"]),
  beside("big then small phone", PHONE, ["big", "small"]),
  beside("full then small", WIDE, ["big", "stuff", "small"]),
  beside("full then small phone", PHONE, ["big", "stuff", "small"]),
  beside("small then two big phone", PHONE, ["small", "big", "big"]),
  beside("small then two big", WIDE, ["small", "big", "big"]),
]

export const ROOM: readonly Scene[] = [
  refuse("desktop", WIDE), refuse("phone", PHONE),
  pair("mixed", 1_500_000, MIXED), pair("english", 3_000_000, "plain"), pair("filled", 1_500_000, MIXED, 2_500_000),
  timed("small", 200, MIXED), timed("mixed3M", 3_000_000, MIXED), timed("mixed10M", 10_000_000, MIXED),
  torn,
]
