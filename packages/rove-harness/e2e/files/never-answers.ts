import type { BrowserContext, Page } from "@playwright/test"
import { WIDE, openEditor, until, utf8 } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const BEFORE = CHINESE.repeat(Math.floor((10 * 1024 * 1024 - 4096) / Buffer.byteLength(CHINESE)))
export const MISSING = /storage did not answer, so newer unsaved text of .* may be missing/
type Kept = { slot: string; at: number; chars: number; starts: string }
type Holder = { hold: () => Promise<void>; go: () => void; kept: () => Promise<Kept[]> }

async function holder(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage()
  const address = new URL("/holds-the-storage", url).href
  await page.route(address, (route) => route.fulfill({ contentType: "text/html", body: "<p>holds the storage</p>" }))
  await page.goto(address)
  await page.evaluate(() => {
    const open = () => new Promise<IDBDatabase>((done, fail) => {
      const request = indexedDB.open("rove.web.longDrafts")
      request.onsuccess = () => done(request.result)
      request.onerror = () => fail(request.error)
    })
    const answer = <T,>(request: IDBRequest<T>) => new Promise<T>((done, fail) => {
      request.onsuccess = () => done(request.result)
      request.onerror = () => fail(request.error)
    })
    let held = false
    const it: Holder = {
      async hold() {
        const db = await open()
        held = true
        const tx = db.transaction(["heads", "parts", "marks"], "readwrite")
        await new Promise<void>((started) => {
          const again = () => {
            started()
            if (held) tx.objectStore("marks").get("nothing").onsuccess = again
            else db.close()
          }
          tx.objectStore("marks").get("nothing").onsuccess = again
        })
      },
      go() { held = false },
      async kept() {
        const db = await open()
        const tx = db.transaction(["heads", "parts"])
        const keys = (await answer(tx.objectStore("heads").getAllKeys())) as unknown as [string, number][]
        const all = await Promise.all(keys.map(async ([slot, at]) => {
          const parts = (await answer(tx.objectStore("parts").getAll(IDBKeyRange.bound([slot, at], [slot, at, []])))) as string[]
          const text = parts.join("")
          return { slot, at, chars: text.length, starts: text.slice(0, 12) }
        }))
        db.close()
        const here = Object.keys(localStorage).filter((key) => key.startsWith("rove.web.textDraft ")).map((slot) => {
          const { text, at } = JSON.parse(localStorage.getItem(slot) ?? "{}") as { text: string; at: number }
          return { slot, at, chars: text.length, starts: text.slice(0, 12) }
        })
        return [...all, ...here]
      },
    }
    Object.assign(window, { it })
  })
  return page
}
const its = (page: Page) => ({
  hold: () => page.evaluate(() => (window as unknown as { it: Holder }).it.hold()),
  go: () => page.evaluate(() => (window as unknown as { it: Holder }).it.go()),
  kept: () => page.evaluate(() => (window as unknown as { it: Holder }).it.kept()),
})

const silent = (connected: boolean): Scene => [
  `long text, storage that never answers, ${connected ? "connected" : "not connected"}`,
  async ({ browser, at, check }, file) => {
    const how = connected ? "connected" : "not connected"
    const context = await browser.newContext(WIDE)
    const path = await file(`never-answers-${connected ? 1 : 2}.txt`, BEFORE)
    const first = await openEditor(context, at, path)
    const storage = its(await holder(context, at.url))
    await first.cut(true)
    await first.type("early ", "Home")
    const early = `early ${BEFORE}`
    const old = (all: Kept[]) => all.find(({ starts, chars }) => starts.startsWith("early ") && chars === early.length)
    check(`${how}: the text typed first is stored`, await until(async () => old(await storage.kept()) !== undefined, 30_000))
    const draft = old(await storage.kept())
    await first.page.close()

    await storage.hold()
    const began = Date.now()
    const second = await openEditor(context, at, path)
    const opened = Date.now() - began
    const toast = second.page.getByText(MISSING)
    const told = await until(() => toast.first().isVisible(), 10_000)
    const words = told ? await toast.first().innerText().catch(() => "gone") : ""
    console.log(`  ${how}: storage held, the editor is there after ${opened} ms, says ${JSON.stringify(words)} by ${Date.now() - began} ms, begins ${JSON.stringify((await second.text()).slice(0, 12))}`)
    check(`${how}: the page says unsaved text may be missing`, told)
    check(`${how}: and opens the file as it is on disk`, (await second.text()).startsWith("第 000000"))
    if (!connected) await second.cut(true)
    await second.type("later ", "Home")
    const later = `later ${BEFORE}`
    if (connected) check(`${how}: text typed next is saved to the file`, await until(async () => (await utf8(path)) === later, 60_000), (await utf8(path))?.slice(0, 12))
    else await Bun.sleep(8000)
    check(`${how}: text typed next is on the page`, (await second.text()).startsWith("later "))
    await storage.go()
    if (!connected) check(`${how}: text typed next is stored once the storage answers`, await until(async () => (await storage.kept()).some(({ starts, chars }) => starts.startsWith("later ") && chars === later.length), 60_000), await storage.kept())
    await Bun.sleep(5000)
    const all = await storage.kept()
    console.log(`  ${how}: stored afterwards: ${JSON.stringify(all.map(({ at: when, chars, starts }) => ({ when, chars, starts })))}`)
    check(`${how}: the earlier text is still stored, whole`, all.some((one) => one.slot === draft?.slot && one.at === draft.at && one.chars === early.length), all)
    await second.page.close()

    const disk = await utf8(path)
    const third = await openEditor(context, at, path)
    const seen = async () => `${(await third.text()).slice(0, 24)} | ${await third.page.evaluate(() => document.body.innerText.split("\n").filter((l) => /unsaved|draft|changed|restored|older|keep|discard/i.test(l)).slice(0, 8).join(" / "))}`
    const back = await until(async () => (await third.text()).startsWith(connected ? "early " : "later "), 15_000)
    console.log(`  ${how}: opened once more: ${await seen()}`)
    check(`${how}: opened once more, the ${connected ? "earlier" : "newest"} text is there`, back, await seen())
    if (!connected) check(`${how}: and the earlier one is still stored`, old(await storage.kept()) !== undefined, await storage.kept())
    await Bun.sleep(6000)
    if (connected) check(`${how}: and the file is not written over unasked`, (await utf8(path)) === disk, (await utf8(path))?.slice(0, 12))
    else check(`${how}: and is saved, as nobody else changed the file`, (await utf8(path)) === later, (await utf8(path))?.slice(0, 12))
  },
]

const small: Scene = ["long text, storage that never answers, a small file", async ({ browser, at, check }, file) => {
  const context = await browser.newContext(WIDE)
  const long = await openEditor(context, at, await file("never-answers-long.txt", BEFORE))
  await long.cut(true)
  await long.type("early ", "Home")
  const holding = await holder(context, at.url)
  const storage = its(holding)
  check("a small file: a long text of another file is stored first", await until(async () => (await storage.kept()).length > 0, 30_000))
  await long.page.close()
  await holding.evaluate(() => localStorage.removeItem("rove.web.panels"))
  await storage.hold()
  const path = await file("never-answers-small.txt", "one")
  const first = await openEditor(context, at, path)
  await first.cut(true)
  await first.type(" two")
  await Bun.sleep(2000)
  check("a small file: closing it does not ask, its text is stored", !(await until(async () => {
    const asks = await first.page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })))
    return asks
  }, 1000)))
  await first.page.close()
  const again = await openEditor(context, at, path)
  check("a small file: its text is back", await again.shows("one two"), await again.text())
  check("a small file: the page does not say its text could not be read", (await again.page.getByText(/could not be read/).count()) === 0)
  await storage.go()
}]

export const NEVER_ANSWERS: readonly Scene[] = [silent(true), silent(false), small]
