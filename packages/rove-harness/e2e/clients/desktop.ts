import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { type Browser, type Page, chromium } from "@playwright/test"
import { BIN, HOME, ROOT, TGZ, WIN, at, check, env, install, main, run, seed, shot, sleep, until, version } from "./lib.ts"
import { firstSession, route } from "./route.ts"

const MAC = process.platform === "darwin"
const given = process.env.CLIENTS_APP as string
const QUIET = process.env.CLIENTS_QUIET === "1"
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number }
    s.close(() => done(port))
  })
})

function put(): string {
  if (MAC) {
    const at = join(ROOT, "mnt")
    const r = run("hdiutil", ["attach", "-nobrowse", "-readonly", "-mountpoint", at, given])
    check("the dmg opens", r.code === 0, r.err)
    const app = join(QUIET ? ROOT : "/Applications", "Rove.app")
    check("the app is copied out of it", run("ditto", [join(at, "Rove.app"), app]).code === 0)
    run("hdiutil", ["detach", at])
    const sign = run("codesign", ["--verify", "--deep", "--strict", app])
    check("its signature is whole", sign.code === 0, sign.err)
    return app
  }
  if (WIN) {
    const r = spawnSync(given, ["/S"], { env: process.env, timeout: 300_000 })
    const dir = join(process.env.LOCALAPPDATA as string, "Programs")
    const exe = () => readdirSync(dir, { recursive: true }).map(String).find((f) => /(^|[\\/])Rove\.exe$/.test(f))
    check("the installer runs", r.status === 0 && exe(), [r.status, existsSync(dir) && readdirSync(dir)])
    return join(dir, exe() as string)
  }
  run("chmod", ["+x", given])
  return given
}

let child: ChildProcess | null = null
let browser: Browser | null = null
let pid = 0
async function launch(app: string): Promise<Page> {
  const port = await freePort()
  const flags = [`--remote-debugging-port=${port}`, ...(MAC ? ["--use-mock-keychain"] : WIN ? [] : ["--no-sandbox"])]
  const own = { ...env, ROVE_DESKTOP_USER_DATA: join(ROOT, "ud"), ...(WIN ? { ROVE_DESKTOP_BIN: BIN } : {}) }
  let said = ""
  if (MAC) {
    const r = spawnSync("open", [...(QUIET ? ["-g"] : []), "-n", "-a", app, "--args", ...flags], { env: own, encoding: "utf8" })
    said = r.stderr
    await until(() => (pid = Number(/^\s*(\d+) .*Contents\/MacOS\/Rove( |$)/m.exec(run("ps", ["-axo", "pid=,command="]).out.split("\n").filter((l) => l.includes(`${app}/Contents/MacOS/Rove`)).join("\n"))?.[1] ?? 0)) > 0)
  } else {
    child = spawn(app, flags, { env: own })
    child.stdout?.on("data", (d) => (said += d))
    child.stderr?.on("data", (d) => (said += d))
    pid = child.pid as number
  }
  const up = await until(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 60_000)
  check("the app starts", up, said.slice(-900))
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const pages = () => (browser as Browser).contexts().flatMap((c) => c.pages())
  let page: Page | undefined
  await until(() => (page = pages().find((p) => /^http:\/\/127\.0\.0\.1:\d+\//.test(p.url()))), 90_000)
  if (!page) {
    const p = pages()[0]
    if (p) await shot(p, "desktop-stuck")
    throw new Error(`no Rove page: ${JSON.stringify(pages().map((p) => p.url().slice(0, 60)))} ${await p?.locator("body").innerText().catch(String)} ${said.slice(-500).replace(/token=\S+/g, "token=…")}`)
  }
  return page
}
const alive = () => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function quit(): Promise<void> {
  await browser?.close().catch(() => {})
  if (WIN) spawnSync("taskkill", ["/pid", String(pid)])
  else process.kill(pid, "SIGTERM")
  const gone = await until(() => !alive(), 20_000)
  check("the app quits", gone)
  if (!gone) WIN ? spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"]) : process.kill(pid, "SIGKILL")
  await sleep(1500)
}

await main(async () => {
  at(`desktop ${process.platform} ${process.arch}`)
  install(TGZ())
  console.log("version", version(), "home", HOME)
  seed()
  firstSession()
  const app = put()
  const page = await launch(app)
  console.log("app says", await page.evaluate(() => navigator.userAgent))
  await route(page, {
    name: `desktop-${process.platform}-${process.arch}`,
    reopen: async () => {
      await quit()
      return launch(app)
    },
  }).catch(async (e: Error) => {
    const p = browser?.contexts().flatMap((c) => c.pages())[0]
    if (p) await shot(p, "desktop-stuck")
    check("the route runs to its end", false, e.message.slice(0, 700))
  })
  await quit()
})
