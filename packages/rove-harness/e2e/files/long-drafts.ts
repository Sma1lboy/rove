import { spawnSync } from "node:child_process"
import type { BrowserContext, Page } from "@playwright/test"
import { MOST_MS } from "../../../rove-web/src/editor/drafts/last-words.ts"
import { pageProcesses } from "../crash/why-stuck.ts"
import { type Check, type EditorPage, PHONE, type Target, WIDE, bytes, openEditor, until, utf8 } from "./edge-page.ts"
import type { Scene } from "./edges.ts"
import { MISSING, NEVER_ANSWERS } from "./never-answers.ts"

const MB = 1024 * 1024
const TYPE_MS = 12_000
const KEY_MS = 80
const MOST_PAUSE_MS = 100
const MOST_ANSWER_MS = 50
const WHOLE_UP_TO_MB = 2.9
const BUSY_MS = 400
const DYING_MS = 150_000
const line = (word: string) => `line 000000 ${word} and enough other words to fill it\n`
const CHINESE = "第 000000 行 城市里的人们写了很多字，这一行也不短\n"
const upTo = (chars: number, one: string) => one.repeat(Math.ceil(chars / one.length)).slice(0, chars)
const upToBytes = (size: number, one: string) => one.repeat(Math.floor(size / Buffer.byteLength(one)))
const notStored = (page: Page) => page.locator("output").filter({ visible: true, hasText: "Not stored yet" })
const longKept = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const open = indexedDB.open("rove.web.longDrafts")
      open.onsuccess = () => done(open.result)
      open.onerror = () => fail(open.error)
    })
    const count = await new Promise<number>((done) => {
      const all = db.transaction("heads").objectStore("heads").count()
      all.onsuccess = () => done(all.result)
    })
    db.close()
    return count
  })

async function offline(editor: EditorPage, text: string): Promise<void> {
  await editor.cut(true)
  await editor.type(text, "Home")
}

const left = (name: string, look: typeof WIDE, text: () => string): Scene => [
  `long text, ${name}`,
  async ({ browser, at, check }, file) => {
    const before = text()
    const path = await file(`long-text-${name.replace(/\W+/g, "-")}.txt`, before)
    const editor = await openEditor(await browser.newContext(look), at, path)
    await offline(editor, "typed ")
    await editor.cut(false)
    const asked = await editor.reload()
    const back = await editor.shows("typed line", 30_000)
    console.log(`  ${name}, reloaded right after typing: asked: ${asked}, back: ${back}`)
    check(`${name}: a reload right after typing asks, or loses nothing`, asked || back)
    if (back) check(`${name}: what is back is saved by itself`, await until(async () => (await utf8(path)) === `typed ${before}`, 60_000), (await utf8(path))?.slice(0, 60))
    check(`${name}: and its copy in the browser is gone`, await until(async () => (await longKept(editor.page)) === 0), await longKept(editor.page))
  },
]

const longest: Scene = ["long text, 7 million characters", async ({ browser, at, check }, file) => {
  const before = upTo(7_000_000, line("城市"))
  const path = await file("long-text-7.txt", before)
  const editor = await openEditor(await browser.newContext(WIDE), at, path)
  await offline(editor, "early ")
  await Bun.sleep(8000)
  await editor.page.keyboard.type("late ")
  await editor.cut(false)
  const asked = await editor.reload()
  check("7 million characters: text typed 8 s before a reload is there", await editor.shows("early ", 30_000))
  const back = (await editor.text()).split("line")[0] ?? ""
  console.log(`  7 million characters, reloaded right after typing "late ": asked: ${asked}, back: ${JSON.stringify(back)}`)
  check("7 million characters: the reload asks, or loses nothing", asked || back === "early late ", { asked, back })
  check("7 million characters: what is there is saved by itself", await until(async () => (await utf8(path)) === `${back}${before}`, 60_000))
}]

const around: Scene = ["long text, around the limit", async ({ browser, at, check }, file) => {
  const before = upTo(2_700_000, line("城市"))
  const path = await file("long-around.txt", before)
  const editor = await openEditor(await browser.newContext(WIDE), at, path)
  await editor.cut(true)
  const { page } = editor
  await editor.type("long ", "Home")
  await Bun.sleep(3000)
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("short")
  await Bun.sleep(1500)
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("short again")
  await editor.cut(false)
  await editor.reload()
  check("a long text made short again comes back short", await until(async () => (await editor.text()).trim() === "short again", 20_000), (await editor.text()).slice(0, 80))
  check("and is what is saved", await until(async () => (await utf8(path)) === "short again", 20_000), (await utf8(path))?.slice(0, 80))
}]

const agent: Scene = ["long text, an agent changed the file", async ({ browser, at, check }, file) => {
  const before = upTo(3_000_000, line("城市"))
  const path = await file("long-agent.txt", before)
  const editor = await openEditor(await browser.newContext(WIDE), at, path)
  await offline(editor, "typed ")
  const theirs = await file("long-agent.txt", `theirs ${before}`).then(() => bytes(path))
  await editor.cut(false)
  await editor.reload()
  check("a long text over a file an agent changed is asked about", await editor.conflict(30_000))
  check("and is there", await editor.shows("typed line"))
  await Bun.sleep(3000)
  check("and the agent's file is not written", (await bytes(path)) === theirs)
}]

const full: Scene = ["long text, no room anywhere", async ({ browser, at, check }, file) => {
  const context = await browser.newContext(PHONE)
  if (context.browser()?.browserType().name() !== "chromium") return
  const path = await file("long-full.txt", upTo(6_000_000, line("城市")))
  const editor = await openEditor(context, at, path)
  const { page } = editor
  const cdp = await context.newCDPSession(page)
  await cdp.send("Storage.overrideQuotaForOrigin", { origin: new URL(at.url).origin, quotaSize: 1 })
  await offline(editor, "typed ")
  check("with no room at all the text is not called stored", await until(() => notStored(page).isVisible()))
  await cdp.send("Storage.overrideQuotaForOrigin", { origin: new URL(at.url).origin })
  check("and once there is room it is", await until(async () => !(await notStored(page).isVisible()), 20_000))
  await editor.cut(false)
  await editor.reload()
  check("and is there after a reload", await editor.shows("typed line", 30_000))
}]

interface Watched extends Window {
  roveDraft: { most: number; writes: number; gap: number }
}

const watchDrafts = () => {
  const seen = { most: 0, writes: 0, gap: 0 }
  ;(window as unknown as Watched).roveDraft = seen
  let spent = 0
  let depth = 0
  const settle = new MessageChannel()
  settle.port1.onmessage = () => {
    spent = 0
  }
  const timed = (on: object, name: string, counts = false) => {
    const plain = (on as Record<string, (...args: unknown[]) => unknown>)[name] as (...args: unknown[]) => unknown
    Object.defineProperty(on, name, {
      configurable: true,
      writable: true,
      value(this: unknown, ...args: unknown[]) {
        const start = performance.now()
        depth++
        try {
          return plain.apply(this, args)
        } finally {
          depth--
          if (depth === 0) {
            if (spent === 0) settle.port2.postMessage(0)
            spent += performance.now() - start
            seen.most = Math.max(seen.most, spent)
          }
          if (counts) seen.writes++
        }
      },
    })
  }
  timed(IDBObjectStore.prototype, "put", true)
  timed(IDBObjectStore.prototype, "delete")
  timed(IDBDatabase.prototype, "transaction")
  for (const name of ["setItem", "getItem", "removeItem"]) timed(Storage.prototype, name)
  timed(JSON, "stringify")
  timed(JSON, "parse")
  let last = performance.now()
  const beat = new MessageChannel()
  beat.port1.onmessage = () => {
    const now = performance.now()
    seen.gap = Math.max(seen.gap, now - last)
    last = now
    setTimeout(() => beat.port2.postMessage(0), 4)
  }
  beat.port2.postMessage(0)
}

const smooth = (mb: number): Scene => [
  `long text, typing in ${mb} MB of Chinese`,
  async ({ browser, at, check }, file) => {
    const context = await browser.newContext(PHONE)
    if (context.browser()?.browserType().name() !== "chromium") return
    await context.addInitScript(watchDrafts)
    const path = await file(`long-smooth-${mb}.txt`, upToBytes(mb * MB - 4096, CHINESE))
    const editor = await openEditor(context, at, path)
    const { page } = editor
    await editor.type("a", "Home")
    await Bun.sleep(8000)
    const cdp = await context.newCDPSession(page)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
    await page.evaluate(() => Object.assign((window as unknown as Watched).roveDraft, { most: 0, writes: 0, gap: 0 }))
    let keys = 0
    for (const end = Date.now() + TYPE_MS; Date.now() < end; keys++) {
      await page.keyboard.type("k")
      await Bun.sleep(KEY_MS)
    }
    const got = await page.evaluate(() => (window as unknown as Watched).roveDraft)
    console.log(`  ${mb} MB of Chinese, 390 wide, CPU 4x slower: ${keys} keys in 12 s, a draft held the page ${Math.round(got.most)} ms at most (${got.writes} writes), longest gap of any kind ${Math.round(got.gap)} ms`)
    check(`${mb} MB: keeping a draft never holds the page over ${MOST_PAUSE_MS} ms`, got.most <= MOST_PAUSE_MS, got)
  },
]

const leave = (page: Page) =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true })
    const start = performance.now()
    dispatchEvent(event)
    return { ms: Math.round((performance.now() - start) * 10) / 10, asks: event.defaultPrevented }
  })

const leaving = (mb: number): Scene => [
  `long text, leaving ${mb} MB of Chinese`,
  async ({ browser, at, check }, file) => {
    const path = await file(`long-leaving-${mb}.txt`, upToBytes(mb * MB - 4096, CHINESE))
    const editor = await openEditor(await browser.newContext(WIDE), at, path)
    const { page } = editor
    await offline(editor, "a")
    await Bun.sleep(5000)
    await page.keyboard.type("b")
    const roomy = await leave(page)
    const whole = mb <= WHOLE_UP_TO_MB
    check(`${mb} MB: text just typed is ${whole ? "not " : ""}asked about, within ${MOST_ANSWER_MS} ms`, roomy.asks !== whole && roomy.ms < MOST_ANSWER_MS, roomy)
    await Bun.sleep(5000)
    const still = await leave(page)
    check(`${mb} MB: text already stored is not, within ${MOST_ANSWER_MS} ms`, !still.asks && still.ms < MOST_ANSWER_MS, still)
    await page.evaluate(() => {
      const refuse = () => {
        throw new DOMException("no room", "QuotaExceededError")
      }
      Storage.prototype.setItem = refuse
      IDBDatabase.prototype.transaction = refuse
    })
    await page.keyboard.type("c")
    check(`${mb} MB: with no room the text is said not to be stored`, await until(() => notStored(page).isVisible(), 30_000))
    const got = []
    for (let i = 0; i < 5; i++) {
      await page.keyboard.type("d")
      got.push(await leave(page))
    }
    const most = Math.max(...got.map(({ ms }) => ms))
    console.log(`  ${mb} MB of Chinese, leaving the page: ${roomy.ms} ms with text just typed (${roomy.asks ? "asked" : "not asked"}), ${still.ms} ms once it is stored, ${most} ms at most with no room`)
    check(`${mb} MB: with no room the page asks, within ${MOST_ANSWER_MS} ms`, got.every(({ asks }) => asks) && most < MOST_ANSWER_MS, got)
  },
]

const close = async (page: Page, answer: "accept" | "dismiss") => {
  let asked = false
  page.once("dialog", (dialog) => {
    asked = true
    void dialog[answer]().catch(() => {})
  })
  await page.close({ runBeforeUnload: true })
  await until(() => page.isClosed() || (asked && answer === "dismiss"), 10_000)
  return asked
}

interface Leaving { readonly kept?: true; readonly gaveUpAfter?: number }

const noteLeaving = () => {
  if (window !== window.top) return
  const { setItem, removeItem } = Storage.prototype
  let left: number | undefined
  const note = (what: Leaving) => setItem.call(localStorage, "walk.leaving", JSON.stringify(what))
  const isLast = (key: string) => left !== undefined && key.startsWith("rove.web.textLast ")
  addEventListener("pagehide", () => {
    left = performance.now()
    note({})
  })
  Storage.prototype.setItem = function (key, value) {
    setItem.call(this, key, value)
    if (isLast(key)) note({ kept: true })
  }
  Storage.prototype.removeItem = function (key) {
    removeItem.call(this, key)
    if (isLast(key)) note({ gaveUpAfter: Math.round(performance.now() - (left ?? 0)) })
  }
}

const lost = { asked: 0, "gave up in time": 0, unexplained: 0 }
const closes = { all: 0 }
const whyLost = (asked: boolean, { gaveUpAfter = 0 }: Leaving): keyof typeof lost =>
  asked ? "asked" : gaveUpAfter >= MOST_MS ? "gave up in time" : "unexplained"

const opened = async (context: BrowserContext, at: Target, path: string) => {
  const before = pageProcesses()
  const editor = await openEditor(context, at, path)
  const its = pageProcesses().filter((pid) => !before.includes(pid))
  const gone = () => until(() => pageProcesses().every((pid) => !its.includes(pid)), DYING_MS)
  return { editor, gone }
}

const reopened = async (context: BrowserContext, at: Target, path: string, gone: () => Promise<boolean>, check: Check, name: string) => {
  const first = await openEditor(context, at, path)
  const leaving = await first.page.evaluate(() => JSON.parse(localStorage.getItem("walk.leaving") ?? "{}") as Leaving)
  const notice = first.page.getByText(MISSING).first()
  let told = false
  const back = await until(async () => {
    told ||= await notice.isVisible()
    return told || (await first.shows("early ", 0))
  }, 60_000)
  if (!told) return { leaving, early: back, text: (await first.text()).split("第")[0] ?? "" }
  console.log(`  ${name}: the storage did not answer the first time`)
  check(`${name}: what kept the storage is gone in the end`, await gone())
  await first.page.close()
  const second = await openEditor(context, at, path)
  return { leaving, early: await second.shows("early ", 60_000), text: (await second.text()).split("第")[0] ?? "" }
}

const closing = (mb: number, busy = false): Scene => [
  `long text, ${busy ? "a busy page cut off" : "really closing"} ${mb} MB of Chinese`,
  async ({ browser, at, check }, file) => {
    for (const round of [1, 2]) {
      const name = `${mb} MB${busy ? ", busy" : ""}`
      const context = await browser.newContext(WIDE)
      await context.addInitScript(noteLeaving)
      const path = await file(`long-closing-${busy ? "busy-" : ""}${mb}-${round}.txt`, upToBytes(mb * MB - 4096, CHINESE))
      const { editor, gone } = await opened(context, at, path)
      await offline(editor, "early ")
      await Bun.sleep(8000)
      await editor.page.keyboard.type("late ")
      if (busy)
        await editor.page.evaluate((ms) => void setTimeout(() => {
          for (const end = performance.now() + ms; performance.now() < end; );
        }), BUSY_MS)
      const asked = await close(editor.page, "accept")
      const { leaving, early, text: back } = await reopened(context, at, path, gone, check, name)
      console.log(`  ${name} of Chinese, closed right after typing "late ": asked: ${asked}, back: ${JSON.stringify(back)}`)
      check(`${name}: text typed 8 s before closing is there`, early, back)
      const all = back === "early late "
      closes.all++
      if (!all) {
        const why = whyLost(asked, leaving)
        lost[why]++
        console.log(`  LAST WORDS NOT BACK, ${name}: ${why}, ${JSON.stringify(leaving)}`)
      }
      check(`${name}: what is back is what was typed`, all || back === "early ", back)
      if (busy) check(`${name}: and text typed right before it was cut off, unless it asked or ran out of time`, all || whyLost(asked, leaving) !== "unexplained", { asked, back, leaving })
      else if (mb <= WHOLE_UP_TO_MB) check(`${name}: and text typed right before closing, unasked`, all && !asked, { asked, back })
      else check(`${name}: closing asks, or loses nothing`, asked || all, { asked, back })
      await context.close()
    }
  },
]

const storageDies: Scene = ["long text, the browser's storage crashes", async ({ browser, at, check }, file) => {
  if (process.platform !== "linux" || process.env.ROVE_WALK_BROWSER !== "webkit") return
  const context = await browser.newContext(WIDE)
  const path = await file("long-storage-dies.txt", upToBytes(25 * MB - 4096, CHINESE))
  const editor = await openEditor(context, at, path)
  await offline(editor, "typed ")
  check("the storage crashes: the text was stored before", await until(async () => (await longKept(editor.page)) === 1, 30_000))
  const said = notStored(editor.page).waitFor({ timeout: 30_000 }).then(() => true, () => false)
  for (const pid of spawnSync("pgrep", ["WPENetworkProc"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean)) process.kill(Number(pid), "SIGKILL")
  check("the storage crashes: the page says the text is not stored", await said)
  check("and stores it again by itself", await until(async () => (await longKept(editor.page)) === 1 && !(await notStored(editor.page).isVisible()), 60_000))
  await editor.page.close()
  const again = await openEditor(context, at, path)
  check("and it is there after the page was closed", await again.shows("typed ", 60_000))
  await context.close()
}]

const counted: Scene = ["long text, last words not back", async () => {
  console.log(`LAST WORDS: ${closes.all} closes, not back: ${JSON.stringify(lost)}`)
}]

const staying: Scene = ["long text, staying on the page", async ({ browser, at, check }, file) => {
  const context = await browser.newContext(WIDE)
  const before = upToBytes(10 * MB - 4096, CHINESE)
  const path = await file("long-staying.txt", before)
  const editor = await openEditor(context, at, path)
  await offline(editor, "typed ")
  check("closing with text just typed asks", await close(editor.page, "dismiss"))
  check("and staying keeps the text", await editor.shows("typed "))
  await Bun.sleep(5000)
  check("a few seconds later closing does not ask", !(await close(editor.page, "accept")))
  const again = await openEditor(context, at, path)
  check("and the text is there", await again.shows("typed ", 30_000))
  await again.page.close()
  const path2 = await file("long-undone.txt", before)
  const undone = await openEditor(await browser.newContext(WIDE), at, path2)
  await offline(undone, "x")
  await undone.page.keyboard.press("ControlOrMeta+z")
  check("text changed back to the file's is not asked about", !(await close(undone.page, "accept")))
}]

export const LONG_TEXT: readonly Scene[] = [
  left("3 million characters", WIDE, () => upTo(3_000_000, line("城市"))),
  left("3 million characters on a phone", PHONE, () => upTo(3_000_000, line("城市"))),
  longest,
  around,
  agent,
  full,
  smooth(2.9),
  smooth(10),
  smooth(50),
  ...[2.4, 2.9, 10, 25, 50].map((mb) => closing(mb)),
  ...[10, 25, 50].map((mb) => closing(mb, true)),
  counted,
  staying,
  storageDies,
  ...NEVER_ANSWERS,
  leaving(2.9),
  leaving(10),
  leaving(25),
  leaving(50),
]
