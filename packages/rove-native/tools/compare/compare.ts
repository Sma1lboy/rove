import { loadavg } from "node:os"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { engine } from "../../../rove-harness/e2e/browser.ts"
import { settle, trackWire } from "../../../rove-harness/e2e/tour/drive.ts"
import { homeEnv, stopHome } from "../../../rove-harness/e2e/tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "../../../rove-harness/e2e/tour/shoot.ts"
import { nativeTexts, webTexts } from "./measure.ts"
import { Native } from "./native.ts"
import { type Result, compose, writeReport } from "./report.ts"
import { type Browser, type Page, SCENES, type Scene } from "./scenes.ts"
import { type Seeded, chatIds, keptHome, processesUnder, reportStates, seedEmpty, seedFull } from "./seed.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const ROVE_DIR = join(REPO, "packages/rove")
const SIZE = { width: 1440, height: 900 }
const OFFLINE_MS = 9000
const WORKERS = 3
const VARIANTS = ["light-zh", "dark-zh", "light-en", "dark-en"]

const { values: flags } = parseArgs({
  options: {
    only: { type: "string" },
    variants: { type: "string", default: VARIANTS.join(",") },
    out: { type: "string", default: "/tmp/native-compare" },
    bin: { type: "string" },
    "no-build": { type: "boolean", default: false },
    hold: { type: "boolean", default: false },
    root: { type: "string" },
    seed: { type: "boolean", default: false },
    end: { type: "boolean", default: false },
  },
})
const out = resolve(flags.out!)
const scenes = SCENES.filter((scene) => !flags.only || new RegExp(flags.only).test(scene.id))
const variants = flags.variants!.split(",").filter(Boolean)
for (const name of variants)
  if (!VARIANTS.includes(name)) throw new Error(`--variants: ${name} is not one of ${VARIANTS.join(", ")}`)
if (!scenes.length) throw new Error(`--only matched none of: ${SCENES.map((scene) => scene.id).join(", ")}`)

if (flags["no-build"] && !flags.bin) throw new Error("--no-build needs --bin <path to a built rove-native>")

if (flags.root && !/^(\/private)?\/tmp\/rove-native-cmp-[\w-]+$/.test(flags.root))
  throw new Error("--root must look like /tmp/rove-native-cmp-<name>")
if (flags.root) await mkdir(flags.root, { recursive: true })
const root = await realpath(flags.root ?? (await mkdtemp("/tmp/rove-native-cmp-")))
const bin = flags.bin ? resolve(flags.bin) : join(root, "bin", "rove-native")
const log = (line: string) => console.log(line)
const seeds = new Map<string, Seeded>()
const bridges = new Map<string, Bridge>()
const ports = new Map<string, number>()
const results: Result[] = []
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim()
const order = VARIANTS.flatMap((variant) => SCENES.map((scene) => `${scene.id}-${variant}`))
let browser: Browser | undefined
const running = new Set<Native>()

const homeOf = (scene: Scene) => scene.home ?? "full"

async function serve(kind: string): Promise<Bridge> {
  const port = ports.get(kind) ?? (await freePort())
  ports.set(kind, port)
  const bridge = await startBridge(seeds.get(kind)!.home, port)
  bridges.set(kind, bridge)
  return bridge
}

async function setPref(url: string, key: string, value: string): Promise<void> {
  const link = new URL(url)
  const token = new URLSearchParams(link.hash.slice(1)).get("token") ?? link.searchParams.get("token")
  const socket = new WebSocket(`ws://${link.host}/ws`, token ? [`rove.bearer.${token}`] : [])
  await new Promise<void>((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`prefs.set ${key} got no answer`)), 10_000)
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, op: "prefs.set", args: { key, value } }))
    socket.onerror = () => fail(new Error(`prefs.set ${key}: the bridge refused the socket`))
    socket.onmessage = (event) => {
      const answer = JSON.parse(String(event.data))
      if (answer.id !== 1) return
      clearTimeout(timer)
      if (answer.error) fail(new Error(`prefs.set ${key}: ${answer.error.message}`))
      else done()
    }
  })
  socket.close()
}

const NOTHING = Buffer.alloc(0)
const quiet = (page: Page) => settle(page, async () => NOTHING)

async function webShot(
  page: Page,
  scene: Scene,
  seeded: Seeded,
  url: string,
  cut: () => Promise<void>,
): Promise<{ png: Buffer; texts: Awaited<ReturnType<typeof webTexts>> }> {
  trackWire(page)
  await page.addInitScript(() => {
    const mark = () => document.documentElement?.setAttribute("data-shell", "mac-inset")
    mark()
    document.addEventListener("DOMContentLoaded", mark)
  })
  if (!scene.terminal)
    await page.addInitScript(
      (ids) => localStorage.setItem("rove.web.chatModeTasks", ids),
      JSON.stringify(chatIds(seeded)),
    )
  await page.goto(url)
  await page.locator(".rail").first().waitFor()
  if (scene.open) {
    await page.locator("[data-row]").filter({ hasText: scene.open }).first().click()
    await page.mouse.move(SIZE.width - 2, SIZE.height - 2)
  }
  await quiet(page)
  await page.waitForTimeout(600)
  await scene.web?.(page)
  await cut()
  if (scene.offline) await page.waitForTimeout(OFFLINE_MS)
  await quiet(page)
  const png = await page.screenshot({ animations: "disabled", caret: "hide" })
  return { png, texts: await webTexts(page) }
}

/** The sidebar draws only the rows in view, so a row further down is wheeled to first. */
async function openNativeRow(app: Native, taskId: string): Promise<void> {
  const key = `session:${taskId}`
  for (let turn = 0; turn < 12; turn++) {
    if ((await app.tree()).some((node) => node.key === key)) break
    await app.input({ type: "wheel", x: 150, y: 640, dx: 0, dy: turn < 6 ? -200 : 200, precise: true })
  }
  await app.press(key)
}

async function nativeShot(
  app: Native,
  scene: Scene,
  ids: Map<string, string>,
): Promise<{ png: Buffer; texts: ReturnType<typeof nativeTexts> }> {
  const id = (title: string) => {
    const hit = ids.get(title)
    if (!hit) throw new Error(`no seeded session titled ${title}`)
    return hit
  }
  await app.settle()
  await app.input({ type: "pointerMove", x: SIZE.width - 2, y: SIZE.height - 2 })
  if (scene.open && !scene.offline) {
    await openNativeRow(app, id(scene.open))
  }
  await new Promise((done) => setTimeout(done, 1800))
  await scene.native?.(app, id)
  await app.settle()
  await new Promise((done) => setTimeout(done, 300))
  return { png: await app.capture(), texts: nativeTexts(await app.tree()) }
}

async function shoot(variant: string): Promise<void> {
  const [mode, locale] = variant.split("-") as ["light" | "dark", "zh" | "en"]
  for (const kind of new Set(scenes.map(homeOf))) {
    const { url } = bridges.get(kind)!
    await setPref(url, "themeMode", mode)
    await setPref(url, "locale", locale)
  }
  const alone = (scene: Scene) => Boolean(scene.offline || scene.prefs)
  const queue = scenes.filter((scene) => !alone(scene))
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      for (let scene = queue.shift(); scene; scene = queue.shift()) await shootScene(scene, variant, mode, locale)
    }),
  )
  for (const scene of scenes.filter(alone)) {
    const { url } = bridges.get(homeOf(scene))!
    for (const [key, { value }] of Object.entries(scene.prefs ?? {})) await setPref(url, key, value)
    try {
      await shootScene(scene, variant, mode, locale)
    } finally {
      for (const [key, { rest }] of Object.entries(scene.prefs ?? {})) await setPref(url, key, rest)
    }
  }
}

let launches = 0
async function shootScene(scene: Scene, variant: string, mode: "light" | "dark", locale: "zh" | "en"): Promise<void> {
  {
    // On a busy computer the next scene waits, so a long run gives way to other work.
    while (loadavg()[0]! >= 18) await new Promise((done) => setTimeout(done, 5000))
    const turn = launches++
    const kind = homeOf(scene)
    const name = `${scene.id}-${variant}`
    const seeded = seeds.get(kind)!
    const url = bridges.get(kind)!.url
    const started = Date.now()
    const context = await browser!.newContext({
      viewport: SIZE,
      deviceScaleFactor: 2,
      colorScheme: mode,
      reducedMotion: "reduce",
      locale: locale === "zh" ? "zh-CN" : "en-US",
    })
    const app = await Native.start({
      bin,
      url,
      locale,
      home: join(root, `native-home-${process.pid}-${turn}`),
      socket: join(root, `n${process.pid}-${turn}.sock`),
      size: SIZE,
      chats: scene.terminal ? [] : chatIds(seeded),
      log: join(out, "native.log"),
    })
    running.add(app)
    const errors: string[] = []
    const take = async <T>(side: string, shot: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await shot()
      } catch (err) {
        errors.push(`${side}: ${String(err).split("\n")[0]}`)
      }
    }
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10_000)
      if (kind === "full") reportStates(seeded)
      const shootNative = () => take("native", () => nativeShot(app, scene, seeded.ids))
      const shootWeb = (cut: () => Promise<void>) => take("web", () => webShot(page, scene, seeded, url, cut))
      let sides: [Awaited<ReturnType<typeof shootWeb>>, Awaited<ReturnType<typeof shootNative>>]
      if (scene.offline) {
        await take("native", async () => {
          await openNativeRow(app, seeded.ids.get(scene.open!)!)
        })
        await new Promise((done) => setTimeout(done, 2500))
        const web = await shootWeb(() => stopBridge(bridges.get(kind)!))
        sides = [web, await shootNative()]
      } else sides = await Promise.all([shootWeb(async () => {}), shootNative()])
      const [web, native] = sides
      if (!web) await page.screenshot({ path: join(out, `failed-${name}-web.png`) }).catch(() => {})
      if (native) await writeFile(join(out, "native", `${name}.png`), native.png)
      if (web) await writeFile(join(out, "web", `${name}.png`), web.png)
      const joined = web && native ? await compose(browser!, web.png, native.png) : undefined
      if (joined) {
        await writeFile(join(out, "pairs", `${name}.png`), joined.pair)
        await writeFile(join(out, "diffs", `${name}.png`), joined.diff)
      }
      results.push({
        name,
        scene: scene.id,
        about: scene.about,
        commit,
        variant,
        errors,
        share: joined?.share,
        web: web?.texts ?? [],
        native: native?.texts ?? [],
      })
    } finally {
      await app.stop()
      running.delete(app)
      await context.close()
      if (scene.offline) await serve(kind)
    }
    log(
      `  ${errors.length ? "✗" : "✓"} ${name} (${Date.now() - started}ms)${errors.map((line) => `\n      ${line}`).join("")}`,
    )
  }
}

let cleaning: Promise<boolean> | undefined
function cleanUp(): Promise<boolean> {
  cleaning ??= (async () => {
    await Promise.all([...running].map((app) => app.stop()))
    await browser?.close().catch(() => {})
    for (const bridge of bridges.values()) await stopBridge(bridge)
    if (flags.root && !flags.end) return true
    for (const kind of ["empty", "full"] as const) {
      const at = join(root, kind)
      if (existsSync(at)) stopHome({ env: homeEnv(at), roveDir: ROVE_DIR })
    }
    const left = processesUnder(root)
    if (left.length) log(`still running under ${root}:\n${left.join("\n")}`)
    else await rm(root, { recursive: true, force: true })
    return left.length === 0
  })()
  return cleaning
}
let endHold = () => {}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    endHold()
    void cleanUp()
      .then(() => writeReport(out, results, order))
      .finally(() => process.exit(130))
  })

let failed = false
try {
  for (const dir of ["web", "native", "pairs", "diffs"]) await mkdir(join(out, dir), { recursive: true })
  if (!flags["no-build"]) {
    log("building the native app and rove-web")
    if (!flags.bin)
      execFileSync("go", ["build", "-p", "4", "-o", bin, "."], {
        cwd: join(REPO, "packages/rove-native"),
        env: { ...process.env, CGO_ENABLED: "0" },
        stdio: "inherit",
        timeout: 600_000,
      })
    execFileSync("bun", ["run", "build"], { cwd: join(REPO, "packages/rove-web"), stdio: "ignore", timeout: 600_000 })
  }
  for (const kind of flags.end ? ["empty", "full"] : new Set(scenes.map(homeOf))) {
    const at = join(root, kind)
    const kept = flags.root ? keptHome(kind as "empty" | "full", at, ROVE_DIR) : undefined
    if (kept) seeds.set(kind, kept)
    else if (!flags.end) seeds.set(kind, await (kind === "empty" ? seedEmpty : seedFull)(at, ROVE_DIR))
  }
  if (flags.end) process.exit((await cleanUp()) ? 0 : 1)
  if (flags.seed) process.exit((await cleanUp()) ? 0 : 1)
  for (const kind of new Set(scenes.map(homeOf))) log(`${kind} home: ${(await serve(kind)).url.replace(/#.*/, "")}`)
  browser = await engine.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
  for (const variant of variants) {
    await shoot(variant)
    await writeReport(out, results, order)
  }
  failed = results.some((result) => result.errors.length > 0)
  log(`${results.length} pairs → ${join(out, "index.html")}`)
  if (flags.hold) {
    log(`holding: ${[...bridges.values()].map((bridge) => bridge.url).join(" ")} (Ctrl-C ends it)`)
    await new Promise<void>((done) => {
      endHold = done
    })
  }
} finally {
  failed = !(await cleanUp()) || failed
}
process.exit(failed ? 1 : 0)
