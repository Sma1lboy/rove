import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { stopChildren, within } from "./away/cleanup.ts"
import { stopRecorded } from "./away/homes.ts"
import { localRelay } from "./away/relay.ts"
import { type Home, api, seedHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    out: { type: "string", default: join(REPO, ".scratch", "web-space-computers") },
    browser: { type: "string", default: "chromium" },
    size: { type: "string", default: "phone" },
  },
})
const phone = flags.size === "phone"
const kind = flags.browser === "webkit" ? webkit : chromium
const name = `computers-${kind.name()}-${flags.size}`
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string, detail: unknown = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

interface Computer {
  readonly name: string
  readonly home: Home
  readonly bridge: Bridge
  readonly code: string
  readonly relayUrl: string
}

const homes: Home[] = []
const bridges: Bridge[] = []

async function computer(root: string, which: string, version: string, relay: string): Promise<Computer> {
  const at = join(root, which)
  mkdirSync(at)
  const home = await seedHome("full", at, join(REPO, "packages/rove"), version)
  homes.push(home)
  const made = api(home, ["space-create", "--title", "Release board", "--icon", "rocket"]) as { page: string }
  if (!made.page.startsWith(home.home)) throw new Error(`the space was made outside the throwaway home: ${made.page}`)
  const sample = readFileSync(made.page, "utf8")
  if (!sample.includes("<form>")) throw new Error("the sample page has no form any more")
  writeFileSync(made.page, sample.replace("<form>", `<h2>On computer ${which}</h2><form>`))
  const bridge = await startBridge(home, undefined, relay)
  bridges.push(bridge)
  const code = new URLSearchParams(new URL(bridge.url).hash.slice(1)).get("code") ?? ""
  let relayUrl: string | undefined
  for (let tries = 0; !relayUrl && tries < 40; tries++) {
    if (tries) await Bun.sleep(500)
    relayUrl = (api(home, ["space-list"]).spaces[0] as { relayUrl?: string }).relayUrl
  }
  if (!relayUrl) throw new Error(`computer ${which} gave no relay address`)
  check(code.length > 20 && !relayUrl.includes(code), `the address of ${which} has no pairing code in it`)
  return { name: which, home, bridge, code, relayUrl }
}

async function browserPage(context: BrowserContext): Promise<Page> {
  await context.addInitScript(() => {
    if (window.top !== window) return
    let held: unknown
    Object.defineProperty(globalThis, "__roveRelay", {
      configurable: true,
      get: () => held,
      set: (relay: { WebSocket: { prototype: { send(data: unknown): void } } }) => {
        const socket = relay.WebSocket.prototype
        const send = socket.send
        socket.send = function (data) {
          if (String(data).includes('"space.open"')) {
            const { code } = JSON.parse(localStorage.getItem("rove.relay") ?? "{}")
            const sent = JSON.parse(sessionStorage.getItem("walk.opens") ?? "[]")
            sessionStorage.setItem("walk.opens", JSON.stringify([...sent, code]))
          }
          send.call(this, data)
        }
        held = relay
      },
    })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  return page
}

const inside = (page: Page) => page.frameLocator("[data-space-seen]").last().frameLocator("iframe")
const opens = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("walk.opens") ?? "[]") as string[])
const forget = (page: Page) => page.evaluate(() => sessionStorage.removeItem("walk.opens"))
const current = (page: Page) =>
  page.evaluate(() => (JSON.parse(localStorage.getItem("rove.relay") ?? "{}") as { code?: string }).code)

async function goto(page: Page, url: string): Promise<void> {
  await page.goto("about:blank")
  await page.goto(url)
}

async function pair(page: Page, to: Computer): Promise<void> {
  await goto(page, to.bridge.url)
  await page.locator("[data-wordmark], [data-tab], [data-space]").filter({ visible: true }).first().waitFor()
  check((await current(page)) === to.code, `this browser is on computer ${to.name}`)
}

async function opensOn(page: Page, to: Computer, what: string): Promise<void> {
  await forget(page)
  await goto(page, to.relayUrl)
  await inside(page).getByRole("heading", { name: `On computer ${to.name}` }).waitFor()
  const asked = await opens(page)
  check(asked.length > 0 && asked.every((code) => code === to.code), `${what}, and only it was asked for the space`, asked.length)
  check(!/[?&](space|on)=/.test(page.url()), "the address is clean afterwards", new URL(page.url()).search)
}

const phoneSize = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
const root = await mkdtemp(join(tmpdir(), "rove-space-"))
let clean = false
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  const relay = `http://127.0.0.1:${await localRelay(root)}`
  const a = await computer(root, "A", version, relay)
  const b = await computer(root, "B", version, relay)
  const browser = await kind.launch()
  const size = phone ? phoneSize : { viewport: { width: 1440, height: 900 } }
  const fresh = async () => browserPage(await browser.newContext({ ...size, colorScheme: "dark" }))
  let page = await fresh()
  const shot = async (what: string, settle = 1_500) => {
    await page.waitForTimeout(settle)
    await page.screenshot({ path: join(out, `${name}-${what}.png`) })
  }
  const withoutToasts = 10_000
  try {
    await goto(page, a.relayUrl)
    await page.locator("#relay-code").waitFor()
    console.log(`info never paired with any computer, it says: ${await page.locator("#relay-status").innerText()}`)
    check(new URL(page.url()).searchParams.has("space"), "never paired: it asks for a pairing code and keeps the address")
    await shot("never-paired")

    await pair(page, a)
    await pair(page, b)
    const unnamed = new URL(a.relayUrl)
    unnamed.searchParams.delete("on")
    await goto(page, unnamed.href)
    await inside(page).getByRole("heading", { name: "On computer B" }).waitFor()
    check(true, "an address that names no computer still opens the one used last")
    await shot("unnamed", withoutToasts)
    await opensOn(page, a, "the address of A opens A when B was used last")
    await shot("switched", withoutToasts)
    await opensOn(page, b, "the address of B opens B while A's space of the same name is open")

    page = await fresh()
    await pair(page, b)
    await opensOn(page, b, "the address of B opens B")
    await forget(page)
    await goto(page, a.relayUrl)
    await page.getByText("This space is on another computer").filter({ visible: true }).first().waitFor()
    await shot("not-paired")
    await page.waitForTimeout(3_000)
    check((await opens(page)).length === 0, "never paired with A: no computer is asked for the space", (await opens(page)).length)
    check((await page.locator("[data-space]").count()) === 0, "and B's space of the same name is not shown")
    check((await current(page)) === b.code, "it stays on B")
    check(!/[?&](space|on)=/.test(page.url()), "and the address is clean", new URL(page.url()).search)

    page = await fresh()
    await pair(page, a)
    await pair(page, b)
    await within(stopBridge(b.bridge), 15_000, "stopping B")
    await goto(page, a.relayUrl)
    const said = page.locator('#relay-status[role="alert"]')
    await said.waitFor({ timeout: 90_000 })
    check(true, "B is off: the page says it cannot be reached")
    console.log(`info it says: ${await said.innerText()}`)
    await shot("last-one-off")
  } catch (err) {
    check(false, String(err).slice(0, 500), new URL(page.url()).search)
    await shot("stuck").catch(() => {})
  }
  await Promise.race([browser.close(), Bun.sleep(20_000)])
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  for (const bridge of bridges) {
    await within(stopBridge(bridge), 15_000, "stopping a bridge").catch((err) => console.log(`info ${err}`))
  }
  const left = await stopChildren()
  if (left.length) console.log(`info still running: ${left.join(", ")}`)
  clean = homes.length > 0
  for (const home of homes) clean = (await stopRecorded(home)) && clean
  if (clean) rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  else console.log(`info kept ${root}`)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
