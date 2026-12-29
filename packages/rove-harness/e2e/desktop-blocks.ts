import { type ChildProcess, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page, chromium } from "@playwright/test"
import { PREFIX, claim, release, sweepStale, within } from "./away/cleanup.ts"
import { browserColumn } from "./browser-place/site.ts"
import { lesson, lessonAt } from "./markup/lesson.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, freePort, startBridge, stopBridge } from "./tour/shoot.ts"

type Box = { x: number; y: number; width: number; height: number }
const REPO = resolve(import.meta.dirname, "../../..")
const desktop = join(REPO, "packages/rove-desktop")
const electron = createRequire(join(desktop, "package.json"))("electron") as unknown as string
const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let host: ChildProcess | null = null
let failed: unknown = null
let said = ""
const late = setTimeout(() => {
  console.error("desktop blocks took over three minutes")
  host?.kill()
  void browser?.close()
}, 180_000)

async function found<T>(what: string, look: () => Promise<T | null | undefined | false> | T | null | undefined | false): Promise<T> {
  let last: unknown = null
  for (const end = Date.now() + 15_000; Date.now() < end; await Bun.sleep(100)) {
    const got = await Promise.resolve(look()).catch((err) => void (last = err))
    if (got) return got
  }
  throw new Error(`never: ${what}${last ? ` (${String(last).slice(0, 200)})` : ""}`)
}
const over = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
const same = (a: Box, b: Box) => (["x", "y", "width", "height"] as const).every((side) => Math.abs(a[side] - b[side]) <= 1)

try {
  for (const [entry, name] of [[join(import.meta.dirname, "markup/desktop-host.ts"), "host.cjs"], [join(desktop, "src/preload.ts"), "preload.cjs"]] as const) {
    const built = await Bun.build({ entrypoints: [entry], outdir: root, naming: name, target: "node", format: "cjs", external: ["electron"] })
    if (!built.success) throw new AggregateError(built.logs, `${name} did not build`)
  }
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version, undefined, `node ${join(import.meta.dirname, "away/claude.mjs")}`)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  bridge = await startBridge(home)
  const port = await freePort()
  const data = join(root, "electron")
  await mkdir(data)
  const flags = process.platform === "linux" ? ["--no-sandbox"] : []
  const child = spawn(electron, [...flags, `--remote-debugging-port=${port}`, join(root, "host.cjs")], {
    env: { ...process.env, MARKUP_URL: bridge.url, MARKUP_DATA: data, MARKUP_PRELOAD: join(root, "preload.cjs") },
    stdio: ["pipe", "pipe", "inherit"],
  })
  host = child
  child.stdout?.on("data", (chunk) => void (said += String(chunk)))
  const up = new Promise<void>((ready, fail) => {
    child.stdout?.on("data", () => said.includes("host ready") && ready())
    child.once("exit", (code) => fail(new Error(`the host exited with ${code}`)))
  })
  await within(up, 30_000, "Electron to start")
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const pages = () => (browser as Browser).contexts().flatMap((context) => context.pages())
  const rove = await found("Rove's window", () => pages().find((page) => page.url() === "about:blank"))
  rove.setDefaultTimeout(15_000)
  await rove.addInitScript(
    ([id, column]) => {
      if (localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [task, browserColumn(lessonAt("/"))] as const,
  )
  await rove.goto(bridge.url)
  child.stdin?.write("size 1200 800\n")
  await found("a window that fits the screen", () => rove.evaluate(() => innerWidth === 1200))
  await rove.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
  const page: Page = await found("the page's own view", () => pages().find((one) => one.url() === lessonAt("/")))

  const views = () => {
    const from = said.length
    child.stdin?.write("views\n")
    return found("the host's list of views", () => {
      const line = /^views (.*)\n/m.exec(said.slice(from))?.[1]
      return line ? (JSON.parse(line) as (Box & { shown: boolean })[]).filter((one) => one.shown) : null
    })
  }
  const stage = () =>
    rove.evaluate(() => {
      const at = [...document.querySelectorAll("[data-native-browser]")].find((one) => one.getClientRects().length)?.getBoundingClientRect()
      return at ? { x: Math.round(at.left), y: Math.round(at.top), width: Math.round(at.width), height: Math.round(at.height) } : null
    })
  const settled = async <T>(look: () => Promise<{ ok: boolean; seen: T }>): Promise<{ ok: boolean; seen: T }> => {
    let got = await look()
    for (const end = Date.now() + 8000; !got.ok && Date.now() < end; got = await look()) await Bun.sleep(100)
    return got
  }
  const onStage = () =>
    settled(async () => {
      const [all, at] = [await views(), await stage()]
      return { ok: all.length === 1 && !!all[0] && !!at && same(all[0], at), seen: { all, at } }
    })
  const away = () => settled(async () => ({ ok: (await views()).length === 0, seen: await views() }))
  const clear = (sel: string) =>
    settled(async () => {
      const [all, box] = [await views(), await rove.locator(sel).filter({ visible: true }).first().boundingBox()]
      return { ok: !!box && all.every((view) => !over(view, box)), seen: { all, box } }
    })
  const kept = () => page.evaluate(() => ({ marked: Reflect.get(window, "__kept") === 1, scrolled: Math.round(scrollY) }))
  const samePage = async (what: string) => {
    const now = await kept()
    check(what, now.marked && now.scrolled > 0, now)
  }
  const check = (what: string, ok: boolean, seen?: unknown) => {
    step()
    console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify(seen)}`}`)
    if (!ok) failed ??= new Error("a check failed")
  }
  const head = rove.locator("[data-block-head]").filter({ has: rove.locator("[data-block-tab='page:t1']") })
  const heads = () => rove.locator("[data-block-head]").filter({ visible: true }).count()
  const wide = (at: Box | null | undefined) => at?.width ?? 0

  const first = await onStage()
  check("the native page sits on its block", first.ok && wide(first.seen.at) > 200, first.seen)
  await page.evaluate(() => {
    Reflect.set(window, "__kept", 1)
    scrollTo({ top: 300, behavior: "instant" })
  })

  const bar = await rove.evaluate(() => {
    const at = [...document.querySelectorAll("[data-block-divider]")].map((one) => one.getBoundingClientRect()).find((one) => one.height > one.width)
    return at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : null
  })
  if (!bar) throw new Error("no divider between the chat and the page")
  await rove.mouse.move(bar.x, bar.y)
  await rove.mouse.down()
  await rove.mouse.move(bar.x - 120, bar.y, { steps: 12 })
  const held = await onStage()
  check("it follows its block while a divider is dragged", held.ok && wide(held.seen.at) > wide(first.seen.at) + 60, { first: first.seen.at, held: held.seen })
  await rove.mouse.up()
  const back = async (what: string) => {
    const now = await onStage()
    check(what, now.ok && !!now.seen.at && !!held.seen.at && same(now.seen.at, held.seen.at), { held: held.seen.at, now: now.seen })
  }
  await back("and stays there when the divider is let go")

  for (const [sel, what] of [["[data-block-add]", "+"], ["[data-block-more]", "⋯"]] as const) {
    await head.locator(sel).click()
    const free = await clear("[role='menu']")
    check(`it does not cover the ${what} menu`, free.ok, free.seen)
    await rove.keyboard.press("Escape")
    await rove.locator("[role='menu']").waitFor({ state: "detached" })
    await back(`and is back when the ${what} menu closes`)
  }

  await head.locator("[data-block-add]").click()
  await rove.getByRole("menuitem", { name: "New web page", exact: true }).click()
  await rove.locator("[data-block-tab='page:t2']").waitFor()
  const covered = await away()
  check("it disappears when another tab covers it", covered.ok, covered.seen)
  await rove.locator("[data-block-tab='page:t1']").click()
  await back("and comes back with its tab")
  await samePage("as the same page, not loaded again")

  child.stdin?.write("size 760 800\n")
  const one = await settled(async () => ({ ok: (await heads()) === 1, seen: await heads() }))
  check("a narrow window draws one block", one.ok, one.seen)
  await rove.locator("[data-block-tab^='chat:']").first().click()
  const behind = await away()
  check("it disappears when that block shows the conversation", behind.ok, behind.seen)
  await rove.locator("[data-block-tab='page:t1']").click()
  const folded = await onStage()
  check("and sits on the one block when its tab is pressed", folded.ok && wide(folded.seen.at) > 200, folded.seen)
  child.stdin?.write("size 1200 800\n")
  const two = await settled(async () => ({ ok: (await heads()) === 2, seen: await heads() }))
  check("a wide window draws two blocks again", two.ok, two.seen)
  await back("and it is back on its block")

  const from = await rove.locator("[data-block-tab='page:t2']").boundingBox()
  const body = await rove.locator("[data-block-body='page:t1']").boundingBox()
  if (!from || !body) throw new Error("no tab to drag")
  await rove.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await rove.mouse.down()
  for (let i = 1; i <= 6; i++) await rove.mouse.move(from.x + from.width / 2 + i * 2, from.y + from.height / 2 + i)
  await rove.mouse.move(body.x + body.width / 2, body.y + body.height - 60, { steps: 12 })
  await rove.locator("[data-block-drop]").waitFor()
  const lifted = await away()
  check("it does not cover where a dragged tab will land", lifted.ok, lifted.seen)
  await rove.mouse.up()
  const three = await settled(async () => ({ ok: (await heads()) === 3, seen: await heads() }))
  check("the drop makes a third block", three.ok, three.seen)
  const half = await onStage()
  check("and it is back on its block, now shorter", half.ok && (half.seen.at?.height ?? 0) < (held.seen.at?.height ?? 0) - 100, { held: held.seen.at, half: half.seen })
  await samePage("still the same page")
  if (!failed) console.log("desktop blocks: all steps passed")
} catch (err) {
  failed = err
  console.error(err)
} finally {
  clearTimeout(late)
  await within(browser?.close() ?? Promise.resolve(), 5000, "the browser to close").catch(() => {})
  host?.removeAllListeners("exit")
  host?.kill()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  lesson.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
process.exit(failed ? 1 : 0)
