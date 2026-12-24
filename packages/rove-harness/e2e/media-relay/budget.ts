import { join } from "node:path"
import type { Browser, WebSocketRoute } from "@playwright/test"
import { FRAME, type Said, tab, wide } from "./guards.ts"
import { openFile } from "./relay.ts"

export async function rationed(browser: Browser, url: string, out: string): Promise<Said[]> {
  const context = await wide(browser)
  const said: Said[] = []
  const saw = (what: string, ok: boolean, detail = "it did not") => said.push({ what, wrong: ok ? "" : detail })
  try {
    const page = await tab(context, url)
    await openFile(page, "big.wav", false)
    const costly = page.getByRole("button", { name: /^Play \(150\.0 MB, about 13% of today/ })
    await costly.waitFor()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(out, "budget-cost.png") })
    saw("a large recording says what it costs before it plays", true)

    await openFile(page, "long.wav", false)
    const audio = page.frameLocator(FRAME).locator("audio")
    await audio.waitFor()
    const spent = page.getByText("Recordings have used their share of today’s relay data")
    for (let at = 30; at < 1800 && !(await spent.isVisible()); at += 90) {
      await audio
        .evaluate((el: HTMLMediaElement, to) => {
          el.currentTime = to
        }, at)
        .catch(() => undefined)
      await page.waitForTimeout(700)
    }
    saw("at their share of the day recordings stop and say so", await spent.isVisible())
    await page.screenshot({ path: join(out, "budget-spent.png") })
    await openFile(page, "README.md", false)
    await page.getByRole("heading", { name: "Storefront", exact: true }).waitFor()
    const again = await tab(context, url)
    await openFile(again, "README.md", false)
    await again.getByRole("heading", { name: "Storefront", exact: true }).waitFor()
    saw("after that files and new tabs still open", true)
  } catch (err) {
    saw("the day's share", false, String(err).slice(0, 400))
    await context.pages()[0]?.screenshot({ path: join(out, "stuck-budget.png") })
  } finally {
    await context.close()
  }
  return said
}

export async function cutOff(browser: Browser, url: string, out: string): Promise<Said[]> {
  const context = await wide(browser)
  const said: Said[] = []
  const saw = (what: string, ok: boolean) => said.push({ what, wrong: ok ? "" : "it did not" })
  let spent = false
  const open = new Set<WebSocketRoute>()
  await context.routeWebSocket(/__alma_e2e__/, (ws) => {
    if (spent) return void ws.close({ code: 1011 })
    ws.connectToServer()
    open.add(ws)
  })
  const text = /relay data for this computer is used up; it works again at \d\d:\d\d/
  try {
    const page = await tab(context, url)
    spent = true
    for (const ws of open) await ws.close({ code: 4429, reason: "this pairing used its relay budget for today" })
    const shown = page.getByText(text).first()
    saw(
      "a page cut off at the relay's limit says why and until when",
      await shown.waitFor({ timeout: 20_000 }).then(
        () => true,
        () => false,
      ),
    )
    await page.screenshot({ path: join(out, "budget-cut-open.png") })
    const fresh = await context.newPage()
    await fresh.goto(url)
    saw(
      "a new tab says the same",
      await fresh
        .locator("#relay-status")
        .getByText(text)
        .waitFor({ timeout: 30_000 })
        .then(
          () => true,
          () => false,
        ),
    )
    await fresh.screenshot({ path: join(out, "budget-cut-new.png") })
  } catch (err) {
    said.push({ what: "being cut off at the relay's limit", wrong: String(err).slice(0, 400) })
  } finally {
    await context.close()
  }
  return said
}
