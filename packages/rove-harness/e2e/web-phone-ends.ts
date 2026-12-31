import type { Browser, Page } from "@playwright/test"

const STEP_MS = 10_000
const WIDTH = 390

const settled = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )

export async function phoneEnds(browser: Browser, origin: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, hasTouch: true })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const lastRow = (id: string, title: string) =>
    page.evaluate(
      ([id, title]) => {
        const heading = [...document.querySelectorAll("h1")].find((el) => el.textContent === title && el.offsetParent)
        const list = heading?.closest<HTMLElement>(".overflow-y-auto")
        const bar = document.querySelector(`[data-phone-tabs]:has([data-tab="${id}"][aria-current="page"])`)
        if (!list?.lastElementChild || !bar) return null
        list.scrollTop = 0
        const content = list.lastElementChild.getBoundingClientRect().bottom - list.getBoundingClientRect().top
        list.scrollTop = list.scrollHeight
        const under = list.lastElementChild.getBoundingClientRect().bottom - bar.getBoundingClientRect().top
        return { content: Math.ceil(content), under: Math.round(under) }
      },
      [id, title] as const,
    )
  try {
    await page.goto(`${origin}/demo.html?bots`)
    for (const [id, title, late] of [
      ["more", "More", "Release board"],
      ["inbox", "Inbox", "Document idempotency keys"],
    ] as const) {
      await page.setViewportSize({ width: WIDTH, height: 844 })
      await page.locator(`[data-phone-tabs] [data-tab="${id}"]`).tap()
      await page.locator("h1", { hasText: title }).filter({ visible: true }).waitFor()
      await page.getByRole("button", { name: late }).filter({ visible: true }).first().waitFor()
      await settled(page)
      const content = (await lastRow(id, title))?.content
      if (!content) {
        failures.push(`${title}: no list to scroll`)
        continue
      }
      for (const spare of [8, 24, 40]) {
        await page.setViewportSize({ width: WIDTH, height: content + spare })
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        const under = (await lastRow(id, title))?.under
        if (under === undefined || under > 0)
          failures.push(`${title}, scrolled to its end in a ${content + spare}px window: ${under}px of the last row is under the tab bar`)
      }
    }
  } finally {
    await context.close()
  }
  return failures
}

export async function terminalEnd(browser: Browser, origin: string): Promise<string[]> {
  const failures: string[] = []
  for (const up of [0, 3]) {
    const context = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    await page.addInitScript(() => {
      window.requestIdleCallback = () => 0
      window.cancelIdleCallback = () => {}
      localStorage.setItem("rove.phoneChatFirst", "0")
    })
    const frames = () =>
      page.evaluate(async () => {
        for (let n = 0; n < 6; n++) await new Promise(requestAnimationFrame)
      })
    const above = () => page.evaluate(() => Number(document.body.innerText.match(/scrolled (\d+)L/)?.[1] ?? 0))
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByText("Add pagination to invoices").filter({ visible: true }).first().tap()
      const host = page.locator("[data-stream]").filter({ visible: true }).first()
      const screen = host.locator(".xterm-screen")
      const height = async () => (await screen.boundingBox())?.height ?? 0
      const say = (text: string) =>
        host.evaluate(
          (el, data) => Reflect.get(window, "__roveDemo").push("term.data", { stream: el.getAttribute("data-stream"), data }),
          btoa(text),
        )
      await screen.waitFor()
      await settled(page)
      await say("\r\nline".repeat(40))
      await frames()
      if (up) {
        await screen.evaluate((el, deltaY) => el.dispatchEvent(new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true })), -20 * up)
        await page.waitForFunction(() => document.body.innerText.includes("scrolled "))
        await frames()
      }
      const [was, tall] = [await above(), await height()]
      if (up ? was === 0 : was !== 0) failures.push(`terminal, ${up} lines up: it starts ${was} lines up`)
      await host.evaluate((el) => el.style.setProperty("transform", "translateX(100vw)"))
      await frames()
      await page.setViewportSize({ width: WIDTH, height: 744 })
      await frames()
      await host.evaluate((el) => el.style.removeProperty("transform"))
      await frames()
      if ((await height()) >= tall) failures.push("terminal: it did not get shorter, so this proves nothing")
      const now = await above()
      if (now !== was) failures.push(`terminal, ${was} lines up, got shorter while it was off screen: now ${now} lines up`)
      await say("\r\nmore".repeat(4))
      await frames()
      const later = await above()
      if (later !== (was ? was + 4 : 0)) failures.push(`terminal, ${was} lines up, 4 new lines after that: now ${later} lines up`)
    } catch (err) {
      failures.push(`terminal, ${up} lines up: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
    }
    await context.close()
  }
  return failures
}
