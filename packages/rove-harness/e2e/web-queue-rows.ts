import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const shots = process.env.ROVE_QUEUE_ROWS_SHOTS
const site = await openWebSite(process.env.ROVE_QUEUE_ROWS_URL)
const browser = await engine.launch()
const failures: string[] = []

const WAITS = {
  unsure: "Check if it arrived",
  answer: "Needs your answer",
  limit: "Usage limit",
  engine: "Session stopped",
  line: "Queued",
  quiet: "Session is quiet",
}

async function run(name: string, session: string, width: number, height: number, touch: boolean) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  try {
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
    await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
    await page.evaluate((states) => {
      const demo = Reflect.get(globalThis, "__roveDemo")
      const items = states.map((waits, i) => ({
        id: `q-${i + 1}`,
        taskId: "B-ALFRED",
        tabId: "tab-1",
        text: "then run the tests again and tell me which ones changed since yesterday",
        at: 0,
        waits,
      }))
      demo.put("queue.list", { items })
    }, Object.keys(WAITS))
    await page.getByText(session, { exact: true }).filter({ visible: true }).first().click()
    const rows = page.locator('[data-tp-part="composer-queue"]').filter({ visible: true }).locator("li")
    await rows.nth(5).waitFor()
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
        ),
    )
    for (const [i, [waits, label]] of Object.entries(WAITS).entries()) {
      step()
      const row = rows.nth(i)
      const said = await row.evaluate((li) => {
        const said = li.querySelector("[data-queue-tag]")
        return said ? said.textContent : li.querySelector("[role=img]")?.getAttribute("aria-label")
      })
      if (!said?.includes(label)) failures.push(`${name}: row ${i + 1} reads "${said}", want "${label}"`)
      const box = await row.boundingBox()
      if (!box || box.x < 0 || box.x + box.width > width) failures.push(`${name}: row ${i + 1} runs past the screen`)
      const words = await row.locator("[data-tip-cut]").boundingBox()
      if (!words || words.width < 48) failures.push(`${name}: row ${i + 1} leaves ${words?.width ?? 0}px for its words`)
      const buttons = await row.getByRole("button").count()
      const want = waits === "quiet" ? 3 : 2
      if (buttons !== want) failures.push(`${name}: row ${i + 1} has ${buttons} buttons, want ${want}`)
    }
    const card = await rows.first().evaluate((row) => {
      const list = row.closest("ul")
      return {
        first: !!list && !!list.closest('[data-tp-part="composer-row"] > :first-child'),
        height: list?.parentElement?.clientHeight ?? 0,
        over: Math.round(
          (list?.closest("form")?.getBoundingClientRect().top ?? 0) -
            (list?.closest('[data-tp-part="composer-row"]')?.getBoundingClientRect().top ?? 0),
        ),
      }
    })
    step()
    if (!card.first) failures.push(`${name}: the queue is not at the top of the message box`)
    if (card.over > 0) failures.push(`${name}: the message box covers ${card.over}px of what is above it`)
    if (card.height > 170) failures.push(`${name}: six queued messages take ${card.height}px instead of scrolling`)
    if (shots) await page.screenshot({ path: `${shots}/queue-${name}.png` })
  } catch (err) {
    failures.push(`${name}: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`)
  }
  await context.close()
}

for (const [view, session] of [
  ["chat", "Alfred"],
  ["terminal", "Retry failed charges"],
] as const) {
  await run(`${view}-desktop`, session, 1440, 900, false)
  await run(`${view}-phone`, session, 390, 844, true)
}
await browser.close()
site.close()
if (failures.length > 0) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("queue rows: each says what it waits for, in Chat and over the terminal, at 1440 and 390")
