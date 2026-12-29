import type { Browser, Page } from "@playwright/test"

const STEP_MS = 10_000
const TASK = "T-IDLE"
const TITLE = "Fix layout shift on the pricing page"
const MATCH = "The price table reserves its height now, so nothing jumps when the currency loads."
const NOW = "The fix is pushed and waiting for your review."
const BEFORE = 5000

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const talk = (from: number, said: readonly string[]) => ({
  source: "history",
  history: {
    firstIndex: 0,
    messages: said.map((text, i) => ({
      index: i,
      role: i % 2 ? "assistant" : "user",
      timestamp: ago(from - i),
      blocks: [{ type: "text", text }],
    })),
  },
  cursor: "c",
  olderCursor: null,
})
const step = (i: number) => `Step ${i + 1}: measured one more block of the page and wrote down how far it moves.`
const past = [
  ...Array.from({ length: 15 }, (_, i) => step(i)),
  MATCH,
  ...Array.from({ length: 15 }, (_, i) => step(i + 15)),
]

export async function earlierChat(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const phone of [false, true]) {
    const size = phone ? 390 : 1440
    const fail = (text: string) => failures.push(`an earlier conversation at ${size}: ${text}`)
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    page.on("pageerror", (err) => fail(`page error ${err}`))
    const shot = async (name: string) => {
      if (!shots) return
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${shots}/${size}-${name}.png` })
    }
    const back = page.getByRole("button", { name: "Back to the current one" }).filter({ visible: true })
    const said = page.locator('[data-tp-part="entry-text"]').getByText(MATCH).filter({ visible: true })
    const row = page
      .getByRole("button")
      .filter({ hasText: "The price table reserves its height" })
      .filter({ visible: true })
    const search = async () => {
      await page.keyboard.press("ControlOrMeta+k")
      await page.locator("input:focus").fill("currency table height")
      await row.first().waitFor()
    }
    const open = async () => {
      await search()
      await row.first().click()
      await back.waitFor()
      await said.waitFor()
    }
    const current = async (after: string) => {
      const shown = await page
        .getByText(NOW)
        .filter({ visible: true })
        .first()
        .waitFor()
        .then(
          () => true,
          () => false,
        )
      if (!shown || (await back.count()) || (await said.count())) fail(`${after} did not show the current conversation`)
      if (await back.count()) await back.click()
    }
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.getByText(TITLE).first().waitFor()
      await seed(page)
      await search()
      if (!(await row.first().innerText()).includes("Earlier conversation"))
        fail("the match does not say where it is from")
      if ((await row.first().locator("mark").count()) !== 3) fail("the three words are not each marked")
      const far = page.getByRole("button").filter({ hasText: "Localize the price table" }).filter({ visible: true })
      if (!(await far.count()) || !(await far.first().innerText()).includes("build-box"))
        fail("another computer's match is not listed under its name")
      const left = page.getByText("Not searched: office (did not answer), spare (its Rove is too old).")
      if ((await left.count()) !== 1) fail("the computers that were not searched are not named in one line")
      await shot("results")
      await row.first().click()
      await back.waitFor()
      await said.waitFor()
      await page.waitForTimeout(800)
      const at = await said.boundingBox()
      if (!at || at.y < 40 || at.y + at.height > (phone ? 844 : 900) - 60) fail("the matching message is off screen")
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
        fail("the page is wider than the screen")
      await shot("opened")
      const jump = page.getByRole("button", { name: "Latest" }).filter({ visible: true })
      const latest = (await jump.count()) ? await jump.boundingBox() : null
      const bar = await back.boundingBox()
      if (latest && bar && latest.y + latest.height > bar.y) fail("Latest covers the way back")
      await back.click()
      await current("Back")
      await shot("back")
      await leave(page, phone, { open, current, shot, fail })
    } catch (err) {
      await shot("stopped")
      fail(`stopped at ${String(err).split("\n").slice(0, 3).join(" ")}`)
    }
    await context.close()
  }
  return failures
}

const seed = (page: Page) =>
  page.evaluate(
    ([found, far, read]) => {
      const demo = Reflect.get(window, "__roveDemo")
      demo.put("sessions.search", found)
      demo.put("sessions.searchElsewhere", far)
      demo.put("output.read", read)
    },
    [
      {
        matches: [
          {
            taskId: TASK,
            title: TITLE,
            sessionId: "before-clear",
            role: "assistant",
            at: ago(BEFORE - 15),
            snippet: MATCH,
          },
        ],
        skipped: [],
        truncated: false,
      },
      {
        matches: [
          {
            taskId: "FAR",
            title: "Localize the price table",
            machine: "build-box",
            role: "user",
            at: ago(200),
            snippet: "Give each currency its own table, same row height.",
          },
        ],
        skipped: [],
        truncated: false,
        notSearched: [
          { machine: "office", reason: "no-answer" },
          { machine: "spare", reason: "too-old" },
        ],
      },
      {
        $by: ["taskId", "session"],
        [`${TASK}:before-clear`]: talk(BEFORE, past),
        "*": talk(30, ["Where are we?", NOW]),
      },
    ] as const,
  )

interface Steps {
  readonly open: () => Promise<void>
  readonly current: (after: string) => Promise<void>
  readonly shot: (name: string) => Promise<void>
  readonly fail: (text: string) => void
}

async function leave(page: Page, phone: boolean, { open, current, shot, fail }: Steps): Promise<void> {
  if (!phone) {
    await open()
    await page.locator("[data-block-body][data-kind='chat']").filter({ visible: true }).first().click({ position: { x: 12, y: 12 } })
    await page.waitForTimeout(200)
    if (!(await page.getByRole("button", { name: "Back to the current one" }).filter({ visible: true }).count()))
      fail("a press inside an earlier conversation closed it")
    await page.locator("[data-block-tab^='term:']").first().click()
    await page.locator("[data-block-body][data-kind='terminal']").filter({ visible: true }).first().waitFor()
    await page.locator("[data-block-tab^='chat:']").first().click()
    await current("picking another tab of the session")
  }
  await open()
  await (phone ? page.locator('[data-phone-tabs] [data-tab="inbox"]') : page.getByText(/^Inbox \d+$/).first()).click()
  await page
    .locator(phone ? "main button" : "[data-inbox-main]")
    .filter({ hasText: TITLE })
    .filter({ visible: true })
    .first()
    .click()
  await current("opening the session from the Inbox")
  await shot("from-inbox")
  if (!phone) {
    await page.reload()
    await page.getByText(TITLE).first().waitFor()
    await seed(page)
  }
  await open()
  const box = page
    .locator(phone ? "textarea:not(.xterm-helper-textarea)" : "[data-block-body][data-kind='chat'] textarea")
    .filter({ visible: true })
    .last()
  await box.fill("Ship it")
  await shot("typing")
  await box.press("ControlOrMeta+Enter")
  await current("sending a message")
  await page.waitForTimeout(800)
  if (!(await page.locator('[data-tp-part="unsent"]').getByText("Ship it").filter({ visible: true }).count()))
    fail("the message just sent is not in the current conversation")
  await shot("sent")
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const { openWebSite } = await import("./web-site.ts")
  const site = await openWebSite(process.env.ROVE_URL)
  const browser = await engine.launch()
  const failures = await earlierChat(browser, site.origin, process.env.ROVE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
