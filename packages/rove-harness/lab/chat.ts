import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { loadavg, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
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
const med = (a: number[], q = 0.5) => (a.length ? Math.round([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] as number) : null)
const rows: object[] = []
const b = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks"] })
let n = 0
async function visit(dist: string, phone: boolean, round: number) {
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } })
  const dir = join(process.env.DISTS as string, dist)
  await ctx.route((u) => u.origin === new URL(bridge.url).origin, async (r) => {
    const q = new URL(r.request().url()).pathname
    const path = join(dir, q === "/" ? "index.html" : q)
    return r.request().method() === "GET" && (await Bun.file(path).exists()) ? r.fulfill({ path }) : r.continue()
  })
  await ctx.addInitScript((id) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" })), taskId)
  await ctx.addInitScript(recorder)
  const page = await ctx.newPage()
  page.setDefaultTimeout(30_000)
  const name = `${dist}-${phone ? "phone" : "desk"}`
  try {
    await page.goto(bridge.url)
    await page.getByRole("button", { name: "Rivers" }).filter({ visible: true }).first().click()
    await page.waitForTimeout(2500)
    const box = page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).first()
    if (!phone && !(await box.count())) await page.getByRole("button", { name: "Chat", exact: true }).click()
    await box.waitFor()
    await page.waitForTimeout(1500)
    const cdp = await ctx.newCDPSession(page)
    await cdp.send("Performance.enable")
    const cpu = async () => {
      const m = (await cdp.send("Performance.getMetrics")).metrics
      return { t: m.find((x) => x.name === "Timestamp")!.value, task: m.find((x) => x.name === "TaskDuration")!.value }
    }
    const ping = `PING-${1000 + n++}`
    await box.fill(`${ping} Tell me how a river grows.`)
    await page.waitForTimeout(300)
    const c0 = await cpu()
    const send = page.getByRole("button", { name: /^Send/ }).filter({ visible: true }).first()
    const sent = Date.now()
    await (phone ? send.tap() : send.click())
    await page.waitForTimeout(3000)
    const start = () => times().findLast((e) => e.k === "start" && e.text?.includes(ping))
    const end = () => times().find((e) => e.k === "end" && e.t > (start()?.t ?? Infinity))
    for (let i = 0; i < 400 && !end(); i++) await page.waitForTimeout(75)
    await page.waitForTimeout(500)
    if (round === 1) await page.screenshot({ path: join(out, `${name}.png`) })
    await page.waitForTimeout(4000)
    const c1 = await cpu()
    const { log, zero } = await page.evaluate(() => ({ log: Reflect.get(window, "__log") as any[], zero: performance.timeOrigin }))
    const at = (e: any) => zero + e.t
    const s = start()!.t
    const e = end()!.t
    const dom = log.filter((x) => x.k === "dom" && at(x) >= sent - 50)
    const lag: number[] = []
    for (const m of times().filter((x) => x.k === "mark" && x.t >= s && x.t <= e)) {
      const seen = dom.find((x) => x.ping === ping && x.after.includes(m.m))
      if (seen) lag.push(at(seen) - m.t)
    }
    const words = dom.filter((x) => x.ping === ping && x.after !== "")
    const busy = dom.filter((x) => x.status)
    const last = busy.at(-1)
    const off = last && dom.find((x) => x.t > last.t && !x.status)
    const bytes = log.filter((x) => x.d && x.s === `${taskId}::tab-1`)
    const kb = (list: any[]) => ({ raw: Math.round(list.reduce((k, x) => k + x.d.length, 0) / 1024), gz: Math.round(list.reduce((k, x) => k + gzipSync(x.d).length, 0) / 1024) })
    const row = {
      page: dist, width: phone ? "phone" : "desk", round, load: +loadavg()[0]!.toFixed(1),
      engineStartsAfterSend: s - sent,
      busyShownAfterStart: busy[0] ? Math.round(at(busy[0]) - s) : null,
      firstWordsAfterStart: words[0] ? Math.round(at(words[0]) - s) : null,
      wordLag: [med(lag), med(lag, 0.9), lag.length],
      busyGoneAfterEnd: off ? Math.round(at(off) - e) : null,
      dot: dom.filter((x, i) => i === 0 || dom[i - 1].row !== x.row).map((x) => `${x.row}@${Math.round(at(x) - e)}`),
      events: log.filter((x) => x.k === "ev" && at(x) > e - 100 && at(x) < e + 2500).map((x) => `${x.e}@${Math.round(at(x) - e)}`),
      statusDrops: dom.filter((x, i) => i > 0 && dom[i - 1].status && !x.status).length,
      cpu: +((100 * (c1.task - c0.task)) / (c1.t - c0.t)).toFixed(1),
      open: kb(bytes.filter((x) => x.k === "attach")), turn: kb(bytes.filter((x) => x.k !== "attach" && at(x) >= sent)),
      sent: [...new Set(log.filter((x) => x.k === "tx" && x.op.startsWith("term.")).map((x) => `${x.op}${x.a?.cols ? `:${x.a.cols}x${x.a.rows}` : ""}`))],
    }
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
    for (const phone of [false]) for (const dist of round % 2 ? ["prev", "next"] : ["next", "prev"]) await visit(dist, phone, round)
} finally {
  writeFileSync(join(out, "rows.json"), JSON.stringify(rows, null, 1))
  await b.close()
  await stopBridge(bridge)
  stopHome(h)
}
