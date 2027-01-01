import type { Browser } from "@playwright/test"

const STEP_MS = 10_000
const TASK = "T-IDLE"
const ROW = "Fix layout shift on the pricing page"
const AWAY_PX = 300

const DIAGRAM = "\n\n```mermaid\nflowchart TD\n  A[Open the page] --> B[Load the fonts]\n  B --> C[Show the cards]\n```\n\nThat is the whole order."

const TURNS = Array.from({ length: 24 }, (_, i) => ({
  role: i % 2 ? "assistant" : "user",
  timestamp: new Date(Date.UTC(2026, 11, 24, 9, i)).toISOString(),
  blocks: [{ type: "text", text: `Message ${i + 1}. The plan cards have no height until their fonts arrive, so everything below moves.${i === 23 ? DIAGRAM : ""}` }],
}))

const SHORT = TURNS.slice(0, 2)

async function allInView(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" })
  await context.addInitScript((id) => localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id])), TASK)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
    await page.evaluate(
      ({ messages, taskId, title }) => {
        const demo = Reflect.get(window, "__roveDemo")
        const hit = { taskId, title, tabId: "tab-1", role: "assistant", at: messages[1]?.timestamp, snippet: "Message 2. The plan cards" }
        demo.put("output.read", { source: "history", history: { messages, firstIndex: 0, totalMessages: 2 }, cursor: "c", olderCursor: null })
        demo.put("task.tabs", { $by: "taskId", "*": { tabs: [{ id: "tab-1", kind: "engine", title: "claude", engineName: "Claude", alive: true, engineAlive: true }] } })
        demo.put("sessions.search", { matches: [hit], skipped: [], truncated: false })
      },
      { messages: SHORT, taskId: TASK, title: ROW },
    )
    await page.getByRole("button", { name: ROW }).filter({ visible: true }).first().waitFor()
    await page.keyboard.press("ControlOrMeta+k")
    await page.locator(".palette input").fill("Message 2")
    await page.locator(".palette button").filter({ hasText: "Message 2." }).click()
    await thread.getByText("Message 2.").waitFor()
    await page.evaluate(
      ({ messages, taskId }) =>
        Reflect.get(window, "__roveDemo").push("transcript.update", {
          taskId,
          reset: true,
          source: "history",
          history: { messages, firstIndex: 0, totalMessages: messages.length },
          cursor: "d",
        }),
      { messages: TURNS.slice(0, 3), taskId: TASK },
    )
    await thread.getByText("Message 3.").waitFor()
    await page.waitForTimeout(300)
    if (shots) await page.screenshot({ path: `${shots}/chat-end-in-view.png` })
    if (await page.getByText("New messages", { exact: true }).filter({ visible: true }).count())
      failures.push("a short chat opened from a search: New messages shows while the whole chat is on screen")
  } catch (err) {
    failures.push(`a short chat opened from a search: ${String(err).split("\n").slice(0, 3).join(" ")}`)
  }
  await context.close()
  return failures
}

export async function chatEnd(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const fail = (text: string) => failures.push(`a session's chat on a phone: ${text}`)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  await context.addInitScript((id) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" })), TASK)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true })
  const below = () =>
    thread.evaluate(
      (el) =>
        new Promise<number>((done) =>
          requestAnimationFrame(() => {
            const laidOut = new ResizeObserver(() => {
              laidOut.disconnect()
              done(Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))
            })
            laidOut.observe(el)
          }),
        ),
    )
  const painted = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const grow = (px: number) =>
    page.evaluate((px) => {
      const last = [...document.querySelectorAll<HTMLElement>('[data-tp-part="transcript-thread"] [data-tp-part="entry"]')].at(-1)
      if (last) last.style.paddingTop = `${px}px`
    }, px)
  const atEnd = async (when: string) => {
    await painted()
    const px = await below()
    if (px > 1) fail(`${when}, it sits ${px}px above its newest message`)
  }
  try {
    await page.goto(`${origin}/demo.html?bots`)
    await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
    await page.evaluate(
      (messages) => {
        const demo = Reflect.get(window, "__roveDemo")
        const history = { messages, firstIndex: 0, totalMessages: messages.length }
        demo.put("output.read", { source: "history", history, cursor: "c", olderCursor: null })
        demo.put("task.tabs", { $by: "taskId", "*": { tabs: [{ id: "tab-1", kind: "engine", title: "claude", engineName: "Claude", alive: true, engineAlive: true }] } })
      },
      TURNS,
    )
    const row = page.getByRole("button", { name: ROW }).filter({ visible: true }).first()
    await row.tap()
    await thread.getByText("Message 24.").waitFor()
    if ((await thread.evaluate((el) => el.scrollHeight - el.clientHeight)) < AWAY_PX * 2) fail("the chat is too short to test")
    await thread.locator('[data-md-diagram="drawn"] img').waitFor()
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY))
    if (shots) await page.screenshot({ path: `${shots}/chat-end-phone.png` })
    await atEnd("opened, once its diagram is drawn")
    await grow(200)
    await atEnd("after its newest message grew")
    await page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true }).first().tap()
    await thread.waitFor({ state: "hidden" })
    await grow(400)
    await row.tap()
    await thread.waitFor()
    await atEnd("opened again after it grew behind the list")
    await thread.dispatchEvent("wheel", { deltaY: -AWAY_PX })
    await thread.evaluate((el, px) => el.scrollBy(0, -px), AWAY_PX)
    await painted()
    const reading = () => thread.getByText("Message 20.").evaluate((el) => Math.round(el.getBoundingClientRect().top))
    const [before, end] = [await reading(), await below()]
    if (end < AWAY_PX - 1) fail(`scrolling up ${AWAY_PX}px left it ${end}px above the end`)
    await grow(600)
    await painted()
    const moved = (await reading()) - before
    if (moved !== 0) fail(`scrolled up, the message being read moved ${moved}px when the newest one grew`)
  } catch (err) {
    fail(String(err).split("\n").slice(0, 4).join(" "))
  }
  await context.close()
  return [...failures, ...(await allInView(browser, origin, shots))]
}

if (import.meta.main) {
  const { chromium } = await import("@playwright/test")
  const { openWebSite } = await import("./web-site.ts")
  const site = await openWebSite(process.env.ROVE_CHAT_OPEN_URL)
  const browser = await chromium.launch()
  const failures = await chatEnd(browser, site.origin, process.env.ROVE_END_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.map((line) => `✗ ${line}`).join("\n") : "a session's chat on a phone stays at its newest message")
  process.exit(failures.length ? 1 : 0)
}
