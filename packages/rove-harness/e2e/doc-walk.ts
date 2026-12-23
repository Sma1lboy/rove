import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, chromium } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const WIDE = { viewport: { width: 1440, height: 900 } }
const SMALL = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
export const READER = "Fix login redirect loop"
export const WRITER = "Add rate limiting to /auth"

const failures: string[] = []
export const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
export const until = async (ask: () => Promise<boolean>, ms = 12_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask()) return true
  return ask()
}
export const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

export interface Walk {
  readonly root: string
  readonly home: Home
  readonly dir: string
  readonly reader: string
  readonly writer: string
  open(context: BrowserContext, phone?: boolean): Promise<Page>
}
type Step = readonly [name: string, size: "wide" | "small", run: (walk: Walk, context: BrowserContext) => Promise<void>]

export const docsList = (page: Page) => page.locator("[data-docs]").filter({ visible: true })
export const docMode = (page: Page, name: "View" | "Edit" | "History") =>
  page.getByRole("radio", { name, exact: true }).filter({ visible: true }).click()

async function visit(bridge: Bridge, context: BrowserContext, taskId: string, phone: boolean): Promise<Page> {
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
  await page.goto(bridge.url)
  const row = phone ? `[data-row='${taskId}']` : `[data-rail-body] [data-row='${taskId}']`
  await page.locator(row).filter({ visible: true }).first().click()
  return page
}

export async function walkDocs(prepare: (walk: Walk) => Promise<void>, steps: readonly Step[]): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), PREFIX))
  await sweepStale(tmpdir(), console.log)
  claim(root)
  let home: Home | null = null
  let bridge: Bridge | null = null
  let browser: Browser | null = null
  try {
    const roveDir = join(REPO, "packages/rove")
    const { version } = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")) as { version: string }
    home = await seedHome("full", root, roveDir, version)
    const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
    const idOf = (title: string) => tasks.find((t) => t.title === title)?.id as string
    const [reader, writer] = [idOf(READER), idOf(WRITER)]
    const { dir } = api(home, ["doc-list", "--task-id", reader]) as { dir: string }
    const open: Walk["open"] = (context, phone = false) => visit(bridge as Bridge, context, reader, phone)
    const walk: Walk = { root, home, dir, reader, writer, open }
    await prepare(walk)
    bridge = await startBridge(home)
    browser = await chromium.launch()
    for (const [name, size, run] of steps) {
      const context = await browser.newContext(size === "wide" ? WIDE : SMALL)
      try {
        await run(walk, context)
      } catch (err) {
        check(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
        for (const [i, page] of context.pages().entries()) await shoot(page, `failed-${name}-${i}`)
      }
      await context.close()
    }
  } finally {
    await browser?.close()
    if (bridge) await stopBridge(bridge)
    if (home) stopHome(home)
    await release(root, false)
  }
  if (failures.length === 0) return
  console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
  process.exit(1)
}
