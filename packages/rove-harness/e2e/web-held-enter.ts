import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { dumpingNow, whyStuck } from "./crash/why-stuck.ts"
import { matching, step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_HELD_ENTER_SHOTS
const ENGINES = { chromium, webkit }
const site = await openWebSite(process.env.ROVE_HELD_ENTER_URL)
const failures: string[] = []
const only = process.argv[2]

const until = async (ready: () => Promise<boolean>, ms = 5_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ready()) return true
  return ready()
}

interface Demo {
  readonly load: { set(mode: "hold" | "live" | "fail"): void }
  put(op: string, reply: unknown): void
  answer(op: string, args: unknown): unknown
}

interface Scene {
  readonly page: Page
  readonly phone: boolean
  readonly check: (what: string, ok: boolean, detail?: unknown) => void
}

const replies = (page: Page, mode: "hold" | "live" | "fail") =>
  page.evaluate((mode) => (Reflect.get(window, "__roveDemo") as Demo).load.set(mode), mode)
const answers = (page: Page, op: string, reply: unknown) =>
  page.evaluate(([op, reply]) => (Reflect.get(window, "__roveDemo") as Demo).put(op as string, reply), [op, reply] as const)

async function go({ page, phone }: Scene, session: string, view?: string): Promise<void> {
  const tap = async (name: string) => {
    const one = page.getByRole("button", { name, exact: true }).or(page.getByText(name, { exact: true }))
    await one.filter({ visible: true }).first().click()
  }
  await tap(session)
  if (phone && view) await page.getByRole("button", { name: /^Views: / }).filter({ visible: true }).first().click()
  if (view) await tap(view)
}

async function visit(page: Page): Promise<void> {
  const load = () => page.goto(`${site.origin}/demo.html?bots`)
  await load().catch(load)
  await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
  await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
}

const shown = (page: Page, path: string) => page.locator(`[data-file-view$="${path}"], [data-file-code$="${path}"]`).filter({ visible: true }).count()
const anyFile = async (page: Page) => (await page.locator("[data-file-view], [data-file-code]").filter({ visible: true }).count()) > 0

async function files(scene: Scene): Promise<void> {
  const { page, check } = scene
  const input = page.locator('input[aria-label="Open a file"]')
  const row = page.locator(".palette [title]")
  const file = "src/charges/retry.ts"
  const gone = "old/retry.ts"
  const opener = page.getByRole("button", { name: "Open a file", exact: true }).filter({ visible: true }).first()
  const untouched = async () => (await input.count()) > 0 && !(await anyFile(page))
  const opens = (path: string) => until(async () => (await shown(page, path)) > 0)
  const picked = () =>
    input.evaluate((el) => document.getElementById(el.getAttribute("aria-activedescendant") ?? "")?.title ?? "")
  const listing = () =>
    page.evaluate(() => (Reflect.get(window, "__roveDemo") as Demo).answer("files.list", {}) as { files: string[] })
  const open = async (mode: "hold" | "live", list?: (files: string[]) => unknown) => {
    await visit(page)
    if (list) await answers(page, "files.list", list((await listing()).files))
    await go(scene, "Add pagination to invoices", "Files")
    await opener.waitFor()
    await replies(page, mode)
    await opener.click()
    await input.waitFor()
  }
  const listed = async (list?: (files: string[]) => unknown) => {
    await open("live", list)
    await input.fill("ts")
    await row.nth(2).waitFor()
    await page
      .waitForFunction(() => Object.keys(localStorage).some((key) => key.includes("reply.v1.files.list")))
      .catch(() => Promise.reject(new Error("the page never kept the file list")))
    await replies(page, "hold")
  }
  const cut = (files: string[]) => ({ files, truncated: true })

  await open("hold")
  await input.press("Enter")
  await replies(page, "live")
  await row.first().waitFor({ timeout: 2_000 }).catch(() => {})
  await page.waitForTimeout(300)
  check("open a file: Enter on an empty field opens nothing you have not seen", await untouched())

  await listed()
  await input.fill("zzqq")
  await input.press("Enter")
  await page.waitForTimeout(300)
  check("open a file: Enter on a text no known file matches does not open a row of the earlier text", await untouched())
  await replies(page, "live")
  await page.waitForTimeout(400)
  check("open a file: that Enter still opens nothing once nothing is found", await untouched())
  await page.locator('.palette [aria-busy="false"]').waitFor()
  await input.press("Enter")
  const search = page.getByLabel("Search text in files").filter({ visible: true }).first()
  check(
    "open a file: Enter when nothing is found looks for the text inside files",
    (await until(async () => (await search.inputValue({ timeout: 500 }).catch(() => "")) === "zzqq")) &&
      !(await anyFile(page)),
  )

  for (const [how, moves] of [
    ["Enter", 0],
    ["an arrow key and Enter", 1],
  ] as const) {
    await listed()
    await input.fill("retry.ts")
    for (let i = 0; i < moves; i++) await input.press("ArrowDown")
    const want = await picked()
    const right = moves === 0 ? want === file : want !== file && want.includes("retry")
    check(`open a file: ${how}, the selected row matches the text before the server answers`, right, want)
    await input.press("Enter")
    check(`open a file: ${how} opens the selected row at once`, want !== "" && (await opens(want)), want)

    await listed(cut)
    await input.fill("retry.ts")
    for (let i = 0; i < moves; i++) await input.press("ArrowDown")
    await input.press("Enter")
    await page.waitForTimeout(300)
    check(`open a file: with a cut-off list, ${how} does not open a row of the earlier text`, await untouched())
    await replies(page, "live")
    check(`open a file: with a cut-off list, ${how} opens what the field says once it is found`, await opens(file))
  }

  await listed(cut)
  await input.fill("orders")
  await input.press("Enter")
  await input.fill("orders.")
  await replies(page, "live")
  await page.waitForTimeout(400)
  check("open a file: changing the text calls the earlier Enter off", await untouched())

  const aged = async (extra: string[], deleted: string) => {
    await listed((files) => ({ files: [...extra, ...files] }))
    await input.press("Escape")
    await input.waitFor({ state: "hidden" })
    await answers(page, "files.list", { files: (await listing()).files.filter((path) => path !== deleted) })
    await page.evaluate(() => {
      const now = Date.now
      Date.now = () => now() + 60_000
    })
    await opener.click()
    await input.fill("retry.ts")
  }
  const second = "test/charges/retry.test.ts"
  for (const [what, deleted, right] of [
    ["opens the row that was selected", gone, () => opens(second)],
    ["opens nothing when the selected file is gone", second, untouched],
  ] as const) {
    await aged([], deleted)
    await page.locator(`.palette [title="${second}"]`).waitFor()
    await input.press("ArrowDown")
    check("open a file: with an old list, an arrow key selects the second match", (await picked()) === second, await picked())
    await input.press("Enter")
    await replies(page, "live")
    await page.waitForTimeout(600)
    check(`open a file: with an old list, an arrow key and Enter ${what}`, await right())
  }

  await aged([gone], gone)
  await page.locator(`.palette [title="${gone}"]`).waitFor()
  await input.press("Enter")
  await page.waitForTimeout(300)
  check("open a file: with an old list, Enter waits for the server", await untouched())
  await replies(page, "live")
  check("open a file: with an old list, Enter opens what is there now", await opens(file))
  check("open a file: with an old list, Enter does not open a file that is gone", (await shown(page, gone)) === 0)
}

async function text(scene: Scene): Promise<void> {
  const { page, check } = scene
  await go(scene, "Add pagination to invoices", "Files")
  const input = page.getByLabel("Search text in files").filter({ visible: true }).first()
  await input.fill("retryCharge")
  await page.locator('[data-hit="2"]').waitFor()
  await input.press("ArrowDown")
  await replies(page, "hold")
  await input.fill("listInvoices")
  await input.press("Enter")
  await page.waitForTimeout(300)
  check("text search: Enter does not open a hit of the earlier text", !(await anyFile(page)))
  await replies(page, "live")
  check("text search: Enter opens the first hit of this text once it is found", await until(async () => (await shown(page, "src/invoices/list.ts")) > 0))
}

const said = (taskId: string, snippet: string) => ({
  matches: [{ taskId, title: "Said", role: "user", at: "2026-01-01T00:00:00Z", snippet }],
  skipped: [],
  truncated: false,
})

async function palette({ page, check }: Scene): Promise<void> {
  const input = page.locator(".palette input")
  const on = () => page.evaluate(() => localStorage.getItem("rove.web.selection") ?? "")
  await answers(page, "sessions.search", said("T-WORK", "zebra crossing"))
  await page.locator("body").press("Control+k")
  await input.fill("zebra crossing")
  await page.locator(".palette").getByText("zebra crossing").first().waitFor()
  await answers(page, "sessions.search", said("T-REV", "zebra stripes"))
  const before = await on()
  await replies(page, "hold")
  await input.fill("zebra stripes")
  await input.press("Enter")
  await page.waitForTimeout(600)
  check("command palette: Enter does not open a session found for the earlier text", (await input.count()) > 0 && (await on()) === before, await on())
  await replies(page, "live")
  check("command palette: Enter opens the session this text finds", await until(async () => (await on()).includes("T-REV")), await on())
  await page.locator("body").press("Control+k")
  await input.fill("usage")
  await input.press("Enter")
  check("command palette: a command still runs at once", await until(async () => (await input.count()) === 0))
}

async function chat(scene: Scene): Promise<void> {
  const { page, check } = scene
  const box = page.locator("form[data-composer] textarea").filter({ visible: true }).first()
  const open = async () => {
    await visit(page)
    await go(scene, "Alfred")
    await box.click()
    await page.waitForTimeout(500)
    await replies(page, "hold")
  }
  const value = () => box.inputValue()
  for (const [what, typed, full] of [
    ["an @ mention", "@charges/retry", "@src/charges/retry.ts "],
    ["a slash command", "/cl", "/clear "],
  ] as const) {
    await open()
    await page.keyboard.type(typed)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(300)
    check(`${what}: Enter before the list is there does not send half a word`, (await value()) === typed, await value())
    await replies(page, "live")
    check(`${what}: Enter picks what the text finds`, await until(async () => (await value()) === full), await value())
  }
  await open()
  await page.keyboard.type("@charges/re")
  await page.keyboard.press("Enter")
  await page.keyboard.type("t")
  await replies(page, "live")
  await page.waitForTimeout(500)
  check("an @ mention: typing on calls the earlier Enter off", (await value()) === "@charges/ret", await value())
  await open()
  await page.keyboard.type("@retry")
  await page.keyboard.press("Enter")
  check("an @ mention: a session already listed is picked without waiting for files", await until(async () => !(await value()).includes("@")), await value())
}

async function projects(page: Page) {
  if (!(await page.locator('form [data-field="repo"]').filter({ visible: true }).count()))
    await page.getByRole("button", { name: "New session" }).filter({ visible: true }).first().click()
  const chip = page.locator('form [data-field="repo"]').filter({ visible: true }).first()
  await chip.click()
  return chip
}

async function github({ page, check }: Scene): Promise<void> {
  await answers(page, "github.repos", { repos: [{ nameWithOwner: "acme/zebra-kit", description: "", isPrivate: false }] })
  await replies(page, "hold")
  const chip = await projects(page)
  await page.keyboard.type("zebra")
  await page.keyboard.press("Enter")
  await page.waitForTimeout(300)
  check("project menu: Enter waits for the GitHub repositories", await page.getByText("+ Open folder…").isVisible())
  await replies(page, "live")
  check("project menu: Enter takes the repository this text finds", await until(async () => (await chip.innerText()).includes("zebra-kit")), await chip.innerText())
}

async function folder({ page, check }: Scene): Promise<void> {
  const chip = await projects(page)
  await page.getByText("+ Open folder…").click()
  const input = page.locator('input[placeholder*="ilter"]').filter({ visible: true }).first()
  await page.getByText("payments-api/", { exact: true }).waitFor()
  const before = await chip.innerText()
  await replies(page, "hold")
  await answers(page, "fs.subdirs", { base: "/work/", home: "/Users/demo", names: ["zeta"], git: [], dir: null })
  await input.fill("ze")
  await input.press("Enter")
  await page.waitForTimeout(300)
  check("open folder: Enter does not take a folder of the earlier text", (await chip.innerText()) === before, await chip.innerText())
  await replies(page, "live")
  check("open folder: Enter takes the folder this text finds", await until(async () => (await chip.innerText()).includes("zeta")), await chip.innerText())
}

async function dots({ page, phone, check }: Scene): Promise<void> {
  const chip = await projects(page)
  await page.getByText("+ Open folder…").click()
  const input = page.locator('input[placeholder*="ilter"]').filter({ visible: true }).first()
  await page.getByText("payments-api/", { exact: true }).waitFor()
  const rows = () => input.locator("xpath=..").locator("button[aria-current]").allInnerTexts()
  const first = async (dots: string, words: string) => {
    const [row = ""] = await rows()
    return row.startsWith(dots) && !row.startsWith(`${dots}.`) && row.includes(words)
  }
  const listed = await rows()
  check("open folder: the first row is . for this folder, the second is .. for its parent", (await first(".", "use this folder")) && !!listed[1]?.startsWith(".."), listed)
  check("open folder: no Use or Back row under the folders", !listed.some((row) => /Back|^Use /.test(row)), listed)
  const back = await page.getByTitle("/work/", { exact: true }).filter({ visible: true }).first().boundingBox()
  check("open folder: the way back is at the top, big enough for a thumb on a phone", (back?.height ?? 0) >= (phone ? 40 : 24), back)
  await input.fill("..")
  check("open folder: .. typed in the box means the parent", await until(() => first("..", "parent")), await rows())
  await input.press("Enter")
  check("open folder: Enter on .. goes up and empties the box", await until(async () => (await input.inputValue()) === ""), await input.inputValue())
  await input.fill(".")
  check("open folder: . typed in the box means this folder", await until(() => first(".", "use this folder")), await rows())
  await input.press("Enter")
  check("open folder: Enter on . uses this folder", await until(async () => (await chip.innerText()).includes("work")), await chip.innerText())
}

async function base(scene: Scene): Promise<void> {
  const { page, check } = scene
  await go(scene, "Fix flaky refund webhook test", "Diff")
  const scope = page.locator("section[data-kind='diff'] button[aria-haspopup=menu]").filter({ visible: true }).first()
  await scope.click()
  await replies(page, "hold")
  await page.getByText(/^Compare against/).click()
  const input = page.locator('[data-field="diff-base"]')
  await input.fill("refund-webhook")
  await input.press("Enter")
  await page.waitForTimeout(300)
  check("compare against: Enter waits for the branches", (await input.count()) > 0, await scope.innerText())
  await replies(page, "live")
  check("compare against: Enter picks the branch this text finds", await until(async () => (await scope.innerText()).includes("fix/refund-webhook-sig")), await scope.innerText())
}

async function slash({ page, check }: Scene): Promise<void> {
  await page.goto(`${site.origin}/gallery.html`)
  const text = page.locator("[data-rich-editor] .ProseMirror")
  await text.waitFor({ timeout: 60_000 })
  await text.locator("p").first().click()
  await page.keyboard.press("End")
  await page.keyboard.press("Enter")
  await page.keyboard.type("/")
  await page.locator("[data-slash-menu]").waitFor()
  const tables = () => text.locator("table").count()
  const before = await tables()
  await text.evaluate((el) => {
    document.execCommand("insertText", false, "table")
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }))
  })
  check("slash menu: Enter right after the last letter picks what the text finds", await until(async () => (await tables()) === before + 1), await tables())
}

const SCENES = { files, text, palette, chat, github, folder, dots, base, slash }
const scenes = matching(Object.entries(SCENES), only, ([name], only) => name === only)

async function play(browser: Browser, engine: string, phone: boolean): Promise<void> {
  for (const [name, run] of scenes) {
    const context = await browser.newContext(
      phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    await page.addInitScript(() => {
      if (window !== window.top) return
      localStorage.clear()
      sessionStorage.clear()
    })
    const where = `${engine} ${phone ? "phone" : "desktop"}`
    const dumping = dumpingNow()
    let stuck: string | null = null
    const count = failures.length
    const check = (what: string, ok: boolean, detail: unknown = "") => {
      step()
      console.log(`${ok ? "✓" : "✗"} ${where}, ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail).slice(0, 300)}`}`)
      if (!ok) failures.push(`${where}, ${what}`)
    }
    try {
      await visit(page)
      await run({ page, phone, check })
    } catch (err) {
      stuck = await whyStuck([page], dumping)
      check(`${name} ran to its end`, false, [stuck ?? "the page still answers", ...String(err).split("\n").slice(0, 4)].join(" "))
    }
    if (SHOTS && !stuck && failures.length > count) {
      await mkdir(SHOTS, { recursive: true })
      await page.screenshot({ path: join(SHOTS, `${where.replace(" ", "-")}-${name}.png`) })
    }
    await context.close()
  }
}

for (const engine of (process.env.ROVE_WALK_BROWSER ?? "chromium").split(",") as (keyof typeof ENGINES)[]) {
  const browser = await ENGINES[engine].launch()
  for (const phone of [false, true]) await play(browser, engine, phone)
  await browser.close()
}
site.close()
console.log(failures.length ? `held enter: ${failures.length} failed` : "held enter: ok")
process.exit(failures.length ? 1 : 0)
