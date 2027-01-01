import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { conflict, words } from "./cross/page.ts"
import { done, matching, plan, step } from "./steps.ts"
import { type Home, api, rove, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"
import { published } from "./versions/cores.ts"

const OLD = process.env.ROVE_OLD_VERSION ?? "0.9.360"
const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const FILES = {
  "page.html": "<!doctype html>\n<h1>Trip</h1>\n",
  "code.ts": "export const one = 1\n",
  "notes.md": "# Notes\n\nFirst words.\n",
  "data.json": '{\n  "one": 1\n}\n',
} as const
const NAMES = Object.keys(FILES) as (keyof typeof FILES)[]
const MINE = "MINE typed before the update"
const THEIRS = "theirs, written during the update\n"

const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 400)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ask: () => Promise<boolean>, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask().catch(() => false)) return true
  return ask().catch(() => false)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const browser = await kind.launch()
let home: Home | null = null
let bridge: Bridge | null = null

const core = published(process.env.ROVE_CORES ?? join(root, "cores"), OLD)
const shim = join(root, "old")
await mkdir(join(shim, "src/cli"), { recursive: true })
await writeFile(join(shim, "src/cli/rove.ts"), `await import(${JSON.stringify(join(core.dir, "dist/cli/rove.js"))})\n`)

const seen = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

interface Case {
  readonly theirs: boolean
  readonly reload: boolean
}

async function across(name: string, { theirs, reload }: Case): Promise<void> {
  const old = { ...(home as Home), roveDir: shim }
  const now = { ...(home as Home), roveDir: join(REPO, "packages/rove") }
  rove(old, ["daemon", "restart"])
  const port = await freePort()
  bridge = await startBridge(old, port)
  const tasks = (api(old, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((one) => one.title === "Fix login redirect loop")?.id as string
  const dir = await worktree(old, task)
  const disk = (file: string) => readFile(join(dir, file), "utf8")
  for (const file of NAMES) await writeFile(join(dir, file), FILES[file])

  const context: BrowserContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(
    ([id, names]) => {
      if (window !== window.top || self.origin === "null" || localStorage.getItem("rove.web.panels")) return
      const tabs = names.map((file, i) => ({ id: `t${i + 1}`, urls: [`file:${file}`], at: 0 }))
      const column = { kind: "browser", tabs, active: "t1", recent: tabs.map((tab) => tab.id), next: tabs.length + 1 }
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.fileEditing", JSON.stringify(Object.fromEntries(names.map((file) => [`${id}\0${file}`, 1]))))
    },
    [task, NAMES] as const,
  )
  const open = async (link: string) => {
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await page.goto(link)
    return page
  }
  const enter = (page: Page) => seen(page, `[data-rail-body] [data-row='${task}']`).first().click()
  const tab = (page: Page, file: string) => seen(page, "[data-block-tab^='page:']").filter({ hasText: file }).first().click()
  const code = (page: Page) => seen(page, "[data-text-editor] .cm-content").first()

  let page = await open(bridge.url)
  await enter(page)
  const first = await page.evaluate(() => fetch("/build.json").then((got) => got.text(), () => ""))
  for (const file of NAMES) {
    await tab(page, file)
    await code(page).waitFor()
    await until(async () => (await words(page)) === FILES[file].trimEnd() || (await words(page)) === FILES[file])
  }
  const link = bridge.url
  await stopBridge(bridge)
  for (const file of NAMES) {
    await tab(page, file)
    await code(page).click()
    await page.keyboard.press("ControlOrMeta+End")
    await page.keyboard.type(`${MINE} ${file}`)
  }
  await page.waitForTimeout(2500)
  for (const file of NAMES) check(`${name}: in ${OLD} ${file} is typed in and not on disk`, (await disk(file)) === FILES[file], await disk(file))
  await shot(page, `${name.replaceAll(" ", "-")}-old`)
  if (!reload) await page.close()
  if (theirs) for (const file of NAMES) await writeFile(join(dir, file), THEIRS)

  rove(now, ["daemon", "restart"])
  bridge = await startBridge(now, port)
  if (reload) {
    await page.reload()
    if (!(await until(async () => (await seen(page, "[data-block-tab^='page:']").count()) > 0, 5000))) await page.goto(bridge.url)
  } else page = await open(bridge.url)
  await enter(page).catch(() => {})
  const second = await page.evaluate(() => fetch("/build.json").then((got) => got.text(), () => ""))
  check(`${name}: the page is the new build`, second !== "" && second !== first, { first, second, same: link === bridge.url })
  for (const file of NAMES) {
    const mine = `${MINE} ${file}`
    await tab(page, file)
    const shown = await until(async () => (await words(page)).includes(mine))
    check(`${name}: ${file} has the text typed in ${OLD}`, shown, (await words(page)).slice(-200))
    if (theirs) {
      check(`${name}: ${file} changed on disk, and that is asked about`, await until(async () => (await conflict(page).count()) === 1))
      check(`${name}: ${file} on disk is left alone`, (await disk(file)) === THEIRS, await disk(file))
      await conflict(page).getByRole("button", { name: "Overwrite", exact: true }).click()
    }
    check(`${name}: ${file} is saved whole`, await until(async () => (await disk(file)) === `${FILES[file]}${mine}`, 20_000), await disk(file))
  }
  await shot(page, `${name.replaceAll(" ", "-")}-new`)
  await context.close()
  await stopBridge(bridge)
  bridge = null
}

const CASES: readonly (readonly [string, Case])[] = [
  ["reload", { theirs: false, reload: true }],
  ["new tab", { theirs: false, reload: false }],
  ["changed meanwhile", { theirs: true, reload: true }],
]

try {
  home = await seedHome("full", root, shim, OLD)
  const chosen = matching(CASES, process.argv[2], ([name], only) => name === only)
  plan(chosen.length)
  for (const [name, one] of chosen) {
    await across(name, one).then(done, async (err) => {
      check(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
      const page = browser.contexts().at(-1)?.pages().at(-1)
      if (page) await shot(page, `failed-${name.replaceAll(" ", "-")}`)
    })
    for (const context of browser.contexts()) await context.close()
    if (bridge) await stopBridge(bridge)
  }
} finally {
  await browser.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome({ ...home, roveDir: join(REPO, "packages/rove") })
  await release(root, false)
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
