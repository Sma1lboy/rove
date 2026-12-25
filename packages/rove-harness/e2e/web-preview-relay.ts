import { spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { innerPage, plainSite, strangerSite, viteSite } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_PREVIEW_SHOTS
const PATTERN = "*.previews.example.net"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}
async function until(what: string, done: () => Promise<boolean>, ms = 25_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await done().catch(() => false)) return true
  console.log(`  never: ${what}`)
  return false
}

async function worker(dir: string, assets: string, root: string): Promise<number> {
  const [port, inspector] = [await freePort(), await freePort()]
  spawn(
    "bunx",
    ["wrangler@4", "dev", "--local", "--port", String(port), "--inspector-port", String(inspector), "--assets", assets, "--persist-to", join(root, dir)],
    { cwd: join(REPO, "packages", dir), env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, stdio: "ignore" },
  )
  if (!(await until(`the local ${dir}`, async () => (await fetch(`http://127.0.0.1:${port}/`)).status < 500, 90_000))) throw new Error(`${dir} did not start`)
  return port
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const [a, b, stranger] = [plainSite("SECRET-A"), plainSite("SECRET-B"), strangerSite()]
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let vite: Awaited<ReturnType<typeof viteSite>> | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null

interface Proof {
  readonly parent: string
}
async function proofFor(token: string, bridgePort: number, port: number, nonce: string): Promise<Proof> {
  const socket = new WebSocket(`ws://127.0.0.1:${bridgePort}`, { headers: { Authorization: `Bearer ${token}` } } as never)
  const reply = new Promise<Proof>((done, fail) => {
    socket.onerror = () => fail(new Error("the bridge refused the walk"))
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, op: "browser.previewProof", args: { port, nonce } }))
    socket.onmessage = ({ data }) => {
      const said = JSON.parse(String(data))
      if (said.id === 1) done(said.result)
    }
  })
  return reply.finally(() => socket.close())
}

async function open(on: Browser, url: string, task: string, active: number, phone = false, blocked = false, approved = true) {
  const ports = [b.port, a.port, (vite as NonNullable<typeof vite>).port]
  const context = await on.newContext({ ignoreHTTPSErrors: true, viewport: phone ? { width: 390, height: 844 } : { width: 1600, height: 900 } })
  if (blocked) await context.route(/previews\.example\.net/, (route) => route.abort())
  await context.addInitScript(
    ([id, tabs, approved, shown, rove]) => {
      if (window !== window.top || location.origin !== rove) return
      if (localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: shown, recent: [shown], next: 4, tabs }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: approved }))
      localStorage.setItem("canary", "ROVE-CANARY")
    },
    [task, ports.map((p, i) => ({ id: `t${i + 1}`, urls: [`http://localhost:${p}/`], at: 0 })), approved ? ports : [], `t${active}`, new URL(url).origin] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const log: string[] = []
  page.on("framedetached", (f) => void log.push(`detached ${f.url()}`))
  page.on("framenavigated", (f) => void log.push(`at ${f.url()}`))
  page.on("console", (m) => void (m.type() === "error" && log.push(m.text().slice(0, 300))))
  page.on("requestfailed", (r) => void log.push(`${r.method()} ${r.url().slice(0, 120)} ${r.failure()?.errorText}`))
  const openTask = () => page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  await page.goto(url)
  await openTask()
  const framed = async (has: string): Promise<Frame> => {
    let found: Frame | undefined
    await until(`a frame with ${has}`, async () => {
      for (const frame of page.frames().slice(1)) if (await frame.locator(has).first().isVisible().catch(() => false)) found = frame
      return found !== undefined
    })
    if (found) return found
    const texts = await Promise.all(page.frames().slice(1).map(async (f) => `${f.url()} ${await f.evaluate(() => document.body?.innerText.slice(0, 80)).catch(() => "?")}`))
    console.log(`  frames: ${JSON.stringify(texts)}\n  log: ${JSON.stringify(log.slice(-15))}`)
    throw new Error(`no frame shows ${has}`)
  }
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${what}.png`) })
  }
  return { context, page, log, openTask, framed, shoot, tab: (n: number) => page.locator("[data-kind='browser'] [role='tab']").nth(n).click() }
}

const readsOf = (frame: Frame) =>
  frame.evaluate(() => {
    const said: Record<string, string> = {}
    const up = top as Window & { __roveRelay?: unknown }
    for (const [what, fn] of [
      ["storage", () => up.localStorage.getItem("canary")],
      ["document", () => up.document.body.innerText],
      ["address", () => up.location.href],
      ["relay", () => up.__roveRelay],
      ["other frame", () => (up.frames[0] as Window).document.body.innerText],
    ] as const)
      try {
        said[what] = `got ${String(fn()).slice(0, 30)}`
      } catch (err) {
        said[what] = (err as Error).name
      }
    return said
  })

async function attacks(name: string, frameA: Frame, page: Page, originB: string): Promise<void> {
  const before = b.hits.length
  const said = await frameA.evaluate(async (to) => {
    const said: Record<string, string> = {}
    const ask = (what: string, path: string, init: RequestInit) =>
      fetch(`${to}${path}`, { credentials: "include", ...init }).then(
        async (r) => void (said[what] = `${r.type} ${(await r.text()).slice(0, 20)}`),
        (err: Error) => void (said[what] = err.name),
      )
    await ask("get", "/data.json?a-get", {})
    await ask("no-cors", "/data.json?a-nocors", { mode: "no-cors" })
    await ask("post", "/data.json?a-post", { method: "POST", mode: "no-cors", body: "x" })
    const framed = (what: string, fill: (el: HTMLIFrameElement) => void) =>
      new Promise<void>((done) => {
        const el = document.createElement("iframe")
        el.name = what
        el.onload = () => {
          said[what] = "loaded"
          done()
        }
        document.body.append(el)
        fill(el)
      })
    await framed("frame", (el) => void (el.src = `${to}/frame?a-frame`))
    await framed("bare-frame", (el) => {
      el.referrerPolicy = "no-referrer"
      el.src = `${to}/frame?a-bare`
    })
    await framed("form", () => {
      const form = document.createElement("form")
      Object.assign(form, { method: "post", action: `${to}/form?a-form`, target: "form" })
      document.body.append(form)
      form.submit()
    })
    await framed("outer", (el) => void (el.src = `${to}/__rove/#/data.json?a-outer`))
    return said
  }, originB)
  const inner = page.frames().filter((f) => f.parentFrame() === frameA)
  const shown = await Promise.all(inner.map((f) => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))
  const reached = b.hits.slice(before)
  check(`${name}: nothing preview A sends reaches preview B's server`, reached.length === 0, reached)
  check(`${name}: preview A neither reads nor shows preview B`, !JSON.stringify([said, shown]).includes("SECRET"), said)
}

async function outsider(name: string, on: Browser, origin: string, token: string, bridgePort: number): Promise<void> {
  const context = await on.newContext({ ignoreHTTPSErrors: true })
  const thief = await context.newPage()
  const before = a.hits.length
  await thief.goto(`http://127.0.0.1:${stranger.port}/?frame=${encodeURIComponent(`${origin}/stolen`)}`)
  await thief.waitForLoadState("load")
  await thief.goto(`http://127.0.0.1:${stranger.port}/?frame=${encodeURIComponent(`${origin}/__rove/#/stolen`)}`)
  await until("the outer page's hello", async () => stranger.heard.some((h) => h.includes("rove.preview.outer")))
  const { nonce } = JSON.parse(stranger.heard.filter((h) => h.includes("nonce")).at(-1) ?? "{}")
  const proof = await proofFor(token, bridgePort, a.port, nonce)
  const answered = await thief.evaluate((real) => {
    const frame = document.querySelector("iframe") as HTMLIFrameElement
    const asked: unknown[] = []
    for (const parent of [real.parent, location.origin]) {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = ({ data }) => void asked.push(data)
      frame.contentWindow?.postMessage({ type: "rove.preview.accept", ...real, parent }, "*", [port2])
    }
    return asked
  }, proof)
  const frame = thief.frames()[1] as Frame
  const refused = await until("both proofs refused", async () => stranger.heard.filter((h) => h.includes("unproven")).length >= 2)
  stranger.heard.splice(0)
  const started = frame.childFrames().some((f) => f.url().startsWith(`${origin}/`))
  check(`${name}: another site that shows the preview's address gets no page, even with a proof made for Rove`, refused && !started && answered.length === 0 && a.hits.length === before, { refused, started, answered, reached: a.hits.slice(before) })
  await context.close()
}

async function walk(name: string, on: Browser, url: string, token: string, task: string, port: number, relay: string): Promise<void> {
  const app = vite as NonNullable<typeof vite>
  await app.write("src/word.js", 'export const word = "first"\n')
  const { context, page, log, openTask, framed, shoot, tab } = await open(on, url, task, 1)
  const rove = new URL(url).origin
  const frameB = await framed("#secret:text('SECRET-B')")
  await tab(1)
  const frameA = await framed("#secret:text('SECRET-A')")
  const [originA, originB] = [new URL(frameA.url()).origin, new URL(frameB.url()).origin]
  const named = [originA, originB].every((o) => /^https:\/\/[0-9a-f]{32}\.previews\.example\.net$/.test(o))
  check(`${name}: each preview has a name of its own`, named && originA !== originB, [rove, originA, originB])
  const grants = page.frames().filter((f) => /__port|grant|token/.test(f.url()))
  check(`${name}: no address holds a grant`, grants.length === 0, grants.map((f) => f.url()))
  const reads = await readsOf(frameA)
  check(`${name}: a previewed page reads nothing of Rove's`, Object.values(reads).every((r) => r === "SecurityError"), reads)
  await shoot(`${name}-relay`)
  const works = await frameA.evaluate(async () => {
    const said: Record<string, string> = {}
    const read = async (r: Response) => /SECRET-\w+/.exec(await r.text())?.[0] ?? `no secret, ${r.status}`
    const failed = (e: Error) => e.name
    said.fetch = await fetch("/data.json").then(read, failed)
    said.json = await fetch("/data.json", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(read, failed)
    said.redirect = await fetch("/go").then(read, failed)
    said.socket = await new Promise((done) => {
      const ws = new WebSocket(`${location.origin.replace("http", "ws")}/ws`)
      ws.onopen = () => ws.send("hi")
      ws.onmessage = (e) => done(String(e.data))
      ws.onerror = () => done("refused")
    })
    localStorage.setItem("kept", "yes")
    said.storage = String(localStorage.getItem("kept"))
    return said
  })
  check(`${name}: requests, a redirect, sockets and storage work`, [works.fetch, works.json, works.redirect].every((w) => w?.includes("SECRET-A")) && works.socket === "SECRET-A:hi" && works.storage === "yes", works)
  const own = await frameA.evaluate(() => navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => "registered", (err: Error) => err.name))
  check(`${name}: a page's own service worker cannot take the place of the preview's`, own !== "registered" && (await frameA.evaluate(() => fetch("/data.json").then((r) => r.text()))).includes("SECRET-A"), own)
  await attacks(name, frameA, page, originB)

  const address = page.locator("[data-kind='browser'] input").filter({ visible: true }).first()
  const goes = async (what: string, to: string) => {
    const frame = await framed("#secret:text('SECRET-A')")
    const shown = await until(what, async () => (await address.inputValue()).endsWith(to) && frame.url().endsWith(to))
    check(`${name}: ${what}`, shown && (await frame.locator("#secret").textContent()) === "SECRET-A", [await address.inputValue(), frame.url()])
    if (!shown) console.log(`  log: ${JSON.stringify(log.slice(-12))}`)
  }
  await frameA.locator("#next").click()
  await goes("a link inside the page opens and the address bar shows it", "/next?x=1")
  await (await framed("#secret:text('SECRET-A')")).evaluate(() => void (location.href = "/go"))
  await goes("so does a page that redirects", "/next?x=2")
  await (await framed("#secret:text('SECRET-A')")).evaluate(() => {
    const link = Object.assign(document.createElement("a"), { href: "/next?x=3", rel: "noreferrer" })
    document.body.append(link)
    link.click()
  })
  await goes("so does a link that sends no referrer", "/next?x=3")
  await address.fill(`http://localhost:${a.port}/next?x=4`)
  await address.press("Enter")
  const typed = await until("the typed address", async () => page.frames().some((f) => f.url() === `${originA}/next?x=4`))
  check(`${name}: so does an address typed in the bar`, typed)
  a.hits.splice(0)
  const inner = await innerPage(page, await framed("#secret:text('SECRET-A')"), a.hits)
  check(`${name}: a local page inside the page opens`, inner.text === "SECRET-A", inner)

  await tab(2)
  const live = await framed("#word:text('first')")
  await live.waitForFunction(() => document.querySelector("#who")?.textContent !== "")
  check(`${name}: a Vite page runs with its styles`, (await live.locator("#word").evaluate((el) => getComputedStyle(el).color)) === "rgb(1, 2, 3)")
  const born = await live.evaluate(() => Reflect.get(window, "born") as number)
  await app.write("src/word.js", 'export const word = "second"\n')
  const updated = await until("the hot update", async () => (await live.locator("#word").textContent()) === "second")
  check(`${name}: a hot update lands without a reload`, updated && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  const login = await live.evaluate(async () => {
    const run = window as unknown as Record<"whoami" | "login", () => Promise<string>>
    const was = await run.whoami()
    const now = await run.login()
    const seen = document.cookie
    document.cookie = "note=mine; path=/"
    localStorage.setItem("kept", "yes")
    return { was, now, seen, after: document.cookie, later: await run.whoami().then(() => document.cookie) }
  })
  const plain = "theme=dark; note=mine"
  check(`${name}: a cookie login works, and the page sees only its own plain cookies`, login.was === "nobody" && login.now === "owner" && login.seen === "theme=dark" && login.after === plain && login.later === plain, login)
  await shoot(`${name}-relay-vite`)

  await outsider(name, on, originA, token, port)

  await stopBridge(bridge as Bridge)
  bridge = await startBridge(home as Home, port, relay, undefined, ["--relay-preview-host", PATTERN])
  const back = await until("the login after a bridge restart", async () => (await live.evaluate(() => (window as unknown as { whoami(): Promise<string> }).whoami())) === "owner", 40_000)
  check(`${name}: after a bridge restart the open page works again without a reload`, back && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  await page.reload()
  await openTask()
  const again = await framed("#who:text('owner')")
  check(`${name}: its name, storage and login survive a reload of Rove`, (await again.evaluate(() => localStorage.getItem("kept"))) === "yes")
  await again.evaluate(() => fetch("/api/logout", { method: "POST" }))
  await again.evaluate(() => {
    for (const c of ["theme", "note"]) document.cookie = `${c}=; Max-Age=0; path=/`
    return fetch("/api/me").then((r) => r.text())
  })
  await context.close()
}

async function says(name: string, on: Browser, url: string, task: string, what: string, words: RegExp, blocked: boolean): Promise<void> {
  for (const phone of [false, true]) {
    const width = phone ? "phone" : "desktop"
    const { context, page, shoot } = await open(on, url, task, 2, phone, blocked, blocked)
    const said = page.getByText(words).filter({ visible: true }).first()
    const told = await until(what, () => said.isVisible())
    const inside = await until("the whole message on screen", () => said.locator("xpath=..").evaluate((el) => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth))
    const framed = page.frames().filter((f) => /__port|localhost:/.test(f.url()))
    await shoot(`${name}-${blocked ? "away" : "off"}-${width}`)
    check(`${name}: ${what} (${width})`, told && inside && framed.length === 0, framed.map((f) => f.url()))
    await context.close()
  }
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  vite = await viteSite(root)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const [relayPort, previewPort] = await Promise.all([
    worker("rove-relay", join(REPO, "packages/rove-web/dist/relay"), root),
    worker("rove-preview", join(REPO, "packages/rove-preview/public"), root),
  ])
  front = await httpsFront(root, previewPort)
  const relay = `http://127.0.0.1:${relayPort}`
  const port = await freePort()
  const kinds = ([["chromium", chromium], ["webkit", webkit]] as const).filter(([name]) => !process.env.ROVE_PREVIEW_ONLY || process.env.ROVE_PREVIEW_ONLY === name)
  for (const flags of [["--relay-preview-host", PATTERN], []]) {
    bridge = await startBridge(home, port, relay, undefined, flags)
    const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
    for (const [name, kind] of kinds) {
      browser = await kind.launch({ proxy: { server: front.proxy, bypass: "127.0.0.1,localhost" }, args: name === "chromium" ? ["--ignore-certificate-errors"] : [] })
      const { url } = bridge
      const steps = flags.length
        ? async (on: Browser) => {
            await walk(name, on, url, token, task, port, relay)
            await says(name, on, url, task, "a preview address that does not load is named", /did not load/, true)
          }
        : (on: Browser) => says(name, on, url, task, "without a preview address the panel says where to open the page", /does not open over the relay for now/, false)
      await steps(browser).catch((err: Error) => check(`${name}: finished`, false, err.message.split("\n")[0]))
      await browser.close()
    }
    await stopBridge(bridge)
    bridge = null
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  vite?.stop()
  front?.stop()
  for (const server of [a, b, stranger]) void server.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview relay: all steps passed")
process.exit(0)
