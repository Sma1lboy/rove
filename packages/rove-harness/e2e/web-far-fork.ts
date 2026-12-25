import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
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

const tip = (path: string, ref: string) => execFileSync("git", ["-C", path, "rev-parse", ref]).toString().trim()
const clones = process.env.ROVE_WALK_CLONES === "1"
const there = () => (api(home, ["list"]) as { tasks: Task[] }).tasks
const shown = (page: Page, id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
const send = (page: Page) => page.getByRole("button", { name: /^(Create fork|Run again)$/ }).filter({ visible: true }).last()

async function fresh(before: ReadonlySet<string>): Promise<Task | undefined> {
  const made = () => there().find((task) => !before.has(task.id) && task.worktreePath && existsSync(join(task.worktreePath, ".git")))
  await until(async () => made() !== undefined, 60_000)
  return made()
}

async function list(page: Page, id: string): Promise<void> {
  const back = page.getByRole("button", { name: "Sessions", exact: true }).filter({ visible: true })
  await back.or(shown(page, id)).first().waitFor()
  if (!(await shown(page, id).isVisible())) await back.first().click()
}

async function menu(page: Page, id: string, phone: boolean, label: string): Promise<void> {
  await page.goto("about:blank")
  await page.goto(address())
  if (phone) await list(page, id)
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
  const ok = again?.worktreePath && again.repo === repo && again.worktreePath !== source && tip(again.worktreePath, "HEAD") === tip(source, "HEAD")
  check(`${what}: run again gets its own worktree on the other computer, from the same base`, ok, again ?? (await page.locator("body").innerText()).slice(-500))
}

const field = (page: Page, name: string) => page.locator(`[data-field="${name}"]`).filter({ visible: true }).first()

async function engine(page: Page, name: string): Promise<void> {
  await field(page, "engine").click()
  await page.getByRole("option", { name }).filter({ visible: true }).click()
  await page.keyboard.press("Escape")
  await page.locator("[data-engine-panel]").waitFor({ state: "hidden" })
}

async function attempts(page: Page, what: string, id: string, branch: string, source: string, phone: boolean): Promise<void> {
  const before = new Set(there().map((task) => task.id))
  await menu(page, id, phone, "Fork into a new worktree")
  await page.locator("textarea").filter({ visible: true }).first().fill("Try it twice")
  await field(page, "attempts").getByRole("radio", { name: "2" }).click()
  await page.waitForTimeout(400)
  await shoot(page, `attempts-${what.replaceAll(" ", "-")}`)
  await send(page).click()
  const made = () => there().filter((task) => !before.has(task.id) && task.worktreePath && existsSync(join(task.worktreePath, ".git")))
  await until(async () => made().length === 2, 60_000)
  const from = tip(source, branch)
  const right = made().length === 2 && made().every((task) => tip(task.worktreePath as string, "HEAD") === from)
  check(`${what}: two attempts start on the other computer from its own branch`, right, (await page.locator("body").innerText()).slice(-500))
  const compared = await until(async () => /compare/i.test(await page.locator("body").innerText()) && !(await send(page).isVisible().catch(() => false)), 20_000)
  check(`${what}: the page compares the attempts`, compared)
  await page.waitForTimeout(600)
  await shoot(page, `attempted-${what.replaceAll(" ", "-")}`)
}

async function edited(page: Page, what: string, id: string, source: string, repo: string, phone: boolean, away: boolean): Promise<void> {
  const before = new Set(there().map((task) => task.id))
  await menu(page, id, phone, "Retry with edited prompt…")
  const area = page.locator("textarea").filter({ visible: true }).first()
  check(`${what}: the form opens with the first prompt`, await until(async () => (await area.inputValue()).includes("("), 10_000))
  if (away) {
    await engine(page, "Codex")
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
    await page.waitForTimeout(1500)
    const name = await field(page, "engine").innerText()
    await shoot(page, `engine-${what.replaceAll(" ", "-")}`)
    check(`${what}: an engine only that computer has stays picked after a look at another tab`, name.includes("Codex"), name)
    await engine(page, "Claude")
  }
  const words = `Edited, ${what}`
  await area.fill(words)
  await shoot(page, `edited-${what.replaceAll(" ", "-")}`)
  await page.getByRole("button", { name: "Start session" }).filter({ visible: true }).click()
  const again = await fresh(before)
  const ok = again?.worktreePath && again.repo === repo && again.worktreePath !== source && tip(again.worktreePath, "HEAD") === tip(source, "HEAD")
  check(`${what}: the edited prompt gets its own worktree on the other computer, from the same base`, ok, again ?? (await page.locator("body").innerText()).slice(-500))
  const got = join(home.home, "claude-args.jsonl")
  const told = async () => (await readFile(away ? got : `/srv/hub${got}`, "utf8").catch(() => "")).includes(words)
  check(`${what}: and the agent gets it`, await until(told, 30_000))
}

async function visitForks(context: BrowserContext, A: string, phone: boolean): Promise<void> {
  const width = phone ? "phone" : "desktop"
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await standInClaudeHere()
  await rm(`/srv/hub${join(home.home, ".local/bin/codex")}`, { force: true })
  const source = await worktree(home, A)
  execFileSync("git", ["-C", source, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", `only there, ${width}`])
  const own = there().find((task) => task.id === A) as Task
  const sameName = execFileSync("git", ["-C", `/srv/hub${own.repo}`, "rev-parse", "--verify", own.branch]).toString().trim()
  check(`${width}: this computer has an unpushed branch of the same name at the same path`, sameName !== "" && sameName !== tip(source, "HEAD"))
  await forks(page, `everything there ${width}`, A, source, phone)
  await attempts(page, `everything there ${width}`, A, own.branch, source, phone)

  const { repo } = own
  const known = new Set(there().map((task) => task.id))
  const started = await ask("task.spawn", { repo, machine: "deck", baseBranch: own.branch, prompt: `Agent here (${width})`, engine: "claude" })
  const linked = await fresh(known)
  const here = /"taskIds":\["([^"]+)"/.exec(started.said)?.[1]
  check(`${width}: a session with the agent here and the files there starts`, started.ok && here !== undefined && linked !== undefined, started.said)
  if (here && linked?.worktreePath) await forks(page, `agent here ${width}`, here, linked.worktreePath, phone)

  if (here && linked?.worktreePath) await rerun(page, `agent here ${width}`, here, linked.worktreePath, repo, phone)
  if (here && linked?.worktreePath) await edited(page, `agent here ${width}`, here, linked.worktreePath, repo, phone, false)

  const unprompted = new Set(there().map((task) => task.id))
  const prompted = await ask("task.spawn", { repo, machine: "deck", engineThere: true, baseBranch: own.branch, prompt: `Everything there (${width})`, engine: "claude" })
  const first = await fresh(unprompted)
  check(`${width}: a session with everything there starts`, prompted.ok && first !== undefined, prompted.said)
  if (first?.worktreePath) await rerun(page, `everything there ${width}`, first.id, first.worktreePath, repo, phone)
  if (first?.worktreePath) await edited(page, `everything there ${width}`, first.id, first.worktreePath, repo, phone, true)
}

async function engines(): Promise<void> {
  const bin = join(home.home, ".local/bin")
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, "codex"), "#!/bin/bash\necho codex-cli 0.99.0\n")
  await chmod(join(bin, "codex"), 0o755)
  await standInClaude()
}

await walk(
  [
    ["desktop", WIDE, (context, A) => visitForks(context, A, false)],
    ["phone", PHONE, (context, A) => visitForks(context, A, true)],
  ],
  { prepare: engines },
)
