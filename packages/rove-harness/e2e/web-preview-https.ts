import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { askWorker, innerPage, installWorker, plainSite, viteSite } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_PREVIEW_SHOTS
const ROVE = "https://rove.example.com"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}
async function until(what: string, done: () => Promise<boolean>): Promise<boolean> {
  for (const end = Date.now() + 20_000; Date.now() < end; await Bun.sleep(50)) if (await done().catch(() => false)) return true
  console.log(`  never: ${what}`)
  return false
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const [a, b] = [plainSite("SECRET-A"), plainSite("SECRET-B")]
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let bridgePort = 0
let vite: Awaited<ReturnType<typeof viteSite>> | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null

async function open(on: Browser, token: string, task: string, phone: boolean) {
  const ports = [b.port, a.port, (vite as NonNullable<typeof vite>).port]
  const context = await on.newContext({ ignoreHTTPSErrors: true, viewport: phone ? { width: 390, height: 844 } : { width: 1600, height: 900 } })
  await context.addInitScript(
    ([id, tabs, approved, active]) => {
      if (window !== window.top || location.pathname !== "/" || window.opener) return
      if (localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active, recent: [active], next: 4, tabs }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: approved }))
      localStorage.setItem("canary", "ROVE-CANARY")
    },
    [task, ports.map((p, i) => ({ id: `t${i + 1}`, urls: [`http://localhost:${p}/`], at: 0 })), ports, phone ? "t2" : "t1"] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const traffic: string[] = []
  const elsewhere = (url: string) => URL.canParse(url) && new URL(url).origin !== ROVE
  page.on("requestfailed", (r) => void (elsewhere(r.url()) && traffic.push(`${r.method()} ${r.url()} ${r.failure()?.errorText}`)))
  page.on("websocket", (ws) => void (ws.url().includes("/__port/") && traffic.push(`socket ${ws.url()}`)))
  page.on("response", (r) => void ((elsewhere(r.url()) || r.status() >= 400 || /\?t=\d+/.test(r.url())) && traffic.push(`${r.request().method()} ${r.url()} ${r.status()}`)))
  page.on("console", (m) => void (m.type() === "error" && traffic.push(m.text().slice(0, 200))))
  await page.goto(`${ROVE}/#token=${token}`)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  const framed = async (has: string): Promise<Frame> => {
    let found: Frame | undefined
    await until(`a frame with ${has}`, async () => {
      for (const frame of page.frames().slice(1)) if (await frame.locator(has).first().isVisible().catch(() => false)) found = frame
      return found !== undefined
    })
    if (!found) {
      const texts = await Promise.all(page.frames().slice(1).map(async (f) => `${f.url()} ${await f.evaluate(() => document.body?.innerText.slice(0, 80)).catch(() => "?")}`))
      console.log(`  frames: ${JSON.stringify(texts)}\n  traffic: ${JSON.stringify(traffic.slice(-30))}`)
      throw new Error(`no frame shows ${has}`)
    }
    return found
  }
  const tab = (n: number) => page.locator("[data-kind='browser'] [role='tab']").nth(n).click()
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${what}.png`), animations: "disabled" })
  }
  return { context, page, framed, tab, shoot, traffic }
}

const noteIn = (page: Page) => page.locator("[data-browser-sealed]").filter({ visible: true }).first()

const readsOf = (frame: Frame) =>
  frame.evaluate(() => {
    const said: Record<string, string> = {}
    const up = parent as Window & { __roveRelay?: unknown }
    for (const [what, fn] of [
      ["storage", () => up.localStorage.getItem("canary")],
      ["document", () => up.document.body.innerText],
      ["address", () => up.location.href],
      ["other frame", () => (up.frames[0] as Window).document.body.innerText],
    ] as const)
      try {
        said[what] = `got ${String(fn()).slice(0, 30)}`
      } catch (err) {
        said[what] = (err as Error).name
      }
    return said
  })
const denied = (reads: Record<string, string>) => Object.values(reads).every((r) => r === "SecurityError")

async function shared(name: string, on: Browser, token: string, task: string): Promise<void> {
  const { context, page, framed, tab, shoot, traffic } = await open(on, token, task, false)
  await framed("#secret:text('SECRET-B')")
  await tab(1)
  const frame = await framed("#secret:text('SECRET-A')")
  const reads = await readsOf(frame)
  check(`${name}, one name: a preview is kept apart from Rove and from other previews`, denied(reads), reads)
  const note = await noteIn(page).innerText()
  check(`${name}, one name: the panel says what does not work here, and where on this computer it does`, note.includes(`http://localhost:${bridgePort} `), note)
  const works = await frame.evaluate(async () => {
    const said: Record<string, string> = {}
    said.fetch = await fetch("/data.json").then((r) => r.text(), (e: Error) => e.name)
    said.json = await fetch("/data.json", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.text(), (e: Error) => e.name)
    said.socket = await new Promise((done) => {
      const ws = new WebSocket(`${location.origin.replace("http", "ws")}/ws`)
      ws.onopen = () => ws.send("hi")
      ws.onmessage = (e) => done(String(e.data))
      ws.onerror = () => done("refused")
    })
    try {
      said.storage = String(localStorage.length)
    } catch (err) {
      said.storage = (err as Error).name
    }
    return said
  })
  check(`${name}, one name: requests and sockets work, storage does not`, works.fetch.includes("SECRET-A") && works.json.includes("SECRET-A") && works.socket === "SECRET-A:hi" && works.storage === "SecurityError", works)
  const worker = await frame.evaluate(installWorker, "/worker.js")
  check(`${name}, one name: a page cannot install its own service worker`, worker === "refused", worker)
  await shoot(`${name}-shared`)
  const popup = context.waitForEvent("page")
  await frame.locator("#pop").click()
  const popped = await popup
  await popped.waitForLoadState()
  const seen = await popped.evaluate(() => {
    try {
      return `got ${localStorage.getItem("canary")}`
    } catch (err) {
      return (err as Error).name
    }
  })
  check(`${name}, one name: its popup is kept apart too`, seen === "SecurityError", seen)
  await popped.close()
  const outside = await context.newPage()
  await outside.goto(frame.url())
  const alone = await outside.evaluate(() => {
    try {
      return `got ${localStorage.getItem("canary")}`
    } catch (err) {
      return (err as Error).name
    }
  })
  check(`${name}, one name: so is the page opened in a tab of its own`, alone === "SecurityError", alone)
  await outside.close()
  await frame.locator("#next").click()
  const address = page.locator("[data-kind='browser'] input").filter({ visible: true }).first()
  check(`${name}, one name: a link is followed and the address bar shows it`, await until("the new address", async () => (await address.inputValue()).endsWith("/next?x=1")), await address.inputValue())
  a.hits.splice(0)
  const inner = await innerPage(page, await framed("#secret:text('SECRET-A')"), a.hits)
  check(`${name}, one name: a page whose script changes the address opens`, a.hits.includes("GET /holder"), a.hits)
  check(`${name}, one name: a local page inside the page stays empty`, inner.asked && inner.text === "", inner)
  await tab(2)
  const app = vite as NonNullable<typeof vite>
  await app.write("src/word.js", 'export const word = "first"\n')
  const live = await framed("#word:text('first')")
  check(`${name}, one name: a Vite page runs with its styles`, (await live.locator("#word").evaluate((el) => getComputedStyle(el).color)) === "rgb(1, 2, 3)")
  const born = await live.evaluate(() => Reflect.get(window, "born") as number)
  await app.write("src/word.js", 'export const word = "second"\n')
  const updated = await until("the hot update", async () => (await live.locator("#word").textContent()) === "second")
  if (!updated) console.log(`  traffic: ${JSON.stringify(traffic.slice(-20))}`)
  check(`${name}, one name: a hot update lands without a reload`, updated && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  const who = await live.evaluate(() => (window as unknown as { login(): Promise<string> }).login())
  check(`${name}, one name: a cookie login works`, who === "owner", who)
  await live.evaluate(() => fetch("/api/logout", { method: "POST" }))
  await context.close()
  const phone = await open(on, token, task, true)
  await phone.framed("#secret:text('SECRET-A')")
  check(`${name}, one name: the note shows at phone width`, await until("the note on a phone", () => noteIn(phone.page).isVisible()))
  await until("the page to settle", () =>
    noteIn(phone.page).evaluate((el) => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth),
  )
  await phone.shoot(`${name}-shared-phone`)
  await phone.context.close()
}

async function named(name: string, on: Browser, token: string, task: string): Promise<void> {
  const app = vite as NonNullable<typeof vite>
  await app.write("src/word.js", 'export const word = "first"\n')
  const { context, page, framed, tab, shoot, traffic } = await open(on, token, task, false)
  await framed("#secret:text('SECRET-B')")
  await tab(1)
  const frame = await framed("#secret:text('SECRET-A')")
  const [origin, reads] = [new URL(frame.url()).origin, await readsOf(frame)]
  check(`${name}, preview names: a preview has its own name and is kept apart`, origin === `https://preview-${a.port}.example.com` && denied(reads), { origin, ...reads })
  check(`${name}, preview names: the panel shows no note`, !(await noteIn(page).isVisible()))
  a.hits.splice(0)
  const inner = await innerPage(page, frame, a.hits)
  check(`${name}, preview names: a local page inside the page opens`, inner.text === "SECRET-A", inner)
  const worker = [await frame.evaluate(installWorker, "/worker.js"), await frame.evaluate(askWorker)]
  check(`${name}, preview names: a page's own service worker installs and answers`, worker.join() === "installed,by the worker", worker)
  await frame.evaluate(() => {
    localStorage.setItem("kept", "yes")
    return fetch("/login")
  })
  const reload = async (fresh: boolean, secret: string) => {
    if (fresh) await context.clearCookies({ name: "__Host-rove_preview" })
    traffic.push(`--- reload fresh=${fresh} cookies=${(await context.cookies()).filter((c) => c.name === "__Host-rove_preview").map((c) => c.domain).join(",")}`)
    await page.reload()
    await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
    await tab(1)
    return framed(`#secret:text('${secret}')`)
  }
  const holds = (on: Frame) => on.evaluate(async () => `${localStorage.getItem("kept")} ${await fetch("/me").then((r) => r.text())}`)
  const used = await (await reload(false, "SECRET-A")).evaluate(askWorker)
  check(`${name}, preview names: the worker is still there after a reload`, used === "by the worker", used)
  const fresh = await reload(true, "SECRET-A")
  const [gone, held] = [await fresh.evaluate(askWorker), await holds(fresh)]
  if (!(gone === "no worker")) console.log(`  DBG ${JSON.stringify(traffic.slice(traffic.map((t) => t.startsWith("--- reload fresh=true")).lastIndexOf(true) - 6).map((t) => t.slice(0, 130)))}`)
  check(`${name}, preview names: a preview opened afresh has no old worker, and keeps storage and login`, gone === "no worker" && held === "yes owner", [gone, held])
  await fresh.evaluate(installWorker, "/offline.js")
  const offline = await (await reload(false, "SECRET-A")).evaluate(askWorker)
  check(`${name}, preview names: a worker that keeps the page for offline use is there after a reload too`, offline === "by the worker", offline)
  a.become("SECRET-C")
  const next = await reload(true, "SECRET-C")
  const [left, still] = [await next.evaluate(askWorker), await holds(next)]
  if (!(left === "no worker")) console.log(`  DBG ${JSON.stringify(traffic.slice(traffic.map((t) => t.startsWith("--- reload fresh=true")).lastIndexOf(true) - 6).map((t) => t.slice(0, 130)))}`)
  check(`${name}, preview names: the next project on that port opens at once, with storage and login kept`, left === "no worker" && still === "yes owner", [left, still])
  a.become("SECRET-A")
  await next.evaluate(() => fetch("/logout"))
  await tab(2)
  const live = await framed("#word:text('first')")
  await live.waitForFunction(() => document.querySelector("#who")?.textContent !== "")
  const born = await live.evaluate(() => Reflect.get(window, "born") as number)
  await app.write("src/word.js", 'export const word = "second"\n')
  const updated = await until("the hot update", async () => (await live.locator("#word").textContent()) === "second")
  check(`${name}, preview names: a hot update lands without a reload`, updated && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  const who = await live.evaluate(() => (window as unknown as { login(): Promise<string> }).login())
  check(`${name}, preview names: a cookie login works`, who === "owner", who)
  await shoot(`${name}-named`)
  await live.evaluate(() => fetch("/api/logout", { method: "POST" }))
  await context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  vite = await viteSite(root)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const port = await freePort()
  bridgePort = port
  front = await httpsFront(root, port)
  for (const [mode, walk, flags] of [
    ["one name", shared, ["--public-host", "rove.example.com"]],
    ["preview names", named, ["--public-host", "rove.example.com", "--preview-host", "preview-*.example.com"]],
  ] as const) {
    bridge = await startBridge(home, port, undefined, undefined, flags)
    const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
    for (const [name, kind] of [["chromium", chromium], ["webkit", webkit]] as const) {
      if (process.env.ROVE_PREVIEW_ONLY && process.env.ROVE_PREVIEW_ONLY !== name) continue
      browser = await kind.launch({ proxy: { server: front.proxy }, args: name === "chromium" ? ["--ignore-certificate-errors"] : [] })
      await walk(name, browser, token, task).catch((err: Error) => check(`${name}, ${mode}: finished`, false, err.message.split("\n")[0]))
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
  for (const server of [a, b]) void server.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview https: all steps passed")
process.exit(0)
