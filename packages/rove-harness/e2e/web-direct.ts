import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserType, type Page, chromium, firefox, webkit } from "@playwright/test"
import { addDevice } from "../../rove-bridge/src/auth/auth.ts"
import { type AwayHome, say, seedAway, stopHome } from "./away/fixture.ts"
import { chatCount, chatShows, send, typedCount, until } from "./away/harness.ts"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { A, go } from "./away/steps.ts"
import { narrowNet } from "./direct/narrow-net.ts"
import { httpsFront } from "./preview-origin/https-front.ts"
import { mediaSite } from "./preview-origin/media-site.ts"
import { matching, step } from "./steps.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const ROVE = "https://rove.example.com"
const SHOTS = process.env.ROVE_DIRECT_SHOTS
const FAR_MS = 20
const VPN_MTU = 1280
const PASS_KEPT_MS = 60_000
const KINDS: readonly (readonly [string, BrowserType])[] = [
  ["chromium", chromium],
  ["webkit", webkit],
  ["firefox", firefox],
]
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}

function muteSwitch(): void {
  const state = { mute: false, made: 0 }
  Reflect.set(window, "__direct", state)
  const proto = RTCDataChannel.prototype
  const sending = proto.send
  proto.send = function (data: never) {
    if (!state.mute) sending.call(this, data)
  }
  const hearing = Object.getOwnPropertyDescriptor(proto, "onmessage") as PropertyDescriptor
  Object.defineProperty(proto, "onmessage", {
    configurable: true,
    get: hearing.get,
    set(fn: ((ev: MessageEvent) => void) | null) {
      if (fn) state.made++
      hearing.set?.call(this, fn && ((ev: MessageEvent) => void (state.mute || fn(ev))))
    },
  })
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let a: AwayHome | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let front: Awaited<ReturnType<typeof httpsFront>> | null = null

async function open(on: Browser, token: string, phone = false) {
  const context = await on.newContext({
    ignoreHTTPSErrors: true,
    locale: "en-US",
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  })
  await context.addInitScript(muteSwitch)
  await context.addInitScript(
    (ids) => {
      const put = (key: string, value: unknown) => localStorage.getItem(key) ?? localStorage.setItem(key, JSON.stringify(value))
      put("rove.web.phoneView", Object.fromEntries(ids.map((id) => [`${id}::tab-1`, "chat"])))
      put("rove.web.panels", Object.fromEntries(ids.map((id) => [id, { columns: [{ kind: "chat" }] }])))
      put("rove.web.panelOpen", 1)
    },
    [...(a as AwayHome).chats.values()].map((c) => c.taskId),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const sockets = new Set<unknown>()
  page.on("websocket", (ws) => {
    if (!ws.url().endsWith("/ws")) return
    sockets.add(ws)
    ws.on("close", () => sockets.delete(ws))
  })
  const rtc: number[] = []
  page.on("response", (r) => void (r.url().endsWith("/rtc") && rtc.push(r.status())))
  const direct = (ms = 15_000) => until(async () => sockets.size === 0 && (rtc.at(-1) ?? 0) === 200, ms, 20)
  const onAddress = (ms = 15_000) => until(async () => sockets.size > 0, ms, 10)
  const mute = (on: boolean) => page.evaluate((v) => void (Reflect.get(window, "__direct").mute = v), on)
  const online = () => page.evaluate(() => void window.dispatchEvent(new Event("online")))
  return { context, page, rtc, direct, onAddress, mute, online, load: () => page.goto(`${ROVE}/#token=${token}`) }
}

async function settings(page: Page, shot?: string): Promise<string> {
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: /^Settings/ }).filter({ visible: true }).first().click()
  await page.locator('[data-section="about"]').filter({ visible: true }).first().click()
  const row = page.getByText(/connected directly|through the web address/).first()
  await row.waitFor()
  if (shot && SHOTS) {
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${shot}.png`), animations: "disabled" })
  }
  return row.innerText()
}

async function walk(name: string, on: Browser, w: AwayHome, token: string): Promise<void> {
  const chat = w.chats.get(A)
  if (!chat) throw new Error("no seeded chat")
  const one = await open(on, token)
  await one.load()
  await one.onAddress()
  const at = Date.now()
  check(`${name}: the page starts on its address and goes direct by itself`, await one.direct(), `${Date.now() - at} ms after its first socket`)
  await go(one.page, A)
  await chatShows(one.page, `First answer in ${A}`)

  const hi = `hello from ${name}`
  await send(one.page, hi)
  await until(async () => (await typedCount(chat, hi)) >= 1)
  check(`${name}: a message sent over the direct line arrives once`, (await typedCount(chat, hi)) === 1 && (await one.direct(500)))

  const words = Array.from({ length: 40 }, (_, i) => `${name}-part-${String(i).padStart(2, "0")}`)
  let cutAt = 0
  let backAfter = 0
  const talking = (async () => {
    for (const [i, word] of words.entries()) {
      await say(chat, "assistant", word)
      if (i === 12) {
        await one.mute(true)
        cutAt = Date.now()
        void one.onAddress().then(() => {
          backAfter = Date.now() - cutAt
        })
      }
      await Bun.sleep(100)
    }
  })()
  const late = `sent into the gap by ${name}`
  await until(async () => cutAt > 0, 10_000, 10)
  await send(one.page, late)
  await talking
  await chatShows(one.page, words.at(-1) as string)
  await until(async () => (await typedCount(chat, late)) >= 1)
  await Bun.sleep(2500)
  const counts = await Promise.all(words.map((word) => chatCount(one.page, word)))
  check(`${name}: the direct line dies mid-reply and every part still shows once`, counts.every((n) => n === 1), counts.every((n) => n === 1) ? `back on the address after ${backAfter} ms` : counts)
  check(`${name}: a message sent into that gap arrives once`, (await typedCount(chat, late)) === 1, await typedCount(chat, late))

  const tried = one.rtc.length
  await Bun.sleep(4000)
  check(`${name}: it does not keep looking while nothing changed`, one.rtc.length - tried <= 1, one.rtc.length - tried)
  await one.mute(false)
  await until(async () => {
    await one.online()
    return one.direct(1500)
  }, 30_000)
  check(`${name}: when the network comes back it goes direct again`, await one.direct(1000))

  await one.mute(true)
  const changedAt = Date.now()
  await one.online()
  await one.onAddress()
  check(`${name}: told that the network changed, it leaves a dead line at once`, Date.now() - changedAt < 2500, `${Date.now() - changedAt} ms`)
  await one.mute(false)
  await until(async () => {
    await one.online()
    return one.direct(1500)
  }, 30_000)

  check(`${name}: Settings says it is direct`, (await settings(one.page, `${name}-direct`)).includes("connected directly"))
  const toggle = one.page.getByRole("switch", { name: "Connect directly when possible" })
  await toggle.click()
  check(`${name}: turning the setting off ends the direct line`, (await one.onAddress()) && (await until(async () => (await settingsText(one.page)).includes("web address"))))
  if (SHOTS) await one.page.screenshot({ path: join(SHOTS, `${name}-off.png`), animations: "disabled" })
  const refused = await one.page.evaluate(
    async (t) => (await fetch("/rtc", { method: "POST", headers: { Authorization: `Bearer ${t}` }, body: "{}" })).status,
    token,
  )
  check(`${name}: with it off the computer refuses`, refused === 404, refused)
  await toggle.click()
  check(`${name}: turning it on goes direct without a reload`, await one.direct())
  await one.context.close()
}

const settingsText = (page: Page) => page.getByText(/connected directly|through the web address/).first().innerText()

async function signedOut(name: string, on: Browser, w: AwayHome): Promise<void> {
  const device = `phone-${name}`
  const token = addDevice(join(w.home.home, ".rove", "bridge", "devices.json"), device)
  const one = await open(on, token, true)
  await one.load()
  const went = await one.direct()
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true })
    await one.page.screenshot({ path: join(SHOTS, `${name}-phone.png`), animations: "disabled" })
  }
  const at = Date.now()
  const out = await on.newContext({ ignoreHTTPSErrors: true })
  await out.request.post(`${ROVE}/logout`, { headers: { Authorization: `Bearer ${token}`, Origin: ROVE } })
  await out.close()
  const gone = await until(async () => (await one.page.evaluate(() => localStorage.getItem("rove.bridge.token"))) === null, 5000, 20)
  check(`${name}: a device signed out elsewhere is cut off its direct line`, went && gone, `${Date.now() - at} ms`)
  const again = await one.page.evaluate(
    async (t) => (await fetch("/rtc", { method: "POST", headers: { Authorization: `Bearer ${t}` }, body: "{}" })).status,
    token,
  )
  check(`${name}: and cannot start another`, again === 401, again)
  await one.context.close()
}

async function overVpn(name: string, on: Browser, w: AwayHome, token: string): Promise<void> {
  const net = await narrowNet(VPN_MTU)
  const chat = w.chats.get(A)
  if (!chat) throw new Error("no seeded chat")
  const big = `big-${name} ${"wide 界 ".repeat(60_000)} end-${name}`
  const one = await open(on, token)
  await one.context.route("**/rtc", async (route) => {
    const res = await route.fetch()
    const { sdp } = (await res.json()) as { sdp: string }
    await route.fulfill({ response: res, json: { sdp: net.through(sdp) } })
  })
  await one.load()
  const went = await one.direct()
  await go(one.page, A)
  const text = `paste-${name} ${"x".repeat(90_000)}`
  await send(one.page, text)
  await say(chat, "assistant", big)
  await chatShows(one.page, `end-${name}`)
  const sent = await until(async () => (await typedCount(chat, `paste-${name}`, true)) === 1)
  check(`${name}: long messages both ways get through a VPN-sized network`, went && sent && (await one.direct(500)), net.seen)
  await one.context.close()
  net.close()
}

async function pageStaysOpen(name: string, on: Browser, w: AwayHome, token: string): Promise<void> {
  const chat = w.chats.get(A)
  if (!chat) throw new Error("no seeded chat")
  const site = await mediaSite("1.1")
  const one = await open(on, token)
  await one.context.addInitScript(
    ([id, url]) => {
      if (window !== window.top) return
      const tabs = [{ id: "t1", urls: [url], at: 0 }]
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs }], weights: {} } }))
    },
    [chat.taskId, `http://localhost:${site.port}/`] as const,
  )
  try {
    await one.load()
    await one.page.locator(`[data-row='${chat.taskId}']`).filter({ visible: true }).first().click()
    const shown = () => one.page.frames().find((f) => f.url().startsWith("https://preview-"))
    await until(async () => (await shown()?.locator("video").isVisible()) === true, 15_000)
    const frame = shown()
    if (!frame) throw new Error("the page did not open in the Browser")
    const went = await one.direct()
    await frame.evaluate(() => void Reflect.set(window, "typed", "kept"))
    await Bun.sleep(PASS_KEPT_MS + 5000)
    const after = await frame.evaluate(async () => {
      const video = document.querySelector("video") as HTMLVideoElement
      const played = await video.play().then(
        () => "plays",
        (err: Error) => `${err.name}, error ${video.error?.code}`,
      )
      return { typed: Reflect.get(window, "typed"), status: (await fetch("sound.wav")).status, video: played }
    })
    const ok = after.typed === "kept" && after.status === 200 && after.video === "plays"
    check(`${name}: a page in the Browser still loads a minute after the line went direct, without a reload`, went && ok, { went, ...after })
  } finally {
    await one.context.close()
    site.stop()
  }
}

async function firstScreen(name: string, on: Browser, token: string): Promise<void> {
  const times: Record<"on" | "off", number[]> = { on: [], off: [] }
  for (let i = 0; i < 6; i++)
    for (const way of ["off", "on"] as const) {
      const one = await open(on, token)
      if (way === "off") await one.context.addInitScript(() => Reflect.deleteProperty(window, "RTCPeerConnection"))
      const at = Date.now()
      await one.load()
      await one.page.getByRole("button", { name: A }).filter({ visible: true }).first().waitFor()
      times[way].push(Date.now() - at)
      await one.context.close()
    }
  const middle = (list: number[]) => list.sort((x, y) => x - y)[list.length >> 1] as number
  const [off, yes] = [middle(times.off), middle(times.on)]
  check(`${name}: the first screen is not held up`, yes - off < 150, { withoutMs: off, withMs: yes })
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  a = await seedAway(root, roveDir, version)
  a.home.env.XPC_SERVICE_NAME = "0"
  const port = await freePort()
  front = await httpsFront(root, port, FAR_MS)
  bridge = await startBridge(a.home, port, undefined, undefined, ["--public-host", "rove.example.com", "--preview-host", "preview-*.example.com"])
  const token = (await readFile(join(a.home.home, ".rove", "bridge", "token"), "utf8")).trim()
  for (const [name, kind] of matching(KINDS, process.env.ROVE_WALK_BROWSER, ([n], asked) => n === asked)) {
    browser = await kind.launch({ proxy: { server: front.proxy }, args: name === "chromium" ? ["--ignore-certificate-errors"] : [] })
    for (const part of matching([walk, overVpn, pageStaysOpen], process.env.ROVE_DIRECT_ONLY, (p, asked) => p.name === asked))
      await part(name, browser, a, token).catch((err: Error) => check(`${name}, ${part.name}: finished`, false, err.message.split("\n")[0]))
    await signedOut(name, browser, a).catch((err: Error) => check(`${name}, signed out: finished`, false, err.message.split("\n")[0]))
    await firstScreen(name, browser, token).catch((err: Error) => check(`${name}, first screen: finished`, false, err.message.split("\n")[0]))
    await browser.close()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (a) stopHome(a.home)
  front?.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("direct: all steps passed")
process.exit(0)
