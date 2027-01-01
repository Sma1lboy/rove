import { readFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { type Server, createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, seedHome, sh, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const TITLE = "Run the account book"
const failures: string[] = []
const check = (what: string, ok: boolean, saw = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${saw}`}`)
  if (!ok) failures.push(what)
}

async function app(host: string): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const at = new URL(req.url ?? "/", `http://${req.headers.host}`)
    const inside = /(?:^|;\s*)sid=lin(?:;|$)/.test(req.headers.cookie ?? "")
    if (at.pathname === "/sign-in") {
      const port = (server.address() as AddressInfo).port
      const to = at.searchParams.has("whole") ? `http://localhost:${port}/` : "/"
      res.writeHead(303, { "set-cookie": "sid=lin; Path=/; HttpOnly; SameSite=Lax", location: to }).end()
      return
    }
    if (at.pathname === "/api/me") return void res.writeHead(inside ? 200 : 401).end(inside ? "Lin" : "nobody")
    res.writeHead(200, { "content-type": "text/html" }).end(
      `<!doctype html><title>Accounts</title><h1>${inside ? "Signed in" : "Please sign in"}</h1><p id="me"></p>
<a href="/sign-in">Sign in</a> <a href="/sign-in?whole">Sign in with a whole address</a>
<script>fetch("/api/me").then((r) => r.text()).then((name) => { document.querySelector("#me").textContent = "me: " + name })</script>`,
    )
  })
  await new Promise<void>((done) => server.listen(0, host, done))
  return { server, url: `http://localhost:${(server.address() as AddressInfo).port}/` }
}

async function twoPorts(way: string): Promise<{ servers: Server[]; url: string }> {
  let url = ""
  const api = createServer((req, res) => {
    res.writeHead(200, { "access-control-allow-origin": url.slice(0, -1), "access-control-allow-headers": "content-type", ...(req.url === "/app.js" ? { "content-type": "text/javascript" } : {}) })
    res.end(req.url === "/app.js" ? 'document.querySelector("p").textContent = "13 bills"' : "13 bills")
  })
  await new Promise<void>((done) => api.listen(0, "::", done))
  const from = `http://localhost:${(api.address() as AddressInfo).port}`
  const show = '(text) => { document.querySelector("p").textContent = text }'
  const script = {
    fetch: `<script>fetch("${from}/bills", { headers: { "content-type": "application/json" } }).then((r) => r.text()).then(${show})</script>`,
    XMLHttpRequest: `<script>const x = new XMLHttpRequest(); x.onload = () => (${show})(x.responseText); x.open("GET", "${from}/bills"); x.send()</script>`,
    "a script": `<script type="module" src="${from}/app.js"></script>`,
  }[way]
  const page = createServer((_, res) => void res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><p>no bills</p>${script}`))
  await new Promise<void>((done) => page.listen(0, "::", done))
  url = `http://localhost:${(page.address() as AddressInfo).port}/`
  return { servers: [api, page], url }
}

async function inPanel(page: Page, words: string): Promise<boolean> {
  for (let tries = 0; tries < 50; tries++) {
    for (const frame of page.frames().slice(1))
      if (await frame.getByText(words, { exact: true }).count().catch(() => 0)) return true
    await page.waitForTimeout(200)
  }
  return false
}
const press = async (page: Page, name: string) => {
  for (const frame of page.frames().slice(1)) {
    const link = frame.getByRole("link", { name, exact: true })
    if (await link.count().catch(() => 0)) return link.click()
  }
  throw new Error(`no "${name}" in the panel`)
}

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "sign-in-")))
const home = await seedHome("empty", root, roveDir, version)
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
writeFileSync(
  join(home.home, ".stand-ins/claude"),
  `#!/bin/bash\nexec -a claude node "${join(import.meta.dirname, "stop/claude.mjs")}" "$@"\n`,
  { mode: 0o755 },
)
const repo = join(root, "accounts")
mkdirSync(repo)
sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m first", home.env)
const bridge = await startBridge(home)
const browser = await engine.launch()
const LISTENS = { "on every address": "::", "on ::1 only, as Vite does on a Mac": "::1" }
try {
  const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", TITLE, "--command", "claude", "--start"]) as { taskId: string }
  for (const rove of ["127.0.0.1", "localhost"])
    for (const [listens, at] of Object.entries(LISTENS))
      for (const way of ["Sign in", "Sign in with a whole address"]) {
        const what = `Rove on ${rove}, an app ${listens}, "${way}"`
        const { server, url } = await app(at)
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        const page = await context.newPage()
        page.setDefaultTimeout(15_000)
        try {
          await page.goto(bridge.url.replace("127.0.0.1", rove))
          await page.getByRole("button", { name: TITLE }).filter({ visible: true }).first().click()
          await page.waitForTimeout(800)
          api(home, ["panel-show", "--task-id", taskId, "--view", "browser", "--url", url])
          if (!(await inPanel(page, "me: nobody"))) throw new Error("the app did not open")
          await press(page, way)
          check(`${what}: signed in after the redirect`, await inPanel(page, "Signed in"), "the form again")
          check(`${what}: its requests are signed in`, await inPanel(page, "me: Lin"), "nobody")
          const bar = await page.locator("input").filter({ visible: true }).evaluateAll((all) => all.map((el) => (el as HTMLInputElement).value))
          check(`${what}: the address bar says localhost`, bar.some((text) => text.startsWith("localhost:")), bar.join(" | "))
        } catch (err) {
          check(`${what}: the walk finished`, false, whereStopped(err))
        }
        if (process.env.ROVE_SHOTS) await page.screenshot({ path: join(process.env.ROVE_SHOTS, `${engine.name()}-${what.replace(/\W+/g, "-")}.png`) })
        await context.close()
        server.close()
      }
  for (const way of ["fetch", "XMLHttpRequest", "a script"]) {
    const { servers, url } = await twoPorts(way)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.goto(bridge.url)
    await page.getByRole("button", { name: TITLE }).filter({ visible: true }).first().click()
    await page.waitForTimeout(800)
    api(home, ["panel-show", "--task-id", taskId, "--view", "browser", "--url", url])
    check(`an app that loads from another port by ${way} still gets its data`, await inPanel(page, "13 bills"), "no data")
    await context.close()
    for (const server of servers) server.close()
  }
} finally {
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
  rmSync(root, { recursive: true, force: true })
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
