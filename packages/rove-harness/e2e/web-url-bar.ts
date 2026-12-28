import type { Browser } from "@playwright/test"
import { step } from "./steps.ts"

const STEP_MS = 10_000
const SLOW_MS = 1200
const WAYS = {
  "a page that can be shown": { reachable: true, frameable: true },
  "a page that refuses to be shown": { reachable: true, frameable: false },
  "a page nobody answers for": "fail",
  "a connection lost while waiting": "drop",
} as const

export async function urlBar(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const [what, answer] of Object.entries(WAYS)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const fail = (text: string) => failures.push(`phone browser, ${what}: ${text}`)
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByText("Add retry backoff").first().tap()
      await page.locator("[data-nav]").filter({ visible: true }).last().tap()
      await page.getByRole("button", { name: "Browser", exact: true }).filter({ visible: true }).first().tap()
      const address = page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
      await address.fill("https://example.com/")
      await page.evaluate((answer) => {
        const demo = Reflect.get(window, "__roveDemo")
        demo.put("browser.probe", typeof answer === "string" ? { reachable: true, frameable: true } : answer)
        demo.load.set("hold")
        const seen: string[] = []
        Reflect.set(window, "__urlBar", seen)
        const look = () => {
          const bar = document.querySelector("[data-browser-tools]")
          if (bar) {
            const { top, bottom } = bar.getBoundingClientRect()
            const now = `${Math.round(top)}-${Math.round(bottom)}`
            if (seen.at(-1) !== now) seen.push(now)
          }
          requestAnimationFrame(look)
        }
        look()
      }, answer)
      if (shots) await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
      await address.press("Enter")
      const reload = page.locator("[data-browser-tools]").getByRole("button", { name: "Reload", exact: true })
      await reload.waitFor()
      await page.waitForTimeout(SLOW_MS)
      if (await reload.isEnabled()) fail("Reload was on before the answer, so nothing was held back")
      if (shots) await page.screenshot({ path: `${shots}/${Object.keys(WAYS).indexOf(what)}-waiting.png` })
      if (answer === "drop") {
        await page.evaluate(() => Reflect.get(window, "__roveDemo").drop())
        await page.waitForTimeout(SLOW_MS)
      }
      await page.evaluate((mode) => Reflect.get(window, "__roveDemo").load.set(mode), answer === "fail" ? "fail" : "live")
      if (typeof answer === "object" && !answer.frameable) await page.locator("[data-browser-error]").waitFor()
      else await page.locator("iframe[src^='https://example.com']").waitFor({ state: "attached" })
      await page.waitForTimeout(300)
      if (shots) await page.screenshot({ path: `${shots}/${Object.keys(WAYS).indexOf(what)}-answered.png` })
      const seen = await page.evaluate(() => Reflect.get(window, "__urlBar") as string[])
      if (seen.length !== 1 || Number(seen[0]?.split("-")[1]) < 840) fail(`its buttons were at ${seen.join(", then ")} of 844`)
      step()
    } catch (err) {
      fail(String(err).split("\n")[0] ?? "")
    }
    await context.close()
  }
  failures.push(...(await notAnAddress(browser, origin, shots)))
  return failures
}

async function notAnAddress(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const phone of [false, true]) {
    const where = `${phone ? "phone" : "desktop"} browser, words in the address bar`
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByText("Add retry backoff").first().click()
      if (phone) await page.locator("[data-nav]").filter({ visible: true }).last().tap()
      await page.getByRole("button", { name: "Browser", exact: true }).filter({ visible: true }).first().click()
      const address = page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
      await page.evaluate(() => Reflect.get(window, "__roveDemo").put("browser.probe", { reachable: true, frameable: true }))
      await address.fill("https://example.com/")
      await address.press("Enter")
      await page.locator("iframe[src^='https://example.com']").waitFor({ state: "attached" })
      await address.fill("how do I test this")
      await address.press("Enter")
      const said = page.getByRole("alert").filter({ hasText: "That is not a web address", visible: true })
      await said.waitFor()
      if (shots) await page.screenshot({ path: `${shots}/words-${phone ? "phone" : "desktop"}.png` })
      if (!(await page.locator("iframe[src^='https://example.com']").count())) failures.push(`${where}: the page that was open is gone`)
      await address.fill("https://example.com/a")
      await said.waitFor({ state: "hidden" })
      step()
    } catch (err) {
      failures.push(`${where}: ${String(err).split("\n")[0]}`)
    }
    await context.close()
  }
  return failures
}
