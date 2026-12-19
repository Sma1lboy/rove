import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { chromium, webkit } from "@playwright/test"
import { startBridge, stopBridge } from "./tour/shoot.ts"
import { seedAway, stopHome } from "./away/fixture.ts"
import { type Result, type World, bridgeCall, runScenario, sh } from "./away/harness.ts"
import { hop } from "./away/proxy.ts"
import { SCENARIOS } from "./away/scenarios.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    only: { type: "string" },
    ci: { type: "boolean", default: false },
    build: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    out: { type: "string" },
  },
})
const picked = SCENARIOS.filter((s) => (!flags.only || new RegExp(flags.only).test(s.id)) && (!flags.ci || s.ci))
if (!picked.length) throw new Error("no scenario matches")
if (flags.build) sh("bun", ["run", "build"], join(REPO, "packages/rove-web"))

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
const out = resolve(flags.out ?? join(REPO, ".scratch", "web-away", stamp))
await mkdir(out, { recursive: true })
const root = await mkdtemp(join(tmpdir(), "rove-away-"))
const version = (await Bun.file(join(REPO, "packages/rove/package.json")).json()).version as string
const log = (line: string) => console.log(line)

log(`seeding a throwaway home in ${root}`)
const a = await seedAway(root, join(REPO, "packages/rove"), version)
const results: Result[] = []
let w: World | null = null
try {
  const bridge = await startBridge(a.home)
  const h = await hop(Number(new URL(bridge.url).port))
  const engines = new Set(picked.map((s) => s.engine))
  w = {
    a,
    hop: h,
    bridge,
    group: { id: "", name: "Release planning" },
    out,
    browsers: {
      chromium: engines.has("chromium") ? await chromium.launch() : (null as never),
      webkit: engines.has("webkit") ? await webkit.launch() : (null as never),
    },
  }
  const bots = [...a.chats.values()].filter((c) => c.title === "Yuzu" || c.title === "Alfred")
  const made = await bridgeCall<{ id: string }>(w, "bots.groupSave", {
    name: w.group.name,
    members: bots.map((b) => ({ id: b.title.toLowerCase(), taskId: b.taskId })),
  })
  w.group = { ...w.group, id: made.id }
  for (const s of picked) {
    const t0 = Date.now()
    const r = await runScenario(w, s.id, s.viewport, s.engine, s.body)
    results.push(r)
    const secs = ((Date.now() - t0) / 1000).toFixed(0)
    log(r.failed ? `✗ ${s.id} (${s.engine}, ${secs}s) at ${r.failed.step}: ${r.failed.why}\n    ${r.failed.shot}` : `✓ ${s.id} (${s.engine}, ${r.steps} steps, ${secs}s)`)
  }
} finally {
  if (w) {
    await w.browsers.chromium?.close()
    await w.browsers.webkit?.close()
    await w.hop.close()
    await stopBridge(w.bridge)
  }
  stopHome(a.home)
  if (!flags.keep) await rm(root, { recursive: true, force: true })
}
const bad = results.filter((r) => r.failed)
log(`\n${results.length - bad.length}/${results.length} passed; shots in ${out}`)
process.exit(bad.length ? 1 : 0)
