import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { type App, launch, sleep, until } from "./app.ts"
import type { Backend } from "./backend.ts"
import { CHAT, chatButton, find, reveal, row } from "./probe.ts"
import type { Report } from "./report.ts"

interface Web {
  ID: number
  PID: number
  At: [number, number, number, number]
  Shown: boolean
  Opacity: number
}
type Point = [number, number]
// A screen without Retina puts a web view on whole points, up to one away from its element.
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 1)
const seen = (value: unknown) => JSON.stringify(value)
const SESSION = "Upgrade React to 19"

const site = () => {
  const asked: { path: string; cookie: string | null; referer: string | null }[] = []
  const page = (path: string) =>
    path === "/inner"
      ? `<!doctype html><title>inner</title><body style="margin:0;height:50px"><script>
const tried = (act) => { try { return String(act()) } catch (e) { return "refused" } }
addEventListener("message", (e) => parent.postMessage({ back: e.data, from: e.origin }, "*"))
parent.postMessage({ origin, cookie: tried(() => document.cookie), above: tried(() => parent.location.href),
  storage: tried(() => localStorage.length), app: typeof mygo + typeof __rove + typeof __host }, "*")
</script>`
      : `<!doctype html><title>Page ${path}</title><h1>${path}</h1><a href="/two">two</a>
<button onclick="history.pushState(0, '', '/pushed'); document.title = 'Pushed'">push</button>`
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: ({ url, headers }) => {
      const path = new URL(url).pathname
      asked.push({ path, cookie: headers.get("cookie"), referer: headers.get("referer") })
      return new Response(page(path), { headers: { "content-type": "text/html", "set-cookie": "seen=1" } })
    },
  })
  return { asked, url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}

function eyes(app: App) {
  const answer = async (name: string, op: string, arg: string) => {
    await app.ev(`(delete globalThis.${name}, __host("${op}", ${seen(arg)}))`)
    return until(op, () => app.ev(`globalThis.${name} === undefined ? null : [globalThis.${name}]`)).then(([v]) => v)
  }
  const facts = (): Promise<{ frames: number; webs: Web[] }> => answer("__webs", "web-check", "")
  return {
    facts,
    webs: async () => (await facts()).webs,
    // Whether the pointer at this point is a page's.
    overPage: async (x: number, y: number) => (await answer("__hit", "web-hit", `${x} ${y}`)) === 1,
    act: (op: string, id: number, more: object) => app.ev(`__host("${op}", ${seen(seen({ id, ...more }))})`),
    go: async (what: string, at: string) => app.click(...((await until(what, () => app.ev(at))) as Point)),
  }
}

const running = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
// A web view has no process, and says 0, until its page starts to load.
const ended = async (pid = 0) =>
  pid > 0 &&
  until("the page's process to end", () => !running(pid), 15_000).then(
    () => true,
    () => false,
  )

async function colourAt(app: App, x: number, y: number) {
  const png = `${app.root}/window.png`
  await app.shot(png)
  Bun.spawnSync(["sips", "-s", "format", "bmp", png, "--out", `${png}.bmp`])
  const b = readFileSync(`${png}.bmp`)
  const [start, width, height, bytes] = [b.readUInt32LE(10), b.readInt32LE(18), b.readInt32LE(22), b.readUInt16LE(28) / 8]
  const scale = width / ((await app.ev("innerWidth")) as number)
  const line = height > 0 ? height - 1 - Math.round(y * scale) : Math.round(y * scale)
  const at = start + line * Math.ceil((width * bytes) / 4) * 4 + Math.round(x * scale) * bytes
  return [b[at + 2], b[at + 1], b[at]].join()
}

const FRAME = (src: string) => `(() => {
  globalThis.heard = []
  globalThis.loads = 0
  const box = globalThis.box = document.createElement("div")
  box.style.cssText = "position:fixed;left:300px;top:100px;width:500px;height:300px;overflow-y:auto;z-index:50;background:#fff"
  const frame = globalThis.frame = document.createElement("iframe")
  frame.style.cssText = "display:block;width:100%;height:250px"
  frame.setAttribute("sandbox", "allow-scripts")
  frame.onload = () => loads++
  addEventListener("message", (e) => e.source === frame.contentWindow && heard.push([e.data, e.origin]))
  frame.src = ${seen(src)}
  const rest = document.createElement("div")
  rest.style.height = "900px"
  box.append(frame, rest)
  document.body.append(box)
})()`

async function frames(app: App, report: Report, other: ReturnType<typeof site>) {
  const { webs, overPage, act } = eyes(app)
  report.add("webview: no page, no web view", (await webs()).length === 0)
  await app.ev(FRAME(`${other.url}/inner`))
  await until("the frame", () => app.ev("loads && heard.length"))
  await app.ev(`frame.contentWindow.postMessage({ n: [1, "é"] }, "*")`)
  await until("the frame's answer", () => app.ev("heard.length > 1"))
  const origin = await app.ev("location.origin")
  const [said, back] = await app.ev("heard")
  report.add(
    "webview: messages go both ways, with a sandboxed frame's origin",
    seen(back) === seen([{ back: { n: [1, "é"] }, from: origin }, "null"]) && (await app.ev("loads")) === 1,
    seen(back),
  )
  const told = other.asked.find(({ path }) => path === "/inner")!
  report.add(
    "webview: a frame reaches no storage, no page above it, no function of the app, and is sent no token",
    seen(said) ===
      seen([
        { origin: "null", cookie: "refused", above: "refused", storage: "refused", app: "undefined".repeat(3) },
        "null",
      ]) &&
      !told.cookie &&
      !/token/.test(told.referer ?? ""),
    seen([said, told]),
  )

  const [web] = await webs()
  report.add("webview: a frame shows where its element is", web!.Shown && near(web!.At, [300, 100, 500, 250]), seen(web))
  await app.ev("box.scrollTop = 100")
  await sleep(400)
  const [scrolled] = await webs()
  report.add("webview: it scrolls and is cut with what is around it", near(scrolled!.At, [300, 100, 500, 150]), seen(scrolled))
  await app.ev("box.scrollTop = 0")
  await act("web-turn", web!.ID, { req: -40 })
  const chained = await until("the wheel to pass", () => app.ev("box.scrollTop"), 3000).catch(() => 0)
  report.add("webview: the wheel over a page that cannot scroll scrolls what is around it", chained === 40, `${chained}`)
  await app.ev("box.scrollTop = 0")

  await app.ev(`(() => {
    const menu = globalThis.over = document.createElement("div")
    menu.style.cssText = "position:fixed;left:400px;top:150px;width:200px;height:100px;z-index:60;background:#204060"
    menu.onclick = () => heard.push("menu")
    document.body.append(menu)
  })()`)
  await sleep(400)
  const [on, beside] = [await overPage(500, 200), await overPage(700, 200)]
  const colour = await colourAt(app, 500, 200)
  await app.click(500, 200)
  await sleep(300)
  const clicked = await app.ev(`heard.includes("menu")`)
  report.add(
    "webview: a menu over a page is drawn over it and takes the click",
    !on && beside && clicked && colour === "32,64,96",
    seen({ on, beside, clicked, colour }),
  )
  await app.ev("over.remove()")
  const again = await until("the pointer", () => overPage(500, 200), 3000).catch(() => false)
  report.add("webview: the page has the pointer back once the menu is gone", again)

  await app.ev("box.remove()")
  const gone = await ended(web!.PID)
  report.add("webview: a removed frame's process ends", gone && (await webs()).length === 0, `process ${web!.PID}`)
}

// On the demo's data, where nothing else happens meanwhile.
async function still(report: Report) {
  const app = await launch()
  try {
    const { facts, webs, go } = eyes(app)
    await go("the chat", find(CHAT))
    await go("the chat button", chatButton)
    await sleep(5000)
    const count = async () => {
      const was = (await facts()).frames
      await sleep(4000)
      return (await facts()).frames - was
    }
    const without = await count()
    await app.ev(FRAME(""))
    await app.ev(
      `(frame.removeAttribute("src"), frame.setAttribute("srcdoc", "<style>@keyframes a{to{rotate:1turn}}p{animation:a 1s infinite}</style><p>x"))`,
    )
    await until("the page", async () => (await webs())[0]?.Shown && (await app.ev("loads")))
    await sleep(1500)
    const drawn = await count()
    report.add(
      "webview: a page that moves makes the window draw nothing",
      drawn <= without + 1,
      `${drawn} frames in 4 s, ${without} with no page`,
    )
  } finally {
    await app.close()
  }
}

const WIDGET = `Here it is\n\n\`\`\`rove-widget
<rove-title>Loan</rove-title>
<rove-slider name="amount" label="Amount" min="0" max="10" value="4"></rove-slider>
<rove-value name="twice" label="Twice"></rove-value>
<rove-send label="Use this"></rove-send>
<script>rove.compute((v) => ({ twice: v.amount * 2, send: "Go with " + v.amount * 2 }))</script>
\`\`\``

const SPACE = `<!doctype html><title>Board</title><p id="who"></p><button style="position:fixed;left:0;top:0;width:200px;height:60px">write</button><script>
document.querySelector("button").onclick = () => rove.data.set("card/new", { title: "from the page" })
</script>`

async function pages(app: App, report: Report, backend: Backend, space: string) {
  const { webs, act, go } = eyes(app)
  await go("the chat with a widget", row("Yuzu"))
  const offered = await until("the widget", () => app.ev(`document.body.textContent.includes("Go with 8")`), 15_000).catch(
    () => false,
  )
  const widget = await until("its height", async () => (await webs()).find((web) => web.At[3] > 60), 5000).catch(
    () => undefined,
  )
  report.add("webview: a widget works out its numbers and takes its height", offered && !!widget, seen(widget))

  await go("the space", find("Release board"))
  const shown = await until(
    "the space's page",
    async () => (await webs()).find((web) => web.ID !== widget?.ID && web.Shown && web.Opacity === 1),
    15_000,
  ).catch(() => null)
  report.add("webview: a space shows its page", !!shown, seen(shown))
  if (!shown) return
  const written = () => {
    try {
      return seen(backend.run("space-get", "--space", space, "--key", "card/new"))
    } catch {
      return "no such row yet"
    }
  }
  const kept = await until(
    "the row",
    async () => {
      await act("web-click", shown.ID, { script: "100 30" })
      await sleep(300)
      return written().includes("from the page")
    },
    8000,
  ).catch(() => false)
  report.add("webview: what a space's page writes is kept", kept)
  report.add("webview: the widget's page is gone with its chat", await ended(widget?.PID))
}

const middle = (selector: string) =>
  `(() => { const r = document.querySelector(${seen(selector)})?.getBoundingClientRect(); return r?.width ? [r.left + Math.min(r.width / 2, 40), r.top + r.height / 2] : null })()`

// Each page asks for a picture no page may load. rove-web then names it
// beside the page, so its name says the script ran and was held back.
const ASKS = (name: string) => `<script>new Image().src = "https://held.invalid/${name}"</script>`
const OUTPUT = `<div style="height:240px">output</div>${ASKS("cell")}`
const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { language_info: { name: "python" } },
  cells: [
    {
      cell_type: "code",
      execution_count: 1,
      metadata: {},
      source: "chart()",
      outputs: [{ output_type: "display_data", metadata: {}, data: { "text/html": OUTPUT } }],
    },
  ],
}

async function files(app: App, report: Report, backend: Backend) {
  const { webs, go } = eyes(app)
  const task = backend.run("list").tasks.find(({ title }: { title: string }) => title === SESSION)
  writeFileSync(`${task.worktreePath}/page.html`, `<!doctype html><h1>Page</h1>${ASKS("page")}`)
  writeFileSync(`${task.worktreePath}/report.ipynb`, seen(NOTEBOOK))
  const { dir } = backend.run("doc-list", "--task-id", task.id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(`${dir}/plan.md`, "# Release plan\n\nShip it.\n")
  const state = `${backend.root}/home/.config/rove/state.json`
  writeFileSync(state, seen({ ...JSON.parse(readFileSync(state, "utf8")), "pages.server": "http://127.0.0.1:9" }))

  await until(SESSION, () => app.ev(reveal(SESSION)))
  await sleep(300)
  await go("the session", row(SESSION))
  await go("the browser button", find("Browser"))
  const show = async (name: string, asked: string, fits: (web: Web) => boolean) => {
    await go("the address bar", middle(".browser-url"))
    await sleep(200)
    await app.input({ type: "command", text: "selectAll" })
    await app.input({ type: "text", text: `${task.worktreePath}/${name}` })
    await sleep(300)
    await app.press("Enter")
    const held = `[...document.querySelectorAll("[title]")].some((el) => el.getAttribute("title").includes("https://held.invalid/${asked}"))`
    const ran = await until("its script", () => app.ev(held), 10_000).catch(() => false)
    const web = await until("its page", async () => (await webs()).find((w) => w.Shown && w.Opacity === 1 && fits(w)), 5000).catch(
      () => null,
    )
    report.add(`webview: ${name} shows, its script runs and reaches no network`, ran && !!web, seen([ran, web]))
  }
  await show("page.html", "page", (web) => web.At[3] > 300)
  await show("report.ipynb", "cell", (web) => Math.abs(web.At[3] - 240) < 2)

  await go("the files button", find("Files"))
  const doc = `(() => {
    const r = [...document.querySelectorAll("[data-docs] button")].find((b) => b.textContent.includes("plan.md"))?.getBoundingClientRect()
    return r?.width ? [r.left + 30, r.top + r.height / 2] : null
  })()`
  const [x, y] = (await until("the document", () => app.ev(doc))) as Point
  await app.input({ type: "click", x, y, button: "right" })
  await go("Share…", find("Share…"))
  const box = `(() => { const r = document.querySelector('iframe[sandbox=""]')?.getBoundingClientRect(); return r?.width ? [r.x, r.y] : null })()`
  const at = (await until("the preview", () => app.ev(box), 10_000)) as Point
  const shared = await until("its page", async () => (await webs()).find((w) => w.Shown && near(w.At.slice(0, 2), at)), 5000).catch(
    () => null,
  )
  const held = shared ? [] : await webs()
  report.add("webview: the page a document would be shared as shows in its dialog", !!shared, seen([shared, at, held]))
}

async function browser(app: App, report: Report, other: ReturnType<typeof site>) {
  const { webs, go } = eyes(app)
  await until(SESSION, () => app.ev(reveal(SESSION)))
  await sleep(300)
  await go("the session", row(SESSION))
  await go("the browser button", find("Browser"))
  await go("the address bar", middle(".browser-url"))
  await sleep(200)
  await app.input({ type: "text", text: `${other.url}/one` })
  await sleep(300)
  await app.press("Enter")
  const state = `(() => {
    const off = (name) => document.querySelector('form button[aria-label="' + name + '"]').hasAttribute("disabled")
    return [new URL(document.querySelector(".browser-url").value || "http://none/").pathname, !off("Back"), !off("Forward")].join()
  })()`
  const becomes = async (what: string, want: string) => {
    let now = ""
    const ok = await until(want, async () => (now = await app.ev(state)) === want, 8000).catch(() => false)
    report.add(`webview: browser, ${what}`, !!ok, now)
  }
  await becomes("an address opens", "/one,false,false")
  const stage = "document.querySelector('[data-native-browser]')"
  const box = await app.ev(
    `(r => [r.x, r.y, Math.min(r.width, document.querySelector(".side-panel").getBoundingClientRect().right - r.x), r.height])(${stage}.getBoundingClientRect())`,
  )
  const tab = await until("the page", async () => (await webs()).find((web) => web.Shown)).catch(() => null)
  report.add("webview: browser, the page fills its panel", !!tab && near(tab.At.slice(0, 2), box) && tab.At[3] > 300 && near([tab.At[3]], [box[3]]), seen([tab?.At, box]))
  const run = (script: string) =>
    app.ev(`roveDesktop.browser.evaluate(${stage}.getAttribute("data-native-browser"), ${seen(script)})`)
  await until("the page's own title", async () => (await run("document.title")) === "Page /one")
  await run("setTimeout(() => document.querySelector('a').click())")
  await becomes("a link is followed", "/two,true,false")
  await run("setTimeout(() => document.querySelector('button').click())")
  await becomes("an address the page's script sets", "/pushed,true,false")
  await go("Back", middle('form button[aria-label="Back"]'))
  await becomes("back", "/two,true,true")
  await go("Forward", middle('form button[aria-label="Forward"]'))
  await becomes("forward", "/pushed,true,false")
  const before = other.asked.length
  await go("Reload", middle('form button[aria-label="Reload"]'))
  const again = await until("a reload", () => other.asked.length > before, 5000).catch(() => false)
  report.add("webview: browser, reload asks the site again", again)
  const { port } = new URL(await app.ev("location.origin"))
  const refused = await app.ev(
    `Promise.all(["127.0.0.1", "localhost"].map((host) => roveDesktop.browser.navigate(${stage}.getAttribute("data-native-browser"), "http://" + host + ":${port}/").then(() => "opened", () => "refused")))`,
  )
  await run(`setTimeout(() => open("http://localhost:${port}/"))`)
  await run(`setTimeout(() => (location.href = "http://localhost:${port}/"))`)
  await sleep(500)
  const stays = await run("location.port")
  report.add(
    "webview: browser, Rove's own address is refused by either name, and to a page's script",
    refused.join() === "refused,refused" && stays === new URL(other.url).port,
    seen([refused, stays]),
  )
  await becomes("a refused address leaves the tab as it was", "/pushed,true,false")
  const shot: string = await app.ev(`roveDesktop.browser.capture(${stage}.getAttribute("data-native-browser"))`)
  report.add("webview: browser, the page can be captured", shot.startsWith("iVBOR") && shot.length > 1000)

  await go("another chat", row("Yuzu"))
  await sleep(800)
  const hidden = (await webs()).find((web) => web.ID === tab?.ID)
  report.add("webview: browser, a tab of another session is out of the window and kept", !!hidden && !hidden.Shown)
  await go("the session", row(SESSION))
  const last = await until("the page again", async () => (await webs()).find((web) => web.ID === tab?.ID && web.Shown))
  await go("the tab's close button", middle('.side-panel [role="tablist"] button[aria-label="Close"]'))
  const over = await until("the tab to go", async () => !(await webs()).some((web) => web.ID === tab?.ID), 5000).catch(
    () => false,
  )
  report.add("webview: browser, a closed tab's process ends", over && (await ended(last.PID)), `process ${last.PID}`)
}

export async function checkWebviews(report: Report, backend: Backend) {
  const { space, page } = backend.run("space-create", "--title", "Release board")
  writeFileSync(page, SPACE)
  await backend.writes("Yuzu", WIDGET)
  const other = site()
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await frames(app, report, other)
    await pages(app, report, backend, space)
    await browser(app, report, other)
    await files(app, report, backend)
    await still(report)
  } finally {
    await app.close()
    other.stop()
  }
}
