import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { DRAWN_MS, FIRST_ROWS_MS, NO_GPU, frames, hold, holdable, pressRows, texts } from "./docs/long.ts"
import { PHONE, WIDE, check, dir, list, mode, onDisk, rich, shoot, toFiles, until, visit, walk } from "./docs/stand.ts"

const USUAL_SCROLL_MS = 150
const USUAL_KEY_MS = process.env.ROVE_WALK_BROWSER === "webkit" ? 120 : 80
const TEXT = "[data-rich-editor] .ProseMirror"
const VIEW = "[data-doc-text]"

const middle = (all: number[]) => Math.round(all.sort((a, b) => a - b)[all.length >> 1] ?? 0)
const scrollBy = (page: Page, by: number) =>
  page.evaluate(([root, by]) => {
    const dom = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
    dom?.parentElement?.scrollBy(0, by)
  }, [TEXT, by] as const)

async function noHoles(page: Page): Promise<string[]> {
  const holes: string[] = []
  await scrollBy(page, -10_000_000)
  for (let step = 0; step < 45; step++) {
    await frames(page)
    const hole = await page.evaluate((root) => {
      const dom = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length) as HTMLElement
      const box = (dom.parentElement as HTMLElement).getBoundingClientRect()
      const seen = [...dom.querySelectorAll(":scope > *, :scope > ul > li")].flatMap((el) => {
        const { top, bottom, height } = el.getBoundingClientRect()
        const row = Number(/^row (\d+) /.exec(el.textContent ?? "")?.[1] ?? Number.NaN)
        return el.tagName === "UL" || Number.isNaN(row) || height === 0 || bottom < box.top || top > box.bottom ? [] : [{ row, top, bottom }]
      })
      const gap = seen.find((one, i) => i > 0 && (one.row !== (seen[i - 1]?.row ?? 0) + 1 || one.top - (seen[i - 1]?.bottom ?? 0) > 60))
      const spaced = [...dom.querySelectorAll<HTMLElement>(":scope > *, :scope > ul > li")].filter(
        (el) => el.style.marginTop && (el.previousElementSibling as HTMLElement | null)?.style.display !== "none",
      )
      if (spaced.length) return `space left above ${spaced[0]?.textContent?.slice(0, 12)}`
      const [last, tall] = [seen[seen.length - 1], box.bottom - 80]
      return seen.length < 3 || gap || (last?.bottom ?? 0) < tall ? `rows ${seen[0]?.row} to ${last?.row}` : null
    }, TEXT)
    if (hole) holes.push(`step ${step}: ${hole}`)
    await scrollBy(page, 400)
  }
  return holes
}

const long = (kind: keyof typeof texts, phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = `${kind} ${phone ? "phone" : "desktop"}`
  const name = `long-${kind}.md`
  const text = texts[kind]
  await writeFile(join(dir, name), text)
  const page = await visit(context, task, phone, false)
  const file = list(page).getByRole("button", { name })
  await file.waitFor()
  const viewed = await pressRows(file, VIEW)
  check(`${at}: the document shows its first rows within a second`, viewed.first < FIRST_ROWS_MS, viewed)
  if (NO_GPU) check(`${at}: and draws them within five`, viewed.drawn < DRAWN_MS, viewed)
  const edit = page.locator("[data-doc]").getByRole("button", { name: "Edit", exact: true }).filter({ visible: true })
  const opened = await pressRows(edit, TEXT)
  await shoot(page, `long-${at.replace(" ", "-")}`)
  check(`${at}: the editor shows the first rows within a second`, opened.first < FIRST_ROWS_MS, opened)
  if (NO_GPU) check(`${at}: and draws them within five`, opened.drawn < DRAWN_MS, opened)

  const holes = await noHoles(page)
  check(`${at}: no row is missing where the beginning ended`, holes.length === 0, holes.slice(0, 4))

  const scrolls: number[] = []
  for (const by of [...Array(10).fill(700), 30_000, ...Array(5).fill(-900), -60_000]) {
    const from = performance.now()
    await scrollBy(page, by)
    await frames(page)
    scrolls.push(performance.now() - from)
  }
  const scroll = middle(scrolls)
  check(`${at}: scrolling keeps up`, scroll < USUAL_SCROLL_MS, scroll)

  await rich(page).getByText("row 5 with").click()
  await page.keyboard.press("End")
  const keys: number[] = []
  for (let i = 0; i < 20; i++) {
    const from = performance.now()
    await page.keyboard.press("x")
    await frames(page)
    keys.push(performance.now() - from)
    if (i % 5 === 4) await page.waitForTimeout(250)
  }
  const key = middle(keys)
  check(`${at}: typing keeps up`, key < USUAL_KEY_MS, key)
  const typed = "x".repeat(keys.length)
  const saved = async () => (await onDisk(name)) ?? ""
  const kept = await until(async () => (await saved()).includes(typed) && (await saved()).replace(typed, "") === text)
  check(`${at}: only the typed letters change in the file`, kept, (await saved()).length - text.length)
  console.log(`  ${at}: view ${ms(viewed)} ms, edit ${ms(opened)} ms, scroll ${scroll} ms, key ${key} ms`)
}

const ms = ({ first, drawn, whole }: Awaited<ReturnType<typeof pressRows>>) =>
  NO_GPU ? `${first} (drawn ${drawn}, no GPU) / ${whole}` : `${first} / ${whole}`

const early = async (page: Page, context: string) => {
  await rich(page).getByText("row 5 with").waitFor()
  check(`${context}: only the beginning is there`, (await rich(page).getByText("last words").count()) === 0)
}

const between = (kind: keyof typeof texts, phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = `${kind} ${phone ? "phone" : "desktop"}`
  const name = "between.md"
  const text = texts[kind]
  await writeFile(join(dir, name), text)
  await holdable(context)
  const page = await visit(context, task, phone, false)
  await list(page).getByRole("button", { name }).click()
  const same = async (what: string) => {
    await Bun.sleep(1500)
    const now = (await onDisk(name)) ?? ""
    check(`${at}: ${what} while only the beginning shows leaves the file whole`, now === text, now.length - text.length)
  }
  await page.locator(VIEW).getByText("row 5 with").waitFor()

  await mode(page, "Edit")
  await early(page, `${at}, closing`)
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide"))
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await same("hiding the page")
  await early(page, `${at}, switching`)
  await mode(page, "View")
  await same("switching away")
  await mode(page, "Edit")
  await early(page, `${at}, reloading`)
  await page.reload()
  await same("a reload")
  await page.close()

  const again = await visit(context, task, phone, false)
  const file = list(again).getByRole("button", { name })
  if (await until(async () => file.isVisible(), 3000)) await file.click()
  await early(again, `${at}, saving`)
  await rich(again).focus()
  await again.keyboard.press("ControlOrMeta+s")
  await same("saving")
  await again.close()

  const typing = await visit(context, task, phone, false)
  const row = list(typing).getByRole("button", { name })
  if (await until(async () => row.isVisible(), 3000)) await row.click()
  await early(typing, `${at}, typing`)
  await rich(typing).getByText("row 5 with").click()
  await typing.keyboard.type("typed at once")
  await hold(typing, false)
  const kept = async () => (await onDisk(name)) ?? ""
  const whole = await until(async () => (await kept()).includes("typed at once") && (await kept()).replace("typed at once", "") === text)
  check(`${at}: words typed before the rest is there are kept, and so is the rest`, whole, (await kept()).length - text.length)
  const line = (await kept()).split("\n").find((one) => one.includes("typed at once")) ?? ""
  check(`${at}: they are in the row that was clicked`, line.includes("row 5 "), line)
  await typing.close()

  const scrolled = await visit(context, task, phone, false)
  const last = list(scrolled).getByRole("button", { name })
  if (await until(async () => last.isVisible(), 3000)) await last.click()
  await early(scrolled, `${at}, scrolling`)
  await scrollBy(scrolled, 6000)
  await Bun.sleep(300)
  await rich(scrolled).focus()
  await scrolled.keyboard.press("Shift")
  await hold(scrolled, false)
  const holes = await noHoles(scrolled)
  check(`${at}: scrolling before the rest is there leaves no row hidden`, holes.length === 0, holes.slice(0, 4))
}

const atOnce = (kind: keyof typeof texts, phone: boolean) => async (context: BrowserContext, task: string) => {
  const at = `${kind} ${phone ? "phone" : "desktop"}, at once`
  const [name, other] = ["at-once.md", "other.md"]
  const text = texts[kind]
  for (const one of [name, other]) await writeFile(join(dir, one), text)
  await holdable(context)
  const opened = async (file = name) => {
    const page = await visit(context, task, phone, false)
    const row = list(page).getByRole("button", { name: file })
    if (await until(async () => row.isVisible(), 3000)) await row.click()
    if (!(await until(async () => rich(page).isVisible(), 1500))) await mode(page, "Edit")
    await early(page, at)
    return page
  }
  const place = (page: Page) =>
    rich(page).evaluate((dom) => {
      const row = [...dom.querySelectorAll("p")].find((one) => one.textContent?.startsWith("row 5 "))
      return { row: Math.round(row?.getBoundingClientRect().top ?? -1), scrolled: dom.parentElement?.scrollTop }
    })

  const page = await opened()
  const before = await place(page)
  const row = rich(page).getByText("row 5 with")
  const from = performance.now()
  await row.click()
  const pressed = Math.round(performance.now() - from)
  await page.keyboard.type("typed at once")
  const after = await place(page)
  check(`${at}: a press in the text is answered within 2 seconds`, pressed < 2000, pressed)
  check(`${at}: nothing moves under the press`, Math.abs(after.row - before.row) <= 1 && after.scrolled === before.scrolled, { before, after })
  check(`${at}: the cursor stands behind the last letter`, await page.evaluate(() => {
    const picked = getSelection()
    return picked?.isCollapsed === true && picked.anchorNode?.textContent?.slice(0, picked.anchorOffset).endsWith("typed at once") === true
  }))
  const disk = async () => (await onDisk(name)) ?? ""
  await hold(page, false)
  check(`${at}: every letter is saved, and the rest of the file with it`, await until(async () => (await disk()).replace("typed at once", "") === text && (await disk()) !== text), (await disk()).length - text.length)
  for (let i = 0; i < 20 && (await rich(page).innerText()).includes("typed"); i++) await page.keyboard.press("ControlOrMeta+z")
  check(`${at}: Undo takes only those letters back`, await until(async () => (await disk()) === text), (await disk()).length - text.length)
  await page.close()

  const finding = await opened()
  await rich(finding).focus()
  await finding.keyboard.press("ControlOrMeta+f")
  await finding.locator("[data-rich-find] input").fill("row 4321 ")
  const found = async () => finding.locator("[data-rich-find] output").innerText()
  check(`${at}: Find reaches a row that was not there yet`, await until(async () => (await found()).startsWith("1 of 1") && (await rich(finding).getByText("row 4321 with").isVisible())), await found())
  await finding.close()

  const away = await opened()
  if (phone) await toFiles(away)
  await list(away).getByRole("button", { name: other }).click()
  await away.locator(`[data-doc='${other}']`).filter({ visible: true }).waitFor()
  await hold(away, false)
  await Bun.sleep(1500)
  const rows = () => away.locator(`[data-doc='${name}'] .ProseMirror`).evaluate((dom) => dom.querySelectorAll("p").length)
  check(`${at}: a document out of sight leaves its time to the one in use`, (await rows()) < 1000, await rows())
  if (phone) await toFiles(away)
  await list(away).getByRole("button", { name }).click()
  check(`${at}: and is there to its end once it is looked at`, await until(async () => (await rows()) >= 7000), await rows())
  await away.close()
}

await walk([
  ["bullets", WIDE, long("bullets", false)],
  ["bullets-phone", PHONE, long("bullets", true)],
  ["paragraphs", WIDE, long("paragraphs", false)],
  ["paragraphs-phone", PHONE, long("paragraphs", true)],
  ["between", WIDE, between("bullets", false)],
  ["between-phone", PHONE, between("paragraphs", true)],
  ["at-once", WIDE, atOnce("bullets", false)],
  ["at-once-phone", PHONE, atOnce("paragraphs", true)],
])