import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { PHONE, WIDE, address, check, home, shoot, until, walk } from "./docs/stand.ts"
import { ask } from "./far/ask.ts"
import { standInClaude, standInClaudeHere } from "./far/claude.ts"
import { api, worktree } from "./tour/seed.ts"

interface Task {
  readonly id: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath?: string
}

const clones = process.env.ROVE_WALK_CLONES === "1"
const there = () => (api(home, ["list"]) as { tasks: Task[] }).tasks
const shown = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const send = (page: Page) => page.getByRole("button", { name: /^(Create fork|Run again)$/ }).filter({ visible: true }).last()

async function fresh(before: ReadonlySet<string>): Promise<Task | undefined> {
  const made = () => there().find((task) => !before.has(task.id) && task.worktreePath && existsSync(join(task.worktreePath, ".git")))
  await until(async () => made() !== undefined, 60_000)
  return made()
}

async function menu(page: Page, id: string, phone: boolean, label: string): Promise<void> {
  await page.goto(address())
  await shown(page, id).click({ button: "right" })
  if (phone) await page.getByText("More", { exact: true }).filter({ visible: true }).last().click()
  const item = page.getByText(label, { exact: true }).filter({ visible: true }).last()
  if (!phone && !(await item.isVisible().catch(() => false))) await page.getByText("More", { exact: true }).filter({ visible: true }).last().click()
  await page.waitForTimeout(400)
  await shoot(page, `menu-${label.split(" ")[0]?.toLowerCase()}-${phone ? "phone" : "desktop"}`)
  await item.click()
}

async function forks(page: Page, what: string, id: string, source: string, phone: boolean): Promise<void> {
  const note = `not committed, ${what}`
  await writeFile(join(source, "unsaved.txt"), note)
  const before = new Set(there().map((task) => task.id))
  await menu(page, id, phone, "Fork into a new worktree")
  await page.locator("textarea").filter({ visible: true }).first().fill("Try the other way")
  await page.mouse.move(700, 20)
  await page.waitForTimeout(600)
  await shoot(page, `fork-${what.replaceAll(" ", "-")}`)
  check(`${what}: the message can be sent`, await until(() => send(page).isEnabled(), 5_000))
  await send(page).click()
  const made = await fresh(before)
  check(`${what}: a new worktree is made on the other computer`, made !== undefined, (await page.locator("body").innerText()).slice(-500))
  if (!made?.worktreePath) return
  const copied = await readFile(join(made.worktreePath, "unsaved.txt"), "utf8").catch(() => null)
  if (clones) check(`${what}: the fork has the uncommitted work`, copied === note, copied)
  else check(`${what}: the page says the uncommitted work stayed`, await until(async () => /uncommitted work stays/.test(await page.locator("body").innerText()), 5_000))
  check(`${what}: the first session keeps it`, (await readFile(join(source, "unsaved.txt"), "utf8")) === note)
  check(`${what}: the page opens the fork`, await until(async () => (await page.locator("textarea").filter({ visible: true }).count()) > 0 && !(await send(page).isVisible().catch(() => false)), 20_000))
  await page.waitForTimeout(600)
  await shoot(page, `forked-${what.replaceAll(" ", "-")}`)
}

async function rerun(page: Page, what: string, id: string, source: string, repo: string, phone: boolean): Promise<void> {
  const before = new Set(there().map((task) => task.id))
  await menu(page, id, phone, "Run again")
  check(`${what}: run again can be sent`, await until(() => send(page).isEnabled(), 5_000))
  await send(page).click()
  const again = await fresh(before)
  const ok = again?.repo === repo && again.worktreePath !== source
  check(`${what}: run again gets its own worktree on the other computer`, ok, again ?? (await page.locator("body").innerText()).slice(-500))
}

async function visitForks(context: BrowserContext, A: string, phone: boolean): Promise<void> {
  const width = phone ? "phone" : "desktop"
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await standInClaudeHere()
  const source = await worktree(home, A)
  const own = there().find((task) => task.id === A) as Task
  execFileSync("git", ["-C", `/srv/hub${own.repo}`, "update-ref", "-d", `refs/heads/${own.branch}`])
  await forks(page, `everything there ${width}`, A, source, phone)

  const { repo } = own
  const known = new Set(there().map((task) => task.id))
  const started = await ask("task.spawn", { repo, machine: "deck", prompt: `Agent here (${width})`, engine: "claude" })
  const linked = await fresh(known)
  const here = /"taskIds":\["([^"]+)"/.exec(started.said)?.[1]
  check(`${width}: a session with the agent here and the files there starts`, started.ok && here !== undefined && linked !== undefined, started.said)
  if (here && linked?.worktreePath) await forks(page, `agent here ${width}`, here, linked.worktreePath, phone)

  if (here && linked?.worktreePath) await rerun(page, `agent here ${width}`, here, linked.worktreePath, repo, phone)

  const unprompted = new Set(there().map((task) => task.id))
  const prompted = await ask("task.spawn", { repo, machine: "deck", engineThere: true, prompt: `Everything there (${width})`, engine: "claude" })
  const first = await fresh(unprompted)
  check(`${width}: a session with everything there starts`, prompted.ok && first !== undefined, prompted.said)
  if (first?.worktreePath) await rerun(page, `everything there ${width}`, first.id, first.worktreePath, repo, phone)
}

await walk(
  [
    ["desktop", WIDE, (context, A) => visitForks(context, A, false)],
    ["phone", PHONE, (context, A) => visitForks(context, A, true)],
  ],
  { prepare: standInClaude },
)
