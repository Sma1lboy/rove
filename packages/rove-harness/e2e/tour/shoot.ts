
import { type ChildProcess, spawn } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { join } from "node:path"
import { type Browser, type BrowserContext, type Page, chromium } from "@playwright/test"
import { type Locale, type Report, runSteps, scrollTo, settle, trackWire } from "./drive.ts"
import { type Entry, type HomeKind, MANIFEST, type Target, type Viewport } from "./manifest.ts"
import { type Home, api, seedHome, settled, stopHome } from "./seed.ts"
import { THEME_READY } from "./theme.ts"

export type Variant = "default" | "light" | "zh"
export interface Shot {
  readonly file: string
  readonly entry: string
  readonly caption: string
  readonly viewport: Viewport
  readonly variant: Variant
  readonly page: number
  readonly moving?: readonly (readonly number[])[]
}
export interface ShootOptions {
  readonly checkout: string
  readonly out: string
  readonly runRoot: string
  readonly viewports: readonly Viewport[]
  readonly variants: readonly Variant[]
  readonly filter?: RegExp
  readonly window?: WindowDriver
  readonly theme?: string
}
export interface WindowDriver {
  open(url: string, entry: Entry): Promise<Page>
  capture(page: Page): Promise<Buffer>
  close(): Promise<void>
}

const SIZES: Record<Viewport, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  phone: phoneSize(process.env.ROVE_TOUR_PHONE),
}
const NARROW = SIZES.phone.width < 560
const AUDIT = Boolean(process.env.ROVE_TOUR_AUDIT)
const READY: Record<HomeKind, Target> = {
  full: "Fix login redirect loop",
  empty: { t: "rail.settings" },
  token: { css: "input" },
}

function phoneSize(text = "390x844"): { width: number; height: number } {
  const [width, height] = text.split("x").map(Number)
  if (!width || !height) throw new Error(`ROVE_TOUR_PHONE must look like 390x844, got ${text}`)
  return { width, height }
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
    server.on("error", reject)
  })
}

export interface Bridge {
  readonly home: Home
  readonly url: string
  readonly proc: ChildProcess
}

export async function startBridge(home: Home, port?: number, relay?: string, host?: string, flags: readonly string[] = []): Promise<Bridge> {
  port ??= await freePort()
  const far = process.env.ROVE_WALK_BRIDGE
  const [cmd, args] = far
    ? ["bash", [far, String(port), ...(relay ? ["--preset", "relay", "--relay-server", relay] : []), ...flags]]
    : ["bun", ["--conditions=browser", join(home.roveDir, "src/cli/rove.ts"), "--web", "--port", String(port), "--no-qr", ...(relay ? ["--preset", "relay", "--relay-server", relay] : []), ...(host ? ["--host", host] : []), ...flags]]
  const proc = spawn(cmd as string, args as string[], {
    cwd: home.root,
    env: home.env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  let seen = ""
  const url = await new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      seen += chunk.toString()
      const link = (relay ? /^(\S+\/#code=\S+)\s/m : /^open: (\S+)/m).exec(seen)?.[1]
      if (link) resolve(link)
    }
    proc.stdout!.on("data", read)
    proc.stderr!.on("data", read)
    proc.on("exit", () => reject(new Error(`rove --web exited before printing its link:\n${seen}`)))
  })
  return { home, url, proc }
}

export async function stopBridge(bridge: Bridge): Promise<void> {
  if (bridge.proc.exitCode !== null || bridge.proc.signalCode !== null) return
  const gone = new Promise((r) => bridge.proc.once("exit", r))
  bridge.proc.kill("SIGTERM")
  await gone
}

async function variantState(home: Home, variant: Variant): Promise<void> {
  if (variant === "default") return
  const path = join(home.home, ".config", "rove", "state.json")
  const state = JSON.parse(await readFile(path, "utf8"))
  Object.assign(state, variant === "light" ? { themeMode: "light" } : { locale: "zh" })
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`)
}

export async function shoot(opts: ShootOptions, log: (line: string) => void): Promise<{ shots: Shot[]; failures: string[] }> {
  const version = JSON.parse(await readFile(join(opts.checkout, "packages/rove/package.json"), "utf8")).version as string
  const roveDir = join(opts.checkout, "packages/rove")
  const wanted = MANIFEST.filter((e) => Boolean(e.theme) === Boolean(opts.theme) && (!opts.filter || opts.filter.test(e.id)))
  const shots: Shot[] = []
  const failures: string[] = []
  await mkdir(opts.out, { recursive: true })
  const browser: Browser | null = opts.window ? null : await chromium.launch()

  for (const variant of opts.variants) {
    const entries = wanted.filter((e) => (variant === "default" || e.variants) && (opts.window ? true : !e.electron))
    const kinds = [...new Set(entries.filter((e) => e.electron !== "only").map((e) => e.home ?? "full"))]
    const homes = new Map<HomeKind, Home>()
    const bridges = new Map<HomeKind, Bridge>()
    const runRoot = join(opts.runRoot, variant)
    let seededAt = Date.now()
    try {
      for (const kind of kinds) {
        const started = Date.now()
        const home = await seedHome(kind === "full" ? "full" : "empty", join(runRoot, kind), roveDir, version, opts.theme)
        if (kind === "token") {
          await mkdir(join(home.home, ".rove", "bridge"), { recursive: true })
          await writeFile(join(home.home, ".rove", "bridge", "config.json"), `${JSON.stringify({ auth: "token" })}\n`)
        }
        await variantState(home, variant)
        homes.set(kind, home)
        seededAt = Date.now()
        bridges.set(kind, await startBridge(home))
        await settled(home)
        log(`  ${variant}/${kind}: seeded and serving in ${((Date.now() - started) / 1000).toFixed(1)}s`)
      }
      const viewports = opts.window ? (["desktop"] as const) : opts.viewports
      const contexts = new Map<Viewport, BrowserContext>()
      for (const viewport of browser ? viewports : []) {
        const context = await browser!.newContext({
          viewport: SIZES[viewport],
          deviceScaleFactor: viewport === "phone" ? 2 : 1,
          isMobile: viewport === "phone",
          hasTouch: viewport === "phone",
          reducedMotion: "reduce",
          colorScheme: variant === "light" ? "light" : "dark",
          locale: variant === "zh" ? "zh-CN" : "en-US",
        })
        await context.addInitScript(SEEDED_RANDOM)
        if (!opts.theme) await context.clock.setFixedTime(seededAt + 12 * 60_000)
        contexts.set(viewport, context)
      }
      for (const entry of entries) {
        for (const viewport of viewports) {
          if (!(entry.on ?? ["desktop"]).includes(viewport)) continue
          if (viewport === "phone" && !NARROW && !(entry.steps || entry.storage || entry.home)) continue
          const name = `${entry.id}${viewport === "phone" ? "-phone" : ""}${variant === "default" ? "" : `-${variant}`}`
          const kind = entry.home ?? "full"
          const t0 = Date.now()
          try {
            const broken: string[] = []
            shots.push(...(await inTime(shootEntry({ entry, viewport, variant, name, bridges, kind, context: contexts.get(viewport), opts, broken }))))
            failures.push(...broken.map((what) => `${name}: ${what}`))
            log(`  ${broken.length ? "✗" : "✓"} ${name} (${Date.now() - t0}ms)${broken.map((what) => `\n      ${what}`).join("")}`)
          } catch (err) {
            failures.push(`${name}: ${String(err).split("\n")[0]}`)
            log(`  ✗ ${name}: ${String(err).split("\n")[0]}`)
          }
        }
      }
      for (const context of contexts.values()) await context.close()
    } finally {
      for (const bridge of bridges.values()) await stopBridge(bridge)
      for (const home of homes.values()) stopHome(home)
    }
  }
  await browser?.close()
  return { shots, failures }
}

const STUCK_MS = 60_000
const inTime = <T>(shot: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const stuck = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`stuck for ${STUCK_MS / 1000}s`)), STUCK_MS)
  })
  return Promise.race([shot, stuck]).finally(() => clearTimeout(timer))
}

function reportEvent(home: Home, event: Report): void {
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === event.title)
  if (!task) throw new Error(`no seeded session titled ${event.title}`)
  const detail = event.tool ? ["--detail", JSON.stringify({ tool: { name: event.tool } })] : []
  api(home, ["engine-report", "--task-id", task.id, "--tab", "tab-1", "--kind", event.kind, ...detail])
}

interface EntryRun {
  readonly entry: Entry
  readonly viewport: Viewport
  readonly variant: Variant
  readonly name: string
  readonly kind: HomeKind
  readonly bridges: Map<HomeKind, Bridge>
  readonly context: BrowserContext | undefined
  readonly opts: ShootOptions
  readonly broken: string[]
}

async function shootEntry({ entry, viewport, variant, name, kind, bridges, context, opts, broken }: EntryRun): Promise<Shot[]> {
  const bridge = entry.electron === "only" ? undefined : bridges.get(kind)
  const shots: Shot[] = []
  let page: Page | null = null
  try {
    const url = bridge ? (kind === "token" ? bridge.url.replace(/#.*/, "") : bridge.url) : ""
    if (opts.window) page = await opts.window.open(url, entry)
    else {
      page = await context!.newPage()
      trackWire(page)
      if (opts.theme) {
        page.on("pageerror", (err) => broken.push(`page error: ${err.message.split("\n")[0]}`))
        page.on("console", (msg) => msg.type() === "error" && broken.push(`console error: ${msg.text().split("\n")[0]}`))
      }
      await page.goto(url)
    }
    const locale: Locale = variant === "zh" ? "zh" : "en"
    if (bridge) {
      await page.evaluate((storage) => {
        localStorage.clear()
        sessionStorage.clear()
        for (const [k, v] of Object.entries(storage)) sessionStorage.setItem(k, v)
      }, entry.storage ?? {})
      await page.reload()
      await runSteps(page, [{ wait: opts.theme ? { has: THEME_READY } : kind === "empty" && viewport === "phone" && NARROW ? { css: "[data-phone-tabs]" } : READY[kind] }], locale, false)
    }
    const steps = (viewport === "phone" && NARROW ? (entry.phoneSteps ?? entry.steps) : entry.steps) ?? []
    await runSteps(page, steps, locale, viewport === "phone", bridge && ((event) => reportEvent(bridge.home, event)))
    if (entry.offline && bridge) {
      await stopBridge(bridge)
      await page.waitForFunction(() => /reconnect|disconnect|lost|offline/i.test(document.body.innerText), undefined, { timeout: 20_000 })
    }
    if (!steps.some((s) => "hover" in s)) await page.mouse.move(SIZES[viewport].width - 2, SIZES[viewport].height - 2)
    if (opts.theme) broken.push(...(await page.evaluate(THEME_FAULTS)))
    const shown = page
    const capture = () => (opts.window ? opts.window.capture(shown) : shown.screenshot({ animations: "disabled", caret: "hide" }))
    for (let n = 0; n <= (entry.pages ?? 0); n++) {
      if (n > 0 && !(await scrollTo(page, n))) break
      const file = `${name}${n > 0 ? `-p${n + 1}` : ""}.png`
      await writeFile(join(opts.out, file), await settle(page, capture))
      const moving = opts.window ? undefined : await page.evaluate(MOVING)
      if (AUDIT && viewport === "phone") await writeFile(join(opts.out, file.replace(/png$/, "audit.json")), JSON.stringify(await page.evaluate(PHONE_AUDIT), null, 1))
      shots.push({ file, entry: entry.id, caption: entry.caption, viewport, variant, page: n + 1, moving })
    }
    return shots
  } catch (err) {
    if (page) await page.screenshot({ path: join(opts.out, `failed-${name}.png`) }).catch(() => {})
    throw err
  } finally {
    if (!opts.window) await page?.close()
    if (entry.offline && bridge) bridges.set(kind, await startBridge(bridge.home))
  }
}

const THEME_FAULTS = () => {
  const banners = [...document.querySelectorAll("[data-theme-package-error-banner]")].map((e) => `slot failed: ${e.textContent?.trim()}`)
  const overrun = (e: HTMLElement): number => {
    const box = e.getBoundingClientRect()
    if (box.width <= 1 || box.height <= 1) return 0
    if (getComputedStyle(e).textOverflow !== "ellipsis" && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "hidden")
      return e.scrollWidth - e.clientWidth
    for (let up = e.parentElement; up; up = up.parentElement) {
      const flow = getComputedStyle(up).overflowX
      if (flow === "auto" || flow === "scroll") return 0
      if ((flow === "hidden" || flow === "clip") && getComputedStyle(up).textOverflow === "ellipsis") return 0
      if (flow === "hidden" || flow === "clip") return Math.max(0, Math.min(box.right, innerWidth + box.width) - up.getBoundingClientRect().right)
    }
    return Math.max(0, box.right - innerWidth)
  }
  const cut = [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((e) => !e.closest(".xterm") && e.children.length === 0 && e.textContent?.trim() && overrun(e) > 2)
    .map((e) => `text cut off: "${e.textContent!.trim().slice(0, 40)}"`)
  return [...banners, ...new Set(cut)]
}

const PHONE_AUDIT = () => {
  const name = (e: Element) => (e.getAttribute("aria-label") || e.textContent?.trim() || e.getAttribute("title") || e.tagName).slice(0, 40)
  const owns = (e: Element, x: number, y: number) => {
    const hit = document.elementFromPoint(x, y)
    return Boolean(hit && (e.contains(hit) || hit.closest("label")?.contains(e)))
  }
  const small = [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], [role=checkbox], [role=radio]")]
    .filter((e) => !e.closest(".xterm"))
    .flatMap((e) => {
      const r = e.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      if (r.width < 1 || r.height < 1 || x < 0 || y < 0 || x > innerWidth || y > innerHeight || !owns(e, x, y)) return []
      const wide = r.width >= 44 || (owns(e, x - 21, y) && owns(e, x + 21, y))
      const tall = r.height >= 44 || (owns(e, x, y - 21) && owns(e, x, y + 21))
      return wide && tall ? [] : [{ name: name(e), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }]
    })
  const tiny = [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((e) => !e.closest(".xterm") && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
    .flatMap((e) => {
      const r = e.getBoundingClientRect()
      const size = Number.parseFloat(getComputedStyle(e).fontSize)
      return size < 12 && r.width > 0 && r.top < innerHeight && r.bottom > 0 ? [{ name: name(e), size }] : []
    })
  const zooms = [...document.querySelectorAll<HTMLElement>("input, textarea, select")]
    .filter((e) => e.getBoundingClientRect().width > 0 && Number.parseFloat(getComputedStyle(e).fontSize) < 16)
    .map((e) => ({ name: name(e) || e.getAttribute("placeholder") || e.tagName, size: Number.parseFloat(getComputedStyle(e).fontSize) }))
  return { small, tiny, zooms, wider: document.documentElement.scrollWidth - innerWidth }
}

const MOVING = () =>
  [...document.querySelectorAll("[data-dots]")].map((e) => {
    const r = e.getBoundingClientRect()
    return [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * devicePixelRatio))
  })

const SEEDED_RANDOM = `(() => { let s = 0x2f6b1d; Math.random = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x80000000 } })()`

