import { execFileSync, spawn } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Page, chromium, webkit } from "@playwright/test"
import { homeEnv } from "./tour/seed.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const told = process.env.FRESH_EXPECT === "told"
const shots = process.env.ROVE_DOCS_SHOTS
const root = realpathSync(mkdtempSync(join(tmpdir(), "fresh-")))
const prefix = join(root, "npm")
const bin = join(root, "bin")
const repo = join(root, "shop")
for (const dir of [prefix, bin, repo, join(root, "home")]) mkdirSync(dir, { recursive: true })
writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec node "${join(REPO, "packages/rove-harness/e2e/away/claude.mjs")}" "$@"\n`)
chmodSync(join(bin, "claude"), 0o755)
const base = homeEnv(root)
const env = { ...base, PATH: `${join(prefix, "bin")}:${bin}:${base.PATH ?? process.env.PATH}` }
const run = (cmd: string, args: string[], cwd = root) => execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim()

let from = process.env.FRESH_PACKAGE ?? ""
if (!from) from = join(root, execFileSync("npm", ["pack", "--silent", "--pack-destination", root], { cwd: join(REPO, "packages/rove"), encoding: "utf8" }).trim().split("\n").at(-1) as string)
run("npm", ["install", "-g", "--prefix", prefix, "--no-audit", "--no-fund", from])
const rove = (...args: string[]) => run(join(prefix, "bin/rove"), args)
console.log(`installed ${from}: ${rove("--version")}`)
run("git", ["init", "-q", "-b", "main"], repo)
writeFileSync(join(repo, "README.md"), "# shop\n")
run("git", ["add", "-A"], repo)
run("git", ["commit", "-qm", "first"], repo)

const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
let web: ReturnType<typeof spawn> | undefined
const seen = async (page: Page) => {
  const icons = page.locator("[data-pill-toast]").filter({ hasText: "engine's icon" })
  const terminal = page.locator("dialog").filter({ hasText: "New terminal renderer" })
  let [a, b] = [false, false]
  for (const end = Date.now() + 8000; Date.now() < end; await page.waitForTimeout(100)) {
    a ||= (await icons.count()) > 0
    b ||= (await terminal.count()) > 0
    if (b && !a && (await terminal.count())) await page.getByRole("button", { name: "Use new terminal" }).click().catch(() => {})
  }
  return { icons: a, terminal: b }
}
try {
  const made = JSON.parse(rove("api", "add", "--repo", repo, "--title", "First session", "--prompt", "say hello")) as { taskId?: string; id?: string }
  console.log(`session from the command line: ${made.taskId ?? made.id}`)
  web = spawn(join(prefix, "bin/rove"), ["--web", "--port", String(20000 + (process.pid % 20000)), "--no-qr"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] })
  const url = await new Promise<string>((done, fail) => {
    let said = ""
    const read = (chunk: Buffer) => {
      said += chunk
      const link = /^open: (\S+)/m.exec(said)?.[1]
      if (link) done(link)
    }
    web?.stdout?.on("data", read)
    web?.stderr?.on("data", read)
    web?.on("exit", () => fail(new Error(said)))
  })
  const open = async (width: number, used: string | null) => {
    const phone = width < 560
    const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, colorScheme: "dark" })
    if (used) await context.addInitScript((v) => { if (!localStorage.getItem("rove.whatsNewSeenVersion")) localStorage.setItem("rove.whatsNewSeenVersion", v) }, used)
    const page = await context.newPage()
    page.on("pageerror", (err) => console.log(`  page error: ${err.message.split("\n")[0]}`))
    await page.goto(url)
    await page.getByText("First session").filter({ visible: true }).first().waitFor({ timeout: 30_000 })
    return page
  }
  for (const width of told ? [1440] : [1440, 390]) {
    const page = await open(width, null)
    const first = await seen(page)
    if (shots) await page.screenshot({ path: join(shots, `new-${width}.png`) })
    check(`${width}: a new user ${told ? "is told" : "is not told"} about old looks`, told ? first.icons || first.terminal : !first.icons && !first.terminal, first)
    if (told) break
    await page.reload()
    await page.getByText("First session").filter({ visible: true }).first().waitFor()
    const again = await seen(page)
    check(`${width}: nor after a reload`, !again.icons && !again.terminal, again)
    await page.context().close()
  }
  if (!told) {
    const page = await open(1440, "0.9.284")
    const back = await seen(page)
    if (shots) await page.screenshot({ path: join(shots, "returning-1440.png") })
    check("1440: a browser that last used 0.9.284 is still told about both", back.icons && back.terminal, back)
  }
} finally {
  web?.kill()
  await browser.close()
  try { rove("daemon", "stop") } catch {}
}
if (failures.length) process.exit(1)
process.exit(0)
