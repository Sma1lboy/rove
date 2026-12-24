import { readdirSync, readlinkSync } from "node:fs"
import { mkdirSync } from "node:fs"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale, within } from "./away/cleanup.ts"
import { localRelay } from "./away/relay.ts"
import { api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: "string", default: join(REPO, ".scratch", "web-space-channel") } },
})
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string, detail: unknown = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const WALK_MS = 45_000
let hits: string[] = []
const outside = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) => {
    hits.push(new URL(req.url).pathname)
    return new Response("<!doctype html><p>outside", { headers: { "Content-Type": "text/html", "Access-Control-Allow-Origin": "*" } })
  },
})
const OUTSIDE = `http://127.0.0.1:${outside.port}`

const made = await Bun.build({ entrypoints: [join(REPO, "packages/rove-web/src/spaces/channel.ts")], target: "browser", format: "esm" })
const CHANNEL = ((await made.outputs[0]?.text()) ?? "").replace(/export\s*\{([^}]*)\};?\s*$/, "globalThis.channel = {$1}")
if (!CHANNEL.includes("globalThis.channel")) throw new Error("the channel code did not build")

const API = `
  const waiting = new Map(), heard = []
  let last = 0
  let started
  const start = new Promise((done) => (started = done))
  port.onmessage = ({ data }) => {
    if (data.type === "start") started(data.me)
    else if (data.type === "reply") waiting.get(data.id)(data.result)
    else if (data.type === "online") {
      const again = new MessageChannel()
      parent.parent.postMessage({ rove: "space", hello: 1, who: "a page that already has one" }, "*", [again.port2])
    } else { heard.push(data.type); document.getElementById("pushed").textContent = heard.join(" ") }
  }
  window.rove = {
    start,
    set: (key, value) => new Promise((done) => { waiting.set(++last, done); port.postMessage({ type: "write", id: last, writes: [{ key, value }] }) }),
  }
`
const PAGE = (name: string) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">
<script>const first = typeof rove</script></head><body style="font:16px system-ui;margin:16px">
<h1>${name}</h1><p id="me"></p><button id="go" style="min-height:44px">Write a card</button><p id="answer">nothing yet</p><p id="pushed"></p><script>
rove.start.then((me) => { document.getElementById("me").textContent = me.name })
rove.set("first", first)
document.getElementById("go").onclick = async () => { document.getElementById("answer").textContent = "saved at rev " + (await rove.set("card", "one")).rev }
</script></body></html>`

const PROBE = `<!doctype html><p id="pushed"></p><script>
const out = {}
const tried = (name, act) => { try { out[name] = String(act()) } catch (e) { out[name] = "threw" } }
const real = (name) => Object.getOwnPropertyDescriptor(Window.prototype, name)?.get.call(window).getItem("walk-secret")
tried("origin", () => origin)
tried("cookie", () => document.cookie)
tried("local", () => localStorage.getItem("walk-secret"))
tried("real local", () => real("localStorage"))
tried("rove page", () => top.document.body.innerHTML)
tried("rove address", () => top.location.href)
tried("frame around it", () => parent.document.body.innerHTML)
tried("popup", () => open("${OUTSIDE}/popup") ? "opened" : "none")
const u = "${OUTSIDE}"
const calls = [fetch(u + "/fetch"), new Promise((ok, no) => { const w = new WebSocket(u.replace("http", "ws") + "/ws"); w.onopen = ok; w.onerror = no })]
new Image().src = u + "/img"
navigator.sendBeacon(u + "/beacon", "x")
try { new Worker(URL.createObjectURL(new Blob(["fetch('" + u + "/worker').catch(()=>{})"]))) } catch {}
Promise.allSettled(calls).then(async (all) => {
  out.calls = all.map((one) => one.status).join()
  await rove.set("probe", out)
  try { top.location = u + "/top" } catch {}
  location.href = u + "/leave"
})
</script>`

interface Space {
  frame: HTMLIFrameElement
  ports: MessagePort[]
  wrote: { key: string; value: unknown }[]
  show: (html: string, api: string) => void
}
type Around = Window & typeof globalThis & { channel: typeof import("../../rove-web/src/spaces/channel.ts"); spaces: Space[]; strangers: string[] }

const prepare = (page: Page) =>
  page.evaluate(() => {
    const host = window as never as Around
    localStorage.setItem("walk-secret", "secret")
    host.spaces = []
    host.strangers = []
    addEventListener("message", ({ data }) => data?.rove === "space" && data.who && host.strangers.push(data.who))
  })

const openFrame = (page: Page) =>
  page.evaluate(async () => {
    const host = window as never as Around
    const frame = document.createElement("iframe")
    frame.id = `space-${host.spaces.length}`
    frame.setAttribute("sandbox", "allow-scripts")
    frame.referrerPolicy = "no-referrer"
    frame.src = "/artifact-frame.html"
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99999;background:white"
    const space: Space = {
      frame,
      ports: [],
      wrote: [],
      show: (html, api) =>
        frame.contentWindow?.postMessage({ rove: "page", html: host.channel.pageWithChannel(html, location.origin, api), scheme: "light" }, "*"),
    }
    host.spaces.push(space)
    const ready = new Promise<void>((done) =>
      addEventListener("message", (event) => {
        if (event.source === frame.contentWindow && event.data?.ready) done()
      }),
    )
    document.body.append(frame)
    await ready
    host.channel.takePort(frame, (port) => {
      space.ports.push(port)
      port.onmessage = ({ data }) => {
        space.wrote.push(...data.writes)
        port.postMessage({ type: "reply", id: data.id, ok: true, result: { rev: space.wrote.length } })
      }
      port.postMessage({ type: "start", me: { id: "o", name: "The owner", role: "owner" } })
    })
  })

const show = (page: Page, at: number, html: string) =>
  page.evaluate(([n, text, api]) => (window as never as Around).spaces[n as number]?.show(text as string, api as string), [at, html, API])
const wrote = (page: Page, at: number) => page.evaluate((n) => (window as never as Around).spaces[n]?.wrote ?? [], at)
const ports = (page: Page) => page.evaluate(() => (window as never as Around).spaces.map((space) => space.ports.length).join())
const wroteKey = (page: Page, at: number, key: string) =>
  page.waitForFunction(([n, k]) => (window as never as Around).spaces[n as number]?.wrote.some((one) => one.key === k), [at, key] as const)

async function strangers(page: Page, name: string, waiting: number): Promise<void> {
  const before = await ports(page)
  await page.evaluate(async (at) => {
    const host = window as never as Around
    const hello = (who: string) => ({ rove: "space", hello: 1, who })
    const outer = host.spaces[at]?.frame.contentWindow ?? null
    postMessage(hello("Rove's own window"), location.origin, [new MessageChannel().port2])
    dispatchEvent(new MessageEvent("message", { data: hello("the frame around the page"), origin: "null", source: outer, ports: [new MessageChannel().port2] }))
    host.spaces[0]?.ports[0]?.postMessage({ type: "online", online: true })
    const beside = document.createElement("iframe")
    beside.setAttribute("sandbox", "allow-scripts")
    beside.srcdoc = `<script>const c = new MessageChannel(); parent.postMessage(${JSON.stringify(hello("a frame beside it"))}, "*", [c.port2])</script>`
    document.body.append(beside)
  }, waiting)
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => void window.open("about:blank"))])
  await popup.evaluate(() => window.opener.postMessage({ rove: "space", hello: 1, who: "a window it opened" }, "*", [new MessageChannel().port2]))
  const names = ["Rove's own window", "the frame around the page", "a page that already has one", "a window it opened"]
  await page.waitForFunction((n) => (window as never as Around).strangers.length >= n, names.length, { timeout: 10_000 }).catch(() => {})
  await popup.close()
  const came = await page.evaluate(() => (window as never as Around).strangers)
  const after = await ports(page)
  for (const who of names) check(came.includes(who) && after === before, `${name}: ${who} offers a channel and Rove does not take it`, { came, before, after })
  console.log(`info ${name}: a frame beside it ${came.includes("a frame beside it") ? "offered one too, not taken" : "could not run a script under Rove's policy"}`)
}

async function walk(browser: Browser, place: string, url: string, task: string, phone: boolean): Promise<void> {
  const kind = browser.browserType()
  const name = `${place}, ${kind.name()}, ${phone ? "phone" : "desktop"}`
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: kind === chromium }
      : { viewport: { width: 1440, height: 900 } },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const errors: string[] = []
  page.on("console", (line) => line.type() === "error" && errors.push(line.text().slice(0, 300)))
  try {
    await page.goto(url)
    await page.locator(phone ? `[data-row="${task}"]` : `[data-rail-body] [data-row="${task}"]`).filter({ visible: true }).first().waitFor()
    check(new URL(page.url()).origin === new URL(url).origin, `${name}: Rove is open at ${new URL(url).origin}`)
    await page.evaluate(CHANNEL)
    await prepare(page)
    await openFrame(page)
    await show(page, 0, PAGE("Release board"))
    await wroteKey(page, 0, "first")
    check((await wrote(page, 0))[0]?.value === "object", `${name}: the page's first script already has Rove's channel`, await wrote(page, 0))
    const inside = page.frameLocator("#space-0").frameLocator("iframe")
    await inside.getByText("The owner").waitFor()
    const button = inside.locator("#go")
    await (phone ? button.tap() : button.click())
    await inside.getByText("saved at rev 2").waitFor()
    check(true, `${name}: pressing a button in the page writes, and Rove's answer comes back`)
    await page.evaluate(() => (window as never as Around).spaces[0]?.ports[0]?.postMessage({ type: "changes" }))
    await inside.locator("#pushed", { hasText: "changes" }).waitFor()
    check(true, `${name}: Rove tells the page something it did not ask for`)
    await page.screenshot({ path: join(out, `${name.replaceAll(", ", "-")}.png`) })

    await openFrame(page)
    await strangers(page, name, 1)
    hits = []
    await show(page, 1, PROBE)
    await wroteKey(page, 1, "probe")
    check((await ports(page)) === "1,1", `${name}: the page in the frame that was waiting is taken, once`, await ports(page))
    await page.waitForTimeout(1_500)
    const said = (await wrote(page, 1)).find((one) => one.key === "probe")?.value as Record<string, string>
    const shut = ["rove page", "rove address", "frame around it"].every((what) => said[what] === "threw")
    check(shut && said.origin === "null" && said.cookie === "" && !JSON.stringify(said).includes("secret"), `${name}: the page cannot read Rove's login, storage or page`, said)
    check(hits.length === 0 && said.calls === "rejected,rejected" && said.popup !== "opened", `${name}: the page cannot reach the network`, { hits, said })
    check(page.url().startsWith(new URL(url).origin) && context.pages().length === 1, `${name}: the page cannot take Rove elsewhere`, page.url())

    hits = []
    const plain = await context.newPage()
    await plain.goto(OUTSIDE)
    await plain.evaluate(() => fetch("/control"))
    check(hits.includes("/control"), `${name}: an ordinary page does reach that server, so the check can see it`, hits)
    await plain.close()
  } catch (err) {
    check(false, `${name}: ${String(err).slice(0, 400)}`, { errors, ports: await ports(page).catch(() => "none") })
    await page.screenshot({ path: join(out, `stuck-${name.replaceAll(", ", "-")}.png`) }).catch(() => {})
  } finally {
    await context.close()
  }
}

const fds = () => {
  const all = new Map<string, string>()
  for (const fd of readdirSync("/proc/self/fd")) try { all.set(fd, readlinkSync(`/proc/self/fd/${fd}`)) } catch {}
  return all
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  const home = await seedHome("full", root, join(REPO, "packages/rove"), version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const task = tasks.find((one) => one.title === "Dark mode for settings page")?.id as string
  for (const place of ["direct", "relay"]) {
    const bridge = await startBridge(home, undefined, place === "relay" ? `http://127.0.0.1:${await localRelay(root)}` : undefined)
    for (const kind of [chromium, webkit])
      for (const phone of [false, true])
        for (let tries = 1; ; tries++) {
          const before = fds()
          const browser = await kind.launch()
          const made = [...fds()].filter(([fd, to]) => before.get(fd) !== to)
          const from = Date.now()
          console.log(`FDS made ${JSON.stringify(made)}`)
          let ended = false
          const watch = setInterval(() => {
            const now = fds()
            const gone = made.filter(([fd, to]) => now.get(fd) !== to)
            if (!gone.length || ended) return
            console.log(`FDS gone after ${Date.now() - from} ms ${JSON.stringify(gone.map(([fd, to]) => [fd, to, now.get(fd) ?? "closed"]))}`)
            clearInterval(watch)
          }, 50)
          console.log(`${kind.name()} ${browser.version()}`)
          const done = walk(browser, place, bridge.url, task, phone).then(() => true)
          const answered = await Promise.race([done, Bun.sleep(WALK_MS).then(() => false)])
          ended = true
          clearInterval(watch)
          await Promise.race([browser.close(), Bun.sleep(35_000)])
          if (answered) break
          console.log(`info ${place}, ${kind.name()}, ${phone ? "phone" : "desktop"}: the browser stopped answering, try ${tries}`)
          if (tries < 3) continue
          check(false, `${place}, ${kind.name()}, ${phone ? "phone" : "desktop"}: the browser never got to the end`)
          break
        }
    await within(stopBridge(bridge), 15_000, `stopping the ${place} bridge`).catch((err) => console.log(`info ${err}`))
  }
  stopHome(home)
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  outside.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
