import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { LocalPortProxy } from "../../rove-bridge/src/transport/local-proxy.ts"
import { done, plan, step } from "./steps.ts"

const PUBLIC = resolve(import.meta.dirname, "../../rove-web/public")
const ROVE = "This is Rove's own page"
const failures: string[] = []
const check = (what: string, ok: boolean, detail = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || !detail ? "" : `: ${detail}`}`)
  if (!ok) failures.push(what)
}
const html = (body: string) =>
  new Response(`<!doctype html><meta charset="utf-8">${body}`, { headers: { "Content-Type": "text/html" } })

function project(name: string) {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url)
      const said = [`${name} ${req.method} ${url.pathname}${url.search}`]
      if (req.headers.get("content-type")?.startsWith("text/plain")) said.push((await req.text()).trim())
      else if (req.method === "POST")
        for (const [key, value] of await req.formData())
          said.push(`${key}=${typeof value === "string" ? value : `${value.name}:${value.type}:${await value.text()}`}`)
      return html(`${url.pathname === "/private" ? '<meta name="referrer" content="no-referrer">' : ""}
<h1>${said.join("|").replaceAll("<", "&lt;")}</h1>
<a id="root" href="/next?a=1#part">root</a> <a id="relative" href="deeper/page">relative</a>
<a id="private" href="/private">private</a> <a id="tab" href="/tab" target="_blank">tab</a>
<button id="script" onclick="location.href='/scripted'">script</button>
<form id="get" action="/search"><input name="q" value="x y"></form>
<form id="post" action="/save" method="post"><input name="submit" value="<b>&amp;"><textarea name="note">one
two</textarea></form>
<form id="upload" action="/upload" method="post" enctype="multipart/form-data"><input name="file" type="file"><input name="t" value="é"></form>
<form id="plain" action="/plain" method="post" enctype="text/plain"><input name="t" value="1"></form>
${url.pathname === "/holder" ? '<iframe src="/inside"></iframe>' : ""}`)
    },
  })
}

async function walk(browser: Browser, like: "as it is" | "as Safari"): Promise<void> {
  const name = `${browser.browserType().name()} ${like}`
  const proxy = new LocalPortProxy({ keepaliveMs: 60_000 })
  const sites = [project("one"), project("two")]
  const grants = sites.map((site) => proxy.grant("walk", site.port as number))
  const rove = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const target = proxy.resolveRequest(req, { allowRefererFallback: true })
      if (target instanceof Response) return target
      if (target) return proxy.handleHttp(req, target, { relayed: false })
      const { pathname } = new URL(req.url)
      if (["/sw.js", "/preview-frame.js", "/sw-media.js"].includes(pathname)) {
        const source = await readFile(join(PUBLIC, pathname), "utf8")
        const blind = source.replaceAll("event.clientId", '(event.request.mode === "navigate" ? "" : event.clientId)')
        return new Response(like === "as Safari" ? blind : source, { headers: { "Content-Type": "text/javascript" } })
      }
      return html(`<h1>${ROVE}</h1>`)
    },
  })
  const elsewhere = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => html(`<iframe src="http://localhost:${rove.port}/#embedded" referrerpolicy="no-referrer"></iframe>`),
  })
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const heading = (at: Page | Frame) => at.locator("h1").innerText({ timeout: 1000 }).catch(() => at.locator("body").innerText().catch(() => ""))
  const lands = async (what: string, at: () => Page | Frame | undefined, want: string) => {
    let now = ""
    for (const end = Date.now() + 6000; Date.now() < end; await page.waitForTimeout(50)) {
      const frame = at()
      now = frame ? await heading(frame) : ""
      if (now.startsWith(want)) break
    }
    check(`${name}: ${what}`, now.startsWith(want), now)
  }
  const frame = (n: number) => () => page.frames().filter((f) => f.parentFrame() === page.mainFrame())[n]
  const press = (n: number, id: string) => frame(n)()?.locator(id).evaluate((el) => (el as HTMLElement).click())
  const send = (n: number, id: string) => frame(n)()?.locator(id).evaluate((el) => HTMLFormElement.prototype.submit.call(el))
  try {
    await page.goto(`http://localhost:${rove.port}/`)
    await page.evaluate(
      async ({ grants }) => {
        const controlled = new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }))
        await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
        const { active } = await navigator.serviceWorker.ready
        if (!navigator.serviceWorker.controller) await controlled
        active?.postMessage({ type: "rove.proxyHost", mode: "direct" })
        for (const { grant, port, basePath } of grants) {
          active?.postMessage({ type: "rove.proxyRegisterGrant", grant, port })
          const el = document.createElement("iframe")
          Object.assign(el, { src: `${basePath}`, referrerPolicy: "same-origin" })
          el.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups")
          document.body.append(el)
        }
      },
      { grants },
    )
    await lands("two previews open side by side", frame(0), "one GET /")
    await lands("the second preview is the other project", frame(1), "two GET /")
    for (const [n, project] of ["one", "two"].entries()) {
      await press(n, "#root")
      await lands(`a link from the root in ${project}`, frame(n), `${project} GET /next?a=1`)
      check(`${name}: the link keeps its anchor in ${project}`, frame(n)()?.url().endsWith("#part") === true, frame(n)()?.url())
      await press(n, "#relative")
      await lands(`a relative link in ${project}`, frame(n), `${project} GET /deeper/page`)
    }
    await press(0, "#script")
    await lands("a script that changes the address", frame(0), "one GET /scripted")
    await press(0, "#root")
    await lands("a link after that", frame(0), "one GET /next?a=1")
    await frame(0)()?.evaluate(() => history.back())
    await lands("back", frame(0), "one GET /scripted")
    await frame(0)()?.evaluate(() => history.back())
    await lands("back again", frame(0), "one GET /deeper/page")
    await frame(0)()?.evaluate(() => history.forward())
    await lands("forward", frame(0), "one GET /scripted")
    await frame(0)()?.evaluate(() => history.forward())
    await lands("forward again", frame(0), "one GET /next?a=1")
    await press(0, "#private")
    await lands("a link to a page that sends no referrer", frame(0), "one GET /private")
    await press(0, "#root")
    await lands("a link from a page that sends no referrer", frame(0), "one GET /next?a=1")
    await send(1, "#get")
    await lands("a form that reads", frame(1), "two GET /search?q=x+y")
    await send(1, "#post")
    await lands("a form that saves", frame(1), "two POST /save|submit=<b>&|note=one two")
    await frame(1)()?.locator("#upload input").first().setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("héllo") })
    await send(1, "#upload")
    await lands("a form with a file", frame(1), "two POST /upload|file=a.txt:text/plain")
    check(`${name}: the file and field arrive whole`, /héllo\|t=é$/.test(await heading(frame(1)() as Frame)), await heading(frame(1)() as Frame))
    await frame(0)()?.evaluate(() => location.assign("/holder"))
    await lands("a page with a frame of its own", frame(0), "one GET /holder")
    const inner = await frame(0)()?.childFrames()[0]?.locator("h1").count().catch(() => 0)
    check(`${name}: the sandbox keeps that inner frame empty`, inner === 0, String(inner))
    const opened = context.waitForEvent("page")
    await frame(0)()?.locator("#tab").click()
    const tab = await opened
    await lands("a link that opens a new tab", () => tab, "one GET /tab")
    await tab.close()
    await lands("the other preview stayed where it was", frame(1), "two POST /upload")
    await page.evaluate(() => {
      const el = document.createElement("iframe")
      el.src = "/own#x"
      document.body.append(el)
    })
    await lands("a frame Rove opens itself", frame(2), ROVE)
    if (like === "as Safari") {
      await send(0, "#plain")
      await lands("a plain-text form", frame(0), "one POST /plain|t=1")
      await page.evaluate(() => {
        const el = document.querySelectorAll("iframe")[2] as HTMLIFrameElement
        ;(el.contentWindow as Window).location.href = "/lost"
      })
      await lands("a page of no known preview says so", frame(2), "Rove cannot tell which preview")
    }
    await page.goto(`http://127.0.0.1:${elsewhere.port}/`)
    await lands("Rove inside another site's frame", frame(0), ROVE)
  } catch (err) {
    check(`${name}: the walk finished`, false, String(err).split("\n")[0])
  }
  await context.close()
  for (const server of [...sites, rove, elsewhere]) server.stop(true)
}

const inWebKit = process.env.ROVE_WALK_BROWSER === "webkit"
const browser = await (inWebKit ? webkit : chromium).launch()
const looks = inWebKit ? (["as it is"] as const) : (["as it is", "as Safari"] as const)
plan(looks.length)
for (const look of looks) {
  await walk(browser, look)
  done()
}
await browser.close()
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("preview links: all steps passed")
process.exit(0)
