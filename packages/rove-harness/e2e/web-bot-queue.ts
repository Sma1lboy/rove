import type { Browser, Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const TASK = "B-ALFRED"
const TAB = "tab-1"
const FIRST = "check the logs after the tests"
const SECOND = "and run the unit suite again"
const THIRD = "then open the PR draft"
const BEFORE = "The tests are still running."
const AFTER = "The logs are clean."
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const DESKTOP = { viewport: { width: 1440, height: 900 } }

const rows = (page: Page) => page.locator('[data-tp-part="composer-queue"]').filter({ visible: true }).locator("li")
const row = (page: Page, text: string) => rows(page).filter({ hasText: text })
const box = (page: Page) => page.locator('[data-tp-part="transcript"] textarea').filter({ visible: true }).first()

async function open(browser: Browser, origin: string, phone: boolean): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext(phone ? PHONE : DESKTOP)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  await page.goto(`${origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
  await box(page).waitFor()
  return { page, close: () => context.close() }
}

const pushLive = (page: Page, live: unknown) =>
  page.evaluate(
    ({ taskId, tabId, live }) => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      demo.putLive(taskId, tabId, live)
      demo.push("live.update", { taskId, tabId, live, at: Date.now() })
    },
    { taskId: TASK, tabId: TAB, live },
  )

const write = (page: Page, firstIndex: number, role: string, text: string) =>
  page.evaluate(
    ({ taskId, tab, firstIndex, role, text }) => {
      const messages = [{ role, timestamp: new Date().toISOString(), blocks: [{ type: "text", text }] }]
      const data = { taskId, tab, source: "history", history: { messages, firstIndex }, cursor: `c-${firstIndex}` }
      Reflect.get(globalThis, "__roveDemo").push("transcript.update", data)
    },
    { taskId: TASK, tab: TAB, firstIndex, role, text },
  )

const countEachFrame = (page: Page, text: string) =>
  page.evaluate((text) => {
    const seen: number[] = []
    Reflect.set(globalThis, "__timesDrawn", seen)
    const look = () => {
      const chat = [...document.querySelectorAll('[data-tp-part="transcript"]')].find((el) => el.clientHeight > 0)
      const count = (chat?.textContent ?? "").split(text).length - 1
      if (seen.at(-1) !== count) seen.push(count)
      requestAnimationFrame(look)
    }
    look()
  }, text)

async function below(page: Page, upper: string, lower: string): Promise<boolean> {
  const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
  const [top, bottom] = await Promise.all(
    [upper, lower].map((text) => thread.getByText(text, { exact: true }).last().boundingBox({ timeout: 2000 }).catch(() => null)),
  )
  return !!top && !!bottom && top.y < bottom.y
}

async function mirror(from: Page, to: readonly Page[]): Promise<unknown> {
  const live = await from.evaluate(
    ({ taskId, tabId }) => Reflect.get(globalThis, "__roveDemo").liveOf(taskId, tabId),
    { taskId: TASK, tabId: TAB },
  )
  for (const page of to) await pushLive(page, live)
  return live
}

async function waitQueue(page: Page, text: string, want: boolean, timeout = 2000): Promise<boolean> {
  return row(page, text)
    .first()
    .waitFor({ state: want ? "visible" : "detached", timeout })
    .then(
      () => true,
      () => false,
    )
}

const hasQueued = (page: Page, text: string) =>
  page.waitForFunction(
    ({ taskId, tabId, text }) => {
      const live = Reflect.get(globalThis, "__roveDemo").liveOf(taskId, tabId)
      return live?.followUpsWaiting?.some((one: { text: string }) => one.text === text) === true
    },
    { taskId: TASK, tabId: TAB, text },
    { timeout: 3000 },
  )

export async function botQueue(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const fail = (text: string) => failures.push(`bot queue: ${text}`)
  const a = await open(browser, origin, false)
  const b = await open(browser, origin, true)
  try {
    await box(a.page).fill(FIRST)
    await box(a.page).press("Enter")
    await hasQueued(a.page, FIRST)
    await box(a.page).waitFor()
    const live = await mirror(a.page, [a.page, b.page])
    await a.page.waitForTimeout(1000)
    if (shots) {
      await a.page.screenshot({ path: `${shots}/desktop.png` })
      await b.page.screenshot({ path: `${shots}/phone.png` })
    }
    if (!(await waitQueue(a.page, FIRST, true))) fail(`the sending device lost "${FIRST}"`)
    else if ((await row(a.page, FIRST).count()) !== 1)
      fail(`the sending device draws ${await row(a.page, FIRST).count()} rows for one message`)
    const onB = await waitQueue(b.page, FIRST, true)
    if (!onB) {
      const late = await waitQueue(b.page, FIRST, true, 8000)
      const holds = await b.page.evaluate(({ taskId, tabId }) => JSON.stringify(Reflect.get(globalThis, "__roveDemo").liveOf(taskId, tabId)?.followUpsWaiting), { taskId: TASK, tabId: TAB })
      fail(`the other device did not see "${FIRST}" in its queue; later: ${late}, its data: ${holds}, sent: ${JSON.stringify(live).slice(0, 300)}`)
    }
    if (!onB) return failures

    step()
    const buttons = await row(b.page, FIRST).getByRole("button").evaluateAll((els) =>
      els.map((el) => el.getAttribute("aria-label") ?? ""),
    )
    if (!buttons.includes("Send now (stops this turn)") || !buttons.includes("Edit") || !buttons.includes("Remove"))
      fail(`the waiting row's buttons are ${buttons.join()}`)

    await row(b.page, FIRST).getByRole("button", { name: "Send now (stops this turn)" }).click()
    await b.page.waitForFunction(
      ({ taskId, tabId }) =>
        Reflect.get(globalThis, "__roveDemo").liveOf(taskId, tabId)?.followUpsWaiting?.[0]?.sending === true,
      { taskId: TASK, tabId: TAB },
    )
    await mirror(b.page, [a.page, b.page])
    for (const [name, page] of [
      ["desktop", a.page],
      ["phone", b.page],
    ] as const) {
      const said = await row(page, FIRST)
        .locator('[role="img"]')
        .first()
        .getAttribute("aria-label")
        .catch(() => null)
      if (said !== "Sending") fail(`${name}: a send-now row reads "${said}"`)
    }
    await row(a.page, FIRST).getByRole("button", { name: "Send now (stops this turn)" }).click()
    const refused = a.page.locator("[data-pill-toast]").filter({ hasText: "Already going in" }).filter({ visible: true })
    if (
      !(await refused
        .first()
        .waitFor({ timeout: 2000 })
        .then(
          () => true,
          () => false,
        ))
    )
      fail("a second Send now from the other device did not say it was already going in")
    if (!(await waitQueue(b.page, FIRST, true, 500))) fail("the row vanished after the refused Send now")

    step()
    const waiting = (live as { followUpsWaiting: { id: string; text: string }[] }).followUpsWaiting
    const sent = waiting.map(({ id, text }) => ({ id, text, at: Date.now() }))
    const taken = { ...(live as object), followUpsWaiting: [], followUpsSent: sent, settled: "", text: BEFORE }
    const both = [
      ["desktop", a.page],
      ["phone", b.page],
    ] as const
    for (const [, page] of both) await countEachFrame(page, FIRST)
    for (const [name, page] of both) {
      await pushLive(page, taken)
      if (!(await waitQueue(page, FIRST, false))) fail(`${name}: "${FIRST}" stayed in the list after the bot took it`)
      await page.waitForTimeout(300)
      if (shots) await page.screenshot({ path: `${shots}/${name}-taken.png` })
      const early = await below(page, BEFORE, FIRST)
      await write(page, 900, "assistant", BEFORE)
      await pushLive(page, { ...taken, text: "" })
      await page.waitForTimeout(300)
      await write(page, 901, "user", FIRST)
      await write(page, 902, "assistant", AFTER)
      await page.waitForTimeout(300)
      if (shots) await page.screenshot({ path: `${shots}/${name}-written.png` })
      if (!early || !(await below(page, BEFORE, FIRST)))
        fail(`${name}: "${FIRST}" moved past what the bot said before it read it`)
      if (!(await below(page, FIRST, AFTER))) fail(`${name}: the answer to "${FIRST}" is not under it`)
      const counts = await page.evaluate(() => Reflect.get(globalThis, "__timesDrawn") as number[])
      if (counts.join() !== "1") fail(`${name}: "${FIRST}" was drawn ${counts.join(", then ")} times on its way in`)
    }

    step()
    await box(b.page).fill(SECOND)
    await box(b.page).press("Enter")
    await hasQueued(b.page, SECOND)
    await mirror(b.page, [a.page, b.page])
    for (const [name, page] of [
      ["desktop", a.page],
      ["phone", b.page],
    ] as const) {
      if (!(await waitQueue(page, SECOND, true))) fail(`${name}: did not see "${SECOND}" from the phone`)
    }
    await row(a.page, SECOND).getByRole("button", { name: "Edit" }).click()
    await a.page.waitForFunction(
      ({ taskId, tabId, text }) => {
        const live = Reflect.get(globalThis, "__roveDemo").liveOf(taskId, tabId)
        return (
          Array.isArray(live?.followUpsWaiting) &&
          !live.followUpsWaiting.some((one: { text: string }) => one.text === text)
        )
      },
      { taskId: TASK, tabId: TAB, text: SECOND },
    )
    await mirror(a.page, [a.page, b.page])
    for (const [name, page] of [
      ["desktop", a.page],
      ["phone", b.page],
    ] as const) {
      if (!(await waitQueue(page, SECOND, false))) fail(`${name}: "${SECOND}" stayed after Edit took it back`)
    }
    if (!(await box(a.page).inputValue()).includes(SECOND)) fail("Edit did not put the text in its own draft")
    if ((await box(b.page).inputValue()) !== "") fail("Edit copied its draft to the other device")

    step()
    await box(b.page).fill(THIRD)
    await box(b.page).press("Enter")
    await hasQueued(b.page, THIRD)
    await mirror(b.page, [a.page, b.page])
    if (!(await waitQueue(a.page, THIRD, true))) fail(`desktop did not see "${THIRD}" before the reload`)
    await a.page.reload()
    await a.page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
    await a.page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
    await box(a.page).waitFor()
    if (!(await waitQueue(a.page, THIRD, true, 3000))) fail(`desktop lost "${THIRD}" after a reload`)
  } catch (err) {
    fail(`${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  } finally {
    await a.close()
    await b.close()
  }
  return failures
}

if (import.meta.main) {
  const site = await openWebSite(process.env.ROVE_BOT_QUEUE_URL)
  const browser = await engine.launch()
  const failures = await botQueue(browser, site.origin, process.env.ROVE_BOT_QUEUE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "bot queue: both devices show the same waiting messages")
  process.exit(failures.length ? 1 : 0)
}
