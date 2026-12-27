import { join } from "node:path"
import { type Page, chromium, devices, webkit } from "@playwright/test"
import { toLineEnd } from "./line-end.ts"
import { matching, step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

interface Held {
  richDoc: { change(edit: (text: string) => string): void; text(): string }
}

const site = await openWebSite()
const shots = process.env.ROVE_RICH_EDITOR_SHOTS
const failures: string[] = []
const safari = process.argv.includes("webkit")
const SLOWEST_MIDDLE_MS = safari ? 120 : 80
const only = process.argv.slice(2).find((one) => one !== "webkit")
const TEXT = "[data-rich-editor] .ProseMirror"
const ROWS = 7000
const MOST_LAID_OUT = 20_000
const FIRST_ROWS_MS = 1000
const SLOWEST_MIDDLE_SCROLL_MS = 150
const words = (i: number) =>
  `row ${i} with **bold**, \`code\` and 一些中文 in one line${i % 9 ? "" : ", long enough to wrap on a phone".repeat(3)}.`
const rows = (make: (i: number) => string) => Array.from({ length: ROWS }, (_, i) => make(i)).join("")
const heading = (i: number) => (i % 500 === 250 ? `## Part ${i}\n\n` : "")
const kinds: Record<string, string> = {
  bullets: `# Long\n\n${rows((i) => `- ${words(i)}\n`)}\n## The end\n\nlast words\n`,
  numbers: `# Long\n\n${rows((i) => `${i + 1}. ${words(i)}\n`)}\n## The end\n\nlast words\n`,
  paragraphs: `# Long\n\n${rows((i) => `${heading(i)}${words(i)}\n\n`)}## The end\n\nlast words\n`,
}

const text = (page: Page) => page.evaluate(() => (window as unknown as Held).richDoc.text())
const change = (page: Page, from: string, to: string) =>
  page.evaluate(
    ([from, to]) =>
      (window as unknown as Held).richDoc.change((all) => all.replace(from as string, () => to as string)),
    [from, to],
  )
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))))

async function laidOut(page: Page, act: () => Promise<void>): Promise<number> {
  if (safari) return act().then(() => 0)
  await browser.startTracing(page, { categories: ["devtools.timeline"] })
  await act()
  const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: { name: string; args: { beginData?: { totalObjects?: number } } }[]
  }
  const sizes = traceEvents.filter((one) => one.name === "Layout").map((one) => one.args.beginData?.totalObjects ?? 0)
  return sizes.length ? Math.max(...sizes) : Number.POSITIVE_INFINITY
}

const openingTimes = (page: Page): Promise<[number, number]> =>
  page.evaluate(async (root) => {
    const button = [...document.querySelectorAll("button")].find((one) => one.textContent === "Formatted")
    const from = performance.now()
    const passed = () => Math.round(performance.now() - from)
    const shown = async (words: string) => {
      while (!document.querySelector(root)?.textContent?.includes(words)) await new Promise(requestAnimationFrame)
      const painted = new MessageChannel()
      const after = new Promise((done) => {
        painted.port1.onmessage = done
      })
      painted.port2.postMessage(0)
      await after
      return passed()
    }
    button?.click()
    return [await shown("row 5 with"), await shown("last words")] as [number, number]
  }, TEXT)

const seen = (page: Page) =>
  page.evaluate((root) => {
    const dom = document.querySelector(root) as HTMLElement
    const box = (dom.parentElement as HTMLElement).getBoundingClientRect()
    const found: { row: number; top: number; bottom: number; mark: string }[] = []
    const blocks: { top: number; bottom: number }[] = []
    for (const el of dom.querySelectorAll(":scope > :is(h1, h2, p), :scope > ul > li, :scope > ol > li")) {
      const at = el.getBoundingClientRect()
      if (!el.textContent || at.height === 0 || at.bottom <= box.top || at.top >= box.bottom) continue
      blocks.push({ top: at.top, bottom: at.bottom })
      const row = /^row (\d+) /.exec(el.textContent)
      if (row) found.push({ row: Number(row[1]), top: at.top, bottom: at.bottom, mark: "" })
    }
    return {
      rows: found,
      blocks,
      top: box.top,
      bottom: box.bottom,
      drawn: [...dom.querySelectorAll("p")].filter((p) => p.getClientRects().length > 0).length,
    }
  }, TEXT)

async function filled(page: Page, at: string, check: Check): Promise<void> {
  const { rows, blocks, top, bottom } = await seen(page)
  const skipped = rows.some((one, i) => i > 0 && one.row !== (rows[i - 1]?.row ?? 0) + 1)
  const edges = [top, ...blocks.flatMap((one) => [one.top, one.bottom]), bottom]
  const blank = Math.max(...edges.map((edge, i) => (i % 2 ? edge - (edges[i - 1] ?? 0) : 0)))
  check(
    rows.length > 1 && !skipped && blank < 80,
    `${at}: blank space where rows belong, rows ${rows[0]?.row} to ${rows[rows.length - 1]?.row}, ${Math.round(blank)}px empty`,
  )
}

let last: Page | undefined

async function evidence(name: string): Promise<string> {
  if (shots) await last?.screenshot({ path: join(shots, `failed-${name}.png`) })
  const focus = await last?.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))
  return `focus was on ${focus}`
}

type Check = (ok: boolean, what: string) => void

async function walk(kind: string, phone: boolean): Promise<void> {
  const check: Check = (ok, what) => {
    step()
    if (!ok) failures.push(`${kind} ${phone ? "phone" : "desktop"}: ${what}`)
  }
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    hasTouch: phone,
    ...(safari && phone ? { isMobile: true, userAgent: devices["iPhone 15"].userAgent } : {}),
  })
  context.setDefaultTimeout(10_000)
  const page = await context.newPage()
  last = page
  page.on("pageerror", (err) => check(false, `page error: ${err.message}`))
  await page.goto(`${site.origin}/gallery.html`)
  await page.locator(TEXT).waitFor({ timeout: 60_000 })
  const opening = Date.now()
  await page.evaluate((text) => (window as unknown as Held).richDoc.change(() => text), kinds[kind] as string)
  await page.waitForFunction((root) => document.querySelector(root)?.textContent?.includes("last words"), TEXT, {
    timeout: 60_000,
  })
  await frames(page)
  const opened = Date.now() - opening
  check((await seen(page)).drawn < 500, `${(await seen(page)).drawn} blocks are laid out at once`)

  await page.getByRole("button", { name: "Markdown", exact: true }).click()
  const [first, all] = await openingTimes(page)
  check(safari || first < FIRST_ROWS_MS, `the first rows show after ${first} ms`)
  await filled(page, "just opened", check)
  await page.getByRole("button", { name: "Markdown", exact: true }).click()
  let reopened = 0
  const objects = await laidOut(page, async () => {
    const from = Date.now()
    await page.getByRole("button", { name: "Formatted" }).click()
    await page.locator(TEXT).getByText("row 5 with").waitFor()
    await frames(page)
    reopened = Date.now() - from
  })
  check(objects < MOST_LAID_OUT, `opening a long file lays out ${objects} objects at once`)
  check((await seen(page)).drawn < 500, `${(await seen(page)).drawn} blocks are laid out when a long file opens`)

  await page.locator(TEXT).getByText("row 5 with").click()
  await toLineEnd(page)
  const keys: number[] = []
  for (let i = 0; i < 20; i++) {
    const from = performance.now()
    await page.keyboard.press("x")
    await frames(page)
    keys.push(performance.now() - from)
    if (i % 5 === 4) await page.waitForTimeout(250)
  }
  keys.sort((a, b) => a - b)
  console.log(
    `  ${kind} ${phone ? "phone" : "desktop"}: filled in ${opened} ms, first rows after ${first} ms and all after ${all} ms, opened in ${reopened} ms laying out ${objects} objects, a key takes ${Math.round(keys[10] as number)} ms (slowest ${Math.round(keys[19] as number)})`,
  )
  check((keys[10] as number) < SLOWEST_MIDDLE_MS, `a key takes ${Math.round(keys[10] as number)} ms`)

  const scroll = (by: number) =>
    page.evaluate(
      ([root, by]) =>
        void ((document.querySelector(root as string) as HTMLElement).parentElement as HTMLElement).scrollBy(
          0,
          by as number,
        ),
      [TEXT, by] as const,
    )
  const scrolls: number[] = []
  for (const by of [...Array(12).fill(700), ...Array(8).fill(-900), 30_000, 500, -2_000, 60_000, -45_000]) {
    const before = await seen(page)
    const from = performance.now()
    await scroll(by)
    await frames(page)
    scrolls.push(performance.now() - from)
    const after = await seen(page)
    const same = before.rows.find((one) => after.rows.some((two) => two.row === one.row))
    const moved = same && (after.rows.find((two) => two.row === same.row)?.top ?? 0) - same.top
    if (moved !== undefined) check(Math.abs(moved + by) < 3, `scrolling ${by}px moved the text ${moved}px`)
    await filled(page, `after scrolling ${by}`, check)
  }

  scrolls.sort((a, b) => a - b)
  const [usual, slowest] = [scrolls[scrolls.length >> 1], scrolls.at(-1)].map((ms) => Math.round(ms ?? 0))
  console.log(`    a scroll takes ${usual} ms (slowest ${slowest})`)
  check((usual as number) < SLOWEST_MIDDLE_SCROLL_MS, `a scroll takes ${usual} ms`)

  const held = await seen(page)
  const middle = held.rows[2]
  await change(page, "# Long\n\n", `# Long\n\n${"An agent wrote this.\n\n".repeat(30)}`)
  await change(page, "row 9 with", "row 9 changed with")
  await page.waitForFunction((root) => document.querySelector(root)?.textContent?.includes("row 9 changed with"), TEXT)
  await frames(page)
  const now = (await seen(page)).rows.find((one) => one.row === middle?.row)
  check(
    !!now && Math.abs(now.top - (middle?.top ?? 0)) < 3,
    `a change above moved the text by ${now ? now.top - (middle?.top ?? 0) : "a whole screen"}px`,
  )
  await filled(page, "after a change above", check)
  if (shots) await page.screenshot({ path: join(shots, `long-${kind}-${phone ? "phone" : "desktop"}.png`) })

  if (kind === "numbers") {
    const room = await page.evaluate((root) => getComputedStyle(document.querySelector(`${root} > ol`) as Element).paddingLeft, TEXT)
    check(room === "40px", `numbers of four digits have ${room} of room`)
    const numbers = await page.evaluate((root) => {
      const items = [...(document.querySelector(root)?.querySelectorAll<HTMLElement>(":scope > ol > li") ?? [])]
      return items.flatMap((li, i) => {
        const set = /list-item (\d+)/.exec(li.style.getPropertyValue("counter-set"))
        return set ? [[i + 1, Number(set[1])]] : []
      })
    }, TEXT)
    check(
      numbers.length > 0 && numbers.every(([item, shown]) => item === shown),
      `numbers are off: ${JSON.stringify(numbers)}`,
    )
  }

  await page.keyboard.type("y")
  check(
    await until(async () => (await text(page)).includes(`${"x".repeat(20)}y`)),
    "typing after scrolling away went somewhere else",
  )
  await frames(page)
  await filled(page, "back at the cursor", check)

  await page.locator("[data-rich-editor]").getByRole("button", { name: phone ? "More" : "View or edit", exact: true }).click()
  await page.getByRole("menuitem", { name: "Outline", exact: true }).click()
  await page.getByRole("menuitem", { name: "The end" }).click()
  await page.locator(TEXT).getByText("last words").waitFor()
  await page.keyboard.press("ControlOrMeta+f")
  await page.locator("[data-rich-find] input").fill("row 4321 ")
  await page.waitForTimeout(200)
  check(
    (await seen(page)).rows.some((one) => one.row === 4321),
    "search did not show its match",
  )
  await filled(page, "at a match", check)
  await page.keyboard.press("Escape")
  await page.keyboard.press("ArrowRight")
  await page.keyboard.type("found ")
  check(await until(async () => (await text(page)).includes("row 4321 found with")), "typing at a match")
  for (let i = 0; i < 60; i++) await page.keyboard.press("ArrowDown")
  await page.keyboard.type("down ")
  check(await until(async () => (await text(page)).includes("down ")), "typing after moving down 60 lines")
  await filled(page, "after moving down", check)
  await page.keyboard.press("Enter")
  await page.keyboard.type("z")
  await frames(page)
  await filled(page, "after a new block", check)
  await context.close()
}

const until = async (done: () => Promise<boolean>): Promise<boolean> => {
  for (let i = 0; i < 40; i++) {
    if (await done()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

const browser = await (safari ? webkit : chromium).launch()
for (const kind of matching(Object.keys(kinds), only, (kind, only) => kind === only))
  for (const phone of [false, true])
    await walk(kind, phone).catch(async (err) => {
      const name = `${kind} ${phone ? "phone" : "desktop"}`
      const seen = await evidence(name.replace(" ", "-")).catch(String)
      failures.push(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")} ${seen}`)
      await last?.context().close()
    })
await browser.close()
site.close()
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("long documents: every step passed")
