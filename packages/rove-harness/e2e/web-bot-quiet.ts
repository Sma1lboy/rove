import type { Browser } from "@playwright/test"

const STEP_MS = 10_000

export async function botQuiet(browser: Browser, origin: string, width: number): Promise<string[]> {
  const failures: string[] = []
  const fail = (text: string) => failures.push(`quiet bot turns at ${width}: ${text}`)
  const phone = width < 560
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  try {
    await page.goto(`${origin}/demo.html?bots&long=30&quiet=60`)
    await page.getByText("payments-api").first().waitFor()
    await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().click()
    const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
    const rows = thread.locator('[data-tp-part="entry"]')
    await thread.getByText("Turn 30 done").waitFor()
    const painted = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const turns = () =>
      thread.evaluate((el) => [...(el.textContent ?? "").matchAll(/Turn (\d+) done/g)].map((m) => Number(m[1])))
    const leaked = () => thread.evaluate((el) => /\[quiet\]|Getting the lay of the repo|Look over the sessions/.test(el.textContent ?? ""))

    const below = () => thread.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
    const watchBelow = () =>
      thread.evaluate((el) => {
        const seen: number[] = []
        Reflect.set(window, "__quietBelow", seen)
        const tick = () => {
          seen.push(Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
          if (Reflect.get(window, "__quietBelow") === seen) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    const worstBelow = () =>
      page.evaluate(() => {
        const seen = Reflect.get(window, "__quietBelow") as number[]
        Reflect.set(window, "__quietBelow", null)
        return Math.max(...seen)
      })
    const live = async (part: "start" | "end") => {
      await page.evaluate((p) => Reflect.get(window, "__roveDemo").quiet(p), part)
      await painted()
    }

    await painted()
    await watchBelow()
    await live("start")
    const shownWhileRunning = await thread.getByText("Getting the lay of the repo").count()
    await live("end")
    await page.waitForTimeout(300)
    const jumped = await worstBelow()
    if (!shownWhileRunning) fail("a running turn nobody asked for was not shown while it ran")
    if (jumped > 2 || (await below()) > 2)
      fail(`at the newest message, a running quiet turn collapsing left the chat ${jumped}px above it`)
    if (await leaked()) fail("a finished quiet turn stayed in the chat")

    await thread.evaluate((el) => el.scrollBy(0, -Math.round(el.clientHeight / 2)))
    await painted()
    const held = await thread.evaluate((el) => {
      const top = el.getBoundingClientRect().top
      const row = [...el.querySelectorAll("[data-index]")].find((r) => r.getBoundingClientRect().top > top)
      return row?.getAttribute("data-index") ?? ""
    })
    const at = () =>
      thread.evaluate(
        (el, i) => Math.round(el.querySelector(`[data-index="${i}"]`)?.getBoundingClientRect().top ?? -1),
        held,
      )
    const before = await at()
    await live("start")
    await live("end")
    await page.waitForTimeout(300)
    const moved = Math.abs((await at()) - before)
    if (moved > 2) fail(`reading earlier, a quiet turn collapsing below moved the message being read ${moved}px`)

    const more = page.getByRole("button", { name: "Load earlier" })
    let slid = 0
    for (let step = 0; step < 40 && (await more.count()); step++) {
      const had = await rows.count()
      const reading = await rows.filter({ hasText: /Turn \d+/ }).first().elementHandle()
      await thread.evaluate((el) => el.scrollTo(0, 0))
      const top = await reading?.evaluate((el) => el.getBoundingClientRect().top)
      const grew = await page
        .waitForFunction(([sel, n]) => document.querySelectorAll(sel as string).length > (n as number), [
          '[data-tp-part="transcript-thread"] [data-tp-part="entry"]',
          had,
        ] as const)
        .then(
          () => true,
          () => false,
        )
      if (!grew) break
      await painted()
      const now = await reading?.evaluate((el) => el.getBoundingClientRect().top)
      slid = Math.max(slid, Math.abs((now ?? 0) - (top ?? 0)))
    }
    if (slid > 2) fail(`scrolling back: the message being read moved ${Math.round(slid)}px when earlier ones loaded`)
    const seen = await turns()
    if (seen.join() !== Array.from({ length: 30 }, (_, i) => i + 1).join())
      fail(`scrolled up past pages of quiet turns: turns shown were ${seen.join(",") || "none"}`)
    if (await leaked()) fail("scrolled up: a quiet turn showed")

    const hidden = await thread.evaluate((el) => {
      const chat = el.firstElementChild as HTMLElement
      const { paddingTop, paddingBottom } = getComputedStyle(el)
      const room = el.clientHeight - Number.parseFloat(paddingTop)
      chat.style.overflow = "clip"
      return [0.1, 0.5, 0.9].map((share) => {
        chat.style.height = `${room - Number.parseFloat(paddingBottom) * share}px`
        el.scrollTop = el.scrollHeight
        const end = el.getBoundingClientRect().bottom - Number.parseFloat(paddingBottom)
        return Math.round(chat.getBoundingClientRect().bottom - end)
      })
    })
    if (Math.max(...hidden) > 1)
      fail(`a chat about as tall as the window kept its end behind the composer: ${hidden.join(", ")}px`)
  } finally {
    await context.close()
  }
  return failures
}
