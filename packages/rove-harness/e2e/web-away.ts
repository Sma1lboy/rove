import { mkdir, mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { chromium, webkit } from "@playwright/test"
import { claim, PREFIX, release, sweepStale, within } from "./away/cleanup.ts"
import { type AwayHome, seedAway, stopHome } from "./away/fixture.ts"
import { type Engine, type Result, type World, bridgeCall, runScenario, sh } from "./away/harness.ts"
import { hop } from "./away/proxy.ts"
import { overRelay } from "./away/relay.ts"
import { SCENARIOS } from "./away/scenarios.ts"
import { done, plan, step } from "./steps.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const SCENARIO_MS = 150_000
const NO_SIGNALS = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }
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
const log = (line: string) => console.log(line)
await sweepStale(tmpdir(), log)
if (flags.build) sh("bun", ["run", "build"], join(REPO, "packages/rove-web"))

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
const out = resolve(flags.out ?? join(REPO, ".scratch", "web-away", stamp))
await mkdir(out, { recursive: true })
const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const version = (await Bun.file(join(REPO, "packages/rove/package.json")).json()).version as string
const results: Result[] = []
plan(picked.length)
let a: AwayHome | null = null
let w: World | null = null

let stopping = false
let cleaning: Promise<void> | null = null
function cleanup(): Promise<void> {
  cleaning ??= (async () => {
    for (const b of Object.values(w?.browsers ?? {})) await within(b.close(), 8000, "closing a browser").catch(() => {})
    if (w) await within(w.hop.close(), 5000, "closing the hop").catch(() => {})
    if (w) await within(stopBridge(w.bridge), 10_000, "stopping the bridge").catch(() => {})
    if (a) stopHome(a.home)
    const problems = await release(root, flags.keep)
    for (const p of problems) log(`cleanup: ${p}`)
  })()
  return cleaning
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(sig, () => {
    stopping = true
    log(`\n${sig}: stopping after ${results.length} of ${picked.length} scenarios`)
    void cleanup().finally(() => process.exit(sig === "SIGINT" ? 130 : 143))
  })

const broken = new Map<Engine, string>()
async function ready(world: World, engine: Engine): Promise<string | null> {
  if (broken.has(engine)) return broken.get(engine)!
  if (world.browsers[engine]) return null
  try {
    const browser = await within((engine === "webkit" ? webkit : chromium).launch(NO_SIGNALS), 30_000, `launching ${engine}`)
    world.browsers[engine] = browser
    const context = await browser.newContext()
    await within(context.newPage(), 20_000, `${engine} opening a blank page`)
    await within(context.close(), 8000, `${engine} closing a blank page`)
    return null
  } catch (err) {
    const why = `${err instanceof Error ? err.message : err} (the browser itself is stuck on this machine; every ${engine} scenario is skipped)`
    broken.set(engine, why)
    await drop(world, engine)
    return why
  }
}
async function drop(world: World, engine: Engine): Promise<void> {
  const b = world.browsers[engine]
  delete world.browsers[engine]
  if (b) await within(b.close(), 8000, `closing ${engine}`).catch(() => {})
}

let code = 1
try {
  log(`seeding a throwaway home in ${root}`)
  a = await seedAway(root, join(REPO, "packages/rove"), version)
  const bridge = await startBridge(a.home)
  const h = await hop(Number(new URL(bridge.url).port))
  w = { a, hop: h, bridge, group: { id: "", name: "Release planning" }, out, browsers: {} }
  const direct = w
  let relayed: World | null = null
  const bots = [...a.chats.values()].filter((c) => c.title === "Yuzu" || c.title === "Alfred")
  const made = await bridgeCall<{ id: string }>(direct, "bots.groupSave", {
    name: direct.group.name,
    members: bots.map((b) => ({ id: b.title.toLowerCase(), taskId: b.taskId })),
  })
  direct.group = { ...direct.group, id: made.id }
  for (const s of picked) {
    if (stopping) break
    const world: World = s.relay ? (relayed ??= await overRelay(direct, root)) : direct
    const t0 = Date.now()
    const skip = await ready(world, s.engine)
    const r: Result = skip
      ? { scenario: s.id, engine: s.engine, steps: 0, failed: { step: "0. (browser)", why: skip, shot: "" } }
      : await within(runScenario(world, s.id, s.viewport, s.engine, s.body), SCENARIO_MS, "the scenario as a whole").catch(
          async (err: Error) => {
            await drop(world, s.engine)
            world.hop.offline(false)
            return { scenario: s.id, engine: s.engine, steps: 0, failed: { step: "(whole scenario)", why: err.message, shot: "" } }
          },
        )
    if (stopping) break
    results.push(r)
    for (let i = 0; i < r.steps; i++) step()
    if (!r.failed) done()
    const secs = ((Date.now() - t0) / 1000).toFixed(0)
    log(r.failed ? `✗ ${s.id} (${s.engine}, ${secs}s) at ${r.failed.step}: ${r.failed.why}${r.failed.shot ? `\n    ${r.failed.shot}` : ""}` : `✓ ${s.id} (${s.engine}, ${r.steps} steps, ${secs}s)`)
  }
  if (stopping) await new Promise(() => {})
  const bad = results.filter((r) => r.failed)
  log(`\n${results.length - bad.length}/${results.length} passed; shots in ${out}`)
  code = bad.length ? 1 : 0
} catch (err) {
  log(`stopped: ${err instanceof Error ? err.stack : err}`)
} finally {
  await cleanup()
}
process.exit(code)
