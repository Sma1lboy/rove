import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay, localWorker } from "./away/relay.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { button, openShadows, tools } from "./markup/tools.ts"
import { lanSite } from "./preview-origin/lan-site.ts"
import { lanAddress, plainSite, viteSite } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_PREVIEW_SHOTS
const RELAY_NAMES = "*.previews.example.net"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}
async function until(done: () => Promise<boolean>, ms = 15_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await done().catch(() => false)) return true
  return false
}

const found = lanAddress()
if (!found) throw new Error("this walk needs a network address other than loopback")
const lan: string = found
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
const stops: Array<() => unknown> = []
const late = setTimeout(() => {
  failures.push("the walk took over eight minutes")
  void browser?.close()
}, 480_000)

interface Setup {
  readonly name: string
  readonly url: string
  readonly rovePort: number
  readonly task: string
  readonly shares?: boolean
}

async function walk({ name, url, rovePort, task, shares = false }: Setup, sites: Awaited<ReturnType<typeof serve>>): Promise<void> {
  const { typed, linked, kept, shop, safe, vite } = sites
  const context = await (browser as Browser).newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 900 },
    ...(SHOTS ? { recordVideo: { dir: join(SHOTS, "video"), size: { width: 1440, height: 900 } } } : {}),
  })
  await context.addInitScript(openShadows)
  await context.addInitScript(
    ([id, tabs]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.panelWidth", "760")
    },
    [task, [{ id: "t1", urls: [`http://localhost:${kept.port}/`], at: 0 }]] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click({ timeout: 90_000 })
  const panel = page.locator("[data-kind='browser']").filter({ visible: true }).first()
  const bar = panel.locator("input.browser-url")
  const shows = async (has: string, ms?: number): Promise<Frame | null> => {
    let at: Frame | null = null
    await until(async () => {
      for (const frame of page.frames().slice(1)) if (await frame.locator(has).first().isVisible()) at = frame
      return at !== null
    }, ms)
    return at
  }
  const says = async () => (await panel.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 160)
  const go = async (address: string) => {
    await bar.fill(address)
    await bar.press("Enter")
  }
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name.replaceAll(" ", "-")}-${what}.png`), animations: "disabled" })
  }
  const opens = async (what: string, has: string, detail = "") => {
    const frame = await shows(has)
    check(`${name}: ${what}`, frame !== null, frame ? detail : await says())
    return frame
  }

  await opens("a restored localhost tab opens by itself", "#secret:text('KEPT')")
  await shoot("1-restored")
  await go(`localhost:${typed.port}`)
  await opens("localhost typed in the bar opens", "#secret:text('TYPED')")
  api(home as Home, ["panel-show", "--task-id", task, "--view", "browser", "--url", `http://localhost:${linked.port}/`])
  await opens("localhost opened by an agent opens by itself", "#secret:text('LINKED')")

  const quick = [["TYPED", typed.port], ["KEPT", kept.port]] as const
  const lost: string[] = []
  for (let i = 0; i < 10; i++) {
    const [[, before], [word, port]] = i % 2 ? [quick[0], quick[1]] : [quick[1], quick[0]]
    await go(`localhost:${before}`)
    await Bun.sleep(i * 25)
    await go(`localhost:${port}`)
    if (!(await shows(`#secret:text('${word}')`))) lost.push(`${word} after ${i * 25} ms: ${await says()}`)
  }
  check(`${name}: an address typed while another is still opening wins`, lost.length === 0, lost)

  await go(`${lan}:${shop.port}`)
  const first = await opens("the computer's network address opens, typed without http", "#name:text('SHOP')")
  await shoot("2-network")
  if (first) {
    const origin = new URL(first.url()).origin
    const now = async (path: string) => (await shows(`#at:text-is('${path}')`)) as Frame
    await first.evaluate(() => fetch("/login"))
    await first.locator("#next").click()
    await (await now("/next")).locator("#whole").click()
    const whole = await now("/whole")
    check(`${name}: links work, also a whole address, and the bar follows`, new URL(whole.url()).origin === origin && (await until(async () => (await bar.inputValue()).endsWith(`${lan}:${shop.port}/whole`))), await bar.inputValue())
    await whole.locator("#add").click()
    const added = await now("/add")
    check(`${name}: a form is sent`, (await added.locator("#added").textContent()) === "lamp" && new URL(added.url()).origin === origin)
    const socket = await added.evaluate(
      (host) =>
        Promise.all(
          [`${location.origin.replace("http", "ws")}/ws`, `ws://${host}/ws`].map(
            (to) =>
              new Promise<string>((done) => {
                const ws = new WebSocket(to)
                ws.onopen = () => ws.send("hi")
                ws.onmessage = (e) => done(String(e.data))
                ws.onerror = () => done("refused")
              }),
          ),
        ),
      `${lan}:${shop.port}`,
    )
    check(`${name}: a WebSocket answers, by either address`, socket.join() === "SHOP:hi,SHOP:hi", socket)
    const box = (await panel.locator("iframe").filter({ visible: true }).first().boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 600)
    check(`${name}: the page scrolls`, await until(() => added.evaluate(() => scrollY > 300)))
    if (shares) console.log(`  ${name}: Mark up is left out; in the sandbox it does not scroll`)
    else if (await page.evaluate(() => isSecureContext)) {
      const mark = tools({ page, bar: page, frame: async () => added, box: async () => box })
      const ready = await mark.begin()
      const from = await mark.rest()
      await page.mouse.wheel(0, 200)
      const scrolled = await mark.until("a scroll while marking", async () => (await mark.top()) > from)
      await mark.rest()
      await mark.drag([[box.x + 60, box.y + 160], [box.x + 160, box.y + 170], [box.x + 260, box.y + 300]])
      check(`${name}: Mark up draws on it, and it still scrolls`, ready && scrolled && (await mark.until("a mark", async () => (await mark.spots()).length === 1)))
      await shoot("3-marked")
      await button(page, "Stop marking").click()
    } else check(`${name}: without https the browser cannot take pictures, so Mark up is not offered`, (await button(page, "Mark up this page").count()) === 0)

    const short = `${hostname().split(".")[0]?.toLowerCase()}.local`
    await go(`${short}:${shop.port}`)
    const byName = await shows(`#host:text-is('${short}:${shop.port}')`)
    const who = await byName?.evaluate(() => fetch("/me").then((r) => r.text()))
    if (process.platform === "darwin" || byName) check(`${name}: a .local name opens at an address and with cookies of its own`, byName !== null && (shares || new URL(byName.url()).origin !== origin) && who === "nobody", byName ? [byName.url(), origin, who] : await says())
    await go(`${lan}:${shop.port}/me`)
    check(`${name}: and the first address kept its login`, (await shows("text=owner")) !== null)
    await go(`${lan}:${shop.port}/away`)
    await Bun.sleep(1500)
    const led = page.frames().filter((f) => f.url().startsWith(origin) && f.url().includes("/latest"))
    check(`${name}: a redirect to the metadata address is not fetched by Rove`, led.length === 0, led.map((f) => f.url()))
  }

  await go(`https://${lan}:${safe.port}`)
  await opens("https with a certificate of its own opens", "#name:text('SAFE')")
  await vite.write("src/word.js", 'export const word = "first"\n')
  await go(`${lan}:${vite.port}`)
  const live = await opens("a Vite page on the network address opens", "#word:text('first')")
  if (live) {
    await live.waitForFunction(() => document.querySelector("#who")?.textContent !== "")
    const born = await live.evaluate(() => Reflect.get(window, "born") as number)
    await vite.write("src/word.js", 'export const word = "second"\n')
    const updated = await until(async () => (await live.locator("#word").textContent()) === "second")
    check(`${name}: hot reload lands without a reload`, updated && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  }

  const [w, x, y, z] = lan.split(".").map(Number) as [number, number, number, number]
  for (const spelled of [lan, String(((w * 256 + x) * 256 + y) * 256 + z), `0x${w.toString(16)}.${x}.${y}.${z}`]) {
    await go(`http://${spelled}:${rovePort}/`)
    check(`${name}: Rove's own port stays closed as ${spelled}`, await until(async () => /belongs to Rove|is Rove itself/.test(await says())), await says())
  }
  await shoot("4-own-port")
  for (const refused of ["http://169.254.169.254/latest", "http://example.com/"]) {
    await go(refused)
    check(`${name}: ${refused} is not opened through Rove`, await until(async () => (await says()).includes("Only https pages open here")), await says())
  }
  await context.close()

  const phone = await (browser as Browser).newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 })
  await phone.addInitScript(
    ([id, target]) => {
      if (window !== window.top) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [{ id: "t1", urls: [target], at: 0 }] }], weights: {} } }))
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
    },
    [task, `http://${lan}:${shop.port}/`] as const,
  )
  const small = await phone.newPage()
  await small.goto(url)
  await small.locator(`[data-row='${task}']`).filter({ visible: true }).first().click({ timeout: 90_000 })
  const there = await until(async () => {
    for (const frame of small.frames().slice(1)) if (await frame.locator("#name:text('SHOP')").first().isVisible()) return true
    return false
  })
  check(`${name}: it opens at phone width`, there)
  if (SHOTS) await small.screenshot({ path: join(SHOTS, `${name.replaceAll(" ", "-")}-5-phone.png`), animations: "disabled" })
  await phone.close()
}

async function serve() {
  const [typed, linked, kept] = [plainSite("TYPED"), plainSite("LINKED"), plainSite("KEPT")]
  const [shop, safe] = [lanSite(lan, "SHOP"), lanSite(lan, "SAFE", root)]
  const vite = await viteSite(root, lan)
  for (const site of [typed, linked, kept, shop, safe, vite]) stops.push(site.stop)
  return { typed, linked, kept, shop, safe, vite }
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const port = await freePort()
  const domain = await httpsFront(root, port, 60)
  stops.push(domain.stop)
  const sites = await serve()
  const token = async () => (await readFile(join((home as Home).home, ".rove", "bridge", "token"), "utf8")).trim()
  const only = process.env.ROVE_LAN_ONLY?.split(",")
  const run = async (name: string, proxy: { server: string; bypass?: string } | undefined, url: (at: Bridge) => string | Promise<string>, args: Parameters<typeof startBridge>, shares = false) => {
    if (only && !only.includes(name)) return
    bridge = await startBridge(...args)
    browser = await kind.launch({ ...(proxy ? { proxy } : {}), args: kind === chromium ? ["--ignore-certificate-errors"] : [] })
    await walk({ name, url: await url(bridge), rovePort: port, task, shares }, sites).catch((err: Error) => check(`${name}: finished`, false, err.message.split("\n")[0]))
    await browser.close()
    await stopBridge(bridge)
    bridge = null
  }
  await run("plain name", undefined, async () => `http://${lan}:${port}/#token=${await token()}`, [home, port, undefined, "0.0.0.0"])
  await run("own domain", { server: domain.proxy }, async () => `https://rove.example.com/#token=${await token()}`, [home, port, undefined, undefined, ["--public-host", "rove.example.com", "--preview-host", "preview-*.example.com"]])
  await run("one name", { server: domain.proxy }, async () => `https://rove.example.com/#token=${await token()}`, [home, port, undefined, undefined, ["--public-host", "rove.example.com"]], true)
  if (!only || only.includes("relay")) {
    const relayRoot = await mkdtemp(join(root, "relay-"))
    const relayPort = await localRelay(root)
    const previewPort = await localWorker("rove-preview", "rove-preview/public", root)
    const names = await httpsFront(relayRoot, previewPort)
    stops.push(names.stop)
    await run("relay", { server: names.proxy, bypass: "127.0.0.1,localhost" }, (at) => at.url, [home, port, `http://127.0.0.1:${relayPort}`, undefined, ["--relay-preview-host", RELAY_NAMES]])
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  clearTimeout(late)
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
console.log("preview lan: all steps passed")
process.exit(0)
