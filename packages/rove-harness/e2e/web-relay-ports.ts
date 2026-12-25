import { copyFileSync, mkdirSync, writeFileSync } from "node:fs"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { localRelay } from "./away/relay.ts"
import { step } from "./steps.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { freePort, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: "string", default: join(REPO, ".scratch", "web-relay-ports") }, engine: { type: "string", default: "chromium" } },
})
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string, detail = "") => {
  step()
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !detail ? "" : `: ${detail}`}`)
  if (!ok) failures.push(what)
}

let hits: string[] = []
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) => {
    hits.push(new URL(req.url).pathname)
    return new Response("<!doctype html><p>the dev server", { headers: { "Content-Type": "text/html" } })
  },
})
const at = (path: string) => `http://localhost:${site.port}${path}`

function seedFiles(dir: string): void {
  writeFileSync(join(dir, "page.html"), "<!doctype html><h1>A page from a file</h1>")
  const cell = { cell_type: "markdown", metadata: {}, source: ["# A notebook heading"] }
  writeFileSync(join(dir, "book.ipynb"), JSON.stringify({ cells: [cell], metadata: {}, nbformat: 4, nbformat_minor: 5 }))
  copyFileSync(join(import.meta.dirname, "fixtures/clip.webm"), join(dir, "clip.webm"))
}

async function grantFor(port: number, token: string): Promise<string> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Authorization: `Bearer ${token}` } } as never)
  const reply = new Promise<string>((done, fail) => {
    socket.onerror = () => fail(new Error("the bridge refused the walk"))
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, op: "browser.proxyGrant", args: { port: site.port } }))
    socket.onmessage = ({ data }) => {
      const said = JSON.parse(String(data))
      if (said.id === 1) done(said.result.grant)
    }
  })
  return reply.finally(() => socket.close())
}

async function walk(browser: Browser, phone: boolean, url: string, task: string, grant: string): Promise<void> {
  const name = `${browser.browserType().name()}${phone ? ", phone" : ""}`
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: browser.browserType() === chromium }
      : { viewport: { width: 1440, height: 900 } },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const row = page.locator(phone ? `[data-row="${task}"]` : `[data-rail-body] [data-row="${task}"]`).filter({ visible: true }).first()
  const note = async (when: string) => {
    const kept = await page.evaluate(() => ({
      at: Math.round(performance.now()),
      own: Object.fromEntries(Object.entries(sessionStorage).filter(([key]) => key.startsWith("rove.web."))),
      view: localStorage.getItem("rove.web.phoneView"),
      picked: localStorage.getItem("rove.web.selection"),
      panels: localStorage.getItem("rove.web.panels"),
      seen: [...document.querySelectorAll("section[data-kind]")].map((el) => `${el.getAttribute("data-kind")} ${(el as HTMLElement).checkVisibility()}`),
    }))
    console.log(`lab ${name} ${when} ${JSON.stringify(kept)}`)
  }
  const show = async (urls: string[]) => {
    if (page.url() !== "about:blank") await note(`${urls.at(-1)} before goto`)
    await page.goto(url)
    await note(`${urls.at(-1)} after goto`)
    await page.evaluate(
      ([id, seen, port]) => {
        const tab = { id: "t1", urls: seen as string[], at: (seen as string[]).length - 1 }
        const column = { kind: "browser", active: "t1", recent: ["t1"], next: 2, tabs: [tab] }
        localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [column], weights: {} } }))
        sessionStorage.setItem("rove.web.panelOpen", "1")
        localStorage.setItem("rove.web.panelWidth", "700")
        localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "browser" }))
        localStorage.setItem("rove.proxyPorts.v1", JSON.stringify({ default: [port] }))
      },
      [task, urls, site.port] as const,
    )
    await note("written")
    await page.reload()
    await note("reloaded")
    await page.waitForTimeout(3000)
    await note("reloaded 3s")
    await row.or(panel).first().waitFor()
    if (await row.isVisible()) await row.click()
  }
  const panel = page.locator("section[data-kind='browser']").filter({ visible: true }).first()
  const stopped = async (what: string) => {
    const said = await panel
      .getByText(/does not open over the relay for now/)
      .waitFor({ timeout: 15_000 })
      .then(() => true, () => false)
    await page.waitForTimeout(1500)
    const frames = await page.locator("iframe").evaluateAll((all) => all.map((el) => el.getAttribute("src") ?? ""))
    const ways = await panel.locator("a[href*='localhost'], a[href*='__port']").count()
    const buttons = await panel.getByRole("button", { name: /^(Open|Retry|Try|Reload)/, disabled: false }).filter({ visible: true }).count()
    const framed = frames.filter((src) => /__port|localhost/.test(src))
    check(said && !framed.length && !ways && !buttons && !hits.length, `${name}: ${what}`, JSON.stringify({ said, framed, ways, buttons, hits }))
    hits = []
  }
  try {
    await show([at("/first"), at("/second")])
    await stopped("a tab kept from before says why and loads nothing")
    await page.screenshot({ path: join(out, `${name.replace(", ", "-")}.png`) })
    await panel.getByRole("button", { name: "Back", exact: true }).last().click()
    await stopped("neither does the page before it in the tab's history")
    const bar = panel.locator("input.browser-url")
    await bar.click()
    await page.waitForTimeout(300)
    await bar.fill(at("/typed"))
    await bar.press("Enter")
    await stopped("neither does an address typed again")

    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      const { active } = await navigator.serviceWorker.ready
      active?.postMessage({ type: "rove.proxyHost", mode: "relay" }, [new MessageChannel().port2])
    })
    await page.waitForTimeout(1000)
    const old = await context.newPage()
    await old.goto(new URL(`/__port/${grant}/old`, url).href).catch(() => null)
    await old.waitForTimeout(1500)
    const body = await old.locator("body").innerText().catch(() => "")
    check(!body.includes("the dev server") && !hits.length, `${name}: an address kept from before opens nothing`, body.slice(0, 80))
    hits = []
    await old.close()

    await show(["file:page.html"])
    const drawn = async () => {
      for (let i = 0; i < 100; i++) {
        for (const frame of page.frames())
          if (await frame.getByText("A page from a file").isVisible().catch(() => false)) return true
        await page.waitForTimeout(100)
      }
      return false
    }
    check(await drawn(), `${name}: an HTML file is still drawn`)
    await show(["file:book.ipynb"])
    await panel.getByText("A notebook heading").waitFor()
    check(true, `${name}: a notebook still opens`)
    await show(["file:clip.webm"])
    await panel.locator("[data-media='tap'], [data-media='ready']").waitFor()
    check(true, `${name}: a recording is still offered`)
    await show(["https://example.com/"])
    await page.locator("iframe[src='https://example.com/']").waitFor()
    check(true, `${name}: another site is still framed`)
  } catch (err) {
    check(false, `${name}: ${String(err).slice(0, 400)}`)
    await page.screenshot({ path: join(out, "stuck.png") }).catch(() => {})
  } finally {
    await context.close()
  }
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  const home = await seedHome("full", root, join(REPO, "packages/rove"), version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const task = tasks.find((one) => one.title === "Dark mode for settings page")?.id as string
  seedFiles(await worktree(home, task))
  const port = await freePort()
  const bridge = await startBridge(home, port, `http://127.0.0.1:${await localRelay(root)}`)
  const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
  const browser = await (flags.engine === "webkit" ? webkit : chromium).launch()
  for (const phone of [true]) await walk(browser, phone, bridge.url, task, await grantFor(port, token))
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  site.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
