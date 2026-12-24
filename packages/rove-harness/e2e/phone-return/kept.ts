import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { ENGINE, hand, has, panel, words } from "../cross/page.ts"
import { address, check, editor, home, shoot, until, visit } from "../docs/stand.ts"
import { api, worktree } from "../tour/seed.ts"

const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE}: ${what}`, ok, detail)
const { mode, quick, typeEnd } = hand(true)
const row = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const box = (page: Page) => page.locator("form[data-composer] textarea").filter({ visible: true }).first()
const seen = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200)
const selected = (page: Page) =>
  page.evaluate(() => (JSON.parse(sessionStorage.getItem("rove.web.selection") ?? "{}") as { taskId?: string }).taskId)

async function inFile(context: BrowserContext, id: string, name: string): Promise<Page> {
  const page = await visit(context, id, true)
  await quick(page, name)
  await panel(page).getByText(`words of ${name}`).first().waitFor()
  await page.waitForTimeout(500)
  return page
}

export async function unsaved(context: BrowserContext, A: string): Promise<void> {
  const work = await worktree(home, A)
  const page = await inFile(context, A, "c.txt")
  await mode(page, "Edit")
  await has(page, "words of c.txt")
  await typeEnd(page, "typed before")
  for (const time of ["first", "second"]) {
    await typeEnd(page, ` the ${time} reload`)
    const before = await words(page)
    say(`the words are typed before the ${time} reload`, before.includes(`the ${time} reload`), before)
    await page.reload()
    await panel(page).first().waitFor()
    await page.waitForTimeout(1500)
    if ((await editor(page).count()) === 0) await mode(page, "Edit")
    await has(page, `the ${time} reload`, 5000)
    say(`words not saved yet survive the ${time} reload`, (await words(page)) === before, { before, now: await words(page) })
  }
  const last = await words(page)
  const disk = await readFile(join(work, "c.txt"), "utf8")
  say("the file on disk has the old text or the same words", disk === last || last.startsWith(disk.trimEnd()), { disk, last })
}

export async function unsent(context: BrowserContext, _: string, B: string): Promise<void> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(address())
  await row(page, B).click()
  await box(page).fill("not sent yet")
  await page.waitForTimeout(100)
  await page.reload()
  await page.waitForTimeout(1500)
  if (await row(page, B).isVisible()) await row(page, B).click()
  say("words not sent yet survive a reload", await until(async () => (await box(page).inputValue().catch(() => "")) === "not sent yet"), await seen(page))
  for (let i = 0; i < 4 && !(await row(page, B).isVisible()); i++) {
    await page.evaluate(() => history.back())
    await page.waitForTimeout(500)
  }
  await page.reload()
  await row(page, B).click()
  say("and going back to the list and a reload there", await until(async () => (await box(page).inputValue().catch(() => "")) === "not sent yet"), await seen(page))
}

export async function arrivals(context: BrowserContext, A: string, B: string): Promise<void> {
  const page = await inFile(context, A, "a.txt")
  await page.reload()
  await panel(page).getByText("words of a.txt").first().waitFor()
  await page.evaluate((taskId) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "rove.openTask", taskId } }))
  }, B)
  say("a notification pressed right after the reload opens its session", (await until(async () => (await selected(page)) === B)) && (await panel(page).count()) === 0, await seen(page))
  await page.waitForTimeout(3000)
  say("and it stays there", (await selected(page)) === B && !(await row(page, A).isVisible()), await seen(page))
  const made = api(home, ["space-create", "--title", "Release board", "--icon", "rocket"]) as { space: string }
  const other = await inFile(context, A, "a.txt")
  const { origin, hash } = new URL(address())
  await other.goto(`${origin}/build.json`)
  await other.goto(`${origin}/?space=${encodeURIComponent(made.space)}${hash}`)
  const board = other.locator("[data-space]").filter({ visible: true }).first()
  say("a space's address opens the space, not the file left before", await until(() => board.isVisible()), await seen(other))
  await other.waitForTimeout(3000)
  say("and it stays there", (await board.isVisible()) && (await panel(other).count()) === 0, await seen(other))
  await shoot(other, `${ENGINE}-return-space`)
}
