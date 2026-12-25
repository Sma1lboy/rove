import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { loadavg, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { api, seedHome, stopHome } from "../e2e/tour/seed.ts"
import { startBridge, stopBridge } from "../e2e/tour/shoot.ts"
import { recorder } from "./rec.ts"

const out = process.env.WALK_OUT as string
const rounds = Number(process.env.ROUNDS ?? "3")
mkdirSync(out, { recursive: true })
const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = mkdtempSync(join(tmpdir(), "lat-"))
const h = await seedHome("empty", root, roveDir, version)
const state = join(h.home, ".config/rove/state.json")
writeFileSync(state, JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1", "hints.statusMark.seen": true, "hints.termEngine.seen": true }))
const repo = join(root, "demo")
mkdirSync(repo)
const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, env: h.env })
git("init", "-q", "-b", "main")
writeFileSync(join(repo, "README.md"), "# demo\n")
git("add", "-A")
git("commit", "-qm", "first")
const bridge = await startBridge(h)
const { taskId } = api(h, ["add", "--repo", repo, "--no-parent", "--title", "Rivers", "--command", "codex", "--start"]) as { taskId: string }
const times = () => readFileSync(join(h.home, "engine-times.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { t: number; k: string; m?: string; text?: string })
const rows: object[] = []
const b = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks"] })
let n = 0
async function visit(dist: string, phone: boolean, round: number) {
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
  const dir = join(process.env.DISTS as string, dist)
  await ctx.route((u) => u.origin === new URL(bridge.url).origin, async (r) => {
    const q = new URL(r.request().url()).pathname
    const path = join(dir, q === "/" ? "index.html" : q)
    return r.request().method() === "GET" && (await Bun.file(path).exists()) ? r.fulfill({ path }) : r.continue()
  })
  await ctx.addInitScript(() => localStorage.setItem("rove.phoneChatFirst", "1"))
  await ctx.addInitScript(recorder)
  const page = await ctx.newPage()
  page.setDefaultTimeout(30_000)
  const name = `${dist}-${phone ? "phone" : "desk"}`
  try {
    await page.goto(bridge.url)
    await page.getByRole("button", { name: "Rivers" }).filter({ visible: true }).first().waitFor()
    await page.getByText("New session", { exact: true }).or(page.getByRole("button", { name: "New session" })).or(page.getByRole("button", { name: "New", exact: true })).filter({ visible: true }).first().click()
    const ping = `PING-${1000 + n++}`
    await page.locator("textarea").filter({ visible: true }).first().fill(`${ping} Tell me how a river grows.`)
    const engine = page.locator('[data-field="engine"]').filter({ visible: true }).first()
    if (!/codex/i.test(await engine.innerText())) {
      await engine.click()
      await page.getByRole("option", { name: /codex/i }).filter({ visible: true }).first().click()
    }
    await page.waitForTimeout(500)
    const start = page.getByRole("button", { name: "Start session" }).filter({ visible: true })
    const zero = await page.evaluate(() => performance.timeOrigin)
    const sent = Date.now()
    await start.click()
    const box = page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first()
    if (!phone) await page.getByRole("button", { name: "Chat", exact: true }).filter({ visible: true }).first().click()
    await box.waitFor()
    const opened = Date.now()
    await page.waitForTimeout(600)
    if (round === 1) await page.screenshot({ path: join(out, `first-${name}.png`) })
    await page.waitForTimeout(9000)
    const log = (await page.evaluate(() => Reflect.get(window, "__log"))) as any[]
    const engineAt = times().find((e) => e.k === "start" && e.text?.includes(ping))
    const seen = log.filter((x) => x.k === "dom" && x.ping === ping)
    const at = log.filter((x) => x.k === "dom" && zero + x.t >= opened)
    const row = { page: dist, width: phone ? "phone" : "desk", round, load: +loadavg()[0]!.toFixed(1), chatOpen: opened - sent, engineStart: engineAt ? engineAt.t - sent : null, messageShown: seen[0] ? Math.round(zero + seen[0].t - sent) : null, wentAwayAgain: at.some((x, i) => i > 0 && at[i - 1].ping === ping && x.ping !== ping), twice: await page.locator('[data-tp-part="transcript"]').filter({ visible: true }).getByText(ping).count() }
    rows.push(row)
    console.log(JSON.stringify(row))
  } catch (err) {
    console.log("FAILED", name, round, String(err).slice(0, 600))
    await page.screenshot({ path: join(out, `failed-${name}-${round}.png`) }).catch(() => {})
    process.exitCode = 1
  }
  await ctx.close()
}
try {
  for (let round = 1; round <= rounds; round++)
    for (const phone of [true, false]) for (const dist of round % 2 ? ["base", "new"] : ["new", "base"]) await visit(dist, phone, round)
} finally {
  writeFileSync(join(out, "rows.json"), JSON.stringify(rows, null, 1))
  await b.close()
  await stopBridge(bridge)
  stopHome(h)
}
