import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay, localWorker } from "./away/relay.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { lanAddress, viteSite } from "./preview-origin/sites.ts"
import { matching, step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_PREVIEW_SHOTS
const VITES = [5, 6, 7]
const WAYS = matching(["plain", "own domain", "relay"], process.env.ROVE_RESTART_ONLY, (way, asked) => way === asked)
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}
async function until(done: () => Promise<boolean>, ms = 20_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await done().catch(() => false)) return true
  return false
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
type Vite = Awaited<ReturnType<typeof viteSite>> & { readonly major: number }
const vites: Vite[] = []
const stops: Array<() => unknown> = []
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

async function walk(way: string, on: Browser, url: string, task: string, { major, port, write, stop, start }: Vite): Promise<void> {
  const name = `${way}, Vite ${major}`
  const say = (word: string) => write("src/word.js", `export const word = "${word}"\n`)
  await say("first")
  const context = await on.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })
  await context.addInitScript(
    ([id, target]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [{ id: "t1", urls: [target], at: 0 }] }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [task, `http://localhost:${port}/`] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click({ timeout: 90_000 })
  const shows = async (has: string): Promise<Frame | null> => {
    let at: Frame | null = null
    await until(async () => {
      for (const frame of page.frames().slice(1)) if (await frame.locator(has).first().isVisible()) at = frame
      return at !== null
    })
    return at
  }
  const held = () => Promise.all(page.frames().slice(1).map(async (f) => `${f.url().slice(0, 60)} | ${await f.evaluate(() => document.body?.innerText.slice(0, 80) ?? "").catch(() => "?")}`))
  const word = (what: string) => shows(`#word:text-is('${what}')`)
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${kind.name()}-${name.replaceAll(/\W+/g, "-")}-${what}.png`), animations: "disabled" })
  }
  const updates = async (when: string, to: string) => {
    const born = await Promise.all(page.frames().slice(1).map((f) => f.evaluate(() => Reflect.get(window, "born")).catch(() => null)))
    await say(to)
    const frame = await word(to)
    const kept = frame && born.includes(await frame.evaluate(() => Reflect.get(window, "born")))
    check(`${name}: hot reload lands without a reload, ${when}`, kept === true, frame ? "" : await held())
  }

  check(`${name}: the page opens`, (await word("first")) !== null, await held())
  await page.waitForTimeout(500)
  await updates("before the restart", "second")

  await stop()
  await page.waitForTimeout(3_500)
  await shoot("1-down")
  const meanwhile = await held()
  await say("third")
  await start()
  check(`${name}: once the dev server is back the page is too, by itself`, (await word("third")) !== null, [meanwhile, await held()])
  await page.waitForTimeout(500)
  await updates("after the restart", "fourth")

  await stop()
  await (await word("fourth"))?.evaluate(() => void setTimeout(() => location.reload())).catch((err: Error) => {
    if (!/Execution context was destroyed/.test(err.message)) throw err
  })
  check(`${name}: a page opened while the dev server is down says so`, (await shows("text=Could not reach")) !== null, await held())
  await page.waitForTimeout(2_500)
  await shoot("2-reloaded")
  await say("fifth")
  await start()
  check(`${name}: and shows the page once it is back`, (await word("fifth")) !== null, await held())
  await context.close()
}

try {
  const lan = lanAddress()
  if (!lan) throw new Error("this walk needs a network address other than loopback")
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  for (const major of VITES) {
    const site = await viteSite(root, "127.0.0.1", major)
    stops.push(site.stop)
    vites.push({ ...site, major })
  }
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const port = await freePort()
  const token = async () => (await readFile(join((home as Home).home, ".rove", "bridge", "token"), "utf8")).trim()
  for (const way of WAYS) {
    let proxy: { server: string; bypass?: string } | undefined
    if (way === "relay") {
      const relayRoot = await mkdtemp(join(root, "relay-"))
      const relayPort = await localRelay(root)
      const names = await httpsFront(relayRoot, await localWorker("rove-preview", "rove-preview/public", root))
      stops.push(names.stop)
      proxy = { server: names.proxy, bypass: "127.0.0.1,localhost" }
      bridge = await startBridge(home, port, `http://127.0.0.1:${relayPort}`, undefined, ["--relay-preview-host", "*.previews.example.net"])
    } else if (way === "own domain") {
      const domain = await httpsFront(root, port)
      stops.push(domain.stop)
      proxy = { server: domain.proxy }
      bridge = await startBridge(home, port, undefined, undefined, ["--public-host", "rove.example.com", "--preview-host", "preview-*.example.com"])
    } else bridge = await startBridge(home, port, undefined, "0.0.0.0")
    const url = way === "relay" ? bridge.url : `${way === "plain" ? `http://${lan}:${port}` : "https://rove.example.com"}/#token=${await token()}`
    browser = await kind.launch({ ...(proxy ? { proxy } : {}), args: kind === chromium ? ["--ignore-certificate-errors"] : [] })
    for (const vite of vites) await walk(way, browser, url, task, vite).catch((err: Error) => check(`${way}, Vite ${vite.major}: finished`, false, err.message.split("\n")[0]))
    await browser.close()
    await stopBridge(bridge)
    bridge = null
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  for (const stop of stops) await stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview restart: all steps passed")
process.exit(0)
