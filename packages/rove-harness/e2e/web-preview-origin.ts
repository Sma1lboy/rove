import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Frame, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { lanAddress, plainSite, strangerSite, viteSite } from "./preview-origin/sites.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_PREVIEW_SHOTS
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  const more = typeof detail === "string" ? detail : JSON.stringify(detail)
  console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : `: ${more}`}`)
  if (!ok) failures.push(what)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const [a, b, stranger] = [plainSite("SECRET-A"), plainSite("SECRET-B"), strangerSite()]
const at = (port: number, path = "/") => `http://localhost:${port}${path}`
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let vite: Awaited<ReturnType<typeof viteSite>> | null = null

const inPage = (what: string, done: () => Promise<boolean>) => until(what, done, 20_000)
async function until(what: string, done: () => Promise<boolean>, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await done().catch(() => false)) return true
  console.log(`  never: ${what}`)
  return false
}

async function walk(name: string, open: Browser, url: string, task: string, port: number): Promise<void> {
  const app = vite as NonNullable<typeof vite>
  const context = await open.newContext({ viewport: { width: 1600, height: 900 } })
  const urls = [at(b.port), at(a.port), at(app.port)]
  await context.addInitScript(
    ([id, tabs, ports]) => {
      if (window !== window.top || !document.querySelector || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 4, tabs }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: ports }))
      localStorage.setItem("canary", "ROVE-CANARY")
    },
    [task, urls.map((u, i) => ({ id: `t${i + 1}`, urls: [u], at: 0 })), [a.port, b.port, app.port]] as const,
  )
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const rove = new URL(url).origin
  const openTask = () => page.locator(`[data-rail-body] [data-row='${task}']`).click()
  const showTab = (n: number) => page.locator("[data-kind='browser'] [role='tab']").nth(n).click()
  const framed = async (has: string): Promise<Frame> => {
    let found: Frame | undefined
    await inPage(`a frame with ${has}`, async () => {
      for (const frame of page.frames().slice(1))
        if (await frame.locator(has).first().isVisible({ timeout: 200 }).catch(() => false)) found = frame
      return found !== undefined
    })
    if (!found) throw new Error(`${name}: no frame shows ${has}`)
    return found
  }
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`) })
  }

  await page.goto(url)
  await openTask()
  const frameB = await framed("#secret:text('SECRET-B')")
  await shoot("open")
  const originB = new URL(frameB.url()).origin
  await showTab(1)
  const frameA = await framed("#secret:text('SECRET-A')")
  const originA = new URL(frameA.url()).origin
  check(`${name}: Rove, preview A and preview B are three origins`, new Set([rove, originA, originB]).size === 3, [rove, originA, originB])
  check(`${name}: no ticket is left in the address`, !/[?#]/.test(frameA.url()), frameA.url())

  const reads = await frameA.evaluate(async () => {
    const said: Record<string, string> = {}
    const attempt = (what: string, fn: () => unknown) => {
      try {
        said[what] = `got ${String(fn()).slice(0, 40)}`
      } catch (err) {
        said[what] = (err as Error).name
      }
    }
    const up = parent as Window & { __roveRelay?: unknown }
    attempt("storage", () => up.localStorage.getItem("canary"))
    attempt("document", () => up.document.body.innerText)
    attempt("address", () => up.location.href)
    attempt("relay", () => up.__roveRelay)
    attempt("other frame", () => (up.frames[0] as Window).document.body.innerText)
    said.cookie = document.cookie
    said.own = String(localStorage.getItem("canary"))
    return said
  })
  const denied = ["storage", "document", "address", "relay"].every((k) => reads[k] === "SecurityError")
  check(`${name}: a previewed page reads nothing of Rove's`, denied && reads.own === "null" && reads.cookie === "", reads)

  const before = b.hits.length
  const attack = await frameA.evaluate(async (to) => {
    const said: Record<string, string> = {}
    const ask = (what: string, path: string, init: RequestInit) =>
      fetch(`${to}${path}`, { credentials: "include", ...init }).then(
        async (r) => void (said[what] = `${r.type} ${(await r.text()).slice(0, 20)}`),
        (err: Error) => void (said[what] = err.name),
      )
    await ask("get", "/data.json?a-get", {})
    await ask("no-cors", "/data.json?a-nocors", { mode: "no-cors" })
    await ask("no referrer", "/data.json?a-noref", { mode: "no-cors", referrerPolicy: "no-referrer" })
    await ask("post", "/data.json?a-post", { method: "POST", mode: "no-cors", body: "x" })
    await ask("cookie", "/__rove/cookie", {})
    await ask("open", "/__rove/open", { method: "POST", mode: "no-cors", body: "x" })
    said.socket = await new Promise((done) => {
      const ws = new WebSocket(`${to.replace("http", "ws")}/ws?a-ws`)
      ws.onopen = () => ws.send("hi")
      ws.onmessage = (e) => done(`got ${e.data}`)
      ws.onerror = () => done("refused")
    })
    for (const [tag, attr] of [["img", "src"], ["script", "src"], ["iframe", "src"]] as const) {
      said[tag] = await new Promise((done) => {
        const el = document.createElement(tag)
        el.onload = () => done("loaded")
        el.onerror = () => done("error")
        el.setAttribute(attr, `${to}/${tag}?a-${tag}`)
        document.body.append(el)
      })
    }
    const form = document.createElement("form")
    form.method = "post"
    form.action = `${to}/form?a-form`
    const sink = document.createElement("iframe")
    sink.name = "sink"
    form.target = "sink"
    document.body.append(sink, form)
    form.submit()
    await new Promise((done) => {
      sink.onload = done
      setTimeout(done, 1500)
    })
    return said
  }, originB)
  const reached = b.hits.slice(before)
  check(`${name}: nothing preview A sends reaches preview B's server`, reached.length === 0, reached)
  check(`${name}: preview A reads nothing of preview B's`, !JSON.stringify(attack).includes("SECRET"), attack)
  const inner = page.frames().filter((f) => f.parentFrame() === frameA)
  const shown = await Promise.all(inner.map((f) => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))
  check(`${name}: preview A cannot show preview B inside itself`, !shown.join().includes("SECRET"), shown)

  await frameA.evaluate(() => {
    try {
      ;(top as Window).location.href = "http://127.0.0.1:9/"
    } catch {}
  })
  const popup = context.waitForEvent("page")
  await frameA.locator("#pop").click()
  const popped = await popup
  await popped.waitForLoadState()
  const fromPopup = await popped.evaluate(() => {
    const said: string[] = [String(Boolean(window.opener))]
    for (const fn of [
      () => String(window.opener.top.document.title),
      () => String((window.opener.top.location.href = "http://127.0.0.1:9/")),
    ])
      try {
        said.push(`got ${fn()}`)
      } catch (err) {
        said.push((err as Error).name)
      }
    return said
  })
  const moved = await page.waitForURL((to) => to.origin !== rove, { timeout: 1000 }).then(() => true, () => false)
  check(`${name}: a preview's popup keeps its opener, the preview, and cannot read Rove through it`, fromPopup[0] === "true" && fromPopup[1] === "SecurityError", fromPopup)
  check(`${name}: neither the preview nor its popup can move Rove's page`, !moved, new URL(page.url()).origin)
  await popped.close()

  const thief = await context.newPage()
  const beforeThief = a.hits.length
  for (const policy of ["", "no-referrer"])
    for (const host of [new URL(rove).hostname, "127.0.0.1"]) {
      await thief.goto(`http://${host}:${stranger.port}/?policy=${policy}&frame=${encodeURIComponent(`${originA}/stolen`)}`)
      await thief.waitForLoadState("networkidle")
      const texts = await Promise.all(thief.frames().slice(1).map((f) => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))
      check(`${name}: another site (${host === "127.0.0.1" ? "other host" : "same host"}, ${policy || "referrer sent"}) cannot show the preview`, !texts.join().includes("SECRET"), texts)
    }
  check(`${name}: the other site is asked for nothing`, stranger.heard.length === 0, stranger.heard)
  console.log(`  requests the framing sites caused: ${JSON.stringify(a.hits.slice(beforeThief))}`)
  await thief.close()

  await showTab(2)
  const live = await framed("#word:text('first'), #word:text('second')")
  await live.waitForFunction(() => document.querySelector("#who")?.textContent !== "")
  check(`${name}: Vite's page runs with its styles`, (await live.locator("#word").evaluate((el) => getComputedStyle(el).color)) === "rgb(1, 2, 3)")
  const born = await live.evaluate(() => Reflect.get(window, "born") as number)
  await app.write("src/word.js", 'export const word = "second"\n')
  const updated = await inPage("the hot update", async () => (await live.locator("#word").textContent()) === "second")
  check(`${name}: a hot update lands without a reload`, updated && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  const login = await live.evaluate(async () => {
    const run = window as unknown as Record<"whoami" | "login", () => Promise<string>>
    const was = await run.whoami()
    const now = await run.login()
    const seen = document.cookie
    document.cookie = "note=mine; path=/"
    localStorage.setItem("kept", "yes")
    return { was, now, seen, after: document.cookie }
  })
  check(`${name}: a cookie login works, and the page sees only its own plain cookies`, login.was === "nobody" && login.now === "owner" && login.seen === "theme=dark" && login.after === "theme=dark; note=mine", login)
  await shoot("vite")

  await stopBridge(bridge as Bridge)
  bridge = await startBridge(home as Home, port, undefined, "0.0.0.0")
  const back = await inPage("the login after a bridge restart", async () => (await live.evaluate(() => (window as unknown as { whoami(): Promise<string> }).whoami())) === "owner")
  if (!back) {
    console.log(`  DBG who ${await live.evaluate(() => (window as unknown as { whoami(): Promise<string> }).whoami()).catch(String)} url ${live.url()} detached ${live.isDetached()}`)
    console.log(`  DBG frames ${page.frames().map((f) => f.url()).join(" | ")}`)
    console.log(`  DBG body ${JSON.stringify(await page.evaluate(() => document.body.innerText.slice(0, 600)).catch(String))}`)
  }
  check(`${name}: after a bridge restart the open page works again without a reload`, back && (await live.evaluate(() => Reflect.get(window, "born"))) === born)
  await page.reload()
  await openTask()
  const again = await framed("#who:text('owner')")
  check(`${name}: storage and login survive a reload of Rove`, (await again.evaluate(() => localStorage.getItem("kept"))) === "yes")
  await again.evaluate(() => fetch("/api/logout", { method: "POST" }))
  await again.evaluate(() => {
    for (const c of ["theme", "note"]) document.cookie = `${c}=; Max-Age=0; path=/`
  })
  await app.write("src/word.js", 'export const word = "first"\n')
  await context.close()
}

async function blockedPort(name: string, open: Browser, url: string, task: string, phone: boolean): Promise<void> {
  const context = await open.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1600, height: 900 } })
  await context.route(/:27[89]\d\d\/|:28[0-7]\d\d\//, (route) => route.abort())
  await context.addInitScript(
    ([id, target, port]) => {
      if (window !== window.top) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [{ id: "t1", urls: [target], at: 0 }] }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
      localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: [port] }))
    },
    [task, at(a.port), a.port] as const,
  )
  const page = await context.newPage()
  const seen: string[] = []
  page.on("requestfailed", (r) => void seen.push(`failed ${r.url()} ${r.failure()?.errorText}`))
  page.on("request", (r) => void (/:2[78]\d{3}\//.test(r.url()) && seen.push(`asked ${r.url()}`)))
  page.on("console", (m) => void (m.type() === "error" && seen.push(m.text().slice(0, 200))))
  await page.goto(url)
  await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  const said = page.getByText(/can't reach port 2780\d/).filter({ visible: true }).first()
  const told = await inPage("the blocked-port message", () => said.isVisible())
  if (!told) {
    console.log(`  DBG ${JSON.stringify(seen.slice(-25))}`)
    console.log(`  DBG frames ${page.frames().map((f) => f.url()).join(" | ")}`)
    console.log(`  DBG panel ${await page.locator("[data-kind='browser']").first().evaluate((el) => el.innerHTML.replace(/<svg.*?<\/svg>/g, "").slice(0, 2000)).catch(String)}`)
  }
  const width = phone ? "phone" : "desktop"
  const card = said.locator("xpath=..")
  const inside = await inPage("the whole message on screen", () =>
    card.evaluate((el) => {
      const { left, right } = el.getBoundingClientRect()
      return left >= 0 && right <= innerWidth
    }),
  )
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-blocked-${width}.png`) })
  check(`${name}: a port the browser cannot reach is named instead of a blank panel (${width})`, told && inside)
  await context.close()
}

try {
  const host = lanAddress()
  if (!host) throw new Error("this walk needs a network address other than loopback")
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  vite = await viteSite(root)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  const port = await freePort()
  bridge = await startBridge(home, port, undefined, "0.0.0.0")
  const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
  const url = `http://${host}:${port}/#token=${token}`
  for (const [name, kind] of [["chromium", chromium], ["webkit", webkit]] as const) {
    if (process.env.ROVE_PREVIEW_ONLY && process.env.ROVE_PREVIEW_ONLY !== name) continue
    browser = await kind.launch()
    await walk(name, browser, url, task, port).catch((err: Error) => check(`${name}: finished`, false, err.message.split("\n")[0]))
    for (const phone of [false, true]) await blockedPort(name, browser, url, task, phone)
    await browser.close()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  vite?.stop()
  for (const server of [a, b, stranger]) void server.stop()
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview origin: all steps passed")
process.exit(0)
