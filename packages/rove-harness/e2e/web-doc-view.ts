import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { checkFirst, frames, holdable, ms, pressAgain, pressRows, texts, words } from "./docs/long.ts"
import { PHONE, WIDE, check, dir, home, list, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const DOC = "[data-doc-text]"
const FILE = "[data-file-text]"
const text = texts.bullets
const parsed = (message: string | Buffer): { id?: unknown; op?: string; params?: unknown } => {
  try {
    return JSON.parse(String(message))
  } catch {
    return {}
  }
}
const lineOf = (row: number) => row + 3

const shown = (page: Page, root: string) =>
  page.evaluate((root) => {
    const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
    if (!box) return { rows: [], box: 0, whole: false }
    const { top, bottom } = box.getBoundingClientRect()
    const rows = [...box.querySelectorAll("li")].flatMap((li) => {
      const at = li.getBoundingClientRect()
      const row = Number(/^row (\d+) /.exec(li.textContent ?? "")?.[1] ?? Number.NaN)
      return Number.isNaN(row) || at.bottom < top || at.top > bottom ? [] : [{ row, top: at.top, lines: li.dataset.lines }]
    })
    return { rows, box: top, whole: box.textContent?.includes("last words") === true && !box.querySelector("[data-gap]") }
  }, root)
const scrollTo = (page: Page, root: string, top: number) =>
  page.evaluate(
    ([root, top]) => {
      const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
      box?.scrollTo({ top, behavior: "instant" })
    },
    [root, top] as const,
  )
const whole = (page: Page, root: string) => until(async () => (await shown(page, root)).whole)

async function openFile(page: Page, phone: boolean, path: string) {
  if (phone) await toFiles(page)
  await page.getByRole("button", { name: "Open a file", exact: true }).filter({ visible: true }).first().click()
  const input = page.locator('input[aria-label="Open a file"]')
  await input.fill(path)
  const hit = page.locator(`dialog button[title$="${path}"]`)
  await hit.waitFor()
  return hit
}

async function staysPut(page: Page, root: string, file: string, at: string): Promise<void> {
  await whole(page, root)
  await scrollTo(page, root, 90_000)
  await Bun.sleep(600)
  const { rows, box } = await shown(page, root)
  const next = rows.findIndex((row) => row.top > box)
  const [top, before] = rows.slice(next)
  await shoot(page, `before-${at.replace(" ", "-")}`)
  const far = (row: number) =>
    page.evaluate(
      ([root, row]) => {
        const kept = window as unknown as { far?: Element }
        const box = [...document.querySelectorAll(root)].find((one) => one.getClientRects().length)
        const li = [...(box?.querySelectorAll("li") ?? [])].find((one) => one.textContent?.startsWith(`row ${row} `))
        const same = li !== undefined && li === kept.far
        kept.far = li
        return same
      },
      [root, row] as const,
    )
  await far(6000)
  const more = "- an agent wrote this\n".repeat(30)
  await writeFile(file, text.replace("# Long\n\n", `# Long\n\n${more}`).replace("row 9 with", "row 9 changed with").replace(`- ${words(top?.row ?? 0)}\n`, ""))
  const came = await until(
    () => page.evaluate((root) => [...document.querySelectorAll(root)].some((one) => one.textContent?.includes("row 9 changed")), root),
    20_000,
  )
  await frames(page)
  await Bun.sleep(300)
  const after = (await shown(page, root)).rows.find(({ row }) => row === before?.row)
  await shoot(page, `after-${at.replace(" ", "-")}`)
  const moved = before && after ? Math.round(after.top - before.top) : "off the screen"
  check(`${at}: an agent's rows above, and the top row gone, leave row ${before?.row} where it was`, came && moved === 0, { came, moved })
  check(`${at}: rows the agent did not touch are not drawn again`, await far(6000))
}

async function openIndex(page: Page, phone: boolean, index: string): Promise<void> {
  if (phone) await toFiles(page)
  const shows = page.locator(`[data-doc='${index}'] ${DOC}`).getByText("far down")
  const opens = () => shows.waitFor({ timeout: 5000 }).then(() => true, () => false)
  await list(page).getByRole("button", { name: index }).click()
  if (!(await opens())) {
    console.log("  the list was sorted again under the pointer; pressed once more")
    if (phone) await toFiles(page)
    await list(page).getByRole("button", { name: index }).click()
    await shows.waitFor()
  }
  await Bun.sleep(1200)
}

const answered = (message: string | Buffer): unknown => {
  const piece = /^~(\d+) /.exec(String(message).slice(0, 24))?.[1]
  return piece ? Number(piece) : parsed(message).id
}

async function unseen(context: BrowserContext, task: string): Promise<void> {
  const [name, index] = ["view.md", "index.md"]
  let held: (() => void)[] | null = []
  await context.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer()
    const asked = new Set<unknown>()
    ws.onMessage((message) => {
      const { id, op, params } = parsed(message)
      if (op === "doc.read" && JSON.stringify(params ?? message).includes(name)) asked.add(id)
      server.send(message)
    })
    server.onMessage((message) => {
      if (held && asked.has(answered(message))) held.push(() => ws.send(message))
      else ws.send(message)
    })
  })
  const page = await visit(context, task, false, false)
  await list(page).getByRole("button", { name }).click()
  const waits = await until(async () => (held?.length ?? 0) > 0)
  await openIndex(page, false, index)
  const late = held ?? []
  held = null
  for (const send of late) send()
  await page.keyboard.press("Shift")
  await Bun.sleep(1500)
  const drawn = () => page.evaluate((root) => document.querySelectorAll(`${root} li[data-lines]`).length, `[data-doc='${name}'] ${DOC}`)
  check("a document whose text comes after another one was opened is not drawn while out of sight", waits && (await drawn()) === 0, { waits, drawn: await drawn() })
  await list(page).getByRole("button", { name }).click()
  check("and is drawn once it is looked at", await until(async () => (await drawn()) >= 7000), await drawn())
}

const many = (make: (i: number) => string, by = "") => Array.from({ length: 260 }, (_, i) => make(i)).join(by)
const mixed = [
  "# Mixed",
  many((i) => `Paragraph ${i} with some **words**.`, "\n\n"),
  `## Bullets\n${many((i) => `- ${words(i)}\n`)}`,
  many((i) => `${i + 3}. ${words(i)}\n`),
  many((i) => `* apart ${i}\n\n`),
  `| a | b |\n|---|---|\n${many((i) => `| ${words(i)} | ${"x".repeat(i % 9)} |\n`)}`,
  many((i) => `### Part ${i}\n\n> quoted\n\n\`\`\`\ncode ${i}\n\n\`\`\`\n\n---\n\n`),
].join("\n\n")

const alike = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const spots: string[][] = []
  for (const [name, body] of [["pieces.md", mixed], ["whole.md", `${mixed}\n[^`]] as const) {
    await writeFile(join(dir, name), body)
    const page = await visit(context, task, phone, false)
    if (phone) await toFiles(page)
    await list(page).getByRole("button", { name }).click()
    const root = `[data-doc='${name}'] ${DOC}`
    await page.locator(root).getByText("Paragraph 5 with").waitFor()
    await page.keyboard.press("Shift")
    await Bun.sleep(500)
    if (name === "pieces.md") check("it is drawn in pieces", (await page.locator(`${root} [data-piece]`).count()) > 3)
    await page.evaluate((root) => document.querySelector(root)?.scrollTo({ top: 0, behavior: "instant" }), root)
    spots.push(
      await page.evaluate(
        (root) =>
          [...document.querySelectorAll<HTMLElement>(`${root} [data-lines]`)].map((el) => {
            const { left, top, width, height } = el.getBoundingClientRect()
            return `${el.tagName} ${el.dataset.lines} ${[left, top, width, height].map((n) => Math.round(n * 4) / 4)}`
          }),
        root,
      ),
    )
    await page.close()
  }
  const [pieces = [], whole = []] = spots
  const off = pieces.findIndex((spot, i) => spot !== whole[i])
  check(`${phone ? "phone" : "desktop"}: every row lies where it does when the document is drawn whole`, pieces.length > 2000 && off < 0, [pieces.length, pieces[off], whole[off]])
}

const doc = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = phone ? "phone" : "desktop"
  const [name, fresh, index] = ["view.md", "fresh.md", "index.md"]
  const linked = "linked.md"
  await writeFile(join(dir, name), text)
  await writeFile(join(dir, fresh), text)
  await writeFile(join(dir, linked), text)
  await writeFile(join(dir, index), `# Index\n\n[far down](${linked}:${lineOf(6000)})\n`)
  const warm = await visit(context, task, phone, false)
  await list(warm).getByRole("button", { name: index }).click()
  await warm.locator(DOC).getByText("far down").waitFor()
  await warm.close()
  const quick = await visit(context, task, phone, false)
  await quick.waitForLoadState("networkidle")
  const viewed = await pressRows(list(quick).getByRole("button", { name }), DOC)
  checkFirst(`${at}: a project document shows its first rows within a second`, viewed)
  console.log(`  ${at} document: ${ms(viewed)} ms`)
  await shoot(quick, `view-long-${at}`)
  await staysPut(quick, DOC, join(dir, name), `${at} document`)
  const left = await shown(quick, DOC)
  const row = left.rows[2] ?? { row: -1, top: 0 }
  await openIndex(quick, phone, index)
  await quick.close()
  const now = (await readFile(join(dir, name), "utf8")).replace("# Long\n\n", `# Long\n\n${"- written while it was closed\n".repeat(40)}`)
  await writeFile(join(dir, name), now)

  const back = await visit(context, task, phone, false)
  await back.waitForLoadState("networkidle")
  const again = await pressAgain(list(back).getByRole("button", { name }), DOC, row.row, row.top - left.box)
  checkFirst(`${at}: opened again it shows the row it was left on within a second, though the file grew above it`, again)
  check(`${at}: and that row stays put while the rest is drawn`, again.whole > 0 && again.off <= 2, again)
  console.log(`  ${at} opened again: ${ms(again)} ms`)
  await shoot(back, `again-${at}`)
  await openIndex(back, phone, index)
  await back.close()

  await holdable(context)
  const page = await visit(context, task, phone, false)
  await list(page).getByRole("button", { name: fresh }).click()
  const root = `[data-doc='${fresh}'] ${DOC}`
  await page.locator(root).getByText("row 5 with").waitFor()
  const early = await shown(page, root)
  check(`${at}: only the beginning is there`, !early.whole)
  check(`${at}: its rows carry their line in the file`, early.rows.length > 0 && early.rows.every(({ row, lines }) => lines === `${lineOf(row)}-${lineOf(row)}`), early.rows[0])
  await page.keyboard.press("Shift")
  const all = await page.evaluate((root) => {
    getSelection()?.selectAllChildren([...document.querySelectorAll(root)].find((one) => one.getClientRects().length) as Element)
    return String(getSelection())
  }, root)
  check(`${at}: a key such as the one for select all or find has the whole document at hand`, all.includes("row 6999 with") && all.includes("last words"), all.length)
  await page.close()

  const jump = await visit(context, task, phone, false)
  if (!(await until(() => list(jump).getByRole("button", { name: index }).isVisible(), 3000)) && phone) await toFiles(jump)
  await list(jump).getByRole("button", { name: index }).click()
  await jump.locator(`[data-doc='${index}'] ${DOC}`).getByText("far down").click()
  const target = `[data-doc='${linked}'] ${DOC}`
  const there = await until(async () => (await shown(jump, target)).rows.some(({ row }) => row === 6000))
  check(`${at}: a link to a line far down lands there`, there, (await shown(jump, target)).rows[0])
  await jump.close()
}

const KEPT_CHARS = 1500
const wide = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = phone ? "phone" : "desktop"
  const [name, index] = ["wide.md", "index.md"]
  await writeFile(join(dir, index), "# Index\n\nfar down\n")
  await writeFile(join(dir, name), Array.from({ length: 9 }, (_, i) => `part ${i} ${"words ".repeat(8400)}`).join("\n\n"))
  const root = `[data-doc='${name}'] ${DOC}`
  const part = (page: Page) =>
    page.evaluate((root) => {
      const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
      const p = [...(box?.querySelectorAll("p") ?? [])].find((one) => one.textContent?.startsWith("part 5 "))
      return box && p ? Math.round(p.getBoundingClientRect().top - box.getBoundingClientRect().top) : null
    }, root)
  const open = async () => {
    const page = await visit(context, task, phone, false)
    await page.waitForLoadState("networkidle")
    if (phone && !(await list(page).getByRole("button", { name }).isVisible())) await toFiles(page)
    await list(page).getByRole("button", { name }).click()
    await until(async () => (await part(page)) !== null && (await page.locator(`${root} [data-gap]`).count()) === 0)
    return page
  }
  const page = await open()
  await page.evaluate((root) => {
    const box = document.querySelector(root)
    const p = [...(box?.querySelectorAll("p") ?? [])].find((one) => one.textContent?.startsWith("part 5 "))
    if (box && p) box.scrollTop += p.getBoundingClientRect().top - box.getBoundingClientRect().top + 500
  }, root)
  await Bun.sleep(600)
  const left = await part(page)
  await openIndex(page, phone, index)
  await Bun.sleep(1200)
  const kept = await page.evaluate(() => localStorage.getItem("rove.web.readingPlaces") ?? "{}")
  const sizes = Object.values(JSON.parse(kept) as Record<string, { place: { source: string; above: string | null; below: string | null } }>).map(
    ({ place }) => place.source.length + (place.above?.length ?? 0) + (place.below?.length ?? 0),
  )
  check(`${at}: the place kept for lines of 50,000 characters is small`, sizes.length > 0 && Math.max(...sizes) <= KEPT_CHARS, sizes)
  await page.close()
  const back = await open()
  const now = await part(back)
  check(`${at}: and the document opens again where it was left`, left !== null && left < -400 && now !== null && Math.abs(now - left) <= 2, { left, now })
}

const file = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = phone ? "phone" : "desktop"
  const path = join(await worktree(home, task), "long-notes.md")
  await writeFile(path, text)
  const page = await visit(context, task, phone, false)
  await page.waitForLoadState("networkidle")
  const viewed = await pressRows(await openFile(page, phone, "long-notes.md"), FILE)
  checkFirst(`${at}: a Markdown file shows its first rows within a second`, viewed)
  console.log(`  ${at} file: ${ms(viewed)} ms`)
  await staysPut(page, FILE, path, `${at} file`)
  await page.close()

  await writeFile(join(path, "../other-notes.md"), text)
  await writeFile(join(path, "../short-notes.md"), "# Short\n\n[the long one](other-notes.md)\n")
  const short = await visit(context, task, phone, false)
  await (await openFile(short, phone, "short-notes.md")).click()
  const followed = await pressRows(short.locator(FILE).getByText("the long one"), FILE)
  checkFirst(`${at}: a link from a short file to a long one shows its first rows within a second`, followed)
  check(`${at}: and draws the rest after them`, followed.whole > followed.drawn + 200, followed)
}

await walk([
  ["doc", WIDE, doc(false)],
  ["doc-phone", PHONE, doc(true)],
  ["unseen", WIDE, unseen],
  ["alike", WIDE, alike(false)],
  ["alike-phone", PHONE, alike(true)],
  ["wide", WIDE, wide(false)],
  ["wide-phone", PHONE, wide(true)],
  ["file", WIDE, file(false)],
  ["file-phone", PHONE, file(true)],
])
