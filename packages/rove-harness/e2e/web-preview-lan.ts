import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay, localWorker } from "./away/relay.ts"
import { watchBusy } from "./crash/busy-with.ts"
import { dumpingNow, saidWhy } from "./crash/why-stuck.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { markColor, marksIn } from "./markup/picture.ts"
import { askedIn, freshFrom, refuseCapture, sentTo } from "./markup/sent.ts"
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
let stage = "starting"
let busy: (() => Promise<string>) | null = null
const late = setTimeout(() => {
  console.error(`✗ the walk took over eight minutes, while: ${stage}; bridge ${bridge?.proc.pid} exit ${bridge?.proc.exitCode} ${bridge?.proc.signalCode}`)
  bridge?.proc.kill("SIGKILL")
  setTimeout(() => process.exit(1), 1000)
}, 480_000)

interface Setup {
  readonly name: string
  readonly url: string
  readonly rovePort: number
  readonly task: string
  readonly shares?: boolean
}

async function walk({ name, url, rovePort, task, shares = false }: Setup, sites: Awaited<ReturnType<typeof serve>>): Promise<void> {
  const { typed, linked, kept, shop, safe, rounder, vite } = sites
  const context = await (browser as Browser).newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 900 },
    ...(SHOTS ? { recordVideo: { dir: join(SHOTS, "video"), size: { width: 1440, height: 900 } } } : {}),
  })
  await context.addInitScript(openShadows)
  await context.addInitScript(refuseCapture)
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
  busy = await watchBusy(page)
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
  const held = () => Promise.all(page.frames().slice(1).map(async (f) => `${f.url().slice(-70)} | ${await f.evaluate(() => document.body?.innerText.slice(0, 40) ?? "").catch(() => "?")}`))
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
    check(`${name}: ${what}`, frame !== null, frame ? detail : [await says(), await bar.inputValue(), ...(await held())])
    return frame
  }

  await opens("a restored localhost tab opens by itself", "#secret:text('KEPT')")
  await shoot("1-restored")
  await go(`localhost:${typed.port}`)
  await opens("localhost typed in the bar opens", "#secret:text('TYPED')")
  api(home as Home, ["panel-show", "--task-id", task, "--view", "browser", "--url", `http://localhost:${linked.port}/`])
  await opens("localhost opened by an agent opens by itself", "#secret:text('LINKED')")

  await page.waitForTimeout(1500)
  const quick = [["TYPED", typed.port], ["KEPT", kept.port]] as const
  const lost: string[] = []
  for (let i = 0; i < 10; i++) {
    const [[, before], [word, port]] = i % 2 ? [quick[0], quick[1]] : [quick[1], quick[0]]
    await go(`localhost:${before}`)
    await Bun.sleep(i * 25)
    await go(`localhost:${port}`)
    if (!(await shows(`#secret:text('${word}')`))) lost.push(`${word} after ${i * 25} ms: ${(await held()).join("; ")}`)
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
    {
      await page.getByRole("tab", { name: "Chat", exact: true }).first().click()
      const mark = tools({ page, bar: page, frame: async () => added, box: async () => box })
      const ready = await mark.begin()
      const from = await mark.rest()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.wheel(0, 200)
      const scrolled = await mark.until("a scroll while marking", async () => (await mark.top()) > from)
      await mark.rest()
      await mark.drag([[box.x + 60, box.y + 160], [box.x + 160, box.y + 170], [box.x + 260, box.y + 300]])
      check(`${name}: Mark up draws on it, and it still scrolls`, ready && scrolled && (await mark.until("a mark", async () => (await mark.spots()).length === 1)))
      await shoot("3-marked")
      const color = await markColor(page)
      const before = await sentTo((home as Home).home)
      await button(page, "Add to chat").click()
      const pictures: Buffer[] = []
      await until(async () => pictures.push(...(await freshFrom((home as Home).home, before))) > 0)
      const [sent] = await Promise.all(pictures.map((png) => marksIn(page, png, color)))
      const [logo] = await Promise.all(pictures.map((png) => marksIn(page, png, "rgb(10, 125, 79)")))
      check(`${name}: the picture holds the page's own image`, (logo?.marked ?? 0) >= 1500, logo)
      const boxed = page.locator("[data-composer] img").filter({ visible: true })
      check(`${name}: Add to chat puts the picture in the message box and never asks to share the screen`, pictures.length === 1 && (sent?.marked ?? 0) > 80 && (await until(async () => (await boxed.count()) > 0)) && (await askedIn(page)) === 0, [sent, await boxed.count(), await askedIn(page), await says()])
      if (SHOTS && pictures[0]) await writeFile(join(SHOTS, `${name.replaceAll(" ", "-")}-3-sent.png`), pictures[0])
      await shoot("3-in-the-box")
    }

    const short = `${hostname().split(".")[0]?.toLowerCase()}.local`
    await go(`${short}:${shop.port}`)
    const byName = await shows(`#host:text-is('${short}:${shop.port}')`)
    const who = await byName?.evaluate(() => fetch("/me").then((r) => r.text()))
    if (process.platform === "darwin" || byName) check(`${name}: a .local name opens at an address and with cookies of its own`, byName !== null && (shares || new URL(byName.url()).origin !== origin) && who === "nobody", byName ? [byName.url(), origin, who] : [await bar.inputValue(), ...(await held())])
    await go(`${lan}:${shop.port}/me`)
    check(`${name}: and the first address kept its login`, (await shows("text=owner")) !== null)
    const at = `${lan}:${shop.port}`
    const back = panel.getByRole("button", { name: "Back", exact: true })
    const bars = (want: string) => until(async () => (await bar.inputValue()).replace(/^https?:\/\//, "").startsWith(want))
    let nth = 0
    const press = async (href: string, more: Record<string, string> = {}) => {
      const fresh = `/next?n=${++nth}`
      await go(`${at}${fresh}`)
      const inner = () => page.frames().find((f) => f.url().endsWith(fresh) && !f.url().includes("/__rove/"))
      await until(async () => inner() !== undefined)
      const here = inner() as Frame
      await here.locator("#next").waitFor()
      await here.evaluate(
        ([href, more]) => {
          const link = Object.assign(document.createElement("a"), { href, id: "out", textContent: "Out" }, more)
          document.body.prepend(link)
        },
        [href, more] as const,
      )
      await here.locator("#out").click()
    }
    const other = `http://localhost:${typed.port}/`
    await go(`${at}/`)
    await now("/")
    await go(`${at}/to?to=${encodeURIComponent(other)}`)
    check(`${name}: a redirect to another port takes the tab along`, (await shows("#secret:text('TYPED')")) !== null && (await bars(`localhost:${typed.port}`)), [await bar.inputValue(), await says()])
    await back.click()
    check(`${name}: and Back goes to the page before, not into the redirect`, (await shows("#at:text-is('/')")) !== null && (await bars(at)), await bar.inputValue())
    await go(`${at}/to?to=${encodeURIComponent(`https://${lan}:${safe.port}/in`)}`)
    check(`${name}: so does one from http to https`, (await shows("#name:text('SAFE')")) !== null && (await bars(`${lan}:${safe.port}/in`)), [await bar.inputValue(), await says()])
    await press(other)
    check(`${name}: so does a link`, (await shows("#secret:text('TYPED')")) !== null && (await bars(`localhost:${typed.port}`)), [await bar.inputValue(), await says()])
    await back.click()
    check(`${name}: and Back returns to the page with the link`, (await shows("#at:text-is('/next')")) !== null && (await bars(`${at}/next`)), await bar.inputValue())
    if (!shares) {
      await (await now("/next")).evaluate((to) => void (location.href = to), other)
      check(`${name}: so does a script`, (await shows("#secret:text('TYPED')")) !== null && (await bars(`localhost:${typed.port}`)), [await bar.inputValue(), await says()])
    }
    const tabs = page.locator("[data-block-tab^='page:'] [role='tab']")
    const count = await tabs.count()
    await press(`http://localhost:${linked.port}/`, { target: "_blank" })
    check(`${name}: a link for a new tab opens one here`, (await shows("#secret:text('LINKED')")) !== null && (await until(async () => (await tabs.count()) === count + 1)), await tabs.count())
    const outside = "https://example.com/docs"
    const framesIt = () => until(async () => (await panel.locator("iframe").filter({ visible: true }).first().getAttribute("src")) === outside)
    await press(outside)
    check(`${name}: a link to a public https page takes the tab there, as typing it does`, (await bars("example.com/docs")) && (await framesIt()), [await bar.inputValue(), await says()])
    await back.click()
    check(`${name}: and Back returns from it`, (await shows("#at:text-is('/next')")) !== null && (await bars(`${at}/next`)), await bar.inputValue())
    await go(`${at}/to?to=${encodeURIComponent(outside)}`)
    check(`${name}: so does a redirect to one`, (await bars("example.com/docs")) && (await framesIt()), [await bar.inputValue(), await says()])
    await press("https://github.com/")
    const outward = panel.locator("[data-browser-error] a")
    check(`${name}: a site that refuses to be framed says so, with a way to open it outside`, (await bars("github.com")) && (await until(async () => (await outward.getAttribute("href")) === "https://github.com/")), [await bar.inputValue(), await says()])
    await press("http://example.com/docs")
    const note = panel.locator("[data-browser-out]")
    const offers = async (href: string, what = panel) => (await what.getByRole("link", { name: "Open externally" }).first().getAttribute("href")) === href
    check(`${name}: a link to a public http address is named above the page, which stays`, (await until(async () => (await note.innerText()).includes("example.com/docs"))) && (await offers("http://example.com/docs", note)) && (await shows("#at:text-is('/next')")) !== null, await says())
    await shoot("6-public-link")
    await go(`${at}/away`)
    check(`${name}: a redirect to the metadata address is named and not fetched`, (await until(async () => (await says()).includes("169.254.169.254/latest"))) && (await offers("http://169.254.169.254/latest?from=SHOP")) && !page.frames().some((f) => f.url().includes("/latest")), await says())
    await shoot("7-refused-redirect")
    await go(`${at}/to?to=${encodeURIComponent(`http://${short}:${rovePort}/`)}`)
    check(`${name}: a redirect to Rove's own port stays closed`, byName === null || (await until(async () => /belongs to Rove|is Rove itself/.test(await says()))), await says())
    shop.round.to = `http://localhost:${rounder.port}/round`
    rounder.round.to = `http://${at}/round`
    await go(`${at}/round`)
    check(`${name}: two pages that redirect to each other are stopped`, await until(async () => (await says()).includes("keeps sending this tab on"), 40_000), await says())
  }

  await go(`https://${lan}:${safe.port}`)
  await opens("https with a certificate of its own opens", "#name:text('SAFE')")
  await vite.write("src/word.js", 'export const word = "first"\n')
  await until(async () => (await (await fetch(`http://${lan}:${vite.port}/src/word.js`)).text()).includes("first"))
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
  const phoneBar = small.locator("input.browser-url").filter({ visible: true }).first()
  await phoneBar.fill(`http://${lan}:${shop.port}/away`)
  await phoneBar.press("Enter")
  const card = small.locator("[data-browser-error]").filter({ visible: true }).first()
  check(`${name}: a refused redirect is named at phone width`, await until(async () => (await card.innerText()).includes("169.254.169.254")))
  if (SHOTS) await small.screenshot({ path: join(SHOTS, `${name.replaceAll(" ", "-")}-8-phone-redirect.png`), animations: "disabled" })
  await phone.close()
}

async function serve() {
  const [typed, linked, kept] = [plainSite("TYPED"), plainSite("LINKED"), plainSite("KEPT")]
  const [shop, safe, rounder] = [lanSite(lan, "SHOP"), lanSite(lan, "SAFE", root), lanSite("127.0.0.1", "ROUND")]
  const vite = await viteSite(root, lan)
  for (const site of [typed, linked, kept, shop, safe, rounder, vite]) stops.push(site.stop)
  return { typed, linked, kept, shop, safe, rounder, vite }
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version, undefined, `node ${join(import.meta.dirname, "away/claude.mjs")}`)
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
    stage = `${name}: starting Rove`
    bridge = await startBridge(...args)
    stage = `${name}: walking`
    const dumping = dumpingNow()
    browser = await kind.launch({ ...(proxy ? { proxy } : {}), args: kind === chromium ? ["--ignore-certificate-errors"] : [] })
    await walk({ name, url: await url(bridge), rovePort: port, task, shares }, sites).catch(async (err: Error) => {
      const why = await saidWhy(err, browser, dumping)
      check(`${name}: finished`, false, `${why}; the page is in: ${await busy?.()}`)
    })
    stage = `${name}: closing the browser`
    await browser.close()
    stage = `${name}: stopping Rove`
    await stopBridge(bridge)
    bridge = null
  }
  await run("plain name", undefined, async () => `http://${lan}:${port}/#token=${await token()}`, [home, port, undefined, "0.0.0.0"])
  await run("own domain", { server: domain.proxy }, async () => `https://rove.example.com/#token=${await token()}`, [home, port, undefined, undefined, ["--public-host", "rove.example.com", "--preview-host", "preview-*.example.com"]])
  await run("one name", { server: domain.proxy }, async () => `https://rove.example.com/#token=${await token()}`, [home, port, undefined, undefined, ["--public-host", "rove.example.com"]], true)
  if (!only || only.includes("relay")) {
    const relayRoot = await mkdtemp(join(root, "relay-"))
    stage = "starting the relay"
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
