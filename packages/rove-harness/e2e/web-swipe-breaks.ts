import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const Y = 420
const MAIN = ".app > main"
const PANEL = "[data-back-panel]"
const back = (page: Page) => page.locator('[data-nav="back"], [data-nav="close"]').filter({ visible: true }).last()

interface Place {
  readonly name: string
  readonly panel: string
  readonly list?: boolean
  readonly open: (page: Page) => Promise<void>
  readonly here: (page: Page) => Promise<boolean>
}

const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true }).first()
const more = async (page: Page, id: string) => {
  await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
  await page.locator(`[data-more-row="${id}"]`).tap()
}
const bot = async (page: Page) => {
  await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().tap()
  await seen(page, "[data-bot-head]").waitFor()
}
const settings = async (page: Page) => {
  await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
  await page.getByRole("button", { name: "Settings" }).filter({ visible: true }).first().tap()
  await page.locator('dialog [data-section="appearance"]').waitFor()
}
const FILE = "settings.json"
const inFile = (page: Page) => page.getByText('"payments-api"', { exact: true }).first()
const PLACES: readonly Place[] = [
  {
    name: "a bot's file",
    panel: MAIN,
    open: async (page) => {
      await bot(page)
      await seen(page, '[data-glass="bot-files"], button[aria-label="Files"]').tap()
      await page.getByText(FILE, { exact: true }).filter({ visible: true }).first().tap()
      await inFile(page).waitFor()
    },
    here: (page) => inFile(page).isVisible(),
  },
  { name: "a bot's chat", panel: MAIN, list: true, open: bot, here: (page) => seen(page, "[data-bot-head]").isVisible() },
  {
    name: "a page opened on More",
    panel: MAIN,
    open: async (page) => {
      await more(page, "routines")
      await back(page).waitFor()
    },
    here: async (page) => (await page.locator('[data-more-row="routines"]').filter({ visible: true }).count()) === 0,
  },
  {
    name: "a Settings section",
    panel: `${PANEL}:not(dialog)`,
    open: async (page) => {
      await settings(page)
      await page.locator('dialog [data-section="appearance"]').tap()
      await page.locator(`${PANEL}:not(dialog)`).waitFor()
    },
    here: async (page) => (await page.locator(`${PANEL}:not(dialog)`).count()) > 0,
  },
  {
    name: "Settings",
    panel: `dialog${PANEL}`,
    open: settings,
    here: async (page) => (await page.locator(`dialog${PANEL}`).count()) > 0,
  },
  {
    name: "a step of New bot",
    panel: "dialog[data-new-bot]",
    open: async (page) => {
      await page.getByRole("button", { name: "Add bot" }).tap()
      await page.locator("dialog[data-new-bot]").getByRole("button", { name: /^Researcher/ }).tap()
      await page.locator('dialog[data-new-bot="form"]').waitFor()
    },
    here: async (page) => (await page.locator('dialog[data-new-bot="form"]').count()) > 0,
  },
]

type Finger = "touchstart" | "touchmove" | "touchend" | "touchcancel"
export const finger = (page: Page, type: Finger, x = 0) =>
  page.evaluate(
    ([type, x, y]) => {
      const held = window as unknown as { pressed?: Element }
      if (type === "touchstart") held.pressed = document.elementFromPoint(x, y) ?? document.body
      const touches = type === "touchend" || type === "touchcancel" ? [] : [{ clientX: x, clientY: y }]
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, targetTouches: touches })
      held.pressed?.dispatchEvent(event)
      return new Promise<void>((done) => requestAnimationFrame(() => done()))
    },
    [type, x, Y] as const,
  )
export async function drag(page: Page, to: number, from = 60): Promise<void> {
  await finger(page, "touchstart", from)
  for (let x = from + 20; x <= to; x += 20) await finger(page, "touchmove", x)
}
const swipe = async (page: Page, from = 60) => {
  await drag(page, from + 140, from)
  await finger(page, "touchend")
}
const left = (page: Page, panel: string) =>
  page.evaluate((css) => document.querySelector(css)?.getBoundingClientRect().left ?? null, panel)

export async function until(ask: () => Promise<boolean>, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask().catch(() => false)) return true
  return false
}
const freeze = (page: Page) =>
  page.evaluate(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const run = animate.apply(this, args)
      if (JSON.stringify(args[0]).includes("translate")) run.pause()
      return run
    }
  })
const tapBack = async (page: Page) => {
  const box = await back(page).boundingBox()
  if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

const LOST: readonly { name: string; then: (page: Page) => Promise<void>; goes?: boolean; ms?: number }[] = [
  { name: "and nothing follows", then: async () => {}, ms: 4_000 },
  { name: "then Back is tapped", then: tapBack, goes: true },
  { name: "then the next swipe", then: (page) => swipe(page, 200), goes: true },
  {
    name: "then the app goes to the background",
    then: (page) =>
      page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
        document.dispatchEvent(new Event("visibilitychange"))
      }),
  },
  { name: "then the page is put away", then: (page) => page.evaluate(() => void window.dispatchEvent(new Event("pagehide"))) },
  { name: "then the system goes back", then: (page) => page.evaluate(() => void window.dispatchEvent(new PopStateEvent("popstate"))), goes: true },
]

const coveredRight = (page: Page, panel: string) =>
  page.evaluate((css) => {
    const el = document.querySelector(css)
    const { left, top, right, bottom } = (el as Element).getBoundingClientRect()
    const wrong: string[] = []
    for (let x = left + 6; x < Math.min(right, innerWidth) - 4; x += 12)
      for (let y = Math.max(top, 0) + 6; y < Math.min(bottom, innerHeight) - 60; y += 12) {
        const hit = document.elementFromPoint(x, y)
        if (hit && !el?.contains(hit) && !hit.contains(el) && !hit.closest("[data-phone-tabs]")) wrong.push(hit.closest("[aria-label]")?.getAttribute("aria-label") ?? hit.outerHTML.slice(0, 160))
      }
    return [...new Set(wrong)]
  }, panel)
const rowsBehind = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("[data-row]")].filter((row) => {
    const box = row.getBoundingClientRect()
    return box.width > 0 && getComputedStyle(row).visibility === "visible"
  }).length)

interface Look { readonly width: number; readonly dark: boolean; readonly full: boolean }
export const ONE_LOOK: readonly Look[] = [{ width: 390, dark: false, full: false }]
const LOOKS: readonly Look[] = [
  { width: 390, dark: false, full: true },
  { width: 320, dark: false, full: false },
  { width: 390, dark: true, full: false },
  { width: 320, dark: true, full: false },
]

export async function swipeBreaks(browser: Browser, origin: string, shots?: string, looks = LOOKS): Promise<string[]> {
  const failures: string[] = []
  const engine = browser.browserType().name()
  for (const look of looks) {
    const at = `${engine} ${look.width}${look.dark ? " dark" : ""}`
    const run = async (place: Place, name: string, act: (page: Page, say: (ok: boolean, what: string) => void) => Promise<void>) => {
      if (!`${place.name}, ${name}`.includes(process.env.ROVE_SWIPE_ONLY ?? "")) return
      const context = await browser.newContext({ viewport: { width: look.width, height: 844 }, hasTouch: true, colorScheme: look.dark ? "dark" : "light" })
      const page = await context.newPage()
      page.setDefaultTimeout(8_000)
      const wrong: string[] = []
      try {
        await page.goto(`${origin}/demo.html?bots`)
        await place.open(page)
        if (!(await until(async () => (await left(page, place.panel)) === 0 && (await place.here(page)), 4_000))) wrong.push("did not open")
        else await act(page, (ok, what) => ok || wrong.push(what))
      } catch (err) {
        wrong.push(String(err).split("\n").slice(0, 4).join(" "))
        console.log(`  the page then: ${await page.evaluate(() => `${document.querySelectorAll("[data-row]").length} rows, ${document.body.innerText.replaceAll("\n", " | ").slice(0, 300)}`).catch((why) => String(why).split("\n")[0])}`)
      }
      const what = `${at}: ${place.name}, ${name}`
      step()
      console.log(`${wrong.length ? "✗" : "✓"} ${what}${wrong.length ? `: ${wrong.join("; ")}` : ""}`)
      failures.push(...wrong.map((one) => `${what}: ${one}`))
      await context.close()
    }
    for (const place of look.full ? PLACES : PLACES.slice(0, 1)) {
      const settled = async (page: Page, goes: boolean, ms = 1_500) =>
        until(async () => {
          const gone = !(await place.here(page))
          const offset = await page.evaluate((css) => {
            const el = document.querySelector<HTMLElement>(css)
            return el && el.getBoundingClientRect().width > 0 ? el.getBoundingClientRect().left : 0
          }, place.panel)
          return gone === goes && offset === 0
        }, ms)
      const now = async (page: Page) => `the panel is at ${await left(page, place.panel)}, ${(await place.here(page)) ? "still open" : "gone"}`

      await run(place, "what shows while it moves", async (page, say) => {
        await drag(page, 60 + Math.round(look.width * 0.48))
        await page.waitForTimeout(400)
        const over = await coveredRight(page, place.panel)
        say(over.length === 0, `drawn over it: ${over.join(", ")}`)
        const rows = await rowsBehind(page)
        if (place.panel === MAIN) say(place.list ? rows > 0 : rows === 0, `${rows} session rows show behind it`)
        if (place.name === "a step of New bot") say(await page.evaluate((y) => !document.elementFromPoint(20, y)?.closest("[data-row]"), Y), "the bot list shows behind it")
        if (shots) await page.screenshot({ path: `${shots}/${engine}-${look.width}${look.dark ? "-dark" : ""}-moving-${place.name.replaceAll(/\W+/g, "-")}.png` })
      })
      for (const lost of LOST)
        await run(place, `the touch never ends ${lost.name}`, async (page, say) => {
          await drag(page, 60 + Math.round(look.width * 0.48))
          await lost.then(page)
          say(await settled(page, lost.goes === true, lost.ms), await now(page))
          if (lost.goes) return
          await page.evaluate(() => Reflect.deleteProperty(document, "visibilityState"))
          await swipe(page)
          say(await settled(page, true), `the next swipe did not go back: ${await now(page)}`)
        })
      await run(place, "the closing animation never ends", async (page, say) => {
        await freeze(page)
        await swipe(page)
        say(await settled(page, true), await now(page))
        if (shots && place === PLACES[0]) await page.screenshot({ path: `${shots}/${engine}-${look.width}${look.dark ? "-dark" : ""}-frozen.png` })
      })
      await run(place, "the closing animation never ends, then Back is tapped at once", async (page, say) => {
        await freeze(page)
        await swipe(page)
        await tapBack(page)
        say(await settled(page, true), await now(page))
      })
      await run(place, "a finger that waited 3 seconds moves on", async (page, say) => {
        await drag(page, 200)
        await page.waitForTimeout(3_000)
        say((await left(page, place.panel)) === 0, `it did not come to rest: ${await now(page)}`)
        await finger(page, "touchmove", 220)
        say((await left(page, place.panel)) === 160, `it does not follow the finger: ${await now(page)}`)
        await finger(page, "touchend")
        say(await settled(page, true), await now(page))
      })
      await run(place, "a finger that waited 3 seconds lets go", async (page, say) => {
        await drag(page, 240)
        await page.waitForTimeout(3_000)
        const on = await page.evaluate(() => document.querySelector(".narrow-back") !== null)
        say(!on, "the page is still marked as being swiped")
        await finger(page, "touchend")
        await page.waitForTimeout(600)
        say(await settled(page, false), await now(page))
      })
      await run(place, "a second swipe from a button lands before the first is done", async (page, say) => {
        await freeze(page)
        await page.evaluate((y) => {
          const el = document.elementFromPoint(60, y)?.appendChild(document.createElement("button"))
          Object.assign(window, { key: el })
        }, Y)
        await swipe(page)
        await page.evaluate((y) => {
          const send = (type: string, x: number) => (window as unknown as { key?: Element }).key?.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: [{ clientX: x, clientY: y }] }))
          send("touchstart", 60)
          for (const x of [90, 120, 150]) send("touchmove", x)
        }, Y)
        say(await settled(page, true), `the first swipe was undone: ${await now(page)}`)
      })
      if (place === PLACES[0])
        await run(place, "the animation cannot start", async (page, say) => {
          await page.evaluate(() => {
            const animate = Element.prototype.animate
            Element.prototype.animate = function (...args) {
              if (JSON.stringify(args[0]).includes("translate")) throw new Error("no animation")
              return animate.apply(this, args)
            }
          })
          await swipe(page)
          say(await settled(page, true), await now(page))
        })
      if (place === PLACES[0])
        await run(place, "going back throws", async (page, say) => {
          await page.evaluate(() => {
            const set = Storage.prototype.setItem
            Storage.prototype.setItem = function (key, value) {
              if (key !== "rove.web.phoneView" || Reflect.get(window, "threw")) return set.call(this, key, value)
              Reflect.set(window, "threw", true)
              throw new Error("full")
            }
          })
          await swipe(page)
          say(await settled(page, true), await now(page))
          await swipe(page)
          say(await until(async () => (await rowsBehind(page)) > 0, 1_500), "the next swipe did not go back")
          say(await page.evaluate(() => Reflect.get(window, "threw") === true), "nothing threw")
        })
      await run(place, "the animation back to rest never ends", async (page, say) => {
        await freeze(page)
        await drag(page, 100)
        await page.waitForTimeout(300)
        await finger(page, "touchend")
        say(await settled(page, false), await now(page))
        await swipe(page)
        say(await settled(page, true), `the next swipe did not go back: ${await now(page)}`)
      })
    }
  }
  return failures
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
  const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  const failures = await swipeBreaks(browser, site.origin, process.env.ROVE_BACK_SWIPE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? `swipe breaks: ${failures.length} failed` : "swipe breaks: ok")
  process.exit(failures.length ? 1 : 0)
}
