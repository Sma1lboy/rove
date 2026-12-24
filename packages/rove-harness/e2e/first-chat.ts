import { mkdir, mkdtemp, readFile, realpath, rename, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { type Browser, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { say, seedAway, stopHome } from "./away/fixture.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const NAME = process.argv[2] ?? "here"
const engines = (process.argv[3] ?? "chromium,webkit").split(",").map((n) => (n === "webkit" ? webkit : chromium))
const FLOW = "```mermaid\nflowchart TD\n  A[Start] --> B[Check the order]\n  B --> C[Done]\n```"
const BROKEN = "```mermaid\nflowchart TD\n  A[Start --> B\n```"
const root = await realpath(await mkdtemp(join(tmpdir(), PREFIX)))
claim(root)
const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
const a = await seedAway(root, join(REPO, "packages/rove"), version)
const pair = [a.chats.get("Alfred")!, a.chats.get("Yuzu")!]


const TRACE = join(root, "trace.txt")
a.home.env.ROVE_FEED_TRACE = TRACE
const live = (id: string) => join(a.home.home, ".rove/headless-live", `${id}.tab-1.json`)
await mkdir(join(live("x"), ".."), { recursive: true })
for (const chat of pair) {
  const now = Date.now()
  const state = { pid: process.pid, engine: "claude", working: true, mode: null, modes: [], text: "The plan is fir", settled: "", tool: null, ask: null, progress: { startedAt: now, movedAt: now, phase: "writing" } }
  await writeFile(live(chat.taskId), JSON.stringify(state))
  await say(chat, "user", "What is the plan?")
  await say(chat, "assistant", "The plan is first, second.")
}
const bridge = await startBridge(a.home)
const ready = Date.now()
const browser = await chromium.launch()
for (const [i, chat] of pair.entries()) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const wire: string[] = []
  page.on("websocket", (ws) => {
    const note = (way: string) => ({ payload }: { payload: string | Buffer }) => {
      const text = String(payload)
      const op = /transcript\.\w+|"streaming":\w+/.exec(text)?.[0]
      if (op) wire.push(`${Date.now() - ready} ${way} ${op}${op === "transcript.update" ? ` ${text.length}` : ""}`)
    }
    ws.on("framesent", note("sent"))
    ws.on("framereceived", note("got"))
  })
  await page.goto(bridge.url)
  const row = page.locator(`[data-row="${chat.taskId}"]`).filter({ visible: true }).first()
  const shown = page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first()
  await row.tap()
  await shown.getByText("The plan is first, second.").first().waitFor()
  const opened = Date.now() - ready
  await page.waitForTimeout(2500)
  const waits: number[] = []
  for (const n of [1, 2]) {
    await say(chat, "user", `Question ${n} please`)
    const from = Date.now()
    await shown.getByText(`Question ${n} please`).first().waitFor({ timeout: 40_000 }).catch(() => {})
    waits.push(Date.now() - from)
    await page.waitForTimeout(500)
  }
  const trace = (await readFile(TRACE, "utf8").catch(() => "")).split("\n").filter((l) => l.includes(chat.taskId)).map((l) => { const [t, ...rest] = l.split(" "); return `${Number(t) - ready} ${rest.join(" ").replaceAll(root, "")}` })
  console.log(`SAW ${JSON.stringify({ version: NAME, which: i ? "second" : "first", opened, waits, wire, trace })}`)
  await context.close()
}
await browser.close()
await stopBridge(bridge)
stopHome(a.home)
await release(root, false)
process.exit(0)
