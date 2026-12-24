import type { Browser } from "@playwright/test"
import { isChromium, skipped, touching } from "./browser.ts"

const STEP_MS = 10_000

export async function groupPull(browser: Browser, origin: string): Promise<string[]> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const failures: string[] = []
  try {
    await page.goto(`${origin}/demo.html?bots&rich`)
    await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().tap()
    const chat = page.locator("[data-group-chat] [data-quote-to]").filter({ visible: true })
    const last = chat.locator("[data-msg]").last()
    await last.waitFor()
    const below = () => chat.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
    const frame = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const grow = () =>
      last
        .locator(".msg-tail")
        .evaluate((el) => el.append(Object.assign(document.createElement("p"), { textContent: "one more line" })))
    await page.waitForFunction(
      (el) => el && el.scrollHeight - el.scrollTop - el.clientHeight < 1,
      await chat.elementHandle(),
    )
    await grow()
    await frame()
    if ((await below()) > 1)
      failures.push(`group chat on a 390 phone: new text at the end is ${await below()}px out of view`)
    const touch = await touching(page)
    const scrolls = isChromium(page)
    if (!scrolls) skipped("a finger scrolling the group chat", "touch cannot scroll there; the walk scrolls by script while the finger moves")
    await touch("touchStart", { x: 200, y: 350 })
    for (let y = 356; y <= 470; y += 6) {
      await touch("touchMove", { x: 200, y })
      if (!scrolls)
        await chat.evaluate((el) => {
          el.scrollTop -= 6
        })
      await frame()
      await grow()
      await frame()
    }
    const before = await chat.evaluate((el) => el.scrollTop)
    await touch("touchEnd")
    await grow()
    await frame()
    const after = await chat.evaluate((el) => el.scrollTop)
    if ((await below()) < 300 || after > before + 1)
      failures.push(
        `group chat on a 390 phone: pulling up while a bot writes went back down (${before} to ${after}, ${await below()}px from the end)`,
      )
    await page
      .locator("[data-group-chat]")
      .getByRole("button", { name: /latest/i })
      .filter({ visible: true })
      .first()
      .tap()
    await page.waitForFunction(
      (el) => el && el.scrollHeight - el.scrollTop - el.clientHeight < 1,
      await chat.elementHandle(),
    )
    await grow()
    await frame()
    if ((await below()) > 1)
      failures.push("group chat on a 390 phone: after going back to the latest message, new text is not followed")
    const box = page.locator("[data-group-chat] [data-bot] textarea")
    await box.fill("a line\n".repeat(6))
    await frame()
    await box.evaluate((el) => Promise.all(el.getAnimations().map((grow) => grow.finished)))
    await frame()
    if ((await below()) > 1)
      failures.push(`group chat on a 390 phone: a taller message box covers ${await below()}px of the newest message`)
  } catch (err) {
    failures.push(`group chat on a 390 phone: ${String(err).split("\n")[0]}`)
  }
  await context.close()
  return failures
}
