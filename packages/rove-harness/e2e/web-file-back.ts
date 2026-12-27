import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { dumpingNow, saidWhy, tellCrashes } from "./crash/why-stuck.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"
import { drag, finger, until } from "./web-swipe-breaks.ts"

const VIEWS = "rove.web.phoneView"
const FILE = "settings.json"
const DOCS = ["payment-retries.md", "release-checklist.md"] as const
const OWN = ["SOUL.md", "MEMORY.md", "AGENTS.md"] as const

const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const text = (page: Page, words: string) => page.getByText(words, { exact: true }).filter({ visible: true }).first()
const rest = (page: Page) => page.waitForTimeout(450)

interface Who {
  readonly name: string
  readonly id: string
  readonly row: string
  readonly said: string
}
const BOT: Who = { name: "bot", id: "B-MOMO", row: "Yuzu", said: "附近有什么走路能到的咖啡店?" }
const SESSION: Who = { name: "session", id: "B-W2", row: "Bump stripe SDK to 19", said: "Signature check added; the tests pass. Waiting on your approval to push." }

const links = [FILE, DOCS[0], ...OWN].map((name) => `[${name}](rove://file//work/payments-api/${name})`).join(" ")
const METER = JSON.stringify([
  {
    at: "B-MOMO/tab-1",
    meter: {
      percent: 35,
      used: 70_000,
      window: 200_000,
      approximate: false,
      costs: [{ kind: "file", name: "AGENTS.md", tokens: 1_600, path: "/Users/demo/.rove/bots/yuzu/AGENTS.md" }],
      rows: [
        { key: "messages", tokens: 26_000, share: 13 },
        { key: "memory_files", tokens: 8_700, share: 4 },
      ],
    },
  },
])
const LINKED: readonly (readonly [string, string])[] = [
  ["我得先知道你在哪。", links],
  ["look at how refund webhooks are handled.", links],
  ["Run the webhook replay.", `[payment retries](${DOCS[0]})`],
]

type Way = "button" | "swipe" | "system"
const press: Record<Way, (page: Page) => Promise<unknown>> = {
  button: (page) => seen(page, '[data-nav="back"]').last().tap(),
  swipe: (page) => finger(page, "touchend"),
  system: (page) => page.evaluate(() => history.back()),
}

const where = (page: Page, who: Who) =>
  page.evaluate(
    ([said, file]) => {
      const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0
      const main = document.querySelector(".app > main")
      const top = (el: Element) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(left + width / 2, top + height / 2))
      }
      const any = (css: string) => [...(main?.querySelectorAll(css) ?? [])].filter(shown)
      if (!main || !shown(main) || document.querySelector(".app.narrow-back")) return "list"
      if (any('[data-nav="browser-menu"]').length) return "file"
      const words = any("p, span, div").some((el) => el.childElementCount === 0 && el.textContent?.trim() === said)
      const field = any("textarea").some(top)
      if (words && field) return "chat"
      if (any('section[data-kind="diff"]').length) return "diff"
      if (any(".xterm").length && field) return "terminal"
      if (any("button, span").some((el) => el.textContent?.trim() === file)) return "files"
      return `something else: ${(main as HTMLElement).innerText.slice(0, 80)}`
    },
    [who.said, FILE] as const,
  )

const soon = (ask: () => Promise<boolean>) => until(ask, 5_000)
const reach = async (page: Page, who: Who, stop: string) => {
  await soon(async () => (await where(page, who)) === stop)
  return where(page, who)
}

const open = async (page: Page, who: Who) => {
  await text(page, who.row).tap()
  await rest(page)
}
const view = async (page: Page, who: Who, name: string) => {
  if (who === BOT) return seen(page, '[data-nav="bot-files"]').tap()
  await seen(page, '[data-nav="view"]').first().tap()
  await seen(page, "dialog[open]").getByText(name, { exact: true }).tap()
}
const openChat = async (page: Page, who: Who) => {
  await open(page, who)
  if (who === SESSION) await view(page, who, "Chat")
  await rest(page)
}
const openLink = async (page: Page, name: string) => {
  await seen(page, `.app > main button[title$="/${name}"]`).last().tap({ position: { x: 8, y: 14 } })
  await seen(page, '[data-nav="browser-menu"]').waitFor()
}
const openFromFiles = async (page: Page, who: Who, name = FILE) => {
  await view(page, who, "Files")
  await text(page, name).tap()
  await seen(page, '[data-nav="browser-menu"]').waitFor()
}

const edit = async (page: Page) => {
  const words = seen(page, '[contenteditable="true"] p')
  await words.or(text(page, "Edit")).first().waitFor()
  if ((await words.count()) === 0) await text(page, "Edit").tap()
  await words.first().tap()
  await rest(page)
}

const listRows = () =>
  [...document.querySelectorAll("[data-row]")].filter(
    (row) => !row.closest(".app > main") && row.getClientRects().length > 0 && getComputedStyle(row).visibility === "visible",
  ).length

type Say = (ok: boolean, what: string) => void
export async function fileBack(browser: Browser, origin: string, looks: readonly { width: number; full: boolean }[], shots?: string): Promise<string[]> {
  const failures: string[] = []
  const engine = browser.browserType().name()
  const run = async (width: number, name: string, act: (page: Page, say: Say) => Promise<void>, views?: Record<string, string>) => {
    if (!name.includes(process.env.ROVE_FILE_BACK_ONLY ?? "")) return
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true })
    await context.route("**/*.js", async (route) => {
      const got = await route.fetch()
      let body = await got.text()
      for (const [said, more] of LINKED) body = body.replaceAll(said, `${said} ${more}`)
      body = body
        .replace(/(["'`])settings\.json\1:/, (key) => `${OWN.map((name) => `"${name}":"# ${name}",`).join("")}${key}`)
        .replace(/(\w+)!==(["'`])file\.part\2/g, '$1!=="file.read"&&$&')
        .replace("Three to start with.", `Three to start with. ${links}`)
      await route.fulfill({ response: got, body })
    })
    await context.addInitScript((meter) => localStorage.setItem("rove.web.context", meter), METER)
    if (views)
      await context.addInitScript(
        ([key, value]) => sessionStorage.getItem(key) ?? (sessionStorage.setItem(key, "1"), localStorage.setItem(key, value)),
        [VIEWS, JSON.stringify(views)] as const,
      )
    const page = await context.newPage()
    page.setDefaultTimeout(6_000)
    const wrong: string[] = []
    const dumping = dumpingNow()
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await rest(page)
      await act(page, (ok, what) => ok || wrong.push(what))
    } catch (err) {
      wrong.push(await saidWhy(err, browser, dumping))
      console.log(`  the page then: ${await page.evaluate(() => `${document.querySelectorAll("[data-row]").length} rows, ${document.body.innerText.replaceAll("\n", " | ").slice(0, 300)}`).catch((why) => String(why).split("\n")[0])}`)
    }
    const what = `${engine} ${width}: ${name}`
    step()
    if (wrong.length && shots) await page.screenshot({ path: `${shots}/red-${what.replaceAll(/\W+/g, "-")}.png` }).catch((err) => console.log(`  no picture: ${String(err).split("\n")[0]}`))
    console.log(`${wrong.length ? "✗" : "✓"} ${what}${wrong.length ? `: ${wrong.join("; ")}` : ""}`)
    failures.push(...wrong.map((one) => `${what}: ${one}`))
    await context.unrouteAll({ behavior: "wait" })
    await context.close()
  }
  for (const { width, full } of looks) {
    for (const who of [BOT, SESSION]) {
      const back = async (page: Page, say: Say, way: Way, ...stops: string[]) => {
        for (const stop of stops) {
          const label = await seen(page, '[data-nav="back"]').last().getAttribute("aria-label")
          if (way === "swipe") {
            await drag(page, 60 + Math.round(width * 0.48))
            const rows = await page.evaluate(listRows)
            say(stop === "list" ? rows > 0 : rows === 0, `${rows} session rows show behind on the way to "${stop}"`)
          }
          await press[way](page)
          await page.waitForTimeout(way === "button" ? 450 : 900)
          const now = await reach(page, who, stop)
          say(now === stop, `${way} went to "${now}", not "${stop}"`)
          const named = stop === "files" ? "Files" : stop === "list" ? "Sessions" : who.row
          say(label === named, `the button is named "${label}", not "${named}"`)
        }
      }
      const main = who === BOT ? "chat" : "terminal"
      for (const way of full ? (["button", "swipe", "system"] as const) : (["button"] as const)) {
        const on = `${who.name}, ${way}`
        await run(width, `${on}: a file linked in the chat`, async (page, say) => {
          await openChat(page, who)
          say((await reach(page, who, "chat")) === "chat", `did not start in the chat: ${await where(page, who)}`)
          await openLink(page, FILE)
          await back(page, say, way, "chat", "list")
          await open(page, who)
          say((await reach(page, who, "chat")) === "chat", "opened again, it is not the chat")
        })
        await run(width, `${on}: a file opened in Files`, async (page, say) => {
          await openChat(page, who)
          await openFromFiles(page, who)
          await back(page, say, way, "files", "chat", "list")
        })
        await run(width, `${on}: reloaded in a file`, async (page, say) => {
          await openChat(page, who)
          await openFromFiles(page, who)
          await page.reload()
          await rest(page)
          say((await reach(page, who, "file")) === "file", `the reload did not keep the file: ${await where(page, who)}`)
          await back(page, say, way, "chat", "list")
        })
        await run(width, `${on}: another session and back`, async (page, say) => {
          await openChat(page, who)
          await openLink(page, FILE)
          await rest(page)
          if (who === BOT) await seen(page, '[data-phone-tabs] [data-tab="sessions"]').tap()
          else {
            await page.evaluate(() => sessionStorage.clear())
            await page.reload()
          }
          await rest(page)
          await text(page, "Alfred").tap()
          await rest(page)
          await press.button(page)
          await rest(page)
          await open(page, who)
          say((await reach(page, who, "file")) === "file", `it did not open on the file again: ${await where(page, who)}`)
          await back(page, say, way, "chat", "list")
        })
        await run(
          width,
          `${on}: a file kept by an older version`,
          async (page, say) => {
            await open(page, who)
            say(await soon(async () => (await seen(page, '[data-nav="browser-menu"]').count()) > 0), "the old value was not read")
            await back(page, say, way, main, "list")
            await open(page, who)
            say((await reach(page, who, main)) === main, `opened again, it is ${await where(page, who)}`)
          },
          { [`${who.id}::tab-1`]: "browser" },
        )
      }
      await run(width, `${who.name}: Diff`, async (page, say) => {
        await open(page, who)
        if (who === BOT) {
          await openLink(page, FILE)
          await seen(page, '[data-nav="browser-menu"]').tap()
          await text(page, "Views").tap()
          await text(page, "Diff").tap()
        } else await view(page, who, "Diff")
        await rest(page)
        say((await reach(page, who, "diff")) === "diff", `the Diff did not open: ${await where(page, who)}`)
        await back(page, say, "button", main, "list")
      })
      await run(width, `${who.name}: SOUL.md, MEMORY.md and AGENTS.md`, async (page, say) => {
        await openChat(page, who)
        for (const name of OWN) {
          await openLink(page, name)
          await seen(page, ".app > main").getByRole("heading", { name }).first().waitFor()
          await back(page, say, "button", "chat")
        }
      })
      await run(width, `${who.name}: a file that links to another and back again`, async (page, say) => {
        await openChat(page, who)
        await openFromFiles(page, who, DOCS[0])
        for (const name of ["release-checklist.md", "payment-retries.md", "release-checklist.md"]) {
          await seen(page, ".app > main a").getByText(name.replace(".md", "").replace("-", " "), { exact: true }).first().tap()
          await rest(page)
          say(await soon(async () => (await seen(page, ".app > main").innerText()).includes(name)), `the link did not open ${name}`)
        }
        await back(page, say, "button", "files", "chat", "list")
      })
      await run(width, `${who.name}: turned wide and narrow again in a file`, async (page, say) => {
        await openChat(page, who)
        await openFromFiles(page, who)
        await page.setViewportSize({ width: 1440, height: 900 })
        await rest(page)
        await page.setViewportSize({ width, height: 844 })
        await rest(page)
        await back(page, say, "button", "chat", "list")
      })
      await run(width, `${who.name}: text typed just before Back is kept`, async (page, say) => {
        await openChat(page, who)
        await openFromFiles(page, who, DOCS[0])
        await edit(page)
        await page.keyboard.type("MINE")
        await press.button(page)
        await rest(page)
        say((await reach(page, who, "files")) === "files", `went to ${await where(page, who)}`)
        await text(page, DOCS[0]).tap()
        await edit(page)
        say(await soon(async () => (await seen(page, '[contenteditable="true"]').first().innerText()).includes("MINE")), "the typed text is gone")
      })
    }
    await run(width, "bot: AGENTS.md opened from the context meter", async (page, say) => {
      await openChat(page, BOT)
      await seen(page, '[data-field="context"]').first().tap()
      await page.getByRole("button", { name: /^AGENTS\.md.*1\.6k/ }).tap()
      await seen(page, '[data-nav="browser-menu"]').waitFor()
      say(await soon(async () => (await seen(page, ".app > main").innerText()).includes("AGENTS.md")), "AGENTS.md did not open")
      await press.button(page)
      await rest(page)
      say((await reach(page, BOT, "chat")) === "chat", `went to ${await where(page, BOT)}`)
      await press.button(page)
      await rest(page)
      say((await reach(page, BOT, "list")) === "list", `then to ${await where(page, BOT)}`)
    })
    for (const name of ["SOUL.md", "MEMORY.md"])
      await run(width, `bot: ${name} edited in the bot's panel`, async (page, say) => {
        await openChat(page, BOT)
        await seen(page, "[data-bot-head]").tap()
        await seen(page, "dialog[open]").getByRole("button", { name: `Edit ${name}` }).tap()
        await seen(page, `dialog[open] textarea[aria-label="${name}"]`).waitFor()
        await rest(page)
        await press.system(page)
        await rest(page)
        say(await soon(async () => (await seen(page, "dialog[open]").count()) === 0), "the panel is still open")
        say((await reach(page, BOT, "chat")) === "chat", `went to ${await where(page, BOT)}`)
      })
    await run(width, "a Diff opened straight from the Inbox goes back to the Inbox", async (page, say) => {
      await seen(page, '[data-phone-tabs] [data-tab="inbox"]').tap()
      await rest(page)
      const cards = seen(page, ".app > main li button, .app > main [data-list-row], .app > main button")
      let opened = false
      for (let i = 0; i < (await cards.count()) && !opened; i++) {
        await cards.nth(i).dispatchEvent("contextmenu")
        const jump = text(page, "Open for review")
        if (!(await jump.count())) {
          await page.keyboard.press("Escape")
          continue
        }
        await jump.tap()
        await rest(page)
        opened = (await reach(page, SESSION, "diff")) === "diff"
      }
      say(opened, "no card opened a Diff")
      await press.button(page)
      await rest(page)
      await soon(async () => (await page.locator('[data-phone-tabs] [aria-current="page"]').getAttribute("data-tab")) === "inbox" && (await where(page, SESSION)) !== "diff")
      const at = await page.locator('[data-phone-tabs] [aria-current="page"]').getAttribute("data-tab")
      say(at === "inbox" && (await where(page, SESSION)) !== "diff", `on ${at}, ${await where(page, SESSION)}`)
    })
    await run(width, "a file linked in a group goes back to the group", async (page, say) => {
      await text(page, "Release planning").tap()
      await rest(page)
      await openLink(page, FILE)
      await press.button(page)
      await rest(page)
      say(await soon(() => text(page, "Thanks, both.").isVisible()), "not in the group")
    })
    await run(width, "a session opened from the Inbox goes back to the Inbox", async (page, say) => {
      await seen(page, '[data-phone-tabs] [data-tab="inbox"]').tap()
      await rest(page)
      await seen(page, ".app > main").getByRole("button", { name: /Verify refund webhook signatures/ }).first().tap()
      await rest(page)
      if (await soon(async () => (await seen(page, '[data-nav="back"]').count()) > 0)) await press.button(page)
      else say(false, "the session did not open")
      await rest(page)
      await soon(async () => (await page.locator('[data-phone-tabs] [aria-current="page"]').getAttribute("data-tab")) === "inbox")
      const label = await page.locator('[data-phone-tabs] [aria-current="page"]').getAttribute("data-tab")
      say(label === "inbox", `on ${label}`)
    })
    await run(width, "a page opened from More goes back to More", async (page, say) => {
      await seen(page, '[data-phone-tabs] [data-tab="more"]').tap()
      await seen(page, '[data-more-row="routines"]').tap()
      await rest(page)
      await press.button(page)
      await rest(page)
      say(await soon(() => seen(page, '[data-more-row="routines"]').isVisible()), "not on More")
    })
  }
  return failures
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
  const browser = tellCrashes(await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch())
  const failures = await fileBack(browser, site.origin, [{ width: 390, full: true }, { width: 320, full: false }], process.env.ROVE_FILE_BACK_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? `file back: ${failures.length} failed` : "file back: ok")
  process.exit(failures.length ? 1 : 0)
}
