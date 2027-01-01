import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { look, panel, quick } from "./combined/open.ts"
import { texts } from "./docs/long.ts"
import { PHONE, WIDE, check, home, shoot, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const MOST_BLOCKED_MS = 1000
const LAST = 6999

const watchBlocks = (page: Page) =>
  page.evaluate(() => {
    const kept = window as unknown as { blocked: number }
    let last = performance.now()
    kept.blocked = 0
    const tick = () => {
      const now = performance.now()
      kept.blocked = Math.max(kept.blocked, now - last)
      last = now
      setTimeout(tick, 8)
    }
    tick()
  })
const blocked = (page: Page) => page.evaluate(() => Math.round((window as unknown as { blocked: number }).blocked))

const source = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = phone ? "phone" : "desktop"
  const name = "long-list.md"
  await writeFile(join(await worktree(home, task), name), texts.bullets)
  const page = await visit(context, task, phone, false)
  await quick(page, phone, name)
  await panel(page).getByText("last words").waitFor({ state: "attached" })
  await page.waitForTimeout(1500)
  await watchBlocks(page)
  await look(page, phone, "Source")
  const row = (n: number) => panel(page).locator(phone ? "[data-lines]" : ".cm-line", { hasText: `- row ${n} with` })
  await row(5).waitFor()
  const coloured = await until(async () => (await row(5).locator("span", phone ? { hasText: "`code`" } : {}).count()) > 0)
  await page.waitForTimeout(3000)
  const longest = await blocked(page)
  check(`${at}: the Source view of 7,000 list rows never blocks the page for a second`, longest <= MOST_BLOCKED_MS, longest)
  console.log(`  ${at} longest block: ${longest} ms`)
  check(`${at}: and its code is coloured`, coloured)
  await shoot(page, `source-${at}`)
  const end = await until(async () => {
    await panel(page).locator(phone ? "[data-diff-scroll]" : ".cm-scroller").evaluate((box) => box.scrollTo(0, box.scrollHeight))
    return (await row(LAST).count()) > 0
  }, 30_000)
  check(`${at}: scrolled to the end, the last row carries its line in the file`, end && (phone ? (await row(LAST).getAttribute("data-lines")) === `${LAST + 3}` : (await panel(page).locator(".cm-lineNumbers").innerText()).includes(`${LAST + 3}`)))
}

await walk([
  ["desktop", WIDE, source(false)],
  ["phone", PHONE, source(true)],
])
