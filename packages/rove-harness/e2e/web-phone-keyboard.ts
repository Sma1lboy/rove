import { type Browser, type Page, devices } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { matching, step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const PHONE = { ...(engine.name() === "webkit" ? devices["iPhone 13"] : devices["Pixel 7"]), viewport: { width: 390, height: 844 } }
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
const SWAP_MS = 700
const REST = "Yuzu"
const WORKING = "Alfred"
const SESSION = "Add pagination to invoices"
const GROUP = "Release planning"
type Way = "Send" | "return"

const failures: string[] = []
const check = (what: string, ok: boolean, saw: unknown = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`)
  if (!ok) failures.push(what)
}

const box = (page: Page) => page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).first()
const talk = (page: Page) => page.getByRole("button", { name: /Hold to talk/ }).filter({ visible: true }).first()
const button = (page: Page, name: RegExp) => page.locator("form[data-composer]").getByRole("button", { name }).filter({ visible: true }).first()
const inBox = (page: Page) => page.evaluate(() => document.activeElement?.matches('[data-tp-part="composer-input"]') ?? false)
const demo = (page: Page, name: "put" | "push" | "load", a: string, b?: unknown) =>
  page.evaluate(
    ([name, a, b]) => {
      const it = Reflect.get(window, "__roveDemo")
      if (name === "load") it.load.set(a)
      else it[name](a, b)
    },
    [name, a, b] as const,
  )

async function open(browser: Browser, origin: string, name: string, voice: boolean): Promise<Page> {
  const page = await (await browser.newContext(PHONE)).newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(() => {
    const quiet = { connect() {}, gain: { value: 0 } }
    class Node {
      port: { onmessage?: (event: { data: Float32Array }) => void; close: () => void }
      constructor() {
        const timer = setInterval(() => this.port.onmessage?.({ data: new Float32Array(2400).fill(0.2) }), 50)
        this.port = { close: () => clearInterval(timer) }
      }
      connect() {}
    }
    class Sound {
      sampleRate = 48_000
      audioWorklet = { addModule: async () => {} }
      createMediaStreamSource = () => quiet
      createGain = () => quiet
      close = async () => {}
    }
    Object.assign(window, { AudioContext: Sound, AudioWorkletNode: Node })
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [] }) } })
    const left: string[] = []
    Object.assign(window, { walkLeft: left })
    addEventListener(
      "focusout",
      (event) => {
        const from = event.target as HTMLElement
        if (from.matches('[data-tp-part="composer-input"]'))
          left.push(`to ${(event.relatedTarget as HTMLElement | null)?.outerHTML.slice(0, 90) ?? "nothing"}, ${from.isConnected ? "still there" : "taken away"}`)
      },
      true,
    )
  })
  await page.goto(`${origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
  await demo(page, "put", "voice.status", { available: voice, ready: voice })
  for (const op of ["voice.stream", "voice.transcribe"]) await demo(page, "put", op, { text: "spoken words", seconds: 1, ms: 1 })
  await page.getByRole("button", { name }).filter({ visible: true }).first().tap()
  await box(page).or(talk(page)).first().waitFor()
  await page.waitForTimeout(SWAP_MS)
  if (name !== GROUP && voice !== (await talk(page).isVisible())) throw new Error("dictation is not as asked")
  return page
}

async function toKeys(page: Page): Promise<void> {
  if (await talk(page).isVisible()) await talk(page).tap()
  else await box(page).tap()
  await page.waitForFunction(() => document.activeElement?.matches('[data-tp-part="composer-input"]'))
}

const submit = (page: Page) => page.locator("form[data-composer] button[type=submit]").filter({ visible: true }).first()
const press = (page: Page, way: Way) => (way === "Send" ? submit(page).tap() : page.keyboard.press("Enter"))
const forget = (page: Page) => page.evaluate(() => void Reflect.get(window, "walkLeft").splice(0))
const left = (page: Page) => page.evaluate(() => Reflect.get(window, "walkLeft") as string[])

async function keeps(page: Page, what: string, way: Way, act?: () => Promise<unknown>): Promise<void> {
  await forget(page)
  await press(page, way)
  await act?.()
  await page.waitForTimeout(SWAP_MS)
  const gone = await left(page)
  const held = await inBox(page)
  const words = held ? await box(page).inputValue() : ""
  check(`${what}, ${way === "Send" ? "the Send button" : "the keyboard's return key"}: the keyboard stays`, held && words === "" && gone.length === 0, { held, words, gone })
  if (!held) await toKeys(page)
}

const turn = (page: Page, taskId: string, working: boolean) =>
  demo(page, "push", "live.update", { taskId, tabId: "tab-1", live: { working, text: working ? "Writing" : "", settled: working ? "" : "Written", tool: null, ask: null, error: null, compacting: false, mode: "default" } })

type Scene = (open: (name: string) => Promise<Page>, voice: boolean) => Promise<void>

const sending =
  (name: string, what: string, taskId?: string): Scene =>
  async (open) => {
    const page = await open(name)
    check(`${what}: opening it leaves the keyboard down`, !(await inBox(page)))
    await toKeys(page)
    for (const way of ["Send", "return"] as const)
      for (const nth of ["one message", "the next"]) {
        await page.keyboard.type(nth)
        await keeps(page, `${what}, ${nth}`, way, async () => {
          if (!taskId) return
          await turn(page, taskId, true)
          await page.waitForTimeout(SWAP_MS)
          await turn(page, taskId, false)
        })
      }
  }

const SCENES: Record<string, Scene> = {
  rest: sending(REST, "a bot at rest", "B-YUZU"),
  working: sending(WORKING, "a working bot"),
  session: sending(SESSION, "a session"),
  group: sending(GROUP, "a group"),
  async slow(open) {
    const page = await open(REST)
    await toKeys(page)
    await page.keyboard.type("a slow send")
    await demo(page, "load", "hold")
    await keeps(page, "a send that takes long", "Send", () => page.waitForTimeout(SWAP_MS))
    await page.keyboard.type("half")
    await demo(page, "load", "live")
    await page.waitForTimeout(SWAP_MS)
    check("words typed before it arrived are still there", (await box(page).inputValue()) === "half" && (await inBox(page)))
    for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace")
    await page.waitForTimeout(SWAP_MS)
    check("and taking them out again leaves the keyboard up", await inBox(page), await left(page))
  },
  async file(open) {
    const page = await open(REST)
    await demo(page, "put", "attachment.put", { path: "/tmp/demo/cat.png", kind: "image" })
    if (engine.name() === "chromium") await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).first().tap()
    await page.locator("input[type=file]").first().setInputFiles({ name: "cat.png", mimeType: "image/png", buffer: PNG })
    await page.locator('[data-tp-part="composer-attachments"]').filter({ visible: true }).waitFor()
    await toKeys(page)
    await page.keyboard.type("look at this")
    await keeps(page, "a message with a picture", "Send")
  },
  async quote(open) {
    const page = await open(GROUP)
    await page.locator("[data-msg='2.2']").filter({ visible: true }).first().dispatchEvent("contextmenu")
    await page.getByText("Reply", { exact: true }).filter({ visible: true }).first().tap()
    await page.locator("[data-group-replying]").waitFor()
    await toKeys(page)
    for (const way of ["Send", "return"] as const) {
      await page.keyboard.type("to this one")
      await keeps(page, way === "Send" ? "a reply to one message" : "the message after it", way)
    }
  },
  async stop(open) {
    for (const words of ["", "wait"]) {
      const page = await open(WORKING)
      await toKeys(page)
      await page.keyboard.type(words)
      await forget(page)
      await button(page, /^Stop$/).tap()
      await page.waitForTimeout(SWAP_MS)
      check(`Stop${words && " beside words"} leaves the keyboard up`, await inBox(page), await left(page))
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.waitForTimeout(SWAP_MS)
      check("and putting it away after that works", !(await inBox(page)))
    }
  },
  async draft(open) {
    const page = await open(REST)
    await toKeys(page)
    await page.keyboard.type("left from before")
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await box(page).tap()
    await keeps(page, "words left from before", "Send")
  },
  async away(open, voice) {
    const page = await open(REST)
    await toKeys(page)
    await page.keyboard.type("one message")
    await keeps(page, "before putting it away", "Send")
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.waitForTimeout(SWAP_MS)
    check("putting the keyboard away leaves it down", !(await inBox(page)))
    check(`and shows the ${voice ? "talk button" : "box"}`, await (voice ? talk(page) : box(page)).isVisible())
  },
  async spoken(open, voice) {
    if (!voice) return
    const page = await open(REST)
    const at = await talk(page).boundingBox()
    if (!at) throw new Error("no talk button")
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(1200)
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector<HTMLTextAreaElement>('[data-tp-part="composer-input"]')?.value.includes("spoken words"))
    await press(page, "Send")
    await talk(page).waitFor().catch(() => {})
    check("a spoken message goes back to the talk button", await talk(page).isVisible())
  },
}

const site = await openWebSite(process.env.ROVE_PHONE_KEYBOARD_URL)
const browser = await engine.launch()
for (const voice of [true, false])
  for (const [name, scene] of matching(Object.entries(SCENES), process.argv[2], ([name], asked) => name === asked)) {
    console.log(`\n${name}, dictation ${voice ? "on" : "off"}`)
    let page: Page | undefined
    try {
      await scene(async (who) => (page = await open(browser, site.origin, who, voice)), voice)
    } catch (err) {
      check(`${name} ran to its end`, false, whereStopped(err))
      if (process.env.ROVE_SHOTS) await page?.screenshot({ path: `${process.env.ROVE_SHOTS}/keyboard-${name}.png` })
    }
    await page?.context().close()
  }
await browser.close()
site.close()
console.log(failures.length ? `phone keyboard: ${failures.length} failed` : "phone keyboard: ok")
process.exit(failures.length ? 1 : 0)
