import { mkdtemp, readFile, realpath } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { type Browser, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { say, seedAway, stopHome } from "./away/fixture.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const NAME = process.argv[2] ?? "here"
const engines = (process.argv[3] ?? "chromium,webkit").split(",").map((n) => (n === "webkit" ? webkit : chromium))
const FLOW = "```mermaid\nflowchart TD\n  A[Start] --> B[Check the order]\n  B --> C[Done]\n```"
const BROKEN = "```mermaid\nflowchart TD\n  A[Start --> B\n```"
const root = await realpath(await mkdtemp(join(tmpdir(), PREFIX)))
claim(root)
const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
const a = await seedAway(root, join(REPO, "packages/rove"), version)
const session = a.chats.get("Page the audit log")!
const bot = a.chats.get("Alfred")!
const words = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of the answer.`).join("\n\n")
for (const chat of [session, bot]) await say(chat, "assistant", `${words}\n\n${FLOW}\n\n${BROKEN}\n\nThe end.`)
const bridge = await startBridge(a.home)

function watch() {
  const log: string[] = []
  const events: string[] = []
  Reflect.set(window, "__log", log)
  Reflect.set(window, "__events", events)
  Reflect.set(window, "__kept", sessionStorage.getItem("rove.web.chatPlace"))
  let was = ""
  const at = () => Math.round(performance.now())
  const look = () => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-tp-part="transcript-thread"]')].find((e) => e.clientHeight)
    const now = el
      ? `top ${Math.round(el.scrollTop)} end ${el.scrollHeight - el.clientHeight} blocks ${[...el.querySelectorAll("[data-md-diagram]")].map((b) => `${b.getAttribute("data-md-diagram")}:${Math.round(b.getBoundingClientRect().height)}`)}`
      : `threads ${document.querySelectorAll('[data-tp-part="transcript-thread"]').length}, none on screen`
    if (now !== was) log.push(`${at()} ${now}`)
    was = now
    requestAnimationFrame(look)
  }
  look()
  for (const type of ["pointerdown", "pointerup", "touchstart", "touchmove", "wheel", "keydown", "scroll"])
    addEventListener(type, (e) => {
      const el = e.target as HTMLElement
      if (type !== "scroll") events.push(`${at()} ${type}`)
      else if (el.dataset?.tpPart === "transcript-thread") events.push(`${at()} scroll ${Math.round(el.scrollTop)}/${el.scrollHeight - el.clientHeight}`)
    }, { capture: true, passive: true })
}

async function open(browser: Browser, engine: string, phone: boolean, what: "session" | "bot", round: string) {
  const id = what === "bot" ? bot.taskId : session.taskId
  const context = await browser.newContext(
    phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } },
  )
  try {
    if (phone)
      await context.addInitScript(() => {
        const real = window.matchMedia.bind(window)
        window.matchMedia = (query) => real(query.includes("pointer: coarse") ? "all" : query)
      })
    await context.addInitScript(
      ([id, phone]) => {
        if (window !== window.top || localStorage.getItem("rove.web.phoneView") || !phone) return
        localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" }))
      },
      [id, phone] as const,
    )
    await context.addInitScript(watch)
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    await page.goto(bridge.url)
    for (const step of ["first", "reload"]) {
      if (step !== "first") await page.reload()
      const shown = page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first()
      const row = page.locator(phone ? `[data-row="${id}"]` : `[data-rail-body] [data-row="${id}"]`).filter({ visible: true }).first()
      await Promise.race([shown.waitFor(), row.waitFor()])
      await page.waitForTimeout(800)
      let picked = "it opened by itself"
      if (!(await shown.isVisible())) {
        picked = "row"
        await (phone ? row.tap() : row.click())
        if (!(await shown.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
          picked = "row, then the chat button"
          await page.locator("button:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first().click()
        }
      }
      await shown.locator('[data-md-diagram="drawn"] img').first().waitFor()
      await shown.locator('[data-md-diagram="failed"]').first().waitFor()
      await page.waitForTimeout(1200)
      const saw = await page.evaluate(() => {
        const all = window as unknown as Record<string, unknown>
        const log = all.__log as string[]
        const el = [...document.querySelectorAll<HTMLElement>('[data-tp-part="transcript-thread"]')].find((e) => e.clientHeight)!
        return { open: log.find((l) => / top /.test(l)), end: `${Math.round(el.scrollTop)}/${el.scrollHeight - el.clientHeight}`, log, pins: all.__pins ?? [], events: all.__events, keptAtStart: all.__kept }
      })
      console.log(`SAW ${JSON.stringify({ version: NAME, round, engine, width: phone ? "phone" : "desktop", what, step, picked, ...saw })}`)
    }
  } catch (err) {
    console.log(`BAD ${JSON.stringify({ version: NAME, round, engine, width: phone ? "phone" : "desktop", what, err: String(err).split("\n")[0] })}`)
  }
  await context.close().catch(() => {})
}

async function round(n: string) {
  await Promise.all(
    engines.map(async (engine) => {
      for (const [phone, what] of [[true, "session"], [true, "bot"]] as const) {
        const browser = await engine.launch()
        const late = (ms: number, word: string) => new Promise<string>((done) => setTimeout(() => done(word), ms))
        const how = await Promise.race([open(browser, engine.name(), phone, what, n).then(() => "ok"), late(60_000, "late")])
        if (how === "late") console.log(`BAD ${JSON.stringify({ version: NAME, round: n, engine: engine.name(), width: "phone", what, err: "no answer in 60 s" })}`)
        await Promise.race([browser.close().catch(() => {}), late(10_000, "late")])
      }
    }),
  )
}

console.log("READY")
for await (const line of createInterface({ input: process.stdin })) {
  if (line === "stop") break
  await round(line)
  console.log("DONE")
}
await stopBridge(bridge)
stopHome(a.home)
await release(root, false)
process.exit(0)
