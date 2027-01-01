import { mkdirSync, writeFileSync } from "node:fs"
import type { Browser, Page } from "@playwright/test"
import { engine, isChromium, whereStopped } from "./browser.ts"
import { expect } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const TASK = "B-ALFRED"
const film = process.env.ROVE_REPLY_FILM
const REPLY = [
  "Five parts are worth splitting out, in this order:",
  ...["sky", "range", "loadout", "map", "sounds", "compass"].map(
    (part, i) => `${i + 1}. **The ${part}** lives in \`${part}.ts\` and nothing else needs it, so it can ship alone and be tested alone.`,
  ),
].join("\n\n")
const MOST_PER_FRAME = 90
const LEAST_KEPT = 12

interface Frame {
  readonly at: number
  readonly shown: number
  readonly ink: number
  readonly box: number
  readonly tray: boolean
  readonly message: number
}

const live = (page: Page, change: Record<string, unknown>) =>
  page.evaluate(
    ([taskId, change]) => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      const now = { ...demo.liveOf(taskId, "tab-1"), ...(change as object) }
      demo.putLive(taskId, "tab-1", now)
      demo.push("live.update", { taskId, tabId: "tab-1", live: now, at: Date.now() })
    },
    [TASK, change] as const,
  )

const watch = (page: Page, message: string) =>
  page.evaluate((message) => {
    const frames: Frame[] = []
    Reflect.set(globalThis, "__frames", frames)
    const seen = (el: Element) => (el as HTMLElement).offsetParent !== null
    const look = () => {
      const reply = [...document.querySelectorAll('[data-tp-part="live-text"], [data-tp-part="entry"][data-role="assistant"]')]
        .filter((el) => seen(el) && el.textContent?.includes("Five parts"))
        .at(-1)
      let shown = 0
      let ink = 0
      const words = reply ? document.createTreeWalker(reply, NodeFilter.SHOW_TEXT) : null
      while (words?.nextNode()) {
        const size = words.currentNode.textContent?.trim().length ?? 0
        const on = words.currentNode.parentElement
        shown += size
        if (on && Number(getComputedStyle(on).opacity) > 0.5) ink += size
      }
      const box = [...document.querySelectorAll('[data-tp-part="composer"]')].find(seen)
      const thread = [...document.querySelectorAll('[data-tp-part="transcript-thread"]')].find(seen)
      frames.push({
        at: performance.now(),
        shown,
        ink,
        box: box?.getBoundingClientRect().height ?? 0,
        tray: !!box?.querySelector('[data-tp-part="composer-queue"] li'),
        message: thread?.textContent?.split(message).length ?? 1,
      })
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, message)

const frames = (page: Page) => page.evaluate(() => Reflect.get(globalThis, "__frames") as Frame[])

const pairs = <T>(all: readonly T[]) => all.slice(1).map((now, i) => [all[i] as T, now] as const)

async function open(browser: Browser, origin: string, message = "\u0000"): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
  await page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).first().waitFor()
  await live(page, {
    engine: "antigravity",
    takesMidTurn: "now",
    working: true,
    text: "",
    settled: "",
    tool: null,
    ask: null,
    followUpsWaiting: [],
    followUpsSent: [],
    took: [],
    progress: { startedAt: Date.now(), movedAt: Date.now(), phase: "writing" },
  })
  await page.waitForTimeout(500)
  await watch(page, message)
  return page
}

async function write(page: Page, upTo: number): Promise<void> {
  for (let end = 60; end < upTo; end += 60) {
    await live(page, { text: REPLY.slice(0, end) })
    await page.waitForTimeout(90)
  }
}

async function record(page: Page, name: string): Promise<() => Promise<void>> {
  if (!film || !isChromium(page)) return async () => {}
  const dir = `${film}/${name}`
  mkdirSync(dir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  cdp.on("Page.screencastFrame", (shot) => {
    writeFileSync(`${dir}/${Math.round((shot.metadata.timestamp ?? 0) * 1000)}.png`, Buffer.from(shot.data, "base64"))
    void cdp.send("Page.screencastFrameAck", { sessionId: shot.sessionId }).catch(() => {})
  })
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 })
  return async () => void (await cdp.send("Page.stopScreencast"))
}

const checks: Record<string, (browser: Browser, origin: string) => Promise<Page>> = {
  async "a reply stays readable and keeps its pace when its turn ends"(browser, origin) {
    const page = await open(browser, origin)
    const stop = await record(page, "turn-end")
    await write(page, REPLY.length * 0.9)
    await expect.poll(async () => (await frames(page)).at(-1)?.ink ?? 0, { intervals: [30] }).toBeGreaterThan(250)
    const before = (await frames(page)).at(-1) as Frame
    expect(before.shown).toBeLessThan(REPLY.length * 0.9)
    await live(page, { working: false, text: "", settled: REPLY, settledAt: Date.now(), progress: null })
    await page.waitForTimeout(250)
    await page.evaluate((text) => Reflect.get(globalThis, "__roveDemo").say("assistant", text), REPLY)
    await page.waitForTimeout(3000)
    await stop()
    const all = await frames(page)
    const lost = Math.max(...pairs(all).map(([was, now]) => was.ink - now.ink))
    const leapt = Math.max(...pairs(all).map(([was, now]) => now.shown - was.shown))
    console.log(`  ${all.length} frames; most letters that went out in one frame: ${lost}; most that came in: ${leapt}`)
    expect(lost).toBeLessThan(LEAST_KEPT)
    expect(leapt).toBeLessThan(MOST_PER_FRAME)
    expect(all.at(-1)?.ink).toBeGreaterThan(before.shown)
    return page
  },
  async "a message sent while the reply is written goes into the chat and leaves the box as it is"(browser, origin) {
    const message = "can we split them further"
    const page = await open(browser, origin, message)
    const stop = await record(page, "joined")
    await write(page, 240)
    const box = page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).first()
    await box.click()
    await page.keyboard.type(message)
    const from = (await frames(page)).length
    await page.keyboard.press("Enter")
    await expect(box).toHaveValue("")
    await page.waitForTimeout(300)
    const waiting = await page.evaluate((id) => Reflect.get(globalThis, "__roveDemo").liveOf(id, "tab-1").followUpsWaiting, TASK)
    expect(waiting.length).toBe(1)
    await live(page, { followUpsWaiting: [{ ...waiting[0], step: true }] })
    await page.waitForTimeout(300)
    await live(page, { followUpsWaiting: [{ ...waiting[0], step: true, taken: true, at: Date.now() }] })
    await page.waitForTimeout(300)
    await live(page, { followUpsWaiting: [], followUpsSent: [{ ...waiting[0], at: Date.now() }] })
    await page.waitForTimeout(600)
    await stop()
    const all = (await frames(page)).slice(from)
    const heights = [...new Set(all.map((one) => Math.round(one.box)))]
    console.log(`  ${all.length} frames; box heights ${heights.join(", ")}; frames with the tray ${all.filter((one) => one.tray).length}`)
    expect(all.some((one) => one.tray)).toBe(false)
    expect(heights.length).toBe(1)
    const drawn = all.slice(all.findIndex((one) => one.message > 1)).map((one) => one.message - 1)
    expect([...new Set(drawn)]).toEqual([1])
    return page
  },
}

const site = await openWebSite(process.env.ROVE_REPLY_URL)
const browser = await engine.launch()
const failures: string[] = []
for (const [name, check] of Object.entries(checks)) {
  try {
    const page = await check(browser, site.origin)
    await page.context().close()
    console.log(`✓ ${engine.name()}: ${name}`)
  } catch (err) {
    console.log(`✗ ${engine.name()}: ${name}: ${whereStopped(err)}`)
    failures.push(name)
  }
}
await browser.close()
site.close()
process.exit(failures.length ? 1 : 0)
