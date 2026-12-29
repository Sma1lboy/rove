import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { isCommitAsk } from "@sma1lboy/rove-core/lib/pure/pr/commit-ask.ts"
import type { BrowserContext, Locator, Page } from "@playwright/test"
import { type World, bridgeCall, sh } from "./away/harness.ts"
import { ENGINE } from "./cross/page.ts"
import { PHONE, WIDE, address, browser, check, home, pick, shoot, until, walk } from "./docs/stand.ts"
import { api, worktree } from "./tour/seed.ts"

process.env.ROVE_STAND_IN_BOX = "1"

const lines = (name: string, changed: readonly number[]) =>
  `${Array.from({ length: 60 }, (_, i) => `export const ${name}${i + 1} = ${changed.includes(i + 1) ? (i + 1) * 10 : i + 1}`).join("\n")}\n`
const FILES = { "src/refund.ts": "refund", "src/ledger.ts": "ledger", "test/refund.test.ts": "expected" } as const
const FIRST = "Why ten times the old value here?"
const SECOND = "Cover the retry path as well."

const tool = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
const scroller = (page: Page) => page.locator("[data-diff-scroll]").filter({ visible: true })
const topOf = (page: Page) => scroller(page).evaluate((el) => el.scrollTop)
const inView = (page: Page, text: string) =>
  scroller(page).evaluate((el, wanted) => {
    const box = el.getBoundingClientRect()
    return [...el.querySelectorAll("*")].some((node) => {
      if (node.children.length || !node.textContent?.includes(wanted)) return false
      const at = node.getBoundingClientRect()
      return at.height > 0 && at.top >= box.top && at.bottom <= box.bottom
    })
  }, text)

const still = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
  )

const menuItem = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name }).filter({ visible: true }).first()
const commitButton = (page: Page, phone: boolean) =>
  page.locator(phone ? "[data-phone-actions] button" : '[data-pr-action="commit"]').filter({ visible: true }).last()

let work = ""
async function write(changed: readonly number[]): Promise<void> {
  for (const [path, name] of Object.entries(FILES)) {
    await mkdir(dirname(join(work, path)), { recursive: true })
    await writeFile(join(work, path), lines(name, changed))
  }
}
const commit = (subject: string) => {
  sh("git", ["add", "-A"], work)
  sh("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "commit", "-qm", subject], work)
}

async function asked(): Promise<number> {
  const projects = join(home.home, ".claude/projects")
  const files = (await readdir(projects, { recursive: true }).catch(() => [] as string[])).filter((name) => name.endsWith(".jsonl"))
  const said = await Promise.all(files.map((name) => readFile(join(projects, name), "utf8")))
  return said
    .flatMap((text) => text.split("\n").filter(Boolean))
    .map((line) => JSON.parse(line).message?.content)
    .filter((content) => typeof content === "string" && isCommitAsk(content)).length
}

async function openDiff(context: BrowserContext, task: string, phone: boolean): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.addInitScript((id) => {
    const diff = { kind: "diff", path: ".", scope: "working", auto: true }
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [diff], weights: {}, width: 560 } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "diff" }))
  }, task)
  await page.goto(address())
  await pick(page, task, phone)
  await page.getByRole("button", { name: /^\d+ files$/ }).filter({ visible: true }).first().waitFor()
  return page
}

const toolsOn = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-${phone ? 390 : 1440}`
  const page = await openDiff(context, A, phone)
  await page.getByText(FIRST).filter({ visible: true }).first().waitFor()
  await still(page)
  await shoot(page, `${at}-diff`)
  const tap = (at: Locator) => (phone ? at.tap() : at.click())
  const more = async (name: string) => {
    await tap(tool(page, "More"))
    await tap(menuItem(page, name))
  }
  const first = await page
    .getByText("export const ledger2 = 2", { exact: true })
    .first()
    .evaluate((el) => el.getBoundingClientRect().top)
  check(`${at}: the first line of code is in the top third of the page`, first < (phone ? 844 : 900) / 3, first)

  await tap(tool(page, "3 files"))
  await tap(menuItem(page, /refund.test/))
  check(`${at}: picking a file moves down to it`, await until(async () => (await topOf(page)) > 0), await topOf(page))
  await shoot(page, `${at}-picked-file`)
  await more("Next note")
  const seen = async () => (await inView(page, FIRST)) || (await inView(page, SECOND))
  check(`${at}: Next note brings a note on screen`, await until(seen))
  await more("Fold all")
  check(`${at}: Fold all leaves only the file rows`, await until(async () => !(await inView(page, "export const"))))
  await still(page)
  await shoot(page, `${at}-folded`)
  await more("Unfold all")
  check(`${at}: Unfold all brings the code back`, await until(() => inView(page, "export const")))
  await scroller(page).evaluate((el) => el.scrollTo(0, 0))
  const gap = page.getByRole("button", { name: /^18 unchanged lines/ }).filter({ visible: true }).first()
  await tap(gap)
  check(`${at}: pressing the unchanged lines shows them`, await until(() => page.getByText("export const ledger20 = 20", { exact: true }).isVisible()))

  if (phone) {
    for (const name of ["3 files", "More", "Search the diff"]) {
      const hit = await tool(page, name).evaluate((el) => {
        const [box, more] = [el.getBoundingClientRect(), getComputedStyle(el, "::after")]
        const grow = (side: string) => (more.content === "none" ? 0 : Math.max(0, -Number.parseFloat(side) || 0))
        return { w: box.width + grow(more.left) + grow(more.right), h: box.height + grow(more.top) + grow(more.bottom) }
      })
      check(`${at}: ${name} is at least 40px to press`, hit.w >= 39.5 && hit.h >= 39.5, hit)
    }
    return
  }
  await page.getByText("export const ledger4 = 40").first().click()
  await tool(page, "Note").click()
  await page.keyboard.type("First line")
  await page.keyboard.press("Shift+Enter")
  await page.keyboard.type("second line")
  const box = page.locator("[data-note-draft]")
  check(`${at}: Shift+Enter starts a new line in a note`, (await box.inputValue()) === "First line\nsecond line", await box.inputValue())
  await page.keyboard.press("Enter")
  check(`${at}: Enter saves the note, as it sends a message in the chat`, await until(async () => (await box.count()) === 0 && (await inView(page, "second line")), 3000))
  check(`${at}: and the count goes up`, await until(() => page.getByText("3 notes not sent", { exact: true }).isVisible(), 3000))
  await page.keyboard.press("/")
  const field = page.getByRole("textbox", { name: "Search the diff" })
  check(`${at}: / opens the search and puts the caret in it`, await until(() => field.evaluate((el) => el === document.activeElement).catch(() => false), 3000))
  await page.keyboard.type("expected31")
  await page.keyboard.press("Enter")
  check(`${at}: Enter goes to the match`, await until(() => inView(page, "expected31")))
  await page.keyboard.press("Escape")
  check(`${at}: Escape puts the search away`, await until(async () => !(await field.isVisible()), 3000))
}

const report = (task: string, kind: string) => api(home, ["engine-report", "--task-id", task, "--tab", "tab-1", "--kind", kind])

const takenBack = async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-1440`
  await write([11])
  api(home, ["send", "--task-id", A, "--tab", "tab-1", "--plain", "--prompt", "Look at the login page"])
  report(A, "turn-start")
  const page = await openDiff(context, A, false)
  const button = commitButton(page, false)
  const says = (words: string) => until(async () => (await button.innerText()) === words)
  await says("Commit")
  await button.click()
  check(`${at}: pressed while the agent works, it waits for the turn`, await says("Commits after this turn"), await button.innerText())
  const { items } = api(home, ["queue-list", "--task-id", A]) as { items: readonly { id: string }[] }
  for (const { id } of items) api(home, ["queue-cancel", "--id", id])
  check(`${at}: taken out of the queue, the button is back while the agent works on`, await until(async () => (await button.innerText()) === "Commit", 15_000), await button.innerText())
  report(A, "turn-complete")
}

const commitOn = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-${phone ? 390 : 1440}`
  await write([phone ? 7 : 9])
  const page = await openDiff(context, A, phone)
  const button = commitButton(page, phone)
  const before = await asked()
  check(`${at}: the button is the word Commit`, await until(async () => (await button.innerText()) === "Commit"), await button.innerText())
  await (phone ? button.tap() : button.click())
  await button.click({ timeout: 400, force: true }).catch(() => {})
  check(`${at}: one press and it says Committing`, await until(async () => (await button.innerText()).startsWith("Committing"), 3000))
  await shoot(page, `${at}-committing`)
  check(`${at}: the agent has the words without anyone pressing Enter`, await until(async () => (await asked()) > before))
  report(A, "turn-start")
  await page.reload()
  if (!phone) await pick(page, A)
  check(`${at}: reloaded while the agent commits, it still says Committing`, await until(async () => (await button.innerText()).startsWith("Committing")), await button.innerText())
  await page.getByText("A stand-in for Claude Code").first().waitFor({ timeout: 5000 }).catch(() => {})
  await still(page)
  await shoot(page, `${at}-reloaded`)
  await button.click({ timeout: 400, force: true }).catch(() => {})
  const other = await openDiff(await browser.newContext(phone ? WIDE : PHONE), A, !phone)
  const there = commitButton(other, !phone)
  check(`${at}: so does a page opened somewhere else`, await until(async () => (await there.innerText()).startsWith("Committing")), await there.innerText())
  await there.click({ timeout: 400, force: true }).catch(() => {})
  const { items } = api(home, ["queue-list", "--task-id", A]) as { items: readonly { text: string }[] }
  const sent = (await asked()) - before + items.filter((item) => isCommitAsk(item.text)).length
  check(`${at}: four presses on two pages ask for one commit`, sent === 1, sent)
  commit("Raise two refund values")
  report(A, "turn-complete")
  check(`${at}: and it says Committed there too`, await until(() => other.getByText("Committed", { exact: true }).filter({ visible: true }).first().isVisible()))
  check(`${at}: then it says Committed`, await until(() => page.getByText("Committed", { exact: true }).filter({ visible: true }).first().isVisible()))
  check(`${at}: and the panel shows what was committed, not No changes`, await until(() => inView(page, "ledger")), await scroller(page).innerText())
  await still(page)
  await shoot(page, `${at}-committed`)
}

await walk(
  [
    ["wide", WIDE, toolsOn(false)],
    ["phone", PHONE, toolsOn(true)],
    ["taken-back", WIDE, takenBack],
    ["wide-commit", WIDE, commitOn(false)],
    ["phone-commit", PHONE, commitOn(true)],
  ],
  {
    prepare: async (_, A) => {
      work = await worktree(home, A)
      await write([])
      commit("Add refund values")
      await write([4, 5, 30, 31, 55])
    },
    ready: async (A) => {
      const world = { a: { home }, bridge: { url: address() } } as World
      for (const [filePath, line, body] of [
        ["src/ledger.ts", 5, FIRST],
        ["test/refund.test.ts", 31, SECOND],
      ] as const)
        await bridgeCall(world, "review.add", { taskId: A, filePath, line, body })
    },
  },
)
