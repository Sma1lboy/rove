import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { FIRST_ROWS_MS, frames, holdable, press, texts, words } from "./docs/long.ts"
import { PHONE, WIDE, check, dir, home, list, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const DOC = "[data-doc-text]"
const FILE = "[data-file-text]"
const text = texts.bullets
const lineOf = (row: number) => row + 3

const shown = (page: Page, root: string) =>
  page.evaluate((root) => {
    const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
    if (!box) return { rows: [], whole: false }
    const { top, bottom } = box.getBoundingClientRect()
    const rows = [...box.querySelectorAll("li")].flatMap((li) => {
      const at = li.getBoundingClientRect()
      const row = Number(/^row (\d+) /.exec(li.textContent ?? "")?.[1] ?? Number.NaN)
      return Number.isNaN(row) || at.bottom < top || at.top > bottom ? [] : [{ row, top: at.top, lines: li.dataset.lines }]
    })
    return { rows, whole: box.textContent?.includes("last words") === true }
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
  const [, top, before] = (await shown(page, root)).rows
  await shoot(page, `before-${at.replace(" ", "-")}`)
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
  const viewed = await press(list(quick).getByRole("button", { name }), DOC)
  check(`${at}: a project document shows its first rows within a second`, viewed[0] < FIRST_ROWS_MS, viewed)
  console.log(`  ${at} document: ${viewed.join(" / ")} ms`)
  await shoot(quick, `view-long-${at}`)
  await staysPut(quick, DOC, join(dir, name), `${at} document`)
  await quick.close()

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

const file = (phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = phone ? "phone" : "desktop"
  const path = join(await worktree(home, task), "long-notes.md")
  await writeFile(path, text)
  const page = await visit(context, task, phone, false)
  await page.waitForLoadState("networkidle")
  const viewed = await press(await openFile(page, phone, "long-notes.md"), FILE)
  check(`${at}: a Markdown file shows its first rows within a second`, viewed[0] < FIRST_ROWS_MS, viewed)
  console.log(`  ${at} file: ${viewed.join(" / ")} ms`)
  await staysPut(page, FILE, path, `${at} file`)
  await page.close()

  await writeFile(join(path, "../other-notes.md"), text)
  await writeFile(join(path, "../short-notes.md"), "# Short\n\n[the long one](other-notes.md)\n")
  const short = await visit(context, task, phone, false)
  await (await openFile(short, phone, "short-notes.md")).click()
  const followed = await press(short.locator(FILE).getByText("the long one"), FILE)
  check(`${at}: a link from a short file to a long one shows its first rows within a second`, followed[0] < FIRST_ROWS_MS && followed[1] > followed[0] + 200, followed)
}

await walk([
  ["doc", WIDE, doc(false)],
  ["doc-phone", PHONE, doc(true)],
  ["file", WIDE, file(false)],
  ["file-phone", PHONE, file(true)],
])
