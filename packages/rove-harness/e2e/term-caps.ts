// Real rove-web terminal (daemon -> bridge -> page in Chromium) against Ghostty 1.3.1's answers.
//   bun e2e/term-caps.ts            caps: query replies and widths, exits 1 on a mismatch
//   bun e2e/term-caps.ts --bench    throughput and DSR round trips (manual; note the machine load)
//   bun e2e/term-caps.ts --card     screenshot of the ligature and grapheme lines
// Add --no-build to reuse packages/rove-web/dist.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { loadavg, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { api, seedHome, sh, stopHome } from "./tour/seed.ts"
import { startBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const PROBE = join(import.meta.dirname, "term-probe.py")
const args = new Set(process.argv.slice(2))
const mode = args.has("--bench") ? "bench" : args.has("--card") ? "card" : "caps"

const GHOSTTY_WIDTHS = { ascii: 3, cjk: 4, emoji: 2, vs16: 2, zwj_family: 2, flag: 2, combining: 1, skin_tone: 2 }
const GHOSTTY_DECRQM: Record<string, number> = { 2026: 2, 2004: 2, 1004: 2, 1006: 2, 2027: 1, 2031: 2, 1049: 2, 2048: 2 }

if (!args.has("--no-build")) execFileSync("bun", ["run", "build"], { cwd: join(REPO, "packages/rove-web"), stdio: "inherit" })
const root = await mkdtemp(join(tmpdir(), "rove-term-caps-"))
const roveDir = join(REPO, "packages/rove")
const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
const home = await seedHome("empty", root, roveDir, version)
await mkdir(join(home.home, ".config", "rove"), { recursive: true })
await writeFile(
  join(home.home, ".config", "rove", "state.json"),
  JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1", "hints.termEngine.seen": true }),
)
const repo = join(root, "probe-repo")
await mkdir(repo)
sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m init", home.env)
const out = join(root, "probe.json")
const command = mode === "card" ? `python3 ${PROBE} card` : `python3 ${PROBE} ${mode} ${out}`
api(home, ["add", "--repo", repo, "--no-parent", "--title", "term probe", "--command", command, "--start"])

const bridge = await startBridge(home)
const browser = await chromium.launch()
let failed = false
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await page.goto(bridge.url)
  await page.getByText("term probe").first().click()
  const term = page.locator('[data-term-engine="ghostty"][data-term-ready="1"]').first()
  await term.waitFor({ timeout: 60_000 })
  if (mode === "card") {
    await page.waitForTimeout(1500)
    const file = join(REPO, ".scratch", "term-caps", "card.png")
    await mkdir(join(REPO, ".scratch", "term-caps"), { recursive: true })
    await term.screenshot({ path: file })
    console.log(file)
  } else {
    for (let i = 0; !existsSync(out); i++) {
      if (i > 600) throw new Error("the probe never wrote its result")
      await page.waitForTimeout(250)
    }
    const result = JSON.parse(readFileSync(out, "utf8"))
    if (mode === "bench") {
      console.log(JSON.stringify({ ...result, loadavg: loadavg().map((n) => n.toFixed(2)) }, null, 1))
    } else {
      const q = result.queries as Record<string, string>
      const [cols, rows] = result.size as [number, number]
      const cell = /^\x1b\[6;(\d+);(\d+)t$/.exec(q.cellPx_16t)
      const checks: [string, unknown, unknown][] = [
        ["DA1", q.DA1, /^\x1b\[\?62(;4)?;22;52c$/.test(q.DA1) ? q.DA1 : "\x1b[?62;22;52c"],
        ["16t", Boolean(cell), true],
        ["14t", q.winPx_14t, cell ? `\x1b[4;${rows * Number(cell[1])};${cols * Number(cell[2])}t` : "(no 16t)"],
        ...Object.entries(GHOSTTY_DECRQM).map(
          ([m, v]) => [`DECRQM ${m}`, q[`DECRQM_${m}`], `\x1b[?${m};${v}$y`] as [string, unknown, unknown],
        ),
        ...Object.entries(GHOSTTY_WIDTHS).map(
          ([k, v]) => [`width ${k}`, result.widths[k], v] as [string, unknown, unknown],
        ),
      ]
      for (const [name, got, want] of checks) {
        const ok = got === want
        failed ||= !ok
        console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(18)} ${JSON.stringify(got)}${ok ? "" : ` (Ghostty: ${JSON.stringify(want)})`}`)
      }
    }
  }
} finally {
  await browser.close()
  bridge.proc.kill("SIGTERM")
  stopHome(home)
  await rm(root, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
