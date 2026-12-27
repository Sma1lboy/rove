import { execFileSync, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, chromium } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_LINUX_KEYS_SHOTS
const failures: string[] = []
const check = (what: string, got: string, want: string) => {
  step()
  console.log(`${got === want ? "✓" : "✗"} ${what}${got === want ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`)
  if (got !== want) failures.push(what)
}

const SHIFT = 42
const ENTER = 28
const SYMBOLS = { slash: 53, one: 2, semicolon: 39, nine: 10 }
const tap = (code: number) => `d${code} s0.04 u${code} s0.06`
const shifted = (code: number) => `d${SHIFT} s0.04 ${tap(code)} u${SHIFT} s0.06`

const keyboard = spawn("sudo", ["/usr/bin/python3", join(import.meta.dirname, "linux-keys/keyboard.py")], {
  stdio: ["pipe", "pipe", "inherit"],
})
const said = () =>
  new Promise<void>((done, fail) => {
    keyboard.stdout.once("data", () => done())
    keyboard.once("exit", () => fail(new Error("the keyboard stopped")))
  })
const ready = said()
const play = async (...steps: string[]) => {
  const played = said()
  keyboard.stdin.write(`${steps.join(" ")}\n`)
  await played
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const h = home
  const { taskId } = api(h, ["add", "--repo", join(root, "acme-web"), "--no-parent", "--title", "Typed on Linux", "--worktree-name", "stoat", "--command", "bash -c 'echo ready; exec cat'", "--start"]) as { taskId: string }
  bridge = await startBridge(home)
  await ready
  browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: ["--ozone-platform=wayland", "--enable-wayland-ime", "--wayland-text-input-version=3"],
  })
  const page = await (await browser.newContext({ viewport: null })).newPage()
  const line = () => {
    const { terminal } = api(h, ["read-output", "--task-id", taskId, "--source", "terminal"]) as { terminal: { tail: string[] } }
    return terminal.tail.filter((text) => text.trim()).at(-1)?.trim() ?? ""
  }
  for (const term of ["ghostty", "xterm"]) {
    await page.goto(bridge.url.replace(/\/?(#|$)/, `/?term=${term}$1`))
    await page.locator(`[data-rail-body] [data-row='${taskId}']`).filter({ visible: true }).first().click()
    await page.locator("[data-term-painted='1']").filter({ visible: true }).first().waitFor()
    await page.locator("[data-stream]").filter({ visible: true }).first().click()
    const typed = async (what: string, want: string, ...steps: string[]) => {
      await play(...steps)
      let got = line()
      for (let i = 0; got !== want && i < 20; i++) {
        await Bun.sleep(100)
        got = line()
      }
      check(`${term}, ${what}`, got, want)
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${term}-${what.replace(/\W+/g, "-")}.png`) })
      await play(tap(ENTER))
      await Bun.sleep(300)
    }
    if (SHOTS) await mkdir(SHOTS, { recursive: true })
    for (const [state, flag, method, each, twice] of [
      ["English", "-c", "keyboard-us", "?!:(", "??"],
      ["Chinese", "-o", "pinyin", "？！：（", "？？"],
    ] as const) {
      execFileSync("fcitx5-remote", [flag])
      await Bun.sleep(300)
      const on = execFileSync("fcitx5-remote", ["-n"], { encoding: "utf8" }).trim()
      if (on !== method) throw new Error(`the input method is ${on}, not ${method}`)
      await typed(`${state}: every symbol comes with its first press`, each, ...Object.values(SYMBOLS).map(shifted))
      await typed(`${state}: two presses with Shift held are two symbols`, twice, `d${SHIFT} s0.04`, tap(SYMBOLS.slash), tap(SYMBOLS.slash), `u${SHIFT} s0.06`)
    }
  }
} catch (err) {
  step()
  console.log(`✗ the walk ran to its end: ${err instanceof Error ? err.message : String(err)}`)
  failures.push("the walk ran to its end")
} finally {
  keyboard.stdin.end()
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "linux keys: ok" : `linux keys: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
