import { hideLink } from "./live/hide.ts"
import { spawn } from "node:child_process"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay } from "./away/relay.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { innerPage, plainSite } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const REHEARSE = process.argv.includes("--rehearse")
const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const DOMAIN = REHEARSE ? "previews.example.net" : "shenyuanmc.com"
const LIMIT_MS = 5 * 60_000
const WAIT_MS = 40_000

const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${Math.round(performance.now() / 1000)}s ${what}${more ? `: ${more}` : ""}`)
  if (!ok) failures.push(what)
}
async function until(done: () => Promise<boolean>, ms = WAIT_MS): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await done().catch(() => false)) return true
  return false
}

async function deployed(): Promise<void> {
  const at = `https://${"0".repeat(32)}.${DOMAIN}/__rove/`
  for (const name of ["outer.js", "sw.js"]) {
    const res = await fetch(`${at}${name}`, { signal: AbortSignal.timeout(15_000) }).catch((err: Error) => err)
    if (res instanceof Error) {
      check(`the preview domain answers for ${name}`, false, res.message)
      continue
    }
    const same = (await res.text()) === (await readFile(join(REPO, "packages/rove-preview/public/__rove", name), "utf8"))
    check(`the preview domain serves this commit's ${name}`, res.ok && same, { status: res.status, same })
    if (name === "sw.js") check("its service worker may serve the whole address", res.headers.get("service-worker-allowed") === "/", res.headers.get("service-worker-allowed") ?? "no header")
  }
}

async function previewWorker(root: string): Promise<number> {
  const [port, inspector] = [await freePort(), await freePort()]
  spawn(
    "bunx",
    ["wrangler@4", "dev", "--local", "--port", String(port), "--inspector-port", String(inspector), "--persist-to", join(root, "preview")],
    { cwd: join(REPO, "packages/rove-preview"), env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, stdio: "ignore" },
  )
  if (!(await until(async () => (await fetch(`http://127.0.0.1:${port}/`)).status < 500, 90_000))) throw new Error("the local rove-preview did not start")
  return port
}

const [a, b] = [plainSite("SECRET-A"), plainSite("SECRET-B")]
const ports = [a.port, b.port]

async function open(on: Browser, url: string, task: string) {
  const context = await on.newContext({ ignoreHTTPSErrors: REHEARSE, viewport: { width: 1600, height: 900 } })
  await context.addInitScript(
    ([id, tabs, approved, rove]) => {
      if (window !== window.top || location.origin !== rove || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 3, tabs }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: approved }))
      localStorage.setItem("canary", "ROVE-CANARY")
    },
    [task, ports.map((p, i) => ({ id: `t${i + 1}`, urls: [`http://localhost:${p}/`], at: 0 })), ports, new URL(url).origin] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(WAIT_MS)
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  return { context, page }
}

const looksUp = (frame: Frame) =>
  frame.evaluate(() => {
    const said: Record<string, string> = {}
    const up = top as Window & { __roveRelay?: unknown }
    const looks: Record<string, () => unknown> = {
      storage: () => up.localStorage.getItem("canary"),
      cookie: () => up.document.cookie,
      page: () => up.document.body.innerText,
      address: () => up.location.href,
      relay: () => up.__roveRelay,
    }
    for (const [what, look] of Object.entries(looks))
      try {
        said[what] = `got ${String(look()).slice(0, 20)}`
      } catch (err) {
        said[what] = (err as Error).name
      }
    return said
  })

const keeps = (frame: Frame) =>
  frame.evaluate(async () => ({
    cookie: document.cookie,
    local: localStorage.getItem("mine"),
    session: sessionStorage.getItem("mine"),
    database: await new Promise<boolean>((done, fail) => {
      let made = false
      const asked = indexedDB.open("mine")
      asked.onupgradeneeded = () => void (made = true)
      asked.onsuccess = () => {
        asked.result.close()
        done(!made)
      }
      asked.onerror = fail
    }),
    caches: await caches.keys(),
  }))

async function walk(on: Browser, url: string, task: string): Promise<void> {
  const { context, page } = await open(on, url, task)
  const framed = async (secret: string): Promise<Frame> => {
    let found: Frame | undefined
    const shown = await until(async () => {
      for (const frame of page.frames().slice(1)) if (await frame.locator(`#secret:text('${secret}')`).isVisible().catch(() => false)) found = frame
      return found !== undefined
    })
    if (shown && found) return found
    const panel = await page.locator("[data-kind='browser']").filter({ visible: true }).first().innerText().catch(() => "")
    throw new Error(`no preview shows ${secret}; the panel says ${JSON.stringify(panel.slice(0, 300))}; frames ${JSON.stringify(page.frames().slice(1).map((f) => f.url()))}`)
  }
  const tab = (n: number) => page.locator("[data-kind='browser'] [role='tab']").nth(n).click()
  const rove = new URL(url).origin
  const mine = new RegExp(`^https://[0-9a-f]{32}\\.${DOMAIN.replaceAll(".", "\\.")}$`)

  const first = await framed("SECRET-A")
  const originA = new URL(first.url()).origin
  check("a local page opens at an address of its own", mine.test(originA), originA)
  check("a preview reads nothing of Rove's", Object.values(await looksUp(first)).every((s) => s === "SecurityError"), await looksUp(first))
  const down = await page.evaluate(() =>
    [...document.querySelectorAll("iframe")].map((el) => {
      try {
        return `got ${el.contentWindow?.document.body.innerText.slice(0, 20)}`
      } catch (err) {
        return (err as Error).name
      }
    }),
  )
  check("Rove's page reads nothing of the preview's", down.length > 0 && down.every((s) => s === "SecurityError"), down)

  await first.locator("#next").click()
  const at = (to: string) => until(async () => (await framed("SECRET-A")).url() === `${originA}${to}`)
  check("a click opens the next page", await at("/next?x=1"))
  await (await framed("SECRET-A")).evaluate(() => void (location.href = "/go"))
  check("a redirect is followed", await at("/next?x=2"))
  const bar = page.locator("[data-kind='browser'] input.browser-url").filter({ visible: true }).first()
  check("the address bar shows the local address", await until(async () => (await bar.inputValue()).endsWith(`localhost:${a.port}/next?x=2`)))

  await (await framed("SECRET-A")).evaluate(async () => {
    document.cookie = "mine=A; path=/"
    for (const domain of [location.hostname, location.hostname.split(".").slice(1).join(".")]) document.cookie = `wide=A; path=/; domain=${domain}`
    localStorage.setItem("mine", "A")
    sessionStorage.setItem("mine", "A")
    await caches.open("mine")
    await new Promise((done, fail) => {
      const asked = indexedDB.open("mine")
      asked.onsuccess = () => done(asked.result.close())
      asked.onerror = fail
    })
  })
  const kept = await keeps(await framed("SECRET-A"))
  check("a preview keeps its own cookies and storage", kept.cookie.includes("mine=A") && kept.local === "A" && kept.session === "A" && kept.database && kept.caches.includes("mine"), kept)

  a.hits.splice(0)
  const inner = await innerPage(page, await framed("SECRET-A"), a.hits)
  check("a local page inside the page opens", inner.text === "SECRET-A", inner)

  await tab(1)
  const second = await framed("SECRET-B")
  const originB = new URL(second.url()).origin
  check("the second port has another address", mine.test(originB) && originB !== originA && originB !== rove, originB)
  const seen = await keeps(second)
  check("the second port sees none of the first one's cookies and storage", !seen.cookie && !seen.local && !seen.session && !seen.database && !seen.caches.length, seen)
  const before = a.hits.length
  const reached = await second.evaluate((to) => fetch(`${to}/data.json?from-b`, { credentials: "include" }).then((r) => r.text(), (err: Error) => err.name), originA)
  check("the second port cannot fetch from the first", !reached.includes("SECRET") && a.hits.length === before, { reached: reached.slice(0, 40), hits: a.hits.slice(before) })
  const cookies = (await context.cookies()).filter((c) => c.domain.endsWith(DOMAIN))
  check("no dev server cookie is stored on the preview domain", cookies.every((c) => !["mine", "wide"].includes(c.name)), cookies.map((c) => `${c.name} ${c.domain}`))
  await context.close()
}

async function wrongDomain(on: Browser, url: string, task: string): Promise<void> {
  const { context, page } = await open(on, url, task)
  console.log(`  ${Math.round(performance.now() / 1000)}s the window with a wrong domain is open`)
  const said = page.getByText(/Previews open under .* did not load/).filter({ visible: true }).first()
  const told = await until(() => said.isVisible())
  const rove = page.frames().filter((f) => /__port|localhost:/.test(f.url()))
  check("with a wrong preview domain the panel says it did not load and opens nothing", told && rove.length === 0, told ? await said.innerText() : "nothing was said")
  await context.close()
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), () => {})
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null

async function run(): Promise<void> {
  if (!REHEARSE) await deployed()
  if (failures.length) return
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  let relay = "https://relay.sma1lboy.me"
  if (REHEARSE) {
    relay = `http://127.0.0.1:${await localRelay(root)}`
    front = await httpsFront(root, await previewWorker(root))
  }
  const proxied = front ? { proxy: { server: front.proxy, bypass: "127.0.0.1,localhost" }, args: ENGINE === chromium ? ["--ignore-certificate-errors"] : [] } : {}
  const port = await freePort()
  for (const [flags, steps] of [
    [REHEARSE ? ["--relay-preview-host", `*.${DOMAIN}`] : [], walk],
    [["--relay-preview-host", "*.wrong.example"], wrongDomain],
  ] as const) {
    bridge = await startBridge(home, port, relay, undefined, flags)
    hideLink(bridge.url)
    browser = await ENGINE.launch(proxied)
    console.log(`  a ${ENGINE.name()} window over ${relay}`)
    await steps(browser, bridge.url, task).catch((err: Error) => check(`${steps.name} finished`, false, err.message.split("\n")[0]))
    await browser.close()
    await stopBridge(bridge)
    bridge = null
  }
}

const began = Date.now()
try {
  await Promise.race([run(), Bun.sleep(LIMIT_MS).then(() => Promise.reject(new Error("took longer than five minutes")))])
} catch (err) {
  check("the walk finished", false, (err instanceof Error ? err.message : String(err)).split("\n")[0])
} finally {
  await (browser as Browser | null)?.close().catch(() => {})
  if (bridge) await stopBridge(bridge as Bridge)
  if (home) stopHome(home as Home)
  ;(front as Awaited<ReturnType<typeof httpsFront>> | null)?.stop()
  a.stop()
  b.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
console.log(`${ENGINE.name()}: ${failures.length ? `${failures.length} failed` : "all steps passed"} in ${Math.round((Date.now() - began) / 1000)} s`)
process.exit(failures.length ? 1 : 0)
