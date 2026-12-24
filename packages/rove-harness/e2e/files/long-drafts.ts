import type { BrowserContext, Page } from "@playwright/test"
import { type EditorPage, PHONE, WIDE, bytes, openEditor, until, utf8 } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const MB = 1024 * 1024
const TYPE_MS = 12_000
const KEY_MS = 80
const MOST_PAUSE_MS = 100
const MOST_ANSWER_MS = 50
const WHOLE_UP_TO_MB = 2.9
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
    await editor.reload()
    check(`${name}: text typed right before a reload is there after it`, await editor.shows("typed line", 30_000))
    check(`${name}: and is saved by itself`, await until(async () => (await utf8(path)) === `typed ${before}`, 60_000), (await utf8(path))?.slice(0, 60))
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
  if (process.env.ROVE_WALK_BROWSER === "webkit") return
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
    if (process.env.ROVE_WALK_BROWSER === "webkit") return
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

const watchSteps = () => {
  if (window !== window.top) return
  const say = (step: string) => console.log(`@step ${Math.round(performance.timeOrigin + performance.now())} ${step}`)
  const transaction = IDBDatabase.prototype.transaction
  IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
    const tx = transaction.apply(this, args)
    if (this.name !== "rove.web.longDrafts" || args[1] !== "readwrite") return tx
    say("write begins")
    for (const kind of ["complete", "abort"]) tx.addEventListener(kind, () => say(`write ${kind}`))
    return tx
  } as IDBDatabase["transaction"]
  window.addEventListener("keydown", (event) => {
    const at = performance.now()
    setTimeout(() => say(`key ${JSON.stringify(event.key)} held the page ${Math.round(performance.now() - at)} ms`))
  }, true)
  for (const kind of ["beforeunload", "pagehide"]) window.addEventListener(kind, () => say(kind), true)
}

const timed = async (context: BrowserContext) => {
  await context.addInitScript(watchSteps)
  const steps: { at: number; step: string }[] = []
  const note = (step: string, at = Date.now()) => void steps.push({ at, step })
  context.on("console", (message) => {
    const [, at, step] = /^@step (\d+) (.*)/.exec(message.text()) ?? []
    if (step) note(`in the page: ${step}`, Number(at))
  })
  const print = (name: string, since: string) => {
    const from = steps.find(({ step }) => step === since)?.at ?? steps[0]?.at ?? 0
    console.log(`  ${name}, in ms from "${since}" at ${new Date(from).toISOString().slice(11, 23)}:`)
    for (const { at, step } of steps.sort((a, b) => a.at - b.at)) console.log(`    ${String(at - from).padStart(7)} ${step}`)
    steps.length = 0
  }
  return { note, print }
}
type Note = Awaited<ReturnType<typeof timed>>["note"]

const close = async (page: Page, answer: "accept" | "dismiss", note: Note) => {
  let asked = false
  page.once("dialog", (dialog) => {
    asked = true
    note("asked")
    void dialog[answer]().then(() => note(`answered: ${answer}`), () => {})
  })
  page.once("close", () => note("page closed"))
  note("close sent")
  await page.close({ runBeforeUnload: true })
  await until(() => page.isClosed() || (asked && answer === "dismiss"), 10_000)
  if (!asked) note("not asked")
  return asked
}

const closing = (mb: number): Scene => [
  `long text, really closing ${mb} MB of Chinese`,
  async ({ browser, at, check }, file) => {
    for (const round of [1, 2]) {
      const context = await browser.newContext(WIDE)
      const { note, print } = await timed(context)
      const path = await file(`long-closing-${mb}-${round}.txt`, upToBytes(mb * MB - 4096, CHINESE))
      const editor = await openEditor(context, at, path)
      await offline(editor, "early ")
      await Bun.sleep(8000)
      note("typing starts")
      await editor.page.keyboard.type("late ")
      note("typing done")
      const asked = await close(editor.page, "accept", note)
      print(`${mb} MB of Chinese, round ${round}`, "typing starts")
      const again = await openEditor(context, at, path)
      const early = await again.shows("early ", 60_000)
      const back = (await again.text()).split("第")[0] ?? ""
      console.log(`  ${mb} MB of Chinese, closed right after typing "late ": asked: ${asked}, back: ${JSON.stringify(back)}`)
      check(`${mb} MB: text typed 8 s before closing is there`, early, back)
      const all = back === "early late "
      if (mb <= WHOLE_UP_TO_MB) check(`${mb} MB: and text typed right before closing, unasked`, all && !asked, { asked, back })
      else check(`${mb} MB: closing asks, or loses nothing`, asked || all, { asked, back })
      await context.close()
    }
  },
]

const staying: Scene = ["long text, staying on the page", async ({ browser, at, check }, file) => {
  const context = await browser.newContext(WIDE)
  const { note, print } = await timed(context)
  const before = upToBytes(10 * MB - 4096, CHINESE)
  const path = await file("long-staying.txt", before)
  const editor = await openEditor(context, at, path)
  note("typing starts")
  await offline(editor, "typed ")
  note("typing done")
  check("closing with text just typed asks", await close(editor.page, "dismiss", note))
  print("staying, closed right after typing", "typing starts")
  check("and staying keeps the text", await editor.shows("typed "))
  await Bun.sleep(5000)
  check("a few seconds later closing does not ask", !(await close(editor.page, "accept", note)))
  print("staying, closed 5 s later", "close sent")
  const again = await openEditor(context, at, path)
  const kept = await again.shows("typed ", 30_000)
  check("and the text is there", kept, (await again.text()).slice(0, 24))
  await again.page.close()
  const path2 = await file("long-undone.txt", before)
  const other = await browser.newContext(WIDE)
  const second = await timed(other)
  const undone = await openEditor(other, at, path2)
  second.note("typing starts")
  await offline(undone, "x")
  await undone.page.keyboard.press("ControlOrMeta+z")
  second.note("typing done")
  check("text changed back to the file's is not asked about", !(await close(undone.page, "accept", second.note)))
  second.print("text changed back", "typing starts")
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
  ...[2.4, 2.9, 10, 25, 50].map(closing),
  staying,
  leaving(2.9),
  leaving(10),
  leaving(25),
  leaving(50),
]
