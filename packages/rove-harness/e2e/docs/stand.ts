import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type BrowserContextOptions, type Locator, type Page, chromium, webkit } from "@playwright/test"
import { keepBlobs } from "../combined/blobs.ts"
import { PREFIX, claim, release, sweepStale } from "../away/cleanup.ts"
import { type Home, api, seedHome, stopHome } from "../tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "../tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
export const READER = "Fix login redirect loop"
export const WRITER = "Add rate limiting to /auth"
const failures: string[] = []
export const check = (what: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

export let home: Home
export let browser: Browser
export let dir = ""
let bridge: Bridge | null = null
export const address = () => (bridge as Bridge).url
export async function offline(meanwhile: () => Promise<void>): Promise<void> {
  const { url } = bridge as Bridge
  await stopBridge(bridge as Bridge)
  try {
    await meanwhile()
  } finally {
    bridge = await startBridge(home, Number(new URL(url).port))
  }
}

export async function late(context: BrowserContext, ops: readonly string[], ms: number): Promise<void> {
  const idOf = (message: string | Buffer) => /"id":(\d+)/.exec(String(message).slice(0, 120))?.[1]
  await context.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer()
    const held = new Set<string | undefined>()
    ws.onMessage((message) => {
      if (ops.some((op) => String(message).includes(`"op":"${op}"`))) held.add(idOf(message))
      server.send(message)
    })
    server.onMessage((message) => {
      const id = idOf(message)
      if (id && held.delete(id)) setTimeout(() => ws.send(message), ms)
      else ws.send(message)
    })
  })
}
export async function grab(page: Page, button: Locator): Promise<{ readonly y: number }> {
  const box = await button.boundingBox()
  if (!box) throw new Error("the button is not on screen")
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  return { y: box.y }
}

export const onDisk = (name: string) => readFile(join(dir, name), "utf8").catch(() => null)
export const until = async (ask: () => Promise<boolean>, ms = 12_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) if (await ask()) return true
  return ask()
}
export const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await mkdir(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

const browserSays = () => [
  "ResizeObserver loop completed with undelivered notifications.",
  `/${new URL(address()).host}/' from frame with URL 'about:srcdoc'. The frame attempting navigation of the top-level window is sandboxed, but the 'allow-top-navigation' flag is not set.`,
]

export async function visit(context: BrowserContext, taskId: string, phone = false, markdown = true): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const waiting = new Map<unknown, string>()
  let cut: string[] = []
  page.on("websocket", (socket) => {
    const read = (data: string | Buffer) => {
      try {
        return JSON.parse(String(data)) as { id?: unknown; op?: string }
      } catch {
        return {}
      }
    }
    socket.on("framesent", ({ payload }) => {
      const { id, op } = read(payload)
      if (op) waiting.set(id, op)
    })
    socket.on("framereceived", ({ payload }) => waiting.delete(read(payload).id))
    socket.on("close", () => {
      cut = [...waiting.values()]
      waiting.clear()
    })
  })
  page.on("pageerror", (err) => {
    if (err.message.includes("due to access control checks")) return
    const said = err.message.split("\n")[0] as string
    if (browserSays().includes(said)) return console.log(`· the browser itself says: ${said}`)
    setTimeout(() => check(`no page error (${said})`, false, { stack: err.stack, cut }), 300)
  })
  await page.addInitScript(
    ([id, markdown]) => {
      if (window !== window.top || self.origin === "null" || localStorage.getItem("rove.web.panels")) return
      if (markdown) localStorage.setItem("rove.web.docMarkdown", JSON.stringify({ on: true }))
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind: "files" }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
    },
    [taskId, markdown] as const,
  )
  await keepBlobs(page)
  await page.goto((bridge as Bridge).url)
  await pick(page, taskId, phone)
  if (phone) await toFiles(page)
  return page
}
export async function toFiles(page: Page): Promise<void> {
  const files = page.getByLabel("Search text in files").filter({ visible: true }).first()
  const shown = (name: string) => page.getByRole("menuitemradio", { name, exact: true }).filter({ visible: true }).first()
  const more = page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).first()
  const view = page.locator("[data-nav='view']").filter({ visible: true }).first()
  await files.or(more).or(view).first().waitFor()
  if (await until(() => files.isVisible(), 1500)) return
  if (await view.isVisible()) {
    await view.click()
    await page.locator("dialog[open]").getByText("Files", { exact: true }).filter({ visible: true }).click()
    return files.waitFor()
  }
  await more.click()
  if (!(await until(() => shown("Files").isVisible(), 1500))) await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
  await shown("Files").click()
  await files.waitFor()
}
export async function pick(page: Page, taskId: string, phone = false): Promise<void> {
  const row = phone ? `[data-row='${taskId}']` : `[data-rail-body] [data-row='${taskId}']`
  await page.locator(row).filter({ visible: true }).first().click()
}

export const list = (page: Page) => page.locator("[data-docs]").filter({ visible: true })
export const open = (page: Page, name: string) => list(page).getByRole("button", { name }).click()
export const mode = (page: Page, name: "View" | "Edit" | "History") => page.getByRole("radio", { name, exact: true }).filter({ visible: true }).click()
export const text = (page: Page) => page.locator("[data-doc-text]").filter({ visible: true })
export const editor = (page: Page) => page.locator("[data-text-editor] .cm-content").filter({ visible: true })
export const rich = (page: Page) => page.locator("[data-rich-editor] .ProseMirror").filter({ visible: true })
export const select = (page: Page, words: string) =>
  text(page)
    .locator("p", { hasText: words })
    .evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    })

export const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
export const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
}
export type Step = readonly [
  name: string,
  look: BrowserContextOptions,
  run: (context: BrowserContext, A: string, B: string) => Promise<void>,
]

interface Around {
  readonly prepare?: (root: string, A: string, B: string) => Promise<void>
  readonly after?: (A: string, B: string) => void
}

const T0 = Date.now()
const beats = new Map<string, number>()
let looks = 0
const root$ = (...args: string[]) => { const r = Bun.spawnSync(["sudo", ...args]); return r.stdout.toString() + r.stderr.toString() }
const frames = (text: string, most: number) => text.split("\n").filter((l) => /^(#|Thread |\[Current|Program terminated)/.test(l)).slice(0, most).map((l) => l.slice(0, 260)).join("\n")
const BT = ["-batch", "-nx", "-ex", "set pagination off", "-ex", "set debuginfod enabled off"]
const armCores = () => {
  console.log(root$("bash", "-c", `mkdir -p /tmp/cores && chmod 777 /tmp/cores && sysctl -w kernel.core_pattern=/tmp/cores/%p%E && prlimit --pid ${process.pid} --core=unlimited:unlimited && (command -v gdb || apt-get install -y -qq gdb > /dev/null 2>&1; command -v gdb)`))
}
const onStall = () => {
  for (const [id, last] of beats) {
    if (looks >= 4 || Date.now() - last < 10_000) continue
    beats.delete(id)
    looks++
    console.log(`~${at()} STALL ${id} silent ${Date.now() - last} ms`)
    const pids = Bun.spawnSync(["pgrep", "-f", "WebProcess"]).stdout.toString().trim().split("\n").filter(Boolean)
    for (const pid of pids) console.log(`~stack ${pid}\n${frames(root$("timeout", "60", "gdb", "-p", pid, ...BT, "-ex", "thread 1", "-ex", "bt 45"), 60)}`)
  }
}
const readCores = () => {
  for (const file of Bun.spawnSync(["ls", "/tmp/cores"]).stdout.toString().trim().split("\n").filter(Boolean)) {
    const exe = file.slice(file.indexOf("!")).replaceAll("!", "/")
    console.log(`~core ${file.split("!")[0]} ${exe.split("/").pop()}\n${frames(root$("timeout", "120", "gdb", exe, `/tmp/cores/${file}`, ...BT, "-ex", "bt 45"), 60)}`)
  }
}
export const at = () => ((Date.now() - T0) / 1000).toFixed(1)
export async function walk(steps: readonly Step[], { prepare, after }: Around = {}): Promise<never> {
  armCores()
  const root = await mkdtemp(join(tmpdir(), PREFIX))
  await sweepStale(tmpdir(), console.log)
  claim(root)
  try {
    const roveDir = join(REPO, "packages/rove")
    const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
    home = await seedHome("full", root, roveDir, version, undefined, `node ${join(REPO, "packages/rove-harness/e2e/away/claude.mjs")}`)
    const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
    const idOf = (title: string) => tasks.find((t) => t.title === title)?.id as string
    const [A, B] = [idOf(READER), idOf(WRITER)]
    dir = (api(home, ["doc-list", "--task-id", A]) as { dir: string }).dir
    await prepare?.(root, A, B)
    await mkdir(dir, { recursive: true })
    bridge = await startBridge(home)
    browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch({ headless: !process.env.ROVE_WALK_HEADED, logger: { isEnabled: (name: string) => name === "browser", log: (_n: string, _s: string, m: string | Error) => console.log(`~${at()} browser ${String(m).slice(0, 300)}`) } })
    const watch = setInterval(() => {
      onStall()
      const out = Bun.spawnSync(["ps", "-eo", "pid,rss,cputimes,args", "--sort=-rss"]).stdout.toString().split("\n")
      const mine = out.filter((l) => /WebKit|MiniBrowser|WPE|bun |node /.test(l)).slice(0, 7).map((l) => { const [pid, rss, cpu, ...args] = l.trim().split(/\s+/); return `${pid}:${Math.round(Number(rss) / 1024)}M:${cpu}s:${(args[0] as string).split("/").pop()}` })
      console.log(`~${at()} ps ${mine.join(" ")}`)
    }, 2000)
    watch.unref()
    const only = process.argv[2]
    for (const [name, look, run] of steps) {
      if (only && name !== only) continue
      try {
        console.log(`~${at()} step ${name}`)
        const ctx = await browser.newContext(look)
        let n = 0
        ctx.on("page", (page) => {
          const id = `${name}#${n++}`
          page.on("console", (m) => { if (m.text().startsWith("~beat")) { beats.set(id, Date.now()); console.log(`~${at()} ${id} ${m.text()}`) } })
          page.on("close", () => beats.delete(id))
          page.on("console", (m) => m.type() === "error" && console.log(`~${at()} ${id} console ${m.text().slice(0, 200)}`))
          page.on("crash", () => { beats.delete(id); console.log(`~${at()} ${id} CRASH`) })
        })
        await ctx.addInitScript(() => {
          if (window !== window.top) return
          const c = { push: 0, go: 0, pop: 0, raf: 0, mut: 0, sock: 0 }
          const wrap = (o: any, k: string, key: keyof typeof c) => { const was = o[k]; o[k] = function (...a: unknown[]) { c[key]++; return was.apply(this, a) } }
          wrap(history, "pushState", "push"); wrap(history, "go", "go"); wrap(history, "back", "go"); wrap(window, "requestAnimationFrame", "raf")
          addEventListener("popstate", () => { c.pop++ })
          new MutationObserver((r) => { c.mut += r.length }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
          let last = performance.now()
          setInterval(() => { const now = performance.now(); console.log("~beat " + JSON.stringify({ late: Math.round(now - last - 2000), ...c, nodes: document.getElementsByTagName("*").length, canvas: document.querySelectorAll("canvas").length })); last = now }, 2000)
        })
        await run(ctx, A, B)
      } catch (err) {
        check(`${name}: ${String(err).split("\n").slice(0, 3).join(" ")}`, false)
        for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await shoot(page, `failed-${name}-${i}`).catch(() => {})
      }
      for (const context of browser.contexts()) await context.close()
    }
    after?.(A, B)
  } finally {
    await browser?.close()
    if (bridge) await stopBridge(bridge)
    if (home) stopHome(home)
    await release(root, false)
  }
  await Bun.sleep(3000)
  readCores()
  console.log("~kernel " + Bun.spawnSync(["bash", "-c", "free -m; nproc; sudo dmesg | grep -iE 'segfault|oom|killed|trap|webkit' | tail -20; coredumpctl list --no-pager 2>&1 | tail -5"]).stdout.toString())
  if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
  console.log(`LAB ${failures.length ? "red" : "green"}`)
  process.exit(1)
}
