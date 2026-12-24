import type { BrowserContext, Page } from "@playwright/test"
import { ENGINE } from "./cross/page.ts"
import { PHONE, type Step, check, until, visit, walk } from "./docs/stand.ts"

const GAPS = [0, 100, 200, 300]
const ROUNDS = 2
const named = (gap: number) => (gap < 0 ? "same moment" : `${gap} ms apart`)

const press = (page: Page, gap: number) =>
  page.evaluate(async (ms) => {
    const log = (window as unknown as { backs: string[] }).backs
    const say = (what: string) => log.push(`${Math.round(performance.now())} ${what} ${JSON.stringify(history.state)}`)
    say("press 1")
    history.back()
    if (ms >= 0) await new Promise((done) => setTimeout(done, ms))
    say("press 2")
    history.back()
  }, gap)

const record = () => {
  const log: string[] = []
  Object.assign(window, { backs: log })
  addEventListener("popstate", () => log.push(`${Math.round(performance.now())} pop ${JSON.stringify(history.state)}`), true)
  const go = history.go.bind(history)
  history.go = (by?: number) => {
    log.push(`${Math.round(performance.now())} rove go ${by} ${JSON.stringify(history.state)}`)
    go(by)
  }
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { backs: string[] }).backs)

async function bare(context: BrowserContext): Promise<void> {
  const site = Bun.serve({ port: 0, fetch: () => new Response("<!doctype html><p>x", { headers: { "content-type": "text/html" } }) })
  for (const gap of GAPS) {
    const ends: unknown[] = []
    let last: string[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const page = await context.newPage()
      await page.addInitScript(record)
      await page.goto(site.url.href)
      await page.evaluate(() => { for (const at of [1, 2, 3, 4]) history.pushState({ at }, "") })
      await page.waitForTimeout(200)
      await press(page, gap)
      await page.waitForTimeout(1000)
      ends.push(await page.evaluate(() => history.state?.at ?? 0))
      last = await said(page)
      await page.close()
    }
    console.log(`BARE ${ENGINE} ${named(gap)}: from 4 ended at ${ends.join(" ")}\n  ${last.join("\n  ")}`)
  }
  site.stop(true)
}

const where = async (page: Page): Promise<string> => {
  const at = page.locator('[data-phone-tabs] [data-tab="sessions"][aria-current="page"]').filter({ visible: true })
  if (await at.count()) return "list"
  return (await page.getByLabel("Search text in files").filter({ visible: true }).count()) ? "files" : "session"
}

async function rove(context: BrowserContext, A: string): Promise<void> {
  await context.addInitScript(record)
  for (const gap of GAPS) {
    const ends: string[] = []
    let last: string[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const page = await visit(context, A, true)
      const ready = await until(async () => (await where(page)) === "files" && (await page.evaluate(() => history.state?.roveBack)) === 2, 5000)
      if (!ready) {
        ends.push("not-ready")
        await page.close()
        continue
      }
      await page.evaluate(() => { (window as unknown as { backs: string[] }).backs.length = 0 })
      await press(page, gap)
      await page.waitForTimeout(1500)
      ends.push(await where(page))
      last = await said(page)
      await page.close()
    }
    console.log(`ROVE ${ENGINE} ${named(gap)}: from files ended at ${ends.join(" ")}\n  ${last.join("\n  ")}`)
    if (gap >= 100) check(`${ENGINE}: two Backs ${named(gap)} go from Files to the list`, ends.every((end) => end === "list"), ends)
  }
}

const steps: Step[] = [
  ["bare", PHONE, bare],
  ["rove", PHONE, rove],
]
await walk(steps)
