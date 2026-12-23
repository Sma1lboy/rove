import type { DocAuthor } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { mkdir, mkdtemp, readFile, readdir, rename, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, chromium } from "@playwright/test"
import { DocHistory } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const FIRST = "# Release plan\n\n## Order\n\nShip the login fix first.\n\n## Owners\n\nNobody yet.\n"
const SECOND = FIRST.replace("Ship the login fix first.", "Ship the rate limiter first, then the login fix.")
const THIRD = SECOND.replace("Nobody yet.", "- Limiter: Ana\n- Login: Bo")

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let dir = ""

const onDisk = (name: string) => readFile(join(dir, name), "utf8").catch(() => null)
const until = async (ask: () => Promise<boolean>, ms = 12_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask()) return true
  return ask()
}
const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

async function seedHistory(session: DocAuthor): Promise<void> {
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
  await mkdir(dirname(dir), { recursive: true })
  await rename(draft, dir)
}

async function visit(context: BrowserContext, taskId: string, phone = false): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on("pageerror", (err) => check(`no page error (${err.message.split("\n")[0]})`, false))
  await page.addInitScript(
    ([id]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem(
        "rove.web.panels",
        JSON.stringify({ [id as string]: { columns: [{ kind: "files" }], weights: {} } }),
      )
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
    },
    [taskId],
  )
  await page.goto((bridge as Bridge).url)
  const row = phone ? `[data-row='${taskId}']` : `[data-rail-body] [data-row='${taskId}']`
  await page.locator(row).filter({ visible: true }).first().click()
  return page
}

const list = (page: Page) => page.locator("[data-docs]").filter({ visible: true })
const mode = (page: Page, name: "View" | "Edit" | "History") =>
  page.getByRole("radio", { name, exact: true }).filter({ visible: true }).click()
const versions = (page: Page) => page.locator("[data-doc-history] > li").filter({ visible: true })
const version = (page: Page, i: number) => versions(page).nth(i)
const unfold = (page: Page, i: number) => version(page, i).locator("button[aria-expanded]").click()
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).click()

async function openHistory(page: Page): Promise<void> {
  await list(page).getByRole("button", { name: "plan.md" }).click()
  await mode(page, "History")
  await versions(page).first().waitFor()
}

async function desktop(context: BrowserContext, taskId: string, writer: string): Promise<void> {
  const page = await visit(context, taskId)
  await openHistory(page)
  const said = await versions(page).allInnerTexts()
  check("each version says who made it", said.length === 2 && said[0]?.includes(writer) && said[1]?.includes("You"), said)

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
  const made = versions(page).filter({ hasText: writer })
  await made.locator("button[aria-expanded]").click()
  await made.getByRole("button", { name: "Open session" }).click()
  const theirs = page.locator("[data-rail-body] [data-row]").filter({ hasText: writer }).first()
  const picked = async () => (await theirs.getAttribute("class"))?.split(" ").includes("bg-selected") === true
  check("Open session goes to the session that made the change", await until(picked))
}

async function deleted(context: BrowserContext, taskId: string): Promise<void> {
  const page = await visit(context, taskId)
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
}

async function phone(context: BrowserContext, taskId: string): Promise<void> {
  const page = await visit(context, taskId, true)
  await openHistory(page)
  await unfold(page, 0)
  await page.waitForTimeout(800)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", wide <= 0, wide)
  await shoot(page, "history-phone")
}

try {
  const roveDir = join(REPO, "packages/rove")
  const { version: rove } = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")) as { version: string }
  home = await seedHome("full", root, roveDir, rove)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const idOf = (title: string) => tasks.find((t) => t.title === title)?.id as string
  const writer = "Add rate limiting to /auth"
  const reader = idOf("Fix login redirect loop")
  dir = (api(home, ["doc-list", "--task-id", reader]) as { dir: string }).dir
  await seedHistory({ kind: "session", taskId: idOf(writer), title: writer })
  bridge = await startBridge(home)
  const running = await chromium.launch()
  browser = running
  const wide = { viewport: { width: 1440, height: 900 } }
  const small = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
  const steps: [string, () => Promise<void>][] = [
    ["phone", async () => phone(await running.newContext(small), reader)],
    ["desktop", async () => desktop(await running.newContext(wide), reader, writer)],
    ["deleted", async () => deleted(await running.newContext(wide), reader)],
  ]
  for (const [name, run] of steps) {
    try {
      await run()
    } catch (err) {
      check(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
      for (const [i, page] of running.contexts().flatMap((c) => c.pages()).entries())
        await shoot(page, `failed-${name}-${i}`)
    }
    for (const context of running.contexts()) await context.close()
  }
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
if (failures.length) {
  console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
  process.exit(1)
}
