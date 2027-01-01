import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { whereStopped } from "./browser.ts"
import { tellCrashes } from "./crash/why-stuck.ts"
import { step } from "./steps.ts"
import { openWebSite, siteFile } from "./web-site.ts"
import { drag, finger, until } from "./web-swipe-breaks.ts"

const WIDTH = 390
const HEIGHT = 844
const SAFE = { top: 47, bottom: 34 }
const INSET = 4
const FILE = "settings.json"
const LINK = `[${FILE}](rove://file//work/payments-api/${FILE})`
const SITE = "https://example.com/"
const SPACE = "Open “Release board” for this session"
const LINKED = ["look at how refund webhooks are handled.", "Three to start with."]

const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const words = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first()
const composer = '.app > main [data-tp-part="composer-toolbar"]'
const still = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )

const measure = (page: Page) =>
  page.evaluate((css) => {
    const box = (pick: string) =>
      [...document.querySelectorAll(pick)].find((el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0)?.getBoundingClientRect()
    return {
      bar: box("[data-phone-tabs]")?.top ?? null,
      page: box(".app > main")?.bottom ?? 0,
      tools: box("[data-browser-tools] button")?.bottom ?? null,
      space: box("[data-space-seen]")?.bottom ?? null,
      composer: box(css)?.bottom ?? null,
    }
  }, composer)

const watchBack = (page: Page) =>
  page.evaluate((css) => {
    const seen: string[] = []
    Reflect.set(window, "backFrames", seen)
    const until = performance.now() + 1_500
    const look = () => {
      const shown = [...document.querySelectorAll(css)].find((el) => el.getClientRects().length > 0)
      if (shown) {
        const bar = document.querySelector("[data-phone-tabs]")?.getBoundingClientRect().top
        seen.push(`composer ${Math.round(shown.getBoundingClientRect().bottom)}, bar ${bar === undefined ? "none" : Math.round(bar)}`)
      }
      if (performance.now() < until) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, composer)
const frames = (page: Page) => page.evaluate(() => [...new Set(Reflect.get(window, "backFrames") as string[])])

const menuPick = async (page: Page, button: string, ...names: string[]) => {
  await seen(page, button).first().tap()
  for (const name of names) await seen(page, "dialog[open]").getByText(name, { exact: true }).first().tap()
}
const openFile = async (page: Page) => {
  await seen(page, `.app > main button[title$="/${FILE}"]`).last().tap({ position: { x: 8, y: 14 } })
  await seen(page, '[data-nav="browser-menu"]').waitFor()
}
const reachSites = (page: Page) => page.evaluate(() => Reflect.get(window, "__roveDemo").put("browser.probe", { reachable: true, frameable: true }))
const visitSite = async (page: Page) => {
  await reachSites(page)
  const address = page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
  await address.fill(SITE)
  await address.press("Enter")
  await page.locator("[data-browser-tools] button[aria-label='Reload']:enabled").waitFor()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}
const diffFromFile = async (page: Page) => {
  await openFile(page)
  await menuPick(page, '[data-nav="browser-menu"]', "Views", "Diff")
  await seen(page, 'section[data-kind="diff"]').waitFor()
}

const SHOWN = "shown "
const tapShown = (name: string, shows: (page: Page) => Promise<unknown>) => async (page: Page) => {
  const button = seen(page, '[data-tp-part="shown-page"]').filter({ hasText: name })
  const box = await button.boundingBox()
  if (!box || box.height < 43.99) throw new Error(`the button for ${name} is ${box?.height} px high`)
  await reachSites(page)
  await button.tap()
  await shows(page)
}
const shownPage = tapShown("index.html", async (page) => {
  await seen(page, '[data-nav="browser-menu"]').waitFor()
  await until(async () => (await Promise.all(page.frames().map((frame) => frame.getByText("Corner Bakery").count().catch(() => 0)))).some(Boolean), 5_000).then((ok) => {
    if (!ok) throw new Error("the page an agent opened is not drawn")
  })
})
const shownAddress = tapShown("example.com", (page) => page.locator(`iframe[src="${SITE}"]`).filter({ visible: true }).waitFor())
const shownDiff = tapShown("changes", (page) => seen(page, 'section[data-kind="diff"]').waitFor())

interface Chat {
  readonly name: string
  readonly row: string
  readonly opens: Readonly<Record<string, (page: Page) => Promise<unknown>>>
}
const CHATS: readonly Chat[] = [
  {
    name: "bot",
    row: "Yuzu",
    opens: {
      browser: async (page) => {
        await menuPick(page, '[data-nav="bot-more"]', "Browser")
        await visitSite(page)
      },
      files: (page) => seen(page, '[data-nav="bot-files"]').tap(),
      file: openFile,
      diff: diffFromFile,
      space: (page) => menuPick(page, '[data-nav="bot-more"]', SPACE),
      [`${SHOWN}page`]: shownPage,
      [`${SHOWN}address`]: shownAddress,
    },
  },
  { name: "group", row: "Release planning", opens: { file: openFile, [`${SHOWN}page`]: shownPage } },
  {
    name: "session",
    row: "Bump stripe SDK to 19",
    opens: {
      browser: async (page) => {
        await menuPick(page, '[data-nav="view"]', "Browser")
        await visitSite(page)
      },
      files: (page) => menuPick(page, '[data-nav="view"]', "Files"),
      file: openFile,
      diff: (page) => menuPick(page, '[data-nav="view"]', "Diff"),
      space: (page) => menuPick(page, '[data-nav="spaces"]', SPACE),
      [`${SHOWN}page`]: shownPage,
      [`${SHOWN}address`]: shownAddress,
      [`${SHOWN}changes`]: shownDiff,
    },
  },
]
type Way = "button" | "swipe" | "system"
const goBack: Record<Way, (page: Page) => Promise<unknown>> = {
  button: (page) => seen(page, '[data-nav="back"]').last().tap(),
  swipe: async (page) => {
    await drag(page, 260)
    await finger(page, "touchend")
  },
  system: (page) => page.evaluate(() => history.back()),
}

export async function insideChat(browser: Browser, origin: string, full = false, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const engine = browser.browserType().name()
  const only = process.env.ROVE_INSIDE_CHAT_ONLY ?? ""
  for (const colorScheme of full ? (["light", "dark"] as const) : (["light"] as const))
    for (const chat of CHATS)
      for (const [what, open] of Object.entries(chat.opens))
        for (const way of full && colorScheme === "light" ? (["button", "swipe", "system"] as const) : (["button"] as const)) {
          const name = `${engine} ${colorScheme}: ${what} in a ${chat.name}'s chat, back by ${way}`
          if (!name.includes(only)) continue
          step()
          const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, colorScheme })
          await context.route(SITE, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Demo page</h1>" }))
          await context.route("**/*.css", async (route) => {
            const got = await siteFile(route)
            const css = (await got.text()).replace(/env\(safe-area-inset-(top|bottom)[^)]*\)/g, (_, side: "top" | "bottom") => `${SAFE[side]}px`)
            await route.fulfill({ response: got, body: css })
          })
          await context.route("**/*.js", async (route) => {
            const got = await siteFile(route)
            const body = LINKED.reduce((all, said) => all.replaceAll(said, `${said} ${LINK}`), (await got.text()).replaceAll("我得先知道你在哪。", `我得先知道你在哪。 ${LINK}`))
            await route.fulfill({ response: got, body })
          })
          const page = await context.newPage()
          page.setDefaultTimeout(6_000)
          const wrong: string[] = []
          const shoot = (at: string) => shots && way === "button" && page.screenshot({ path: `${shots}/${colorScheme}-${chat.name}-${what.replace(" ", "-")}-${at}.png` })
          try {
            await page.goto(`${origin}/demo.html?bots${what.startsWith(SHOWN) ? "&shown" : ""}`)
            await words(page, chat.row).tap()
            await seen(page, composer).first().waitFor()
            await still(page)
            const before = await measure(page)
            if (before.bar !== HEIGHT - SAFE.bottom - 56) wrong.push(`the chat's bar is at ${before.bar}`)
            await open(page)
            await until(async () => (await measure(page)).composer === null, 3_000)
            if (what === "space") await seen(page, "[data-space-seen]").first().waitFor()
            await still(page)
            await page.waitForTimeout(300)
            const inside = await measure(page)
            await shoot("open")
            if (inside.bar !== null) wrong.push("the bottom bar still shows")
            const ends = what === "space" ? HEIGHT : HEIGHT - SAFE.bottom
            if (inside.page !== ends) wrong.push(`the page ends at ${inside.page}, not ${ends}`)
            if (what === "space" && inside.space !== HEIGHT - SAFE.bottom) wrong.push(`the space ends at ${inside.space}`)
            if (what === "browser" && inside.tools !== HEIGHT - SAFE.bottom - INSET) wrong.push(`the Browser's buttons end at ${inside.tools}`)
            await watchBack(page)
            await goBack[way](page)
            if (!(await until(async () => (await measure(page)).composer !== null, 4_000))) wrong.push("Back did not return to the chat")
            await page.waitForTimeout(900)
            const after = await measure(page)
            await shoot("back")
            if (JSON.stringify(after) !== JSON.stringify(before)) wrong.push(`the chat came back as ${JSON.stringify(after)}, not ${JSON.stringify(before)}`)
            const drawn = await frames(page)
            if (drawn.length !== 1) wrong.push(`the chat moved on the way back: ${drawn.join(" | ")}`)
          } catch (err) {
            wrong.push(whereStopped(err))
            await shoot("stopped")
          }
          console.log(`${wrong.length ? "✗" : "✓"} ${name}${wrong.length ? `: ${wrong.join("; ")}` : ""}`)
          failures.push(...wrong.map((one) => `${name}: ${one}`))
          await context.unrouteAll({ behavior: "ignoreErrors" })
          await context.close()
        }
  return failures
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
  const browser = tellCrashes(await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch())
  const failures = await insideChat(browser, site.origin, true, process.env.ROVE_INSIDE_CHAT_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? `inside a chat: ${failures.length} failed` : "inside a chat: ok")
  process.exit(failures.length ? 1 : 0)
}
