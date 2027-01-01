import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, seedHome, sh, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const TITLE = "Look after the menu"
const failures: string[] = []
const check = (what: string, ok: boolean, saw = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${saw}`}`)
  if (!ok) failures.push(what)
}

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "elsewhere-")))
const home = await seedHome("empty", root, roveDir, version)
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
writeFileSync(
  join(home.home, ".stand-ins/claude"),
  `#!/bin/bash\nexec -a claude node "${join(import.meta.dirname, "stop/claude.mjs")}" "$@"\n`,
  { mode: 0o755 },
)
const repoOf = (name: string): string => {
  const repo = join(root, name)
  mkdirSync(repo)
  sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m first", home.env)
  return repo
}
const [desk, menu] = [repoOf("desk"), repoOf("menu")]
const page = (words: string) => `<!doctype html><link rel="stylesheet" href="style.css"><h1>${words}</h1>`
writeFileSync(join(menu, "index.html"), page("Noodles 28"))
writeFileSync(join(menu, "style.css"), "h1 { color: rgb(1, 2, 3) }")
const session = (repo: string, title: string) =>
  api(home, ["add", "--repo", repo, "--no-parent", "--title", title, "--command", "claude", "--start"]) as { taskId: string }

const bridge = await startBridge(home)
const browser = await engine.launch()
try {
  const { taskId } = session(desk, TITLE)
  session(menu, "Change the prices")
  const tab = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  tab.setDefaultTimeout(15_000)
  await tab.goto(bridge.url)
  await tab.getByRole("button", { name: TITLE }).filter({ visible: true }).first().click()
  await tab.waitForTimeout(1500)
  const reply = api(home, ["panel-show", "--task-id", taskId, "--view", "browser", "--path", join(menu, "index.html")]) as { shown?: number }
  check("a page of another project is shown on the first try", reply.shown === 1, JSON.stringify(reply))
  const heading = async (words: string) => {
    for (let tries = 0; tries < 60; tries++) {
      for (const frame of tab.frames()) {
        const found = frame.getByRole("heading", { name: words })
        if (await found.count().catch(() => 0)) return found.first().evaluate((el) => getComputedStyle(el).color)
      }
      await tab.waitForTimeout(250)
    }
    return "not shown"
  }
  const color = await heading("Noodles 28")
  check("the page itself is there, with its stylesheet", color === "rgb(1, 2, 3)", color)
  writeFileSync(join(menu, "index.html"), page("Noodles 32"))
  const later = await heading("Noodles 32")
  check("the page is read again when it changes", later === "rgb(1, 2, 3)", later)
  const report = join(root, "a temp folder")
  mkdirSync(report)
  writeFileSync(join(report, "report.html"), page("Report 7"))
  writeFileSync(join(report, "style.css"), "h1 { color: rgb(4, 5, 6) }")
  api(home, ["panel-show", "--task-id", taskId, "--view", "browser", "--path", join(report, "report.html")])
  const loose = await heading("Report 7")
  check("a page in a folder no session has is shown, with its stylesheet", loose === "rgb(4, 5, 6)", loose)
  if (process.env.ROVE_SHOTS) await tab.screenshot({ path: join(process.env.ROVE_SHOTS, "elsewhere.png") })
} catch (err) {
  check("the walk finished", false, whereStopped(err))
} finally {
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
  rmSync(root, { recursive: true, force: true })
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
