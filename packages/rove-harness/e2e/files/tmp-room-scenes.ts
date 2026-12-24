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

export const ROOM: readonly Scene[] = [
  refuse("desktop", WIDE), refuse("phone", PHONE),
  pair("mixed", 1_500_000, MIXED), pair("english", 3_000_000, "plain"), pair("filled", 1_500_000, MIXED, 2_500_000),
  timed("small", 200, MIXED), timed("mixed3M", 3_000_000, MIXED), timed("mixed10M", 10_000_000, MIXED),
  torn,
]
