import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const TEXT = Array.from({ length: 90 }, (_, i) => `k${String(i).padStart(2, "0")}`).join("")
const KEY_MS = 8
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 600)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ready: () => boolean | Promise<boolean>, ms = 15_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ready()) return true
  return ready()
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

async function typeAcross(dir: string, task: string, renderer: string, engine: string): Promise<void> {
  const what = `${renderer}, ${engine} becomes known`
  const file = `typed-${renderer}-${engine}.txt`
  const typed = () => readFile(join(dir, file), "utf8").catch(() => "")
  const context = await (browser as Browser).newContext({ viewport: { width: 1440, height: 900 } })
  let known: string | null = null
  let push = (_: string) => {}
  let attached = 0
  await context.routeWebSocket(/.*/, (page) => {
    const server = page.connectToServer()
    push = (frame) => page.send(frame)
    page.onMessage((frame) => {
      if (String(frame).includes('"term.attach"')) attached++
      server.send(frame)
    })
    server.onMessage((frame) =>
      page.send(
        typeof frame === "string" ? frame.replace(/"engineProtocol":(null|"[^"]*")/g, `"engineProtocol":${JSON.stringify(known)}`) : frame,
      ),
    )
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const url = new URL((bridge as Bridge).url)
  url.searchParams.set("term", renderer)
  await page.goto(url.href)
  await page.locator(`[data-rail-body] [data-row='${task}']`).filter({ visible: true }).first().click()
  const box = page.locator(`[data-stream^='${task}'] [data-term-engine='${renderer}']`).filter({ visible: true }).first()
  await box.waitFor()
  await page.waitForTimeout(1_500)
  await page.locator("[data-stream]").filter({ visible: true }).first().click()
  await box.evaluate((el) => el.setAttribute("data-first", ""))
  await page.keyboard.type(`cat > ${file}\n`)
  check(`${what}: the program is reading`, await until(async () => Bun.file(join(dir, file)).exists()))

  const typing = page.keyboard.type(TEXT, { delay: KEY_MS })
  await page.waitForTimeout(600)
  attached = 0
  known = engine
  push(JSON.stringify({ event: "tabs", data: { taskIds: [task] } }))
  await typing
  await page.keyboard.press("Enter")
  await page.waitForTimeout(500)
  await page.keyboard.press("Control+c")
  const whole = await until(async () => (await typed()) === `${TEXT}\n`, 5_000)
  check(`${what}: the program got every key, once and in order`, whole, await typed())
  check(`${what}: it is still the same terminal`, (await page.locator("[data-first]").count()) === 1)
  const again = engine === "codex" ? 1 : 0
  check(`${what}: its output is read again only for Codex's own colours`, attached === again, attached)
  await page.keyboard.type(`echo stopped > ${file}\n`)
  check(`${what}: Ctrl+C reached the program`, await until(async () => (await typed()) === "stopped\n", 5_000), await typed())
  await context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const task = tasks.find((one) => one.title === "Dark mode for settings page")?.id as string
  const dir = await worktree(home, task)
  bridge = await startBridge(home)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  for (const renderer of ["ghostty", "xterm"])
    for (const engine of ["claude", "codex"])
      await typeAcross(dir, task, renderer, engine).catch((err) =>
        check(`${renderer}, ${engine}`, false, err instanceof Error ? err.message.split("\n").slice(0, 4).join(" ") : String(err)),
      )
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "engine known: ok" : `engine known: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
