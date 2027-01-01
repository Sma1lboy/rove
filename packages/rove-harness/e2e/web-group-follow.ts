import type { Browser } from "@playwright/test"

const STEP_MS = 10_000

export async function groupFollow(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const phone of [false, true]) {
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const where = phone ? "phone" : "desktop"
    const fail = (text: string) => failures.push(`group follow-up on ${where}: ${text}`)
    const press = (sel: string, nth = 0) => (phone ? page.locator(sel).nth(nth).tap() : page.locator(sel).nth(nth).click())
    const shot = async (step: string) => {
      if (!shots) return
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running")).catch(() => {})
      await page.screenshot({ path: `${shots}/follow-${where}-${step}.png` })
    }
    const card = (shop: string) =>
      page
        .waitForFunction(
          (shop) => {
            const drawer = [...document.querySelectorAll("dialog, [role=dialog]")].find((d) => d.textContent?.includes("#1"))
            return !!drawer && !!document.body.textContent?.includes(`${shop}/shop`) && !document.querySelector("[data-follow-up]")
          },
          shop,
          { timeout: STEP_MS },
        )
        .then(
          () => true,
          () => false,
        )
    try {
      await page.goto(`${origin}/demo.html?bots&archive`)
      const row = page.getByRole("button", { name: "Launch archive" }).filter({ visible: true }).first()
      await (phone ? row.tap() : row.click())
      await page.locator('[data-group-chat] [data-bot] [data-msg="60.1"]').waitFor()
      await press(phone ? "[data-group-title]" : "[data-group-side-toggle]")
      const links = '[data-board-item="a-1"] [data-sent]'
      await page.locator(links).nth(1).waitFor()
      await shot("links")
      for (const [nth, shop] of [
        [1, "agency"],
        [0, "client"],
      ] as const) {
        await press(links, nth)
        const told = page.locator("[data-follow-where]")
        if (await told.waitFor({ timeout: 2000 }).then(() => true, () => false)) {
          const text = await told.innerText()
          if (!text.includes(`/demo/${shop}/shop #1`)) fail(`the link for ${shop}/shop #1 described ${text}`)
          await page.locator("[data-follow-state]").waitFor()
          await shot(`told-${shop}`)
          await press("[data-follow-open]")
        }
        if (!(await card(shop))) fail(`card #1 of ${shop}/shop did not open on its own board`)
        await shot(`card-${shop}`)
        await page.keyboard.press("Escape")
        const back = page
          .locator("[data-sonner-toast][data-removed=false]")
          .getByRole("button", { name: "Back to Launch archive" })
        if (!(await back.waitFor().then(() => true, () => false))) {
          fail("nothing offered the way back to the group")
          break
        }
        await (phone ? back.tap() : back.click())
        await page.locator('[data-board-item="a-1"]').filter({ visible: true }).first().waitFor()
      }
      await shot("back")
    } catch (err) {
      fail(String(err).split("\n")[0] ?? "failed")
    }
    await context.close()
  }
  return failures
}
