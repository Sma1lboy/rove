import type { Browser, Page } from "@playwright/test"

export type Sent = { op: string; args: Record<string, unknown> }
export function spyOps(): void {
  const parse = JSON.parse
  const sent: Sent[] = []
  Reflect.set(window, "__sent", sent)
  JSON.parse = function (this: unknown, text: string, reviver?: Parameters<typeof parse>[1]) {
    const value = parse.call(this, text, reviver)
    if (value && typeof value === "object" && typeof value.op === "string" && "id" in value)
      sent.push({ op: value.op, args: value.args ?? {} })
    return value
  } as typeof JSON.parse
}

export async function engines(browser: Browser, origin: string, failures: string[]): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page: Page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(spyOps)
  await page.addInitScript(() => sessionStorage.setItem("rove.web.settings", JSON.stringify({ section: "engines" })))
  await page.goto(`${origin}/demo.html`)
  const list = page.locator("[data-engine-list] [data-engine]")
  await list.nth(1).waitFor()
  await page.waitForTimeout(800)
  const order = () => page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")]
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .map((e) => e.dataset.engine))
  const before = await order()
  const drag = async (escape = false) => {
    const a = await list.nth(0).boundingBox()
    const b = await list.nth(1).boundingBox()
    if (!a || !b) throw new Error("no engine rows")
    await page.mouse.move(b.x + 200, b.y + 20)
    await page.mouse.down()
    await page.mouse.move(a.x + 200, a.y + 10, { steps: 8 })
    if (escape) await page.keyboard.press("Escape")
    await page.mouse.up()
  }
  await drag(true)
  await page.waitForTimeout(300)
  if ((await order()).join() !== before.join()) failures.push(`engines escape: ${(await order()).join()}`)
  await page.evaluate(`__roveDemo.load.set("hold")`)
  await drag()
  const swapped = [before[1], before[0], ...before.slice(2)].join()
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(100)
    const now = (await order()).join()
    if (now !== swapped) failures.push(`engines held drop at ${i * 100}ms: ${now} (want ${swapped})`)
  }
  const saves = await page.evaluate(() => (Reflect.get(window, "__sent") as Sent[]).filter((s) => s.op === "engine.setOrder"))
  if (saves.length !== 1 || (saves[0]?.args.ids as string[]).slice(0, 2).join() !== swapped.split(",").slice(0, 2).join())
    failures.push(`engines save: ${JSON.stringify(saves)}`)
  await page.waitForTimeout(3200)
  if ((await order()).join() !== swapped) failures.push(`engines save never answers: ${(await order()).join()} (want ${swapped})`)
  await page.evaluate(`__roveDemo.load.set("fail")`)
  await page.waitForTimeout(400)
  if ((await order()).join() !== before.join()) failures.push(`engines save failed: ${(await order()).join()} (want ${before.join()})`)
  if ((await page.locator("[data-sonner-toast]").count()) === 0) failures.push("engines save failed: no toast")
  await page.evaluate(`__roveDemo.load.set("live")`)
  await context.close()
  await engineEdge(browser, origin, failures)
}

async function engineEdge(browser: Browser, origin: string, failures: string[]): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 240 } })
  const page: Page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.addInitScript(spyOps)
  await page.addInitScript(() => sessionStorage.setItem("rove.web.settings", JSON.stringify({ section: "engines" })))
  const list = page.locator("[data-engine-list] [data-engine]")
  const load = async () => {
    await page.goto(`${origin}/demo.html`)
    await list.nth(2).waitFor({ state: "attached" })
    await page.waitForTimeout(800)
  }
  await load()
  const ids = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")].map((e) => e.dataset.engine as string),
  )
  const box = async (i: number) => {
    const b = await list.nth(i).boundingBox()
    if (!b) throw new Error(`no engine ${i}`)
    return b
  }
  const last = ids.length - 1
  const view = page.viewportSize()?.height ?? 240
  const order = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-engine-list] [data-engine]")]
        .sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)
        .map((e) => e.dataset.engine)
        .join(),
    )
  const saved = () => page.evaluate(() => (Reflect.get(window, "__sent") as Sent[]).filter((s) => s.op === "engine.setOrder"))
  const listEnd = () => page.locator("[data-engine-list]").evaluate((el) => el.getBoundingClientRect().bottom)
  const dragPastTheEnd = async () => {
    if ((await box(last)).y + 30 < view) failures.push("engines edge: the last engine starts in view")
    const a = await box(0)
    await page.mouse.move(a.x + 200, a.y + 20)
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(a.x + 200, a.y + 20 + i * 2)
    await page.mouse.move(a.x + 200, view - 6, { steps: 8 })
    for (let i = 0; i < 200 && (await listEnd()) > view - 6; i++) await page.waitForTimeout(25)
    await page.waitForTimeout(300)
    if ((await listEnd()) > view - 6) failures.push("engines edge: the page never scrolled past the list")
  }
  const want = [...ids.slice(1), ids[0]].join()
  await dragPastTheEnd()
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.waitForTimeout(300)
  const cancelled = await saved()
  if (cancelled.length !== 0) failures.push(`engines Escape saved: ${JSON.stringify(cancelled)}`)
  if ((await order()) !== ids.join()) failures.push(`engines Escape order: ${await order()}`)
  await load()
  await dragPastTheEnd()
  const now = await order()
  await page.mouse.up()
  await page.waitForTimeout(300)
  if (now !== want) failures.push(`engines edge preview before letting go: ${now} (want ${want})`)
  const saves = await saved()
  if (saves.length !== 1 || (saves[0]?.args.ids as string[]).join() !== want)
    failures.push(`engines edge save: ${JSON.stringify(saves)}`)
  await context.close()
}
