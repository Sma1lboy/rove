import { mkdirSync } from "node:fs"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, type BrowserContext, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "../away/cleanup.ts"
import { type Hop, hop } from "../away/proxy.ts"
import { localRelay } from "../away/relay.ts"
import { type Home, seedHome, stopHome } from "../tour/seed.ts"
import { startBridge, stopBridge } from "../tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: "string", default: join(REPO, ".scratch", "web-space") } },
})
export const engine = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
export const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []

export function check(what: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

export async function step(name: string, run: (opened: BrowserContext[]) => Promise<void>) {
  const opened: BrowserContext[] = []
  await run(opened).catch(async (err) => {
    check(name, false, String(err).slice(0, 500))
    for (const [i, page] of opened.flatMap((one) => one.pages()).entries())
      await page.screenshot({ path: join(out, `stuck-${name.replace(/\W+/g, "-")}-${i}.png`), timeout: 10_000 }).catch(() => {})
  })
  for (const one of opened) await one.close()
}

export interface Stage {
  readonly home: Home
  readonly browser: Browser
  readonly line: Hop
  readonly via: (url: string) => string
}

export async function walk(run: (at: Stage, url: string) => Promise<void>): Promise<never> {
  await sweepStale(tmpdir(), console.log)
  const root = await mkdtemp(join(tmpdir(), PREFIX))
  claim(root)
  let home: Home | null = null
  let bridge: Awaited<ReturnType<typeof startBridge>> | null = null
  let browser: Browser | null = null
  let line: Hop | null = null
  try {
    const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
    home = await seedHome("full", root, join(REPO, "packages/rove"), version)
    const port = await localRelay(root)
    line = await hop(port)
    const { port: near } = line
    const via = (url: string) => url.replaceAll(`127.0.0.1:${port}`, `127.0.0.1:${near}`)
    bridge = await startBridge(home, undefined, `http://127.0.0.1:${port}`)
    browser = await (engine === "webkit" ? webkit : chromium).launch()
    await run({ home, browser, line, via }, via(bridge.url))
  } catch (err) {
    check("the walk", false, err instanceof Error ? err.stack : String(err))
  } finally {
    await browser?.close()
    await line?.close()
    if (bridge) await stopBridge(bridge)
    if (home) stopHome(home)
    for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
  }
  console.log(failures.length ? `${failures.length} failed` : "all passed")
  process.exit(failures.length ? 1 : 0)
}
