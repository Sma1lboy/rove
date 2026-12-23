import type { Page } from "@playwright/test"
import { LARGE_CELLS } from "./notebook-samples.ts"

interface Walk {
  readonly view: "desktop" | "phone"
  readonly page: Page
  readonly open: (name: string, ready: string) => Promise<number>
  readonly check: (name: string, ok: boolean, saw?: unknown) => void
  readonly shot: (name: string) => Promise<void>
}

const CELL = "[data-cell]"

export async function walkNotebooks({ view, page, open, check, shot }: Walk): Promise<void> {
  const seen = (selector: string) => page.locator(selector).filter({ visible: true })
  const text = async () => (await seen("[data-notebook]").first().innerText()).replace(/\s+/g, " ")
  const from = Date.now()
  const at = (what: string) => console.log(`${view} ${((Date.now() - from) / 1000).toFixed(1)}s ${what}`)
  const said = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ")
  const show = (n: number) => seen(CELL).nth(n).evaluate((el) => el.scrollIntoView({ block: "start" }))
  const passes = async (name: string, run: () => Promise<unknown>) => {
    const ok = await run().then(
      () => true,
      () => false,
    )
    check(`${view}: ${name}`, ok, ok ? undefined : "not seen")
  }

  await open("report.ipynb", CELL)
  await passes("math is drawn", () => seen(".katex-display").first().waitFor({ timeout: 10_000 }))
  const first = seen(CELL).first()
  await passes("an attached and a neighbouring picture", async () => {
    await page.waitForFunction(
      () => {
        const cell = [...document.querySelectorAll("[data-cell]")].find((el) => (el as HTMLElement).offsetParent)
        const drawn = [...(cell?.querySelectorAll("img") ?? [])].filter((img) => img.naturalWidth === 64)
        return drawn.length === 2
      },
      undefined,
      { timeout: 10_000 },
    )
  })
  check(`${view}: HTML in Markdown is cleaned`, (await first.locator("b, strong").count()) > 0 && (await page.evaluate(() => !("leaked" in window))))
  check(`${view}: a dollar price is no math`, (await text()).includes("$5 is not math"), (await text()).slice(0, 400))
  await shot("notebook-top")
  await show(2)
  await passes("code is coloured", () => seen(`${CELL} code .text-syntax-keyword`).first().waitFor({ timeout: 10_000 }))
  check(`${view}: a progress line shows its last state`, !(await text()).includes("66%") && (await text()).includes("100%|#####| 3/3"))
  const table = page.frameLocator('iframe[title="Output of cell 4"]').frameLocator("iframe.on")
  await show(3)
  await passes("a table output", () => table.getByText("Lisbon").first().waitFor({ timeout: 10_000 }))
  const tall = () => seen('iframe[title="Output of cell 4"]').evaluate((el) => (el as HTMLElement).offsetHeight)
  await passes("the frame is as high as its table", async () => {
    for (let i = 0; i < 40 && (await tall()) === 160; i++) await page.waitForTimeout(100)
    const inner = await table.locator("table").evaluate((el) => el.getBoundingClientRect().height)
    if (Math.abs((await tall()) - inner) > 20) throw new Error(`${await tall()} for ${inner}`)
  })
  await shot("notebook-table")
  await show(6)
  const live = page.frameLocator('iframe[title="Output of cell 7"]').frameLocator("iframe.on").locator("#live")
  await passes("a script runs, cut off from the page and the network", async () => {
    await live.getByText("drawn").waitFor({ timeout: 10_000 })
    const tried = await live.innerText()
    if (tried !== "drawn parent:refused cookie:refused fetch:refused") throw new Error(tried)
  })
  await passes("the frame grows with its content", () =>
    page.waitForFunction(() => (document.querySelector('iframe[title="Output of cell 7"]') as HTMLElement)?.offsetHeight >= 300, undefined, { timeout: 5000 }),
  )
  await passes("what was not loaded is named", () => page.getByText(/Could not load http:\/\/127/).first().waitFor({ timeout: 5000 }))
  await shot("notebook-script")
  await show(9)
  check(`${view}: an error keeps its colours`, (await seen(`${CELL} pre .text-destructive`).count()) > 0)
  await shot("notebook-end")
  await seen(CELL).last().scrollIntoViewIfNeeded()
  await passes("an output Rove cannot draw says so", () => seen("text=application/vnd.plotly.v1+json").waitFor({ timeout: 5000 }))

  await open("cut.ipynb", CELL)
  check(`${view}: a cut notebook keeps its whole cells`, /breaks at line \d+, column \d+/.test(await said()) && (await seen(CELL).count()) === 5, await seen(CELL).count())
  await shot("notebook-cut")
  await open("garbage.ipynb", "text=This notebook cannot be read (line 1, column 1)")
  await open("not-a-notebook.ipynb", "text=This file has no notebook cells")
  await open("old.ipynb", CELL)
  check(`${view}: version 3`, /Old format.*1 \+ 1.*2/.test(await text()), await text())

  const largeMs = await open("large.ipynb", CELL)
  const scroll = await seen("[data-notebook]").evaluate(async (el) => {
    const frames: number[] = []
    let last = performance.now()
    for (let i = 0; i < 120; i++) {
      el.scrollTop += 900
      await new Promise((next) => requestAnimationFrame(next))
      const now = performance.now()
      frames.push(now - last)
      last = now
    }
    frames.sort((a, b) => a - b)
    return { worst: Math.round(frames.at(-1) ?? 0), p95: Math.round(frames[114] ?? 0), frames: el.querySelectorAll("iframe").length }
  })
  console.log(JSON.stringify({ view, notebookMs: largeMs, scroll }))
  check(`${view}: ${LARGE_CELLS} cells open`, (await seen(CELL).count()) >= 500, await seen(CELL).count())
  check(`${view}: only the frames nearby are live`, scroll.frames < 20, scroll)
  await shot("notebook-large")
  const rest = page.getByRole("button", { name: "Read the rest" })
  if (await rest.isVisible()) await rest.click()
  await passes("the rest of a large notebook", () =>
    page.waitForFunction((want) => [...document.querySelectorAll("[data-notebook]")].some((el) => el.children.length === want), LARGE_CELLS + 1, { timeout: 60_000 }),
  )
  at("all cells")
  for (let i = 0; i < 6; i++) {
    const left = await seen("[data-notebook]").evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollHeight - el.scrollTop - el.clientHeight
    })
    at(`at the end, ${left}px left`)
    await page.waitForTimeout(200)
  }
  const idle = await page.evaluate(async () => {
    let worst = 0
    let last = performance.now()
    for (let i = 0; i < 90; i++) {
      await new Promise((next) => requestAnimationFrame(next))
      const now = performance.now()
      worst = Math.max(worst, now - last)
      last = now
    }
    return Math.round(worst)
  })
  check(`${view}: the page stays responsive at the end`, idle < 1000, idle)
  const long = await seen("[data-notebook]").evaluate(async (el) => {
    const cell = el.lastElementChild as HTMLElement
    const before = cell.querySelectorAll("pre")[1]?.textContent?.length ?? 0
    const from = performance.now()
    const button = [...cell.querySelectorAll("button")].find((one) => one.textContent?.startsWith("Show all"))
    button?.click()
    await new Promise((next) => setTimeout(next, 0))
    await new Promise((next) => requestAnimationFrame(next))
    return { before, after: cell.querySelectorAll("pre")[1]?.textContent?.length ?? 0, ms: Math.round(performance.now() - from) }
  })
  console.log(JSON.stringify({ view, long }))
  check(`${view}: a long output opens in part, then in full`, long.before === 100_000 && long.after === 4_400_000, long)
  at("long output")
  await shot("notebook-large-end")

  if (view === "phone") return
  await open("report.ipynb", CELL)
  await page.getByRole("button", { name: "Source", exact: true }).filter({ visible: true }).click()
  await passes("the source is one click away", () => page.getByText('"cell_type": "markdown"').first().waitFor({ timeout: 10_000 }))
  await page.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).click()
  await seen(CELL).first().waitFor()
}
