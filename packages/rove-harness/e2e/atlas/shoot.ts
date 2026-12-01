
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { fixtureAuthHeaders, HERO_PTY_PORT, HERO_WEB_PORT } from "../hero-env.ts"
import { heroApi } from "../hero-fixture.ts"
import { FLOWS, type Flow } from "./flows.ts"

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>>

const REPO_ROOT = resolve(import.meta.dirname, "../../../..")
const args = process.argv.slice(2)
function flag(name: string): string | undefined {
  return args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
}
const OUT = resolve(flag("out") ?? join(REPO_ROOT, ".scratch", "atlas"))
const DEFAULT_WIDTH = Number(flag("width") ?? 1280)
const DEFAULT_HEIGHT = Number(flag("height") ?? 800)

const selected = args.filter((a) => !a.startsWith("--"))
const queue = selected.length > 0 ? FLOWS.filter((f) => selected.includes(f.name)) : FLOWS
if (queue.length === 0) throw new Error(`no such flow: ${selected.join(", ")}\navailable: ${FLOWS.map((f) => f.name).join(", ")}`)

type Shot = {
  flow: string
  step: string
  index: number
  file: string
  subject: string
  failed?: string
  unchanged?: boolean
}
const shots: Shot[] = []

if (selected.length === 0) rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

function closeStalePanes(): void {
  const sessions =
    (heroApi(["pty-list"]) as { sessions?: { key: string; pid?: number; alive?: boolean }[] }).sessions ?? []
  for (const session of sessions) {
    if (!session.key.includes("::leaf-") || !session.alive || !session.pid) continue
    try {
      process.kill(session.pid, "SIGTERM")
      console.log(`  · closed stale pane ${session.key}`)
    } catch {
    }
  }
}

const LANES = Math.max(1, Number(flag("lanes") ?? 4))

const browser = await chromium.launch({ headless: true })
try {
  closeStalePanes()
  const pending = [...queue]
  await Promise.all(
    Array.from({ length: Math.min(LANES, pending.length) }, async () => {
      for (;;) {
        const flow = pending.shift()
        if (!flow) return
        await shootFlow(flow)
      }
    }),
  )
} finally {
  await browser.close()
}

const prior =
  selected.length > 0 && existsSync(join(OUT, "manifest.json"))
    ? (JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")) as {
        flows?: ReadonlyArray<{ name: string; summary: string }>
        shots?: readonly Shot[]
      })
    : {}
const reshot = new Set(queue.map((f) => f.name))
const mergedShots = [...(prior.shots ?? []).filter((s) => !reshot.has(s.flow)), ...shots]
const mergedFlows = [
  ...(prior.flows ?? []).filter((f) => !reshot.has(f.name)),
  ...queue.map((f) => ({ name: f.name, summary: f.summary })),
]
const order = new Map(FLOWS.map((f, i) => [f.name, i]))
mergedFlows.sort((a, b) => (order.get(a.name) ?? 999) - (order.get(b.name) ?? 999))

writeFileSync(
  join(OUT, "manifest.json"),
  JSON.stringify(
    {
      shotAt: new Date().toISOString(),
      viewport: { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT },
      flows: mergedFlows,
      shots: mergedShots,
    },
    null,
    2,
  ),
)
const failed = shots.filter((s) => s.failed)
const unchanged = shots.filter((s) => s.unchanged)
console.log(
  `\n${shots.length} frames → ${OUT}` +
    `${failed.length ? `  (${failed.length} threw)` : ""}` +
    `${unchanged.length ? `  (${unchanged.length} unchanged)` : ""}`,
)
for (const f of failed) console.error(`  FAILED ${f.flow}/${f.step}: ${f.failed}`)
for (const u of unchanged) console.error(`  UNCHANGED ${u.flow}/${u.step} — identical to the previous frame`)

async function clearInheritedState(page: Page): Promise<void> {
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
}

async function shootFlow(flow: Flow): Promise<void> {
  const width = flow.width ?? DEFAULT_WIDTH
  const height = flow.height ?? DEFAULT_HEIGHT
  const runId = `atlas-${flow.name}-${Date.now()}`
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  try {
    await page.goto(`http://localhost:${HERO_WEB_PORT}/harness?run=${runId}`).catch(() => {
      throw new Error(`no server on :${HERO_WEB_PORT} — start \`bun e2e/hero-serve.ts\` first`)
    })
    await page.getByTestId("opentui-harness").waitFor({ timeout: 15_000 })
    const buffer = await page.getByTestId("opentui-buffer").elementHandle()
    await page.waitForFunction((el) => el?.textContent?.includes("orbit-sdk"), buffer, { timeout: 60_000 })
    await page.getByTestId("opentui-terminal").click({ position: { x: 24, y: Math.min(400, height - 80) } })
    await page
      .waitForFunction(
        (el) => (el as Element | null)?.textContent?.includes("F1 help") ?? false,
        buffer,
        { timeout: 15_000, polling: 150 },
      )
      .catch(() => {})
    await clearInheritedState(page)

    let lastDigest: string | null = null
    for (const [index, step] of flow.steps.entries()) {
      const file = `${flow.name}-${String(index + 1).padStart(2, "0")}-${step.name}.png`
      const shot: Shot = { flow: flow.name, step: step.name, index, file, subject: step.subject }
      try {
        await step.drive(page)
      } catch (err) {
        shot.failed = err instanceof Error ? err.message : String(err)
      }
      await page.screenshot({ path: join(OUT, file) })
      const digest = createHash("sha1").update(readFileSync(join(OUT, file))).digest("hex")
      if (digest === lastDigest) shot.unchanged = true
      lastDigest = digest
      shots.push(shot)
      console.log(`  ${file}${shot.failed ? "  [step threw]" : ""}${shot.unchanged ? "  [UNCHANGED — step did nothing]" : ""}`)
    }
  } catch (err) {
    console.error(`FLOW ${flow.name} aborted: ${err instanceof Error ? err.message : err}`)
    shots.push({ flow: flow.name, step: "<boot>", index: -1, file: "", subject: flow.summary, failed: String(err) })
  } finally {
    await page.request
      .post(`http://127.0.0.1:${HERO_PTY_PORT}/pty/close`, { data: { tab: `visual-${runId}` }, headers: fixtureAuthHeaders() })
      .catch(() => {})
    await page.close().catch(() => {})
  }
}
