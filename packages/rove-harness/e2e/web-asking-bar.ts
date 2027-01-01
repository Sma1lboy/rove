import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { whereStopped } from "./browser.ts"
import { tellCrashes } from "./crash/why-stuck.ts"
import { step } from "./steps.ts"
import { openWebSite, siteFile } from "./web-site.ts"

const HEIGHT = 844
const SAFE = { top: 47, bottom: 34 }
const ASKS = "Verify refund webhook signatures"

const shown = (page: Page) =>
  page.evaluate(() => {
    const box = (css: string) =>
      [...document.querySelectorAll(css)].find((el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0)?.getBoundingClientRect()
    return {
      bar: box("[data-phone-tabs]")?.top ?? null,
      app: box(".app")?.bottom ?? null,
      keys: box(".term-keys")?.top ?? null,
      keysEnd: box(".term-keys")?.bottom ?? null,
      field: box('.app > main form[data-composer]')?.bottom ?? null,
    }
  })

export async function askingBar(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: 390, height: HEIGHT }, hasTouch: true, isMobile: true })
  await context.route("**/*.css", async (route) => {
    const got = await siteFile(route)
    const body = (await got.text()).replace(/env\(safe-area-inset-(top|bottom)[^)]*\)/g, (_, side: "top" | "bottom") => `${SAFE[side]}px`)
    await route.fulfill({ response: got, body })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const shoot = (at: string) => shots && page.screenshot({ path: `${shots}/${at}.png` })
  const BAR = HEIGHT - SAFE.bottom - 56
  const barOn = async (where: string) => {
    step()
    await page.waitForTimeout(400)
    const now = await shown(page)
    await shoot(where)
    console.log(`${now.bar === BAR ? "✓" : "✗"} ${where}: ${JSON.stringify(now)}`)
    if (now.bar !== BAR) failures.push(`with a session that asks last opened, ${where}: the bottom bar is at ${now.bar}, not ${BAR}`)
  }
  const tab = (id: string) => page.evaluate((id) => document.querySelector<HTMLElement>(`[data-phone-tabs] [data-tab="${id}"]`)?.click(), id)
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.getByText(ASKS).filter({ visible: true }).first().tap()
    await page.getByRole("button", { name: /^Views: / }).filter({ visible: true }).first().tap()
    await page.getByText("Chat", { exact: true }).last().tap()
    await page.locator(".term-keys").filter({ visible: true }).waitFor()
    await page.waitForTimeout(400)
    step()
    const chat = await shown(page)
    await shoot("chat")
    console.log(`  chat: ${JSON.stringify(chat)}`)
    if (chat.bar !== null) failures.push("the chat that asks shows the bottom bar over its keys")
    if (chat.keysEnd === null || chat.keysEnd > HEIGHT || chat.field === null || chat.keys === null || chat.field > chat.keys) failures.push(`the keys under the question have no room: ${JSON.stringify(chat)}`)
    if ((chat.keysEnd ?? 0) - (chat.keys ?? 0) !== 56) failures.push(`the keys take ${(chat.keysEnd ?? 0) - (chat.keys ?? 0)}px, not the bar's 56`)
    await page.locator('[data-nav="back"]').filter({ visible: true }).first().tap()
    await barOn("list")
    for (const id of ["inbox", "bots", "more", "new", "sessions"]) {
      await tab(id)
      await barOn(id)
    }
  } catch (err) {
    failures.push(`a session that asks: ${whereStopped(err)}`)
  }
  await context.close()
  return failures
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
  const browser = tellCrashes(await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch())
  const failures = await askingBar(browser, site.origin, process.env.ROVE_ASKING_BAR_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "asking bar: ok")
  process.exit(failures.length ? 1 : 0)
}
