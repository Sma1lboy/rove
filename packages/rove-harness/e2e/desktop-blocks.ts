import { type ChildProcess, spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page, chromium } from "@playwright/test"
import { PREFIX, claim, release, sweepStale, within } from "./away/cleanup.ts"
import { browserColumn } from "./browser-place/site.ts"
import { lesson, lessonAt } from "./markup/lesson.ts"
import { expect } from "./steps.ts"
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
  const onStage = (what: string) =>
    found(what, async () => {
      const [all, at] = [await views(), await stage()]
      return all.length === 1 && all[0] && at && same(all[0], at) ? at : null
    })
  const away = (what: string) => found(what, async () => (await views()).length === 0)
  const clear = (what: string, sel: string) =>
    found(what, async () => {
      const box = await rove.locator(sel).filter({ visible: true }).first().boundingBox()
      return !!box && (await views()).every((view) => !over(view, box))
    })
  const kept = () => page.evaluate(() => [Reflect.get(window, "__kept"), Math.round(scrollY)])
  const head = rove.locator("[data-block-head]").filter({ has: rove.locator("[data-block-tab='page:t1']") })
  const heads = () => rove.locator("[data-block-head]").filter({ visible: true }).count()

  const first = await onStage("the native page on its block")
  expect(first.width, "the native page sits on its block").toBeGreaterThan(200)
  await page.evaluate(() => {
    Reflect.set(window, "__kept", 1)
    scrollTo(0, 300)
  })
  expect(await kept(), "the page is scrolled and marked").toEqual([1, 300])

  const bar = await rove.evaluate(() => {
    const at = [...document.querySelectorAll("[data-block-divider]")].map((one) => one.getBoundingClientRect()).find((one) => one.height > one.width)
    return at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : null
  })
  if (!bar) throw new Error("no divider between the chat and the page")
  await rove.mouse.move(bar.x, bar.y)
  await rove.mouse.down()
  await rove.mouse.move(bar.x - 120, bar.y, { steps: 12 })
  const held = await onStage("the native page on its block while the divider is held")
  expect(held.width, "the native page follows its block while a divider is dragged").toBeGreaterThan(first.width + 60)
  await rove.mouse.up()
  expect(same(await onStage("the native page on its block after the divider is let go"), held), "and stays there when it is let go").toBe(true)

  for (const [sel, what] of [["[data-block-add]", "+"], ["[data-block-more]", "⋯"]] as const) {
    await head.locator(sel).click()
    expect(await clear(`the native page out of the way of the ${what} menu`, "[role='menu']"), `the native page does not cover the ${what} menu`).toBe(true)
    await rove.keyboard.press("Escape")
    await rove.locator("[role='menu']").waitFor({ state: "detached" })
    expect(same(await onStage(`the native page back after the ${what} menu`), held), `and is back when the ${what} menu closes`).toBe(true)
  }

  await head.locator("[data-block-add]").click()
  await rove.getByRole("menuitem", { name: "New web page", exact: true }).click()
  await rove.locator("[data-block-tab='page:t2']").waitFor()
  expect(await away("the native page hidden behind another tab"), "the native page disappears when another tab covers it").toBe(true)
  await rove.locator("[data-block-tab='page:t1']").click()
  expect(same(await onStage("the native page back with its tab"), held), "and comes back with its tab").toBe(true)
  expect(await kept(), "as the same page, not loaded again").toEqual([1, 300])

  child.stdin?.write("size 760 900\n")
  await found("one block in a narrow window", async () => (await heads()) === 1)
  await rove.locator("[data-block-tab^='chat:']").first().click()
  expect(await away("the native page hidden behind the conversation"), "the native page disappears when a narrow window shows the conversation").toBe(true)
  await rove.locator("[data-block-tab='page:t1']").click()
  expect((await onStage("the native page on the one block")).width, "and sits on the one block when its tab is pressed").toBeGreaterThan(200)
  child.stdin?.write("size 1500 900\n")
  await found("two blocks in a wide window", async () => (await heads()) === 2)
  expect(same(await onStage("the native page back on its block in a wide window"), held), "and is back on its block when the window is wide again").toBe(true)

  const from = await rove.locator("[data-block-tab='page:t2']").boundingBox()
  const body = await rove.locator("[data-block-body='page:t1']").boundingBox()
  if (!from || !body) throw new Error("no tab to drag")
  await rove.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await rove.mouse.down()
  for (let i = 1; i <= 6; i++) await rove.mouse.move(from.x + from.width / 2 + i * 2, from.y + from.height / 2 + i)
  await rove.mouse.move(body.x + body.width / 2, body.y + body.height - 60, { steps: 12 })
  await rove.locator("[data-block-drop]").waitFor()
  expect(await away("the native page hidden while a tab is dragged"), "the native page does not cover where a dragged tab will land").toBe(true)
  await rove.mouse.up()
  await found("three blocks after the drop", async () => (await heads()) === 3)
  const half = await onStage("the native page on its block after the drop")
  expect(half.height, "and is back on its block, now half as tall, after the drop").toBeLessThan(held.height - 100)
  expect(await kept(), "still the same page").toEqual([1, 300])
  console.log("desktop blocks: all steps passed")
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
