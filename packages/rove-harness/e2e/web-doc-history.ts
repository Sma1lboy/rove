import { mkdir, readFile, readdir, rename, utimes, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import type { DocAuthor } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { DocHistory } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { PHONE, WIDE, WRITER, check, dir, grab, late, list, mode, onDisk, open, shoot, until, visit, walk } from "./docs/stand.ts"

const FIRST = "# Release plan\n\n## Order\n\nShip the login fix first.\n\n## Owners\n\nNobody yet.\n"
const SECOND = FIRST.replace("Ship the login fix first.", "Ship the rate limiter first, then the login fix.")
const THIRD = SECOND.replace("Nobody yet.", "- Limiter: Ana\n- Login: Bo")

async function seedHistory(root: string, session: DocAuthor): Promise<void> {
  const draft = join(root, "docs-draft")
  await mkdir(draft)
  let now = Date.now() - 3 * 3_600_000
  const history = new DocHistory(draft, () => now)
  const save = async (name: string, text: string, by: DocAuthor) => {
    now += 40 * 60_000
    await writeFile(join(draft, name), text)
    await utimes(join(draft, name), new Date(now - 5000), new Date(now - 5000))
    history.observe(by.kind === "person" ? { names: [name] } : undefined)
    for (const { version } of history.unsettled()) history.settle(version.id, by)
  }
  await save("plan.md", FIRST, { kind: "person" })
  await save("plan.md", SECOND, session)
  await save("quick.md", FIRST, { kind: "person" })
  await save("quick.md", SECOND, { kind: "person" })
  await mkdir(dirname(dir), { recursive: true })
  await rename(draft, dir)
}

const versions = (page: Page) => page.locator("[data-doc-history] > li").filter({ visible: true })
const version = (page: Page, i: number) => versions(page).nth(i)
const unfold = (page: Page, i: number) => version(page, i).locator("button[aria-expanded]").click()
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).click()

async function openHistory(page: Page, name = "plan.md"): Promise<void> {
  await open(page, name)
  await mode(page, "History")
  await versions(page).first().waitFor()
}

async function desktop(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await openHistory(page)
  const said = await versions(page).allInnerTexts()
  check("each version says who made it", said.length === 2 && said[0]?.includes(WRITER) && said[1]?.includes("You"), said)

  await writeFile(join(dir, "plan.md"), THIRD)
  check("a change made straight on disk shows up", await until(async () => (await versions(page).count()) === 3))
  check(
    "and nobody is named when Rove cannot tell",
    await until(async () => (await version(page, 0).innerText()).includes("Not sure who")),
    await version(page, 0).innerText(),
  )
  await unfold(page, 0)
  await version(page, 0).getByText("- Limiter: Ana").waitFor()
  check("the newest version has nothing to restore", (await version(page, 0).getByText("Restore this version").count()) === 0)
  await unfold(page, 0)

  await unfold(page, 1)
  await version(page, 1).getByText("Ship the rate limiter first").waitFor()
  const shown = await version(page, 1).innerText()
  check("opening a version shows the lines it changed", shown.includes("Ship the login fix first."), shown)
  await page.waitForTimeout(400)
  await shoot(page, "history-desktop")

  await version(page, 1).getByRole("button", { name: "Restore this version" }).click()
  check("Restore writes the old text back", await until(async () => (await onDisk("plan.md")) === SECOND))
  await page.getByText("Restored the older version").waitFor()
  await until(async () => (await versions(page).count()) === 4)
  check("and the restore is a version of its own", (await version(page, 0).innerText()).includes("restored"))
  await shoot(page, "history-restored-desktop")
  await press(page, "Undo")
  check("Undo brings back the text from before", await until(async () => (await onDisk("plan.md")) === THIRD))
  await until(async () => (await versions(page).count()) === 5)

  await mode(page, "Edit")
  const editor = page.locator("[data-text-editor] .cm-content").filter({ visible: true })
  await editor.click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("Typed just now.")
  await mode(page, "History")
  await until(async () => (await versions(page).count()) === 6)
  await unfold(page, 5)
  await version(page, 5).getByRole("button", { name: "Restore this version" }).click()
  check("restoring keeps what was just typed as a version", await until(async () => (await onDisk("plan.md")) === FIRST))
  await press(page, "Undo")
  check("so Undo gives that back too", await until(async () => (await onDisk("plan.md"))?.includes("Typed just now.") === true))

  await version(page, 0).waitFor()
  const made = versions(page).filter({ hasText: WRITER })
  await made.locator("button[aria-expanded]").click()
  await made.getByRole("button", { name: "Open session" }).click()
  const theirs = page.locator("[data-rail-body] [data-row]").filter({ hasText: WRITER }).first()
  const picked = async () => (await theirs.getAttribute("class"))?.split(" ").includes("bg-selected") === true
  check("Open session goes to the session that made the change", await until(picked))
}

async function hurried(context: BrowserContext, A: string): Promise<void> {
  await late(context, ["doc.changes"], 700)
  const page = await visit(context, A)
  await openHistory(page, "quick.md")
  await unfold(page, 1)
  const restore = version(page, 1).getByRole("button", { name: "Restore this version" })
  await page.waitForTimeout(80)
  const waiting = await version(page, 1).locator("[data-pending]").count()
  const { y } = await grab(page, restore)
  await version(page, 1).getByText("Ship the login fix first.").waitFor()
  const moved = ((await restore.boundingBox())?.y ?? -1) - y
  check("Restore is there before the changes are, and stays put when they arrive", waiting === 1 && Math.abs(moved) < 0.5, { waiting, moved })
  await page.mouse.up()
  check("a press that began before they arrived still restores", await until(async () => (await onDisk("quick.md")) === FIRST, 4000))
}

async function deleted(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await list(page).getByRole("button", { name: "plan.md" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Delete" }).click()
  check("Delete takes it out of the folder", await until(async () => (await onDisk("plan.md")) === null))
  await list(page).getByRole("button", { name: "Deleted documents (1)" }).click()
  const back = list(page).getByRole("button", { name: "Restore", exact: true })
  await back.waitFor()
  await page.waitForTimeout(400)
  await shoot(page, "history-deleted-desktop")
  await back.click()
  check("a deleted document comes back from the list", await until(async () => (await onDisk("plan.md")) !== null))
  await mode(page, "History")
  check("with its whole history", await until(async () => (await versions(page).count()) >= 8), await versions(page).count())

  await writeFile(join(dir, "plan.md"), new Uint8Array([1, 0, 2]))
  await until(async () => (await version(page, 0).innerText()).includes("Not sure who"))
  await mode(page, "View")
  await page.getByText("not UTF-8 text").waitFor()
  await mode(page, "History")
  await unfold(page, 1)
  await version(page, 1).getByRole("button", { name: "Restore this version" }).click()
  check("a document that stopped being text can be restored", await until(async () => (await onDisk("plan.md"))?.startsWith("# Release plan") === true))
  await page.getByText("is in the documents' trash").waitFor()
  await page.waitForTimeout(400)
  await shoot(page, "history-trash-desktop")
  const bin = await readdir(join(dir, ".trash"))
  const bytes = await Promise.all(bin.map((name) => readFile(join(dir, ".trash", name))))
  check("and the file it replaced is in the trash", bytes.some((b) => b.equals(Buffer.from([1, 0, 2]))), bin)

  const kept = await onDisk("plan.md")
  await list(page).getByRole("button", { name: "plan.md" }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Delete" }).click()
  await page.locator("[data-gone-doc]").getByRole("button", { name: "Restore", exact: true }).click()
  check("a document deleted while open comes back where it was", await until(async () => (await onDisk("plan.md")) === kept))
  await page.locator("[data-gone-doc]").waitFor({ state: "detached" })
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A, true)
  await openHistory(page)
  await unfold(page, 0)
  await page.waitForTimeout(800)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", wide <= 0, wide)
  await shoot(page, "history-phone")
}

await walk(
  [
    ["phone", PHONE, phone],
    ["hurried", WIDE, hurried],
    ["desktop", WIDE, desktop],
    ["deleted", WIDE, deleted],
  ],
  { prepare: (root, _A, B) => seedHistory(root, { kind: "session", taskId: B, title: WRITER }) },
)
