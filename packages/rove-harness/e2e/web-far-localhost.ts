import { execFileSync, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay, localWorker } from "./away/relay.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { done, plan, step } from "./steps.ts"
import { type Home, api, rove, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

if (!process.env.ROVE_WALK_BRIDGE) {
  console.error("This walk needs two computers: on a throwaway Linux, run e2e/far/setup.sh and set ROVE_WALK_BRIDGE to e2e/far/bridge.sh")
  process.exit(1)
}
const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const RELAY = process.env.ROVE_FAR_RELAY === "1"
const PAIRED = process.env.ROVE_FAR_PAIR === "1"
const FAR_NET = PAIRED ? [] : ["/srv/nsx", "--net=/run/netns/farnet"]
const NAS = "10.77.0.5"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ask: () => Promise<boolean>, ms = 30_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask().catch(() => false)) return true
  return false
}

function site(name: string, port: number, net: readonly string[], address = "127.0.0.1") {
  const [cmd = "bun", ...args] = [...net, process.execPath, join(import.meta.dirname, "far/site.ts"), name, String(port), address]
  const proc = spawn(cmd, args, { stdio: "ignore" })
  return () => new Promise<void>((over) => proc.once("exit", () => over()) && proc.kill())
}

const hub = (home: Home, args: readonly string[]): unknown => {
  const inside = ["/srv/nsx", "--mount=/proc/HUB/ns/mnt", "--uts=/proc/HUB/ns/uts", "env", "-C", home.root, "/srv/hubbin/rove", ...args]
  const pid = execFileSync("cat", ["/srv/ctl/hubpid"], { encoding: "utf8" }).trim()
  const [cmd = "", ...rest] = inside.map((part) => part.replace("HUB", pid))
  const env = { ...home.env, PATH: `/srv/hubbin:${home.env.PATH}`, ROVE_MACHINE_TRANSPORT: "stdio" }
  return JSON.parse(execFileSync(cmd, rest, { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }))
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null
const port = await freePort()
const stops = new Map<string, () => Promise<void>>()
const url = `http://localhost:${port}/`

async function open(task: string, phone: boolean) {
  const at = (bridge as Bridge).url
  const context = await (browser as Browser).newContext({ ignoreHTTPSErrors: true, ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } }) })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on("pageerror", (err) => check(`no page error (${err.message.split("\n")[0]})`, /access control checks|ResizeObserver/.test(err.message)))
  await page.addInitScript(
    ([id, rove]) => {
      if (window === window.top && location.origin === rove) localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
    },
    [task, new URL(at).origin] as const,
  )
  await page.goto(at)
  const pick = (id: string) => page.locator(`[data-row='${id}']`).filter({ visible: true }).first().click({ timeout: 90_000 })
  const from = Date.now()
  await pick(task)
  console.log(`the session was listed after ${Date.now() - from} ms`)
  const framed = async (title: string, ms = 40_000): Promise<Frame> => {
    let found: Frame | undefined
    await until(async () => {
      for (const frame of page.frames().slice(1)) if ((await frame.locator("h1").textContent({ timeout: 200 }).catch(() => "")) === title) found = frame
      return found !== undefined
    }, ms)
    if (found) return found
    throw new Error(`no frame shows ${title}; the panel says ${JSON.stringify((await page.locator("body").innerText()).slice(-400))}`)
  }
  const says = (words: RegExp, ms = 40_000) => until(() => page.getByText(words).filter({ visible: true }).first().isVisible(), ms)
  const shoot = async (name: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${RELAY ? "relay-" : ""}${name}-${phone ? "phone" : "desktop"}.png`) })
  }
  return { context, page, pick, framed, says, shoot }
}

const address = (page: Page) => page.locator("[data-kind='browser'] input").filter({ visible: true }).first()

async function works(name: string, frame: Frame, was: string): Promise<void> {
  const said = await frame.evaluate(async (port) => {
    const text = (path: string, init?: RequestInit) => fetch(path, init).then((r) => r.text(), (e: Error) => e.name)
    const was = await text("/me")
    await text("/login", { method: "POST" })
    const big = new Uint8Array(await (await fetch("/big.bin")).arrayBuffer())
    return { was, now: await text("/me"), color: getComputedStyle(document.querySelector("h1") as Element).color, data: await text("/data.json"), named: await text(`http://localhost:${port}/data.json`), big: big.length === 20_000_000 && big[19_999_999] === 7 }
  }, port)
  check(`${name}: styles, requests, a cookie login and a large file work`, said.was === was && said.now === "owner" && said.color === "rgb(138, 59, 18)" && said.data.includes("FAR") && said.big, said)
  check(`${name}: a request to localhost by name reaches the same computer`, said.named.includes("FAR"), said.named)
  await alive(name, frame)
}

async function alive(name: string, frame: Frame, site = "FAR"): Promise<void> {
  const orders = async () => Number(await frame.locator("#orders").textContent())
  check(`${name}: the page's socket is open`, await until(async () => (await frame.locator("#socket").textContent()) === `${site}:hi`))
  const before = await orders()
  check(`${name}: its event stream runs`, await until(async () => (await orders()) > before))
}

const cutLink = async () => {
  await writeFile("/srv/ctl/down", "")
  for (const name of ["daemon relay", "/srv/farbin/carry.mjs"]) spawn("pkill", ["-f", name])
  await Bun.sleep(500)
}
const mendLink = () => rm("/srv/ctl/down", { force: true })

async function stopped(name: string, look: Awaited<ReturnType<typeof open>>): Promise<void> {
  await stops.get("FAR")?.()
  check(`${name}: a stopped server is named with its computer`, await look.says(new RegExp(`Nothing answers at localhost:${port} on deck`)))
  await look.shoot("closed")
  stops.set("FAR", site("FAR", port, FAR_NET))
  await alive(`${name}, server back`, await look.framed("FAR"))
}

async function desktop(far: string, other: string, linked: string): Promise<void> {
  const h = home as Home
  const look = await open(far, false)
  const { page, framed, shoot } = look
  await until(async () => (api(h, ["viewers", "--task-id", far]) as { viewers: unknown[] }).viewers.length > 0)
  const reply = api(h, ["panel-show", "--task-id", far, "--view", "browser", "--url", url]) as { shown: number; url: object }
  check("the far session is told its page can be shown", reply.shown === 1 && JSON.stringify(reply.url) === '{"reachable":true,"frameable":true,"via":"proxy"}', reply)
  const frame = await framed("FAR")
  check("panel-show on the far computer opens its page here", true)
  check("the bar says which computer it is on", (await page.locator("[data-browser-machine]").filter({ visible: true }).innerText()).trim() === "deck")
  await works("desktop", frame, "nobody")
  await shoot("open")

  await frame.locator("#next").click()
  await framed("FAR orders")
  check("the bar follows a link", await until(async () => (await address(page).inputValue()).endsWith("/next")), await address(page).inputValue())
  await page.locator("[data-kind='browser']").getByRole("button", { name: "Back" }).filter({ visible: true }).click()
  await framed("FAR")
  check("Back returns", true)
  await page.reload()
  await look.pick(far)
  const again = await framed("FAR")
  check("the page and its login are back after a reload of Rove", (await again.evaluate(() => fetch("/me").then((r) => r.text()))) === "owner")

  await look.pick(other)
  await page.waitForTimeout(1000)
  api(h, ["panel-show", "--task-id", far, "--view", "browser", "--url", `${url}next`])
  await page.waitForTimeout(2000)
  check("a page shown for one session leaves the session being looked at alone", !(await page.getByText("FAR orders").count()) && page.frames().every((f) => !f.url().endsWith("/next")))
  await look.pick(far)
  await framed("FAR orders")
  check("and is there when its session is opened", true)

  hub(h, ["api", "panel-show", "--task-id", linked, "--view", "browser", "--url", url])
  await look.pick(linked)
  const files = await framed("FAR")
  check("a session with its agent here and its files there shows the page from there", true)
  const mark = await files.evaluate(() => Reflect.set(window, "kept", "yes"))
  await cutLink()
  check("a lost computer is named above the page", await look.says(/deck isn't connected/))
  await shoot("away")
  check("the page stays", mark && (await files.evaluate(() => Reflect.get(window, "kept"))) === "yes")
  await mendLink()
  check("the note goes once the computer is back", await until(async () => !(await page.getByText(/deck isn't connected/).filter({ visible: true }).count()), 60_000))
  await alive("after the cut, same page", files)
  check("without a reload", (await files.evaluate(() => Reflect.get(window, "kept"))) === "yes")

  await stopped("desktop", look)

  let was: Frame | undefined
  for (const host of [NAS, "nas.local"]) {
    await address(page).fill(`${host}:${port}`)
    await address(page).press("Enter")
    await until(async () => was === undefined || was.isDetached())
    const nas = await framed("NAS")
    was = nas
    check(`${host} opens from the network of the session's computer`, (await nas.evaluate(() => fetch("/me").then((r) => r.text()))) === "nobody")
    await nas.evaluate(() => fetch("/login"))
    await alive(host, nas, "NAS")
  }
  await shoot("network")
  await look.context.close()
}

async function phone(far: string): Promise<void> {
  const look = await open(far, true)
  await address(look.page).fill(`localhost:${port}`)
  await address(look.page).press("Enter")
  await works("phone", await look.framed("FAR"), RELAY ? "nobody" : "owner")
  check("phone: the bar says which computer it is on", (await look.page.locator("[data-browser-machine]").filter({ visible: true }).innerText()).trim() === "deck")
  await look.shoot("open")
  await stopped("phone", look)
  await look.context.close()
}

async function paired(far: string): Promise<void> {
  const h = home as Home
  const look = await open(far, false)
  await look.page.waitForTimeout(1500)
  api(h, ["panel-show", "--task-id", far, "--view", "browser", "--url", url])
  await works("paired", await look.framed("FAR"), "nobody")
  await look.shoot("paired")
  rove(h, ["machine", "inbound", "deny", "terminals"])
  await look.page.locator("[data-kind='browser']").getByRole("button", { name: "Reload" }).filter({ visible: true }).click()
  check("a computer that closed its terminals gives no page, and the panel says so", await look.says(/doesn't let paired computers reach its ports/))
  await look.shoot("barred")
  rove(h, ["machine", "inbound", "allow", "terminals"])
  await look.framed("FAR")
  check("and the page is back once it allows them", true)
  await stopped("paired", look)
  await look.context.close()
}

async function apart(here: string, far: string): Promise<void> {
  const look = await open(here, false)
  hub(home as Home, ["api", "panel-show", "--task-id", here, "--view", "browser", "--url", url])
  const mine = await look.framed("HUB")
  check("a session here on the same port shows this computer's page", true)
  check("without the login made on the other computer's", (await mine.evaluate(() => fetch("/me").then((r) => r.text()))) === "nobody")
  await look.pick(far)
  api(home as Home, ["panel-show", "--task-id", far, "--view", "browser", "--url", url])
  const theirs = await look.framed("FAR")
  check("and the two pages have an address each", new URL(mine.url()).origin !== new URL(theirs.url()).origin, [mine.url(), theirs.url()])
  await look.context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const [far, other] = ["Fix login redirect loop", "Add rate limiting to /auth"].map((title) => tasks.find((t) => t.title === title)?.id as string) as [string, string]
  stops.set("FAR", site("FAR", port, FAR_NET))
  if (!PAIRED) stops.set("HUB", site("HUB", port, []))
  if (!PAIRED) stops.set("NAS", site("NAS", port, FAR_NET, NAS))
  const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
  if (RELAY) {
    const [relayPort, previewPort] = await Promise.all([localRelay(root), localWorker("rove-preview", "rove-preview/public", root)])
    front = await httpsFront(root, previewPort)
    bridge = await startBridge(home, undefined, `http://127.0.0.1:${relayPort}`, undefined, ["--relay-preview-host", "*.previews.example.net"])
    browser = await kind.launch({ proxy: { server: front.proxy, bypass: "127.0.0.1,localhost" }, args: kind === chromium ? ["--ignore-certificate-errors"] : [] })
  } else {
    if (PAIRED) Object.assign(home.env, { ROVE_FAR_PAIRED: `http://127.0.0.1:${await localRelay(root)}` })
    bridge = await startBridge(home)
    browser = await kind.launch()
  }
  const steps: [string, () => Promise<void>][] = PAIRED ? [["paired", () => paired(far)]] : [["phone", () => phone(far)]]
  if (!RELAY && !PAIRED) {
    const repo = join(root, "acme-web")
    const { taskId: linked } = hub(home, ["api", "add", "--machine", "deck", "--repo", repo, "--title", "Agent here", "--command", "bash --norc --noprofile -i", "--start"]) as { taskId: string }
    const local = join("/tmp", "hub-only")
    execFileSync("/srv/nsx", [`--mount=/proc/${(await readFile("/srv/ctl/hubpid", "utf8")).trim()}/ns/mnt`, "git", "init", "-q", local])
    const { taskId: here } = hub(home, ["api", "add", "--repo", local, "--title", "All here", "--command", "bash --norc --noprofile -i", "--start", "--no-parent"]) as { taskId: string }
    steps.unshift(["desktop", () => desktop(far, other, linked)], ["apart", () => apart(here, far)])
  }
  plan(steps.length)
  for (const [name, run] of steps) {
    await run().then(done, async (err: Error) => {
      check(`${name}: ${err.message.split("\n").slice(0, 3).join(" ")}`, false)
      const there = home?.home ?? ""
      for (const [file, words] of [[`${there}/.rove/daemon.log`, "machine-relay"], [`/srv/hub${there}/.rove/client.log`, "machines"], [`/srv/hub${there}/.rove/daemon.log`, "machine"]] as const) {
        const lines = (await readFile(file, "utf8").catch(() => "no log")).split("\n").filter((line) => line.includes(words))
        console.log(`${file.startsWith("/srv") ? "hub" : "far"} ${words}:\n${lines.slice(-12).join("\n") || "nothing"}`)
      }
      const page = browser?.contexts().at(-1)?.pages().at(-1)
      if (SHOTS && page) await page.screenshot({ path: join(SHOTS, `failed-${name}.png`) }).catch(() => {})
    })
    await mendLink()
    for (const context of browser.contexts()) await context.close()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  for (const stop of stops.values()) await stop()
  if (home) stopHome(home)
  front?.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
