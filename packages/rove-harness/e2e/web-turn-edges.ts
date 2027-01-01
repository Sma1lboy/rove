import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, seedHome, sh, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const TITLE = "Rivers of Europe"
const LONG = "work until told to stop"
const failures: string[] = []
const check = (what: string, ok: boolean, saw = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${saw}`}`)
  if (!ok) failures.push(what)
}
const shown = (page: Page, part: string) => page.locator(`[data-tp-part="${part}"]`).filter({ visible: true })
const room = (page: Page) => shown(page, "transcript-thread").first().evaluate((el) => (el as HTMLElement).style.paddingBottom)

async function open(page: Page, url: string): Promise<void> {
  page.setDefaultTimeout(20_000)
  await page.goto(url)
  await page.getByRole("button", { name: TITLE }).filter({ visible: true }).first().click()
  await page.locator("[data-block-tab^='chat:']").filter({ visible: true }).first().click()
}

const watch = (asked: string): void => {
  const seen = { with: 0, without: 0 }
  Reflect.set(window, "__status", seen)
  const visible = (part: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-tp-part="${part}"]`)].find((el) => el.offsetParent !== null)
  const look = () => {
    if (visible("transcript-thread")?.textContent?.includes(asked)) seen[visible("live-status") ? "with" : "without"]++
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "edges-")))
const home = await seedHome("empty", root, roveDir, version)
writeFileSync(
  join(home.home, ".stand-ins/claude"),
  `#!/bin/bash\nexec -a claude node "${join(import.meta.dirname, "stop/claude.mjs")}" "$@"\n`,
  { mode: 0o755 },
)
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
const repo = join(root, "demo")
mkdirSync(repo)
sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m first", home.env)
const bridge = await startBridge(home)
const browser = await engine.launch()
try {
  api(home, ["add", "--repo", repo, "--no-parent", "--title", TITLE, "--command", "claude", "--start"])
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await open(page, bridge.url)
  await shown(page, "composer-input").first().fill(LONG)
  await page.getByRole("button", { name: /^Send/ }).filter({ visible: true }).first().click()
  await shown(page, "live-status").first().waitFor()
  await page.waitForTimeout(2500)
  const during = await room(page)

  const second = await context.newPage()
  await second.addInitScript(watch, LONG)
  await open(second, bridge.url)
  await shown(second, "live-status").first().waitFor()
  await second.waitForTimeout(1500)
  const seen = (await second.evaluate(() => Reflect.get(window, "__status"))) as { with: number; without: number }
  check("a page opened in the middle of a turn never shows it as finished", seen.with > 0 && seen.without <= 2, JSON.stringify(seen))
  await second.close()

  writeFileSync(join(home.home, "told"), "")
  await shown(page, "transcript-thread").getByText(`Answered: ${LONG}`).waitFor()
  await shown(page, "live-status").first().waitFor({ state: "detached" })
  await page.waitForTimeout(300)
  const after = await room(page)
  check("the chat stays where it is when the status line goes", during !== "" && during === after, `${during}, then ${after}`)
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
