import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { whereStopped } from "./browser.ts"
import { tellCrashes } from "./crash/why-stuck.ts"
import { step } from "./steps.ts"
import { openWebSite, siteFile } from "./web-site.ts"
import { until } from "./web-swipe-breaks.ts"

const HEIGHT = 844
const KEYBOARD = 336
const SAFE = { top: 47, bottom: 34 }
const LONG = "http://localhost:8787/tactical/review/2026/crosshair-opt-in?theme=dark&round=3"
const SHORT = ":8787/…/crosshair-opt-in"
const REFUSES = "https://example.com/refuses"
const FILE = "settings.json"
const LINK = `[${FILE}](rove://file//work/payments-api/${FILE})`
const LINKED = ["look at how refund webhooks are handled.", "Three to start with.", "我得先知道你在哪。"]
const CHATS = { bot: "Yuzu", session: "Bump stripe SDK to 19", group: "Release planning" } as const
type Chat = keyof typeof CHATS

const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const field = (page: Page) => page.getByRole("textbox", { name: "Address" }).filter({ visible: true })
const settled = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )
const pick = async (page: Page, button: string, ...names: string[]) => {
  await seen(page, button).first().tap()
  for (const name of names) await seen(page, "dialog[open]").getByText(name, { exact: true }).first().tap()
  await until(async () => (await seen(page, "dialog[open]").count()) === 0, 3_000)
}
const openFile = async (page: Page) => {
  await seen(page, `.app > main button[title$="/${FILE}"]`).last().tap({ position: { x: 8, y: 14 } })
  await seen(page, '[data-nav="browser-menu"]').waitFor()
}
const openBrowser = async (page: Page, chat: Chat) => {
  if (chat === "bot") return pick(page, '[data-nav="bot-more"]', "Browser")
  if (chat === "session") return pick(page, '[data-nav="view"]', "Browser")
  await openFile(page)
  await pick(page, '[data-nav="browser-menu"]', "New tab")
}
const keyboard = (page: Page, up: boolean) =>
  page.evaluate((height) => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: height })
    window.visualViewport?.dispatchEvent(new Event("resize"))
  }, up ? HEIGHT - KEYBOARD : HEIGHT)
const go = async (page: Page, to: string) => {
  await field(page).tap()
  await field(page).fill(to)
  await field(page).press("Enter")
}
const probe = (page: Page, frameable: boolean) =>
  page.evaluate((frameable) => Reflect.get(window, "__roveDemo").put("browser.probe", { reachable: true, frameable }), frameable)

const look = (page: Page) =>
  page.evaluate(() => {
    const at = (css: string) => {
      const box = [...document.querySelectorAll<HTMLElement>(css)]
        .find((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getClientRects().length > 0)
        ?.getBoundingClientRect()
      return box && { left: Math.round(box.left), width: Math.round(box.width), top: box.top, height: box.height, bottom: box.bottom }
    }
    return {
      field: at('.app > main input[aria-label="Address"]'),
      back: at('.app > main [data-nav="back"]'),
      more: at('[data-nav="browser-menu"]'),
      cancel: at('.app > main [data-nav="close"]'),
      page: at('section[data-kind="browser"]'),
    }
  })
const watch = (page: Page) =>
  page.evaluate(() => {
    const places = new Set<string>()
    const widths = new Set<number>()
    Reflect.set(window, "rowSeen", { places, widths })
    const end = performance.now() + 600
    const frame = () => {
      const row = document.querySelector('.app > main input[aria-label="Address"]')?.getBoundingClientRect()
      const body = document.querySelector('section[data-kind="browser"]')?.getBoundingClientRect()
      if (row && body) {
        places.add(`${row.top}+${row.height}, page ${body.top}`)
        widths.add(Math.round(row.width))
      }
      if (performance.now() < end) requestAnimationFrame(frame)
    }
    frame()
  })
const watched = async (page: Page) => {
  await page.waitForTimeout(650)
  return page.evaluate(() => {
    const { places, widths } = Reflect.get(window, "rowSeen") as { places: Set<string>; widths: Set<number> }
    return { places: [...places], widths: widths.size }
  })
}

type Say = (ok: boolean, what: string) => void
async function walk(page: Page, chat: Chat, say: Say, shoot: (at: string) => Promise<unknown>): Promise<void> {
  await page.getByText(CHATS[chat], { exact: true }).filter({ visible: true }).first().tap()
  await seen(page, '.app > main [data-tp-part="composer-toolbar"]').first().waitFor()
  await settled(page)
  await openBrowser(page, chat)
  await field(page).waitFor()
  await settled(page)
  await shoot("blank")
  await probe(page, true)
  await go(page, "https://example.com/")
  await page.locator("iframe[src^='https://example.com']").filter({ visible: true }).waitFor()
  await page.locator("[data-browser-tools] button[aria-label='Reload']:enabled").waitFor()
  await settled(page)
  await shoot("page")
  await go(page, LONG)
  await page.waitForTimeout(600)
  await settled(page)
  await shoot("rest")

  const rest = await look(page)
  const said = await field(page).inputValue()
  say(said === SHORT, `at rest it says "${said}"`)
  say((await page.getByText(SHORT, { exact: true }).filter({ visible: true }).count()) === 0, "the address is there twice")
  say(!!rest.field && rest.field.top === rest.back?.top && rest.field.top === rest.more?.top, `not one row: ${JSON.stringify(rest)}`)
  say((rest.field?.height ?? 0) >= 44, `the field is ${rest.field?.height} high`)
  say((rest.page?.top ?? 99) - (rest.field?.bottom ?? 0) <= 16, `the page starts ${(rest.page?.top ?? 0) - (rest.field?.bottom ?? 0)} under the field`)
  say((await field(page).evaluate((el) => getComputedStyle(el).fontSize)) === "16px", "its text is not 16px")

  await watch(page)
  await field(page).tap()
  const opened = await watched(page)
  await keyboard(page, true)
  await page.waitForTimeout(100)
  await shoot("edit")
  say(opened.places.length === 1, `the row jumped when pressed: ${opened.places.join(" | ")}`)
  say(opened.widths > 2, "the field jumped to its width instead of growing")
  const edit = await look(page)
  say((edit.field?.width ?? 0) > (rest.field?.width ?? 0) + 40, `pressed, the field went from ${rest.field?.width} to ${edit.field?.width} wide`)
  say(!edit.back && !edit.more && !!edit.cancel, `pressed, beside the field: ${JSON.stringify(edit)}`)
  const picked = await field(page).evaluate((el) => {
    const { value, selectionStart, selectionEnd, inputMode } = el as HTMLInputElement
    return { value, start: el.scrollLeft === 0, all: selectionStart === 0 && selectionEnd === value.length, inputMode }
  })
  say(picked.value === LONG && picked.start && picked.all && picked.inputMode === "url", `pressed, it holds ${JSON.stringify(picked)}`)
  const under = await page.evaluate(
    (line) =>
      [...document.querySelectorAll(".app > main input, .app > main button")].filter(
        (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().bottom > line,
      ).length,
    HEIGHT - KEYBOARD,
  )
  say(under === 0, `${under} controls are under the keyboard`)

  await page.getByRole("button", { name: "Clear address" }).tap()
  const emptied = await field(page).evaluate((el) => (el as HTMLInputElement).value === "" && el === document.activeElement)
  say(emptied, "Clear did not empty the field and stay in it")
  await field(page).pressSequentially("nowhere")
  await watch(page)
  await seen(page, '.app > main [data-nav="close"]').tap()
  const closed = await watched(page)
  await keyboard(page, false)
  await page.waitForTimeout(100)
  say(closed.places.length === 1, `the row jumped when canceled: ${closed.places.join(" | ")}`)
  const again = await look(page)
  say(JSON.stringify(again) === JSON.stringify(rest), `canceled, the row is ${JSON.stringify(again)}, not ${JSON.stringify(rest)}`)
  say((await field(page).inputValue()) === SHORT, `canceled, it says "${await field(page).inputValue()}"`)

  await probe(page, false)
  await go(page, REFUSES)
  await seen(page, "[data-browser-error]").waitFor()
  await settled(page)
  await shoot("error")
  say((await field(page).inputValue()) === "example.com", `on an error it says "${await field(page).inputValue()}"`)
  await pick(page, '[data-nav="browser-menu"]', "New tab")
  say(await until(async () => (await field(page).inputValue()) === "", 3_000), "a new tab does not start empty")
  await pick(page, '[data-nav="browser-menu"]', "Open tabs", "example.com")
  say(await until(async () => (await field(page).inputValue()) === "example.com", 3_000), "Open tabs did not switch back to the other page")
  await seen(page, '.app > main [data-nav="back"]').tap()
  if (chat === "group") return
  await seen(page, '.app > main [data-tp-part="composer-toolbar"]').first().waitFor()
  await openFile(page)
  await settled(page)
  await shoot("file")
  say((await field(page).count()) === 0 && (await seen(page, ".app > main").innerText()).includes(FILE), "a file shows an address, or lost its name")
}

export async function phoneAddress(browser: Browser, origin: string, full = false, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const engine = browser.browserType().name()
  const looks = full ? ([[390, "light"], [390, "dark"], [360, "light"]] as const) : ([[390, "light"]] as const)
  for (const [width, colorScheme] of looks)
    for (const chat of Object.keys(CHATS) as Chat[]) {
      const name = `${engine} ${width} ${colorScheme}: the address in a ${chat}'s Browser`
      if (!name.includes(process.env.ROVE_PHONE_ADDRESS_ONLY ?? "")) continue
      step()
      const context = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, colorScheme })
      const body = "<body style='font:16px system-ui;padding:12px'><h2>Demo page</h2>"
      for (const site of ["https://example.com/**", "http://localhost:8787/**"])
        await context.route(site, (route) => route.fulfill({ contentType: "text/html", body }))
      await context.route("**/*.css", async (route) => {
        const got = await siteFile(route)
        const css = (await got.text()).replace(/env\(safe-area-inset-(top|bottom)[^)]*\)/g, (_, side: "top" | "bottom") => `${SAFE[side]}px`)
        await route.fulfill({ response: got, body: css })
      })
      await context.route("**/*.js", async (route) => {
        const got = await siteFile(route)
        await route.fulfill({ response: got, body: LINKED.reduce((all, said) => all.replaceAll(said, `${said} ${LINK}`), await got.text()) })
      })
      const page = await context.newPage()
      page.setDefaultTimeout(6_000)
      const wrong: string[] = []
      const shoot = async (at: string) => shots && page.screenshot({ path: `${shots}/${width}-${colorScheme}-${chat}-${at}.png` })
      try {
        await page.goto(`${origin}/demo.html?bots`)
        await walk(page, chat, (ok, what) => ok || wrong.push(what), shoot)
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
  const failures = await phoneAddress(browser, site.origin, true, process.env.ROVE_PHONE_ADDRESS_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? `phone address: ${failures.length} failed` : "phone address: ok")
  process.exit(failures.length ? 1 : 0)
}
