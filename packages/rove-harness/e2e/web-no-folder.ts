import { existsSync, readdirSync, realpathSync } from "node:fs"
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { type Browser, type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_NO_FOLDER_SHOTS
const REAL = process.env.ROVE_NO_FOLDER_CLAUDE
const LOOKS: Record<string, BrowserContextOptions> = {
  wide: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 },
}
const ASKS = /asks (whether to trust this folder|something before it starts)/
const STAND_IN = `#!/bin/sh
case " $* " in *" --version "*) echo "2.1.358 (Claude Code)"; exit;; esac
if grep -A3 "\\"$(pwd -P)\\": {" "$HOME/.claude.json" | grep -q '"hasTrustDialogAccepted": true'; then
  echo "ready in an empty folder"
else
  printf 'Trust this folder?\\r\\n\\r\\n 1. Yes\\r\\n 2. No, exit\\r\\n\\r\\nEnter to confirm\\r\\n'
fi
exec tail -f /dev/null
`

const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 400)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ready: () => boolean | Promise<boolean>, ms = 30_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(200)) if (await ready()) return true
  return ready()
}

interface Row {
  readonly id: string
  readonly title: string
  readonly worktreePath: string
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

const list = () => (api(home as Home, ["list"]) as { tasks: Row[] }).tasks
const screen = (id: string) => {
  const out = api(home as Home, ["read-output", "--task-id", id, "--source", "terminal"]) as { terminal?: { tail?: string[] } }
  return (out.terminal?.tail ?? []).join("\n")
}
const asks = async (page: Page, id: string) =>
  /Trust\s*this\s*folder/.test(screen(id)) || (await page.getByText(ASKS).filter({ visible: true }).count()) > 0

async function start(page: Page, text: string, folder?: string): Promise<Row> {
  await page.goto((bridge as Bridge).url)
  const open = page.getByRole("button", { name: "New session" }).or(page.locator("[data-tab=new]"))
  await open.filter({ visible: true }).first().click()
  const message = page.locator("textarea").filter({ visible: true }).first()
  await message.waitFor()
  if (folder) {
    await page.locator("button[data-field=repo]").filter({ visible: true }).first().click()
    await page.locator("[role=combobox], [role=dialog] input, input[type=text]").filter({ visible: true }).first().fill(folder)
    await page.locator("[role=option]").filter({ visible: true }).first().click()
  }
  await message.fill(text)
  await message.press(folder || (page.viewportSize()?.width ?? 0) > 560 ? "Enter" : "ControlOrMeta+Enter")
  let row: Row | undefined
  await until(() => {
    row = list().find((task) => task.title.startsWith(text.slice(0, 12)))
    return row !== undefined
  })
  if (!row) throw new Error(`no session named ${text}`)
  return row
}

try {
  const roveDir = join(REPO, "packages/rove")
  home = await seedHome("empty", root, roveDir, "0.0.0")
  const claude = join(home.home, "claude-bin", "claude")
  await mkdir(dirname(claude))
  await writeFile(claude, REAL ? `#!/bin/bash\nexec ${REAL} "$@"\n` : STAND_IN, { mode: 0o755 })
  await writeFile(join(home.home, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, projects: {} }, null, 2))
  await writeFile(
    join(home.home, ".config", "rove", "state.json"),
    JSON.stringify({ locale: "en", welcomed: true, skillHintSeen: "1", "engineCommand.claude": claude, lastActiveVendor: "claude" }),
  )
  bridge = await startBridge(home)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  const sessions = join(realpathSync(home.home), ".rove", "sessions")
  const made: Row[] = []
  for (const [name, look] of Object.entries(LOOKS)) {
    const context = await browser.newContext(look)
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const row = await start(page, name === "wide" ? "Plan a weekend in Lisbon" : "Write a haiku about rain")
    made.push(row)
    const settled = await until(async () => (await asks(page, row.id)) || (!REAL && screen(row.id).includes("ready in an empty folder")), REAL ? 25_000 : 30_000)
    if (SHOTS) await page.waitForTimeout(REAL ? 15_000 : 1_000)
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${process.env.ROVE_NO_FOLDER_NAME ?? "after"}-${name}.png`) })
    check(`${name}: Claude starts without a question`, (REAL || settled) && !(await asks(page, row.id)), screen(row.id).slice(-300))
    check(`${name}: in a folder of its own`, dirname(row.worktreePath) === sessions, row.worktreePath)
    const text = await page.locator("body").innerText()
    check(`${name}: no internal path is on the page`, !text.includes(".rove/"), text.match(/.*\.rove\/.*/)?.[0])
    if (name === "wide") check("wide: it is under Ungrouped", text.includes("Ungrouped") || text.includes("UNGROUPED"))
    await context.close()
  }
  const context = await browser.newContext(LOOKS.wide)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const picked = await start(page, "Tidy my home folder", "~")
  check("somebody who picks the home folder gets it", realpathSync(picked.worktreePath) === realpathSync(home.home), picked.worktreePath)
  const asked = await until(() => asks(page, picked.id))
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${process.env.ROVE_NO_FOLDER_NAME ?? "after"}-home.png`) })
  check("and there Claude still asks", asked, screen(picked.id).slice(-300))
  const before = new Set(list().map((task) => task.id))
  await page.goto(bridge.url)
  await page.locator("[data-rail-body]").getByText("Ungrouped").first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "New shell" }).click()
  let shell: Row | undefined
  await until(() => {
    shell = list().find((task) => !before.has(task.id))
    return shell !== undefined
  })
  check("New shell opens in the home folder", shell !== undefined && realpathSync(shell.worktreePath) === realpathSync(home.home), shell?.worktreePath)
  const [empty, used] = made as [Row, Row]
  if (existsSync(used.worktreePath) && dirname(used.worktreePath) === sessions) {
    await writeFile(join(used.worktreePath, "haiku.md"), "rain\n")
    for (const row of [empty, used]) api(home, ["delete", "--task-id", row.id, "--wait"])
    check("removing a session removes its folder only while it is empty", readdirSync(sessions).length === 1 && existsSync(join(used.worktreePath, "haiku.md")), readdirSync(sessions))
  } else check("removing a session removes its folder only while it is empty", false, used.worktreePath)
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "no folder: ok" : `no folder: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
