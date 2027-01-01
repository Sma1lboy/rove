import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { editWalk } from "./files/edit-walk.ts"
import { phoneBack } from "./phone-back.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_FILES_SHOTS
const LONG_LINES = 3000
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

async function seedFiles(dir: string, outside: string): Promise<void> {
  const lines = Array.from({ length: LONG_LINES }, (_, i) => `export const value${i + 1} = ${i + 1}`)
  lines[1499] = "export const needle = 1500"
  await mkdir(join(dir, "docs"), { recursive: true })
  await mkdir(outside, { recursive: true })
  await writeFile(join(dir, "long.ts"), lines.join("\n"))
  await writeFile(
    join(dir, "docs/guide.md"),
    `# Guide\n\n${"Some words.\n\n".repeat(60)}A Needle in the guide, not needles.\n`,
  )
  for (let i = 10; i < 70; i++) await writeFile(join(dir, `docs/n${i}.txt`), "\n")
  await writeFile(join(dir, "docs/zebra.txt"), "stripes\n")
  await writeFile(join(dir, ".gitignore"), "ignored.log\n")
  await writeFile(join(dir, "ignored.log"), "needle\n")
  await writeFile(join(outside, "notes.txt"), "one\ntwo\na needle elsewhere\n")
}

async function walk(phone: boolean, url: string, task: string, dir: string, outside: string, bot: string): Promise<void> {
  const name = phone ? "phone" : "desktop"
  const context = await (browser as Browser).newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } },
  )
  await context.addInitScript((id) => {
    if (window !== window.top || localStorage.getItem("rove.web.panels")) return
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "files" }], weights: {} } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
  }, task)
  const page: Page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const errors: string[] = []
  page.on("pageerror", (err) => {
    if (!err.message.endsWith("/build.json due to access control checks.")) errors.push(err.message)
  })
  const shot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`) })
  }
  const step = async (what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      check(
        `${name}: ${what}`,
        false,
        err instanceof Error ? err.message.split("\n").slice(0, 3).join(" ") : String(err),
      )
      await shot(`failed-${what.replace(/\W+/g, "-")}`)
    }
  }
  const field = page.locator('input[aria-label="Search text in files"]').filter({ visible: true })
  const button = (label: string) =>
    page.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first()
  const says = (text: string) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor()
  const files = async () => {
    if (!phone || (await field.count())) return
    await phoneBack(page)
    await field.waitFor()
  }
  const lineShows = async (line: number, text: string) => {
    const at = await page.waitForFunction(
      ([row, text]) => {
        const el = [...document.querySelectorAll<HTMLElement>(`section[data-kind='browser'] [data-row="${row}"], section[data-kind='browser'] .cm-line`)].find(
          (one) => one.clientHeight > 0 && one.textContent?.includes(text as string),
        )
        const box = el?.closest("[data-diff-scroll], .cm-scroller")?.getBoundingClientRect()
        if (!el || !box) return null
        const { top, bottom } = el.getBoundingClientRect()
        return top >= box.top && bottom <= box.bottom ? { at: Math.round(((top - box.top) / box.height) * 100) } : null
      },
      [line - 1, text] as const,
    )
    await page.waitForTimeout(900)
    return (await at.jsonValue())?.at ?? null
  }
  const quickOpen = async (typed: string) => {
    if (phone) {
      await files()
      await button("Open a file").click()
    } else {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press("Control+a")
      await page.keyboard.press("g")
    }
    const input = page.locator('input[aria-label="Open a file"]')
    await input.waitFor()
    await input.fill(typed)
    return input
  }

  await page.goto(url)
  const row = page.locator(phone ? `[data-row='${task}']` : `[data-rail-body] [data-row='${task}']`)
  await row.filter({ visible: true }).first().click()
  await field.waitFor()

  await step("search", async () => {
    await shot("files")
    await field.fill("needle")
    await says("2 matching lines in 2 files")
    check(
      `${name}: an ignored file is left out`,
      (await page.getByText("ignored.log").filter({ visible: true }).count()) === 0,
    )
    await button("Match case").click()
    await says("2 matching lines in 2 files")
    await button("Whole word").click()
    await says("1 matching line in 1 file")
    await button("Match case").click()
    await says("2 matching lines in 2 files")
    await shot("search")
    await page.locator('[data-hit][title="long.ts:1500"]').click()
    const at = await lineShows(1500, "needle = 1500")
    check(`${name}: a result opens the file at its line, near the middle`, at !== null && at > 25 && at < 75, at)
    await shot("result-open")
  })
  await step("Markdown result", async () => {
    await files()
    await page.locator('[data-hit][title^="docs/guide.md:"]').first().click()
    await lineShows(123, "A Needle in the guide")
    check(`${name}: a Markdown result shows the source line`, true)
  })
  await step("bad regex", async () => {
    await files()
    await button("Regex").click()
    await field.fill("needle(")
    await says("This regex isn't valid.")
    await button("Regex").click()
    await field.fill("needle")
    await button("Whole word").click()
    await says("2 matching lines in 2 files")
  })
  await step("another folder", async () => {
    await button("This session").click()
    const input = page.locator('input[aria-label="Search in a folder"]')
    await input.fill(`${outside}/`)
    await button(`Search in ${outside}`).click()
    await says("1 matching line in 1 file")
    await page.locator('[data-hit][title="notes.txt:3"]').click()
    await lineShows(3, "a needle elsewhere")
    check(`${name}: a match outside the session opens`, true)
    await shot("outside")
  })
  await step("quick open", async () => {
    const input = await quickOpen("long:700")
    await page.getByRole("dialog").getByText("long.ts").first().waitFor()
    await shot("quick-open")
    await input.press("Enter")
    const at = await lineShows(700, "value700")
    check(`${name}: quick open goes to the line typed`, at !== null && at > 25 && at < 75, at)
  })
  await step("quick open, a file Git ignores", async () => {
    const input = await quickOpen("ignored")
    await page.getByRole("dialog").getByText("ignored.log").first().waitFor()
    await shot("quick-open-ignored")
    await input.press("Enter")
    const at = await lineShows(1, "needle")
    check(`${name}: quick open finds a file Git ignores`, at !== null, at)
  })
  await step("quick open without waiting", async () => {
    await (await quickOpen("long:900")).press("Enter")
    const at = await lineShows(900, "value900")
    check(`${name}: enter opens the file typed, not the one listed before it`, at !== null, at)
  })
  await step("quick open anywhere", async () => {
    const input = await quickOpen(`${outside}/not`)
    await page.getByRole("dialog").getByText("notes.txt").first().waitFor()
    await input.press("Enter")
    const at = await lineShows(1, "one")
    check(`${name}: quick open opens a file by its whole path`, at !== null, at)
  })
  await step("recent files", async () => {
    await quickOpen("")
    await page.getByRole("dialog").getByText("Recent").first().waitFor()
    const first = await page.getByRole("dialog").locator("[id$='-0']").textContent()
    check(`${name}: the last file opened is first`, first?.includes("notes.txt") === true, first)
    await shot("recent")
    await page.keyboard.press("Escape")
  })
  await editWalk({
    page,
    phone,
    dir,
    outside,
    open: async (typed) => (await quickOpen(typed)).press("Enter"),
    step,
    check: (what, ok, detail) => check(`${name}: ${what}`, ok, detail),
    shot,
  })
  await step("the tree follows the open file", async () => {
    await files()
    await field.fill("")
    await (await quickOpen("zebra.txt")).press("Enter")
    await field.waitFor({ state: phone ? "hidden" : "visible" })
    await files()
    const at = '[data-row]:is([title="docs/zebra.txt"], [data-tip="docs/zebra.txt"])'
    const inTree = page.locator(`section[data-kind='files'] ${at}`).filter({ visible: true })
    await inTree.waitFor()
    await page.waitForTimeout(900)
    const { y = -1, height = 0 } = (await inTree.boundingBox()) ?? {}
    const tall = page.viewportSize()?.height ?? 0
    check(`${name}: the tree opens and scrolls to the file on screen`, y > 0 && y + height <= tall, { y, tall })
    await shot("tree-follows")
    await page.locator("[data-fold-tree]").filter({ visible: true }).click()
    await inTree.waitFor({ state: "detached" })
    check(`${name}: one press folds the whole tree`, true)
  })
  await step("nothing by that name", async () => {
    const words = "A Needle in the guide"
    await quickOpen(words)
    await page.getByRole("dialog").getByRole("button", { name: `Search the text of files for “${words}”` }).click()
    await says("1 matching line in 1 file")
    check(`${name}: quick open hands its words to the text search`, (await field.inputValue()) === words)
    await shot("quick-open-to-search")
    if (phone) return
    await page.locator('[data-hit][title^="docs/guide.md:"]').first().click({ button: "right" })
    await page.getByRole("menuitem", { name: "Attach as context" }).waitFor()
    check(`${name}: a search result has the file's menu`, true)
    await page.keyboard.press("Escape")
  })
  if (phone)
    await step("a bot's files", async () => {
      const chat = page.locator("[data-bot-head]")
      const back = () => phoneBack(page)
      await page.evaluate(() => sessionStorage.removeItem("rove.web.phoneChat"))
      await page.goto(`${url.split("#")[0]}`)
      await page.locator(`[data-row='${bot}']`).filter({ visible: true }).first().click()
      await chat.waitFor()
      await shot("bot")
      await button("Files").click()
      await field.waitFor()
      await shot("bot-files")
      await button("Open a file").click()
      await page.locator('input[aria-label="Open a file"]').fill("SOUL.md")
      await page.locator('input[aria-label="Open a file"]').press("Enter")
      await field.waitFor({ state: "hidden" })
      await back()
      await field.waitFor()
      await back()
      await chat.waitFor()
      check(`${name}: a bot's files open from its chat, and back leads there again`, !(await field.isVisible()))
    })
  if (!phone)
    await step("search shortcut", async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press("Control+a")
      await page.keyboard.press("Shift+F")
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Search text in files")
      check(`${name}: the shortcut lands in the search field`, true)
      await page.keyboard.press("Escape")
      await page.locator("section[data-kind='files'] [data-row]").first().waitFor()
      check(`${name}: Escape brings the file tree back`, (await field.inputValue()) === "")
    })
  check(`${name}: no page errors`, errors.length === 0, errors.slice(0, 3))
  await context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const task = tasks.find((one) => one.title === "Dark mode for settings page")?.id as string
  const outside = join(root, "elsewhere")
  const dir = await worktree(home, task)
  await seedFiles(dir, outside)
  const bot = (api(home, ["bot-create", "--name", "Pepper", "--hello", "Hi"]) as { taskId: string }).taskId
  bridge = await startBridge(home)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  for (const phone of [false, true]) await walk(phone, bridge.url, task, dir, outside, bot)
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "files: ok" : `files: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
