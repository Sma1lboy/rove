import { rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, check, dir, editor, home, mode, onDisk, open, pick, rich, select, shoot, until, visit, walk } from "./docs/stand.ts"
import { api, rove } from "./tour/seed.ts"

const PLAN = "# Release plan\n\n## Order\n\nShip the login fix first.\n\n## Owners\n\nNobody yet.\n"

const READER = "Review the plan"
let made = ""
function reader(beside: string): string {
  if (made) return made
  const { repo } = (api(home, ["list"]) as { tasks: { id: string; repo: string }[] }).tasks.find((t) => t.id === beside) as { repo: string }
  const start = ["--title", READER, "--worktree-name", "robin", "--command", "helper", "--start"]
  made = (api(home, ["add", "--repo", repo, "--no-parent", ...start]) as { taskId: string }).taskId
  return made
}

const bar = (page: Page) => page.locator("[data-doc-notes]").filter({ visible: true })
const form = (page: Page) => page.locator("[data-doc-note-form]").filter({ visible: true })
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }).first().click()
const typedIn = (taskId: string) =>
  JSON.stringify(api(home, ["read-output", "--task-id", taskId, "--source", "terminal"])).replace(/","|\\n|\s/g, "")
const marked = (page: Page) =>
  page.evaluate(() => {
    const all = [...((CSS.highlights as unknown as Map<string, Iterable<Range>>).get("doc-note") ?? [])]
    return all.map((range) => range.toString())
  })
const heard = (taskId: string): string => {
  const env = { ...home.env, ROVE_TASK_ID: taskId, ROVE_TAB_ID: "tab-1" }
  const said = rove({ env, roveDir: home.roveDir }, ["hook", "turn-start", "--engine", "claude"])
  return said ? (JSON.parse(said).hookSpecificOutput.additionalContext as string) : ""
}

async function note(page: Page, words: string, body: string): Promise<void> {
  await select(page, words)
  await page.locator("[data-note-selection]").click()
  await form(page).locator("textarea").fill(body)
  await form(page).getByRole("button", { name: "Add note" }).click()
}

async function sendTo(page: Page, session: string): Promise<void> {
  await bar(page).getByRole("button", { name: /^Send to:/ }).click()
  await page.getByText(session, { exact: true }).filter({ visible: true }).last().click()
  await bar(page).getByRole("button", { name: "Send", exact: true }).click()
}

async function desktop(context: BrowserContext, A: string): Promise<void> {
  const B = reader(A)
  await writeFile(join(dir, "plan.md"), PLAN)
  const page = await visit(context, A)
  await open(page, "plan.md")
  await note(page, "Ship the login fix", "Limiter first, please.")
  check("the noted passage is marked", await until(async () => (await marked(page)).includes("Ship the login fix first.")), await marked(page))
  await select(page, "Nobody yet")
  await page.locator("[data-note-selection]").click()
  check("a note starts with the cursor in its box", await form(page).locator("textarea").evaluate((el) => el === document.activeElement))
  await page.keyboard.type("Name two people.")
  await page.reload()
  await pick(page, A)
  await form(page).waitFor()
  check("a half-written note survives a reload", (await form(page).locator("textarea").inputValue()) === "Name two people.")
  await form(page).getByRole("button", { name: "Add note" }).click()
  await press(page, "2 notes")
  await shoot(page, "notes-desktop")

  await writeFile(join(dir, "plan.md"), PLAN.replace("## Order", "An agent wrote this.\n\n## Order").replace("Nobody yet.", "Ana."))
  await bar(page).getByText("Line 7", { exact: true }).waitFor()
  check("a note moves with its passage when an agent writes above it", true)
  check("and says when the passage itself was rewritten", await until(async () => (await bar(page).getByText("Text changed").count()) === 1))
  check("the marks follow too", await until(async () => (await marked(page)).join("|") === "Ship the login fix first.|Ana."), await marked(page))

  await mode(page, "Edit")
  await until(async () => (await page.locator(".cm-passage").count()) === 2)
  check("the editor marks the same passages", (await page.locator(".cm-passage").allInnerTexts()).join("|") === "Ship the login fix first.|Ana.", await page.locator(".cm-passage").allInnerTexts())
  const agents = (await onDisk("plan.md")) ?? ""
  const longer = `${agents}\nOne.\n\nTwo.\n`
  await writeFile(join(dir, "plan.md"), longer)
  await editor(page).getByText("Two.").waitFor()
  await Bun.sleep(1000)
  await writeFile(join(dir, "plan.md"), longer.replace("wrote this", "wrote that").replace("Two.", "Three."))
  await editor(page).getByText("wrote that").waitFor()
  await Bun.sleep(1000)
  check("marks survive a change on both sides of them that moves no line", (await page.locator(".cm-passage").allInnerTexts())[0] === "Ship the login fix first.", await page.locator(".cm-passage").allInnerTexts())
  await writeFile(join(dir, "plan.md"), agents)
  await editor(page).getByText("wrote this").waitFor()
  await shoot(page, "notes-edit-desktop")
  await editor(page).getByText("Release plan").click()
  await page.keyboard.press("Home")
  await page.keyboard.type("x\n\n")
  check("typing above moves them as well", await until(async () => (await bar(page).getByText("Line 9", { exact: true }).count()) === 1))
  await until(async () => (await onDisk("plan.md"))?.startsWith("x\n\n") === true)
  await mode(page, "View")

  await sendTo(page, READER)
  const arrived = () => typedIn(B)
  check("both notes arrive in the picked session as one message", await until(async () => arrived().includes("Limiterfirst,please.") && arrived().includes("Nametwopeople.")), arrived().slice(-900))
  check("with the document's path, the lines and the words", arrived().includes("plan.md") && arrived().includes(">Shiptheloginfixfirst."), arrived().slice(-900))
  check("and they leave the list once sent", await until(async () => (await bar(page).count()) === 0))

  await press(page, "1 following")
  const follower = page.locator(`[data-follower='${B}::tab-1']`)
  await follower.getByText("Got notes on it").waitFor()
  check("the session that got the notes follows the document", true)
  await page.keyboard.press("Escape")
  heard(B)

  await mode(page, "Edit")
  await editor(page).getByText("Ana.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" And Bo.")
  await until(async () => (await onDisk("plan.md"))?.includes("And Bo.") === true)
  const before = arrived()
  await press(page, "1 following")
  await follower.getByText("has not heard about the latest changes").waitFor()
  await Bun.sleep(500)
  await shoot(page, "followers-desktop")
  check("a change does not disturb a following session", arrived() === before)
  const told = heard(B)
  check("its next turn starts with which document and which section changed", told.includes(join(dir, "plan.md")) && told.includes('"Owners"') && !told.includes('"Order"'), told)
  check("and only once", heard(B) === "")
  check("a session that does not follow hears nothing", heard(A) === "")
  await page.keyboard.press("Escape")

  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("\n\n## Rollback\n\nKeep the old build.")
  await until(async () => (await onDisk("plan.md"))?.includes("old build.") === true)
  await press(page, "1 following")
  await follower.getByRole("button", { name: "Tell it now" }).click()
  check("Tell it now sends the same note at once", await until(async () => arrived().includes("ROVEDOCS") && arrived().includes("Rollback")), arrived().slice(-600))
  check("and the next turn does not repeat it", heard(B) === "")
  await follower.getByRole("button", { name: "Unfollow" }).click()
  await follower.getByText("Not following").waitFor()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await writeFile(join(dir, "plan.md"), PLAN)
  await Bun.sleep(8000)
  check("an unfollowed session hears nothing", heard(B) === "")

  await mode(page, "View")
  await select(page, "Ship the login fix")
  await page.locator("[data-quote-selection][data-open='true']").click()
  check("quoting makes this session a follower", await until(async () => (await page.getByRole("button", { name: "1 following" }).count()) === 1))

  await note(page, "Nobody yet", "Still open.")
  await rename(join(dir, "plan.md"), join(dir, "design.md"))
  check("a document renamed outside Rove stays open under its new name", await until(async () => (await page.locator("[data-doc='design.md']").filter({ visible: true }).count()) === 1))
  check("with its notes", await until(async () => (await bar(page).getByRole("button", { name: "1 note" }).count()) === 1))
}

const RULES = Array.from({ length: 400 }, (_, i) => `Rule ${i + 1} stays.`).join("\n\n")

async function formatted(context: BrowserContext, A: string, small: boolean): Promise<void> {
  const where = small ? "phone, formatted" : "formatted"
  const file = small ? "formatted-phone.md" : "formatted.md"
  const first = `${PLAN}\n- Ship the **limiter**\n- Ship the login\n\n${RULES}\n`
  await writeFile(join(dir, file), first)
  const page = await visit(context, A, small, false)
  await open(page, file)
  await mode(page, "Edit")
  const field = rich(page)
  const noted = async () => (await field.locator("[data-passage]").allInnerTexts()).join("|")
  await field.getByText("Ship the login fix first.").waitFor()
  const add = async (words: string, body: string) => {
    await field.getByText(words, { exact: true }).click({ clickCount: 3 })
    await page.locator("[data-note-selection]").click()
    await form(page).locator("textarea").fill(body)
    await form(page).getByRole("button", { name: "Add note" }).click()
  }
  await add("Ship the login fix first.", "Limiter first, please.")
  check(`${where}: a note on a passage marks it`, await until(async () => (await noted()) === "Ship the login fix first."), await noted())
  await add("limiter", "Which one?")
  check(`${where}: a list item is marked on its own`, await until(async () => (await noted()) === "Ship the login fix first.|Ship the |limiter"), await noted())
  await press(page, "2 notes")
  check(`${where}: each note names its line in the file`, (await bar(page).getByText("Line 5", { exact: true }).count()) === 1 && (await bar(page).getByText("Line 11", { exact: true }).count()) === 1, await bar(page).innerText())
  await Bun.sleep(400)
  await shoot(page, `notes-rich-${small ? "phone" : "desktop"}`)

  const second = first.replace("## Order", "An agent wrote this.\n\n## Order").replace("Rule 390 stays.", "Rule 390 goes.")
  await writeFile(join(dir, file), second)
  await bar(page).getByText("Line 7", { exact: true }).waitFor()
  check(`${where}: marks stay on their words when an agent writes above and below`, await until(async () => (await noted()) === "Ship the login fix first.|Ship the |limiter"), await noted())

  await field.click({ position: { x: 5, y: 5 } })
  await page.keyboard.press("ControlOrMeta+End")
  await field.getByText("Rule 400 stays.").waitFor()
  const seen = () => field.getByText("Ship the login fix first.").evaluate((el) => {
    const { top, bottom } = el.getBoundingClientRect()
    const box = (el.closest("[data-text-editor]") as Element).getBoundingClientRect()
    return bottom > top && top >= box.top && bottom <= box.bottom
  })
  check(`${where}: the end of the document is far from the passage`, await until(async () => !(await seen())))
  await bar(page).getByText("Line 7", { exact: true }).click()
  check(`${where}: opening a note scrolls back to its passage`, await until(seen))
  check(`${where}: noting changes nothing in the file`, (await onDisk(file)) === second)

  const toggle = page.getByRole("button", { name: "Edit Markdown" }).filter({ visible: true })
  await toggle.click()
  check(`${where}: the Markdown view marks the same passages`, await until(async () => (await page.locator(".cm-passage").count()) >= 2), await page.locator(".cm-passage").allInnerTexts())
  await writeFile(join(dir, file), second.replace("An agent wrote this.", "An agent wrote that.").replace("Rule 1 stays.", "Rule 1 goes."))
  await page.locator(".cm-line", { hasText: "An agent wrote that." }).waitFor()
  await Bun.sleep(1000)
  check(`${where}: marks survive a change on both sides of them that moves no line`, (await page.locator(".cm-passage").count()) >= 2, await page.locator(".cm-passage").allInnerTexts())
  await toggle.click()
  check(`${where}: and back again`, await until(async () => (await noted()) === "Ship the login fix first.|Ship the |limiter"), await noted())
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${where}: nothing is wider than the screen`, wide <= 0, wide)
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  const B = reader(A)
  await writeFile(join(dir, "phone.md"), PLAN)
  const page = await visit(context, A, true)
  await open(page, "phone.md")
  await select(page, "Ship the login fix")
  await page.locator("[data-note-selection]").waitFor()
  await Bun.sleep(400)
  await shoot(page, "notes-select-phone")
  await note(page, "Ship the login fix", "Limiter first, please.")
  await note(page, "Nobody yet", "Name two people.")
  await press(page, "2 notes")
  await Bun.sleep(400)
  await shoot(page, "notes-phone")
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", wide <= 0, wide)
  await bar(page).getByRole("button", { name: /^Send to:/ }).click()
  await Bun.sleep(500)
  await shoot(page, "notes-to-phone")
  await page.getByText(READER, { exact: true }).filter({ visible: true }).last().click()
  await Bun.sleep(400)
  await bar(page).getByRole("button", { name: "Send", exact: true }).click()
  check("phone: the notes arrive in the picked session", await until(async () => typedIn(B).includes("phone.md") && typedIn(B).includes("Nametwopeople.")), typedIn(B).slice(-600))
  await press(page, "1 following")
  await page.locator(`[data-follower='${B}::tab-1']`).waitFor()
  await Bun.sleep(500)
  await shoot(page, "followers-phone")
}

await walk([
  ["desktop", WIDE, desktop],
  ["phone", PHONE, phone],
  ["formatted", WIDE, (context, A) => formatted(context, A, false)],
  ["formatted-phone", PHONE, (context, A) => formatted(context, A, true)],
])
