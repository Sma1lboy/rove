import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { dumpingNow, saidWhy } from "./crash/why-stuck.ts"
import { type Edge, WIDE, holds, openEditor, until, utf8 } from "./files/edge-page.ts"
import { LEAVING, MEANWHILE, SHAPES, type Scene, TOGETHER } from "./files/edges.ts"
import { LARGE, OPENS } from "./files/large.ts"
import { LATE } from "./files/late-code.ts"
import { LONG_TEXT } from "./files/long-drafts.ts"
import { LOST } from "./files/lost-answer.ts"
import { done, matching, plan, step } from "./steps.ts"
import { type Home, api, rove, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_FILES_SHOTS
const AT_ONCE = 4
const only = process.argv[2]
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 300)}`}`)
  if (!ok) failures.push(what)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
if (SHOTS) await mkdir(SHOTS, { recursive: true })
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

const RESTARTS: readonly Scene[] = [
  ["the bridge restarts while typing", async ({ browser, at, check }, file) => {
    const path = await file("bridge.txt", "one")
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await stopBridge(bridge as Bridge)
    await type(" two")
    check("while the bridge is down it says the text is not saved", await until(() => page.locator("output[data-tone=error]").filter({ visible: true }).isVisible()))
    bridge = await startBridge(home as Home, Number(new URL(at.url).port))
    check("text typed while the bridge was down is saved after it", await holds(path, "one two", 40_000), await utf8(path))
  }],
  ["the daemon restarts while typing", async ({ browser, at, check }, file) => {
    const path = await file("daemon.txt", "one")
    const { type } = await openEditor(await browser.newContext(WIDE), at, path)
    const restarted = new Promise<void>((done) => setTimeout(() => done(void rove(home as Home, ["daemon", "restart"])), 50))
    for (const word of [" two", " three", " four"]) {
      await type(word)
      await Bun.sleep(500)
    }
    await restarted
    check("text typed across a daemon restart is saved", await holds(path, "one two three four", 40_000), await utf8(path))
  }],
]

async function play([name, run]: Scene, edge: Edge): Promise<void> {
  const before = failures.length
  const contexts: BrowserContext[] = []
  const browser = {
    newContext: async (look) => {
      const context = await edge.browser.newContext(look)
      contexts.push(context)
      return context
    },
    contexts: () => contexts,
    isConnected: () => edge.browser.isConnected(),
  } as Browser
  const dumping = dumpingNow()
  try {
    await run({ ...edge, browser }, async (file, text) => {
      const path = join(edge.dir, file)
      await writeFile(path, text)
      return path
    })
    done()
  } catch (err) {
    check(`${name}: ${await saidWhy(err, browser, dumping)}`, false)
  }
  if (SHOTS && failures.length > before)
    for (const [i, page] of contexts.flatMap((one) => one.pages()).entries())
      await page.screenshot({ path: join(SHOTS, `${name.replace(/\W+/g, "-")}-${i}.png`) }).catch((why) => console.log(`  no picture of ${name}: ${String(why).split("\n")[0]}`))
  await Promise.all(contexts.map((one) => one.close()))
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
  const task = idOf("Dark mode for settings page")
  const dir = await worktree(home, task)
  bridge = await startBridge(home)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  const edge: Edge = { browser, at: { url: bridge.url, task, other: idOf("Fix login redirect loop") }, dir, check }
  const wanted = (scenes: readonly Scene[]) => scenes.filter(([name]) => !only || name.includes(only))
  const queue = wanted([...LEAVING, ...TOGETHER, ...MEANWHILE, ...SHAPES, ...LOST])
  const alone = only === "large-open" ? OPENS : wanted([...LARGE, ...(only ? LONG_TEXT : []), ...LATE, ...RESTARTS])
  plan(matching([...queue, ...alone], only, () => true).length)
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let scene = queue.shift(); scene; scene = queue.shift()) await play(scene, edge)
    }),
  )
  for (const scene of alone) await play(scene, edge)
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "file edges: ok" : `file edges: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
