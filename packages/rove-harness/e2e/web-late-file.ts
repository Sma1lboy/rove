import { mkdtemp, readFile, readdir, rename, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { PHONE, openSession, until } from "./files/edge-page.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
const rounds = Number(process.argv[2] ?? "2")
const PANELS = /\/assets\/lazy-panels-[\w-]+\.js/
const within = <T,>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => Promise.race([work, Bun.sleep(ms).then(() => otherwise)])
const short = (err: unknown) => String(err).split("\n")[0]?.slice(0, 150) ?? ""
let began = 0
let name = ""
const note = (s: string) => console.log(`    ${name} ${String(Date.now() - began).padStart(6)} ${s}`)
const launch = () => (ENGINE === "webkit" ? webkit : chromium).launch()

async function plain(how: "404" | "drop", routed: boolean): Promise<string> {
  const hits: string[] = []
  let good = false
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname
      if (path === "/") return new Response("<!doctype html><title>wait</title><script type=module>import('/assets/m.js').then((m)=>{document.title='ok '+m.x},(e)=>{document.title='failed '+e})</script>", { headers: { "Content-Type": "text/html", "Cache-Control": "no-cache" } })
      if (path !== "/assets/m.js") return new Response("", { status: 404 })
      hits.push(good ? "200" : how)
      if (good) return new Response("export const x = 1", { headers: { "Content-Type": "text/javascript", "Cache-Control": "public, max-age=31536000, immutable" } })
      if (how === "404") return new Response("gone", { status: 404, headers: { "Cache-Control": "no-store" } })
      return new Response(new ReadableStream({ start: (c) => c.error(new Error("dropped on purpose")) }), { headers: { "Content-Type": "text/javascript" } })
    },
  })
  const browser = await launch()
  try {
    const page = await (await browser.newContext(PHONE)).newPage()
    if (routed) await page.route("**/nothing-matches-this", (r) => r.continue())
    const title = async () => {
      await until(async () => (await page.title()) !== "wait", 8000)
      return page.title()
    }
    const seen: string[] = []
    await page.goto(`http://127.0.0.1:${server.port}/`)
    seen.push(await title())
    good = true
    for (let i = 1; i <= 3; i++) {
      await page.reload()
      seen.push(`reload ${i}: ${await title()}`)
    }
    const again = await page.context().newPage()
    await again.goto(`http://127.0.0.1:${server.port}/`)
    await until(async () => (await again.title()) !== "wait", 8000)
    return `${seen.join(" | ")} | new page: ${await again.title()} | the server was asked: ${hits.join(" ")}`
  } finally {
    await within(browser.close().catch(() => {}), 10_000, undefined)
    server.stop(true)
  }
}

const REPO = resolve(import.meta.dirname, "../../..")
const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(REPO, "packages/rove")
const home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version)
const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
const task = idOf("Dark mode for settings page")
const dir = await worktree(home, task)
const bridge = await startBridge(home)
const at = { url: bridge.url, task, other: idOf("Fix login redirect loop") }
const assets = join(REPO, "packages/rove-web/dist/assets")
const chunkFile = (await readdir(assets)).find((one) => /^lazy-panels-[\w-]+\.js$/.test(one))
if (!chunkFile) throw new Error("no lazy-panels file in the build")
const real = join(assets, chunkFile)
const away = `${real}.away`

const more = (page: Page) => page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
async function state(page: Page): Promise<string> {
  const said = await within(page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 90)).catch((err) => `gone: ${short(err)}`), 5000, "no answer in 5 s")
  const stamp = await within(page.evaluate(() => sessionStorage.getItem("rove-web.chunkReloadAt")).catch(() => null), 5000, null)
  return `${JSON.stringify(said)}, reloaded itself at ${stamp ? Number(stamp) - began : "never"}`
}
async function works(page: Page): Promise<string> {
  const end = await (async () => {
    await openSession(page, at.task, more(page))
    await more(page).waitFor()
    await more(page).click()
    return (await until(() => page.getByRole("menuitem", { name: /^Close/ }).first().isVisible())) ? "WORKS" : "no menu"
  })().catch((err) => `BROKEN ${short(err)}`)
  note(`${end}; the page: ${await state(page)}`)
  const load = await within(page.evaluate(async (url) => {
    const say = (work: Promise<unknown>) => work.then((r) => (r instanceof Response ? `status ${r.status}` : "ok"), (e) => `failed: ${e}`)
    return `import ${await say(import(/* @vite-ignore */ url))}, fetch ${await say(fetch(url))}, import with ?again ${await say(import(/* @vite-ignore */ `${url}?again=${Math.random()}`))}`
  }, `/assets/${chunkFile}`).catch((err) => `could not try: ${short(err)}`), 12_000, "no answer in 12 s")
  note(`by hand: ${load}`)
  return end.slice(0, 60)
}
async function open(context: BrowserContext, file: string): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  page.on("crash", () => note("the page CRASHED"))
  page.on("request", (r) => { if (PANELS.test(r.url())) note("asks for the code file") })
  page.on("response", (r) => { if (PANELS.test(r.url())) note(`gets ${r.status()}, from ${r.request().serviceWorker() ? "service worker" : "network or cache"}`) })
  page.on("requestfailed", (r) => { if (PANELS.test(r.url())) note(`request failed: ${r.failure()?.errorText}`) })
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) note("navigated") })
  await page.addInitScript(([task, file]) => {
    if (window !== window.top || localStorage.getItem("rove.web.panels")) return
    const column = { kind: "browser", tabs: [{ id: "t1", urls: [`file:${file}`], at: 0 }], active: "t1", recent: ["t1"], next: 2 }
    localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [column], weights: {} } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "browser" }))
  }, [at.task, file])
  return page
}

type How = "healthy" | "route-404-once" | "file-gone-once" | "file-gone-till-reload" | "route-abort-till-reload"
async function scene(how: How, n: number): Promise<string> {
  const file = `late-${how}-${n}.txt`
  await writeFile(join(dir, file), "one")
  const browser = await launch()
  let own: Bridge | undefined
  try {
    const gone = how.startsWith("file-gone")
    if (gone) {
      await rename(real, away)
      own = await startBridge(home)
      at.url = own.url
    }
    const context = await browser.newContext(PHONE)
    const page = await open(context, file)
    let bad = how !== "healthy"
    if (how === "route-404-once") await page.route(PANELS, (r) => { const now = bad; bad = false; return now ? r.fulfill({ status: 404, body: "" }) : r.continue() })
    if (how === "route-abort-till-reload") await page.route(PANELS, (r) => (bad ? r.abort() : r.continue()))
    if (how === "file-gone-once") page.on("response", (r) => { if (PANELS.test(r.url()) && r.status() === 404 && bad) { bad = false; void rename(away, real).then(() => note("the file is back")) } })
    await page.goto(at.url)
    await openSession(page, at.task, more(page)).catch((err) => note(`choosing the session: ${short(err)}`))
    if (how.endsWith("till-reload")) {
      await until(() => page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first().isVisible(), 25_000)
      note(`before the reload: ${await state(page)}`)
      if (gone) await rename(away, real)
      bad = false
      await page.getByRole("button", { name: "Reload", exact: true }).filter({ visible: true }).first().click().catch((err) => note(`Reload: ${short(err)}`))
    } else if (how !== "healthy") await Bun.sleep(4000)
    const ends = [await works(page)]
    for (let i = 1; i <= 2 && ends.at(-1) !== "WORKS"; i++) {
      note(`reload by hand ${i}`)
      await page.reload().catch((err) => note(short(err)))
      ends.push(`after reload ${i}: ${await works(page)}`)
    }
    if (ends.at(-1)?.includes("WORKS") === false) {
      const second = await open(context, file)
      await second.goto(at.url)
      ends.push(`new page: ${await works(second)}`)
    }
    return ends.join(" | ")
  } finally {
    if (await Bun.file(away).exists()) await rename(away, real)
    if (own) await stopBridge(own)
    at.url = bridge.url
    await within(browser.close().catch(() => {}), 10_000, undefined)
  }
}

for (const how of [] as ("404" | "drop")[]) for (const routed of [false, true]) {
  began = Date.now()
  console.log(`PLAIN ${ENGINE} ${how}${routed ? ", requests watched by Playwright" : ""}: ${await within(plain(how, routed).catch((err) => `broke: ${short(err)}`), 60_000, "no end in 60 s")}`)
}
for (let n = 1; n <= rounds; n++)
  for (const how of ["file-gone-once", "file-gone-till-reload"] as const) {
    began = Date.now()
    name = `${how} ${n}`
    console.log(`ROUND ${ENGINE} ${how} ${n}: ${await within(scene(how, n).catch((err) => `broke: ${short(err)}`), 150_000, "no end in 150 s")}`)
  }
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(0)
