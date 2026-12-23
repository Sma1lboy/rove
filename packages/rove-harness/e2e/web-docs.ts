import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, chromium } from "@playwright/test"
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

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let dir = ""

const onDisk = (name: string) => readFile(join(dir, name), "utf8").catch(() => null)
const until = async (ask: () => Promise<boolean>, ms = 8000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask()) return true
  return ask()
}
const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

async function visit(context: BrowserContext, taskId: string, phone = false): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on("pageerror", (err) => check(`no page error (${err.message.split("\n")[0]})`, false))
  await page.addInitScript(
    ([id]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind: "files" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
    },
    [taskId],
  )
  await page.goto((bridge as Bridge).url)
  await pick(page, taskId, phone)
  return page
}
async function pick(page: Page, taskId: string, phone = false): Promise<void> {
  const row = phone ? `[data-row='${taskId}']` : `[data-rail-body] [data-row='${taskId}']`
  await page.locator(row).filter({ visible: true }).first().click()
}

const list = (page: Page) => page.locator("[data-docs]").filter({ visible: true })
const open = (page: Page, name: string) => list(page).getByRole("button", { name }).click()
const mode = (page: Page, name: "View" | "Edit") => page.getByRole("radio", { name, exact: true }).filter({ visible: true }).click()
const text = (page: Page) => page.locator("[data-doc-text]").filter({ visible: true })
const editor = (page: Page) => page.locator("[data-text-editor] .cm-content").filter({ visible: true })
const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const act = (page: Page, name: string) => conflict(page).getByRole("button", { name, exact: true }).click()
const typedIn = (taskId: string) =>
  JSON.stringify(api(home as Home, ["read-output", "--task-id", taskId, "--source", "terminal"])).replace(/","|\\n|\s/g, "")
const quoted = (taskId: string, name: string) =>
  typedIn(taskId).split(`${name}:3>Shipthelimiterfirst.`).length - 1
const topLine = (page: Page) =>
  editor(page).evaluate((el) => {
    const top = (el.closest(".cm-scroller") as Element).getBoundingClientRect().top
    const line = [...el.querySelectorAll(".cm-line")].find((row) => row.getBoundingClientRect().bottom > top + 1) as Element
    return { text: line.textContent, off: Math.round(line.getBoundingClientRect().top - top) }
  })
const end = async (page: Page) => {
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
}
const quoteBlock = async (page: Page, words: string) => {
  await text(page)
    .locator("p", { hasText: words })
    .evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    })
  await page.locator("[data-quote-selection][data-open='true']").click()
}

async function clash(page: Page, mine: string, theirs: string): Promise<void> {
  await end(page)
  await page.keyboard.type(mine)
  await writeFile(join(dir, "plan.md"), theirs)
  await conflict(page).waitFor()
  await Bun.sleep(1200)
  check("unsaved text and a change on disk: nothing is overwritten", (await onDisk("plan.md")) === theirs)
}

async function desktop(context: BrowserContext, A: string, B: string): Promise<void> {
  const one = await visit(context, A)
  await list(one).getByRole("button", { name: "New document" }).click()
  await one.getByRole("dialog").locator("input").fill("plan")
  await one.getByRole("dialog").getByRole("button", { name: "Create" }).click()
  await editor(one).waitFor()
  await editor(one).click()
  await one.keyboard.type("# Plan\n\nShip the limiter first.\n\n")
  const cdp = await context.newCDPSession(one)
  await cdp.send("Input.imeSetComposition", { text: "xian", selectionStart: 4, selectionEnd: 4 })
  await Bun.sleep(1200)
  await cdp.send("Input.insertText", { text: "先做限流，再改登录。" })
  const first = "# Plan\n\nShip the limiter first.\n\n先做限流，再改登录。"
  check("typing saves by itself, Chinese input included", await until(async () => (await onDisk("plan.md")) === first), await onDisk("plan.md"))

  const two = await visit(await (browser as Browser).newContext({ viewport: { width: 1440, height: 900 } }), B)
  await open(two, "plan.md")
  await text(two).getByText("Ship the limiter first.").waitFor()
  check("a session in another worktree opens the same document", true)
  await end(one)
  await one.keyboard.type("\n\nWritten by A.")
  await text(two).getByText("Written by A.").waitFor()
  check("what one session writes shows in the other without a reload", true)

  const long = `${first}\n\n${Array.from({ length: 200 }, (_, i) => `Line ${i} of a long document.`).join("\n\n")}`
  await writeFile(join(dir, "plan.md"), long)
  await text(two).getByText("Line 199 of").waitFor()
  await text(two).evaluate((el) => el.scrollTo(0, 2000))
  const typed = editor(one)
  await typed.evaluate((el) => el.closest(".cm-scroller")?.scrollTo(0, 2000))
  await Bun.sleep(300)
  const was = await topLine(one)
  await writeFile(join(dir, "plan.md"), `${long}\n\nAdded by an agent.`)
  await text(two).getByText("Added by an agent.").waitFor()
  check("a change on disk keeps the reader's place", (await text(two).evaluate((el) => el.scrollTop)) === 2000)
  await Bun.sleep(2500)
  const is = await topLine(one)
  check("a change on disk keeps the editor's place", is.text === was.text && Math.abs(is.off - was.off) <= 2, { was, is })

  await writeFile(join(dir, "plan.md"), first)
  await until(async () => (await typed.innerText()).includes("Line 5") === false)
  await clash(one, " mine", "theirs 1")
  await shoot(one, "docs-conflict-desktop")
  await act(one, "Compare")
  const dialog = one.getByRole("dialog")
  await dialog.getByText("theirs 1").waitFor()
  check("Compare shows both versions", (await dialog.innerText()).includes("mine"))
  await shoot(one, "docs-compare-desktop")
  await one.keyboard.press("Escape")
  await act(one, "Keep my edits")
  await Bun.sleep(1200)
  check("Keep my edits writes nothing yet", (await onDisk("plan.md")) === "theirs 1")
  await one.keyboard.type("")
  await end(one)
  await one.keyboard.type("!")
  check("and the next edit replaces the version on disk", await until(async () => (await onDisk("plan.md")) === `${first} mine!`), await onDisk("plan.md"))
  await clash(one, " again", "theirs 2")
  await act(one, "Overwrite")
  check("Overwrite saves this text", await until(async () => (await onDisk("plan.md")) === `${first} mine! again`))
  await clash(one, " third", "theirs 3")
  await act(one, "Reload from disk")
  await editor(one).getByText("theirs 3").waitFor()
  await one.getByRole("button", { name: "Undo", exact: true }).click()
  await conflict(one).waitFor()
  check("Undo after a reload brings the text back with its question", (await editor(one).innerText()).includes("third"))
  await act(one, "Reload from disk")
  await writeFile(join(dir, "plan.md"), first)
  await editor(one).getByText("先做限流").waitFor()

  await mode(one, "View")
  await quoteBlock(one, "Ship the limiter")
  check("Quote in the rendered view reaches the message box", await until(async () => quoted(A, "plan.md") === 1), { count: quoted(A, "plan.md"), typed: typedIn(A).slice(-900) })
  await shoot(one, "docs-view-desktop")
  await mode(one, "Edit")
  await editor(one).getByText("Ship the limiter").click({ clickCount: 3 })
  await one.locator("[data-quote-selection][data-open='true']").click()
  check("Quote in the editor adds a second passage", await until(async () => quoted(A, "plan.md") === 2), { count: quoted(A, "plan.md"), typed: typedIn(A).slice(-900) })
  await editor(one).click()
  await one.keyboard.press("ControlOrMeta+f")
  await one.locator(".cm-search input[name='search']").click()
  await one.keyboard.press("ControlOrMeta+a")
  await one.keyboard.type("redirect")
  check("find that matches nothing marks nothing", (await one.locator(".cm-searchMatch").count()) === 0)
  await one.keyboard.press("ControlOrMeta+a")
  await one.keyboard.type("limiter")
  check("find works inside the document", await until(async () => (await one.locator(".cm-searchMatch").count()) === 1))
  await shoot(one, "docs-edit-desktop")
  await one.keyboard.press("Escape")

  await one.reload()
  await pick(one, A)
  await editor(one).getByText("先做限流").waitFor()
  check("a reload opens the same document again", true)

  await one.locator("[data-doc]").getByRole("button", { name: "More" }).click()
  await one.getByRole("menuitem", { name: "Rename…" }).click()
  await one.getByRole("dialog").locator("input").fill("roadmap")
  await one.getByRole("dialog").getByRole("button", { name: "Rename" }).click()
  await one.locator("[data-doc='roadmap.md']").waitFor()
  check("a renamed document stays open", (await onDisk("roadmap.md")) === first && (await onDisk("plan.md")) === null)
  await one.locator("[data-doc]").getByRole("button", { name: "More" }).click()
  await one.getByRole("menuitem", { name: "Delete" }).click()
  check("Delete takes it out of the folder", await until(async () => (await onDisk("roadmap.md")) === null))
  await one.getByRole("button", { name: "Undo", exact: true }).click()
  check("Undo brings it back", await until(async () => (await onDisk("roadmap.md")) === first))
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "roadmap.md"), "# Plan\n\nShip the limiter first.\n\n先做限流，再改登录。")
  const page = await visit(context, A, true)
  await list(page).getByRole("button", { name: "roadmap.md" }).waitFor()
  await Bun.sleep(600)
  await shoot(page, "docs-list-phone")
  await open(page, "roadmap.md")
  await text(page).getByText("Ship the limiter first.").waitFor()
  await Bun.sleep(400)
  await shoot(page, "docs-view-phone")
  await quoteBlock(page, "Ship the limiter")
  check("phone: Quote says where the text went", await until(async () => (await page.getByText("Added to the message box").count()) > 0))
  await mode(page, "Edit")
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" From the phone.")
  check("phone: an edit is saved", await until(async () => (await onDisk("roadmap.md"))?.endsWith("From the phone.") === true))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", wide <= 0, wide)
  await Bun.sleep(400)
  await shoot(page, "docs-edit-phone")
  await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).click()
  check("phone: the page menu has the document's actions", await until(async () => (await page.getByText("Rename…").count()) > 0))
  await Bun.sleep(400)
  await shoot(page, "docs-menu-phone")
  await page.getByText("Views", { exact: true }).filter({ visible: true }).click()
  await page.getByText("Terminal", { exact: true }).filter({ visible: true }).click()
  const boxes = () => page.locator("[data-composer] textarea").filter({ visible: true }).evaluateAll((all) => all.map((el) => (el as HTMLTextAreaElement).value).join("\n"))
  const there = async () => (await boxes()).includes("roadmap.md:3\n> Ship the limiter first.") || quoted(A, "roadmap.md") === 1
  check("phone: the quote waits where the person types", await until(there), { box: await boxes(), typed: typedIn(A).slice(-300) })
  await Bun.sleep(400)
  await shoot(page, "docs-quoted-phone")
}

async function narrow(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "narrow.md"), "# Plan\n\nShip the limiter first.\n")
  const page = await visit(context, A, true)
  await open(page, "narrow.md")
  await quoteBlock(page, "Ship the limiter")
  check("narrow window with a mouse: the quote reaches the session", await until(async () => quoted(A, "narrow.md") === 1), typedIn(A).slice(-300))
}

async function large(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  for (const kb of [100, 300, 500, 1000, 2000, 4000]) {
    const name = `big-${kb}.md`
    const line = "- A task with **bold**, `code` and 一些中文 in one line.\n"
    await writeFile(join(dir, name), line.repeat(Math.floor((kb * 1000) / Buffer.byteLength(line))))
    await page.reload()
    await pick(page, A)
    await list(page).getByRole("button", { name }).waitFor()
    const from = Date.now()
    await open(page, name)
    await page.locator(`[data-doc='${name}'] :is([data-lines], .cm-line)`).first().waitFor({ timeout: 120_000 })
    const shown = Date.now() - from
    if (await page.locator("[data-doc-text]").filter({ visible: true }).count()) await mode(page, "Edit")
    await editor(page).waitFor({ timeout: 120_000 })
    await editor(page).click({ position: { x: 40, y: 10 } })
    const keys: number[] = []
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now()
      await page.keyboard.press("x")
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))))
      keys.push(performance.now() - t0)
    }
    keys.sort((a, b) => a - b)
    const saved = await until(async () => (await onDisk(name))?.includes("xxxxxxxxxxxxxxxxxxxx") === true, 20_000)
    console.log(`  ${kb} KB: shown in ${shown} ms, a key takes ${Math.round(keys[10] as number)} ms (slowest ${Math.round(keys[19] as number)})`)
    check(`a ${kb} KB document stays usable and saves`, saved && (keys[18] as number) < 200 && shown < 5000, { shown, slow: keys[18] })
  }
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const idOf = (title: string) => tasks.find((t) => t.title === title)?.id as string
  const [A, B] = [idOf("Fix login redirect loop"), idOf("Add rate limiting to /auth")]
  dir = (api(home, ["doc-list", "--task-id", A]) as { dir: string }).dir
  await mkdir(dir, { recursive: true })
  bridge = await startBridge(home)
  browser = await chromium.launch()
  const wide = { viewport: { width: 1440, height: 900 } }
  const steps: [string, () => Promise<void>][] = [
    ["desktop", async () => desktop(await (browser as Browser).newContext(wide), A, B)],
    ["phone", async () => phone(await (browser as Browser).newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), A)],
    ["narrow", async () => narrow(await (browser as Browser).newContext({ viewport: { width: 420, height: 844 } }), A)],
    ["large", async () => large(await (browser as Browser).newContext(wide), A)],
  ]
  const only = process.argv[2]
  for (const [name, run] of steps) {
    if (only && name !== only) continue
    try {
      await run()
    } catch (err) {
      check(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
      for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await shoot(page, `failed-${name}-${i}`)
    }
    for (const context of browser.contexts()) await context.close()
  }
  const { dir: listed, docs } = api(home, ["doc-list", "--task-id", B]) as { dir: string; docs: { name: string }[] }
  check("doc-list in another worktree names the same folder and documents", listed === dir && docs.length > 0)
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
