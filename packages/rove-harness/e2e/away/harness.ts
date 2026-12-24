import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Browser, BrowserContext, Page } from "@playwright/test"
import { type Bridge, startBridge, stopBridge } from "../tour/shoot.ts"
import { type AwayHome, type Chat, api, rove } from "./fixture.ts"
import { within } from "./cleanup.ts"
import type { Hop } from "./proxy.ts"

export const STEP_MS = 15_000
export const SLEPT_MS = 60_000
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"

export interface World {
  readonly a: AwayHome
  readonly hop: Hop
  bridge: Bridge
  group: { readonly id: string; readonly name: string }
  readonly out: string
  readonly browsers: Partial<Record<Engine, Browser>>
}

export type Viewport = "desktop" | "phone"
export type Engine = "chromium" | "webkit"

export interface Result {
  readonly scenario: string
  readonly engine: string
  readonly failed?: { readonly step: string; readonly why: string; readonly shot: string }
  readonly steps: number
}

export class StepFailed extends Error {}

export interface Run {
  readonly page: Page
  readonly w: World
  step(name: string, check: () => Promise<unknown>, ms?: number): Promise<void>
}

export const chat = (w: World, title: string): Chat => {
  const c = w.a.chats.get(title)
  if (!c) throw new Error(`no seeded chat ${title}`)
  return c
}

export const pageUrl = (w: World) => w.bridge.url.replace(/:\d+(?=\/)/, `:${w.hop.port}`)

export async function restartBridge(w: World, between?: () => Promise<void>): Promise<void> {
  await stopBridge(w.bridge)
  await between?.()
  w.bridge = await startBridge(w.a.home)
  w.hop.retarget(Number(new URL(w.bridge.url).port))
}

export async function bridgeCall<T>(w: World, op: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = (await readFile(join(w.a.home.home, ".rove", "web-token"), "utf8")).trim()
  const ws = new WebSocket(`ws://${new URL(w.bridge.url).host}/ws`, ["rove.v1", `rove.bearer.${token}`])
  try {
    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${op}: no reply`)), 10_000)
      ws.onerror = () => reject(new Error(`${op}: socket error`))
      ws.onmessage = (ev) => {
        const frame = JSON.parse(String(ev.data)) as { id?: number; ok?: boolean; result?: T; error?: { message: string } }
        if (frame.id !== 2) return
        clearTimeout(timer)
        if (frame.ok) resolve(frame.result as T)
        else reject(new Error(`${op}: ${frame.error?.message}`))
      }
      ws.onopen = () => {
        ws.send(JSON.stringify({ id: 1, op: "hello", args: {} }))
        ws.send(JSON.stringify({ id: 2, op, args }))
      }
    })
  } finally {
    ws.close()
  }
}

export function roveAsync(w: World, args: readonly string[]) {
  return Bun.spawn(["bun", "--conditions=browser", join(w.a.home.roveDir, "src/cli/rove.ts"), ...args], {
    cwd: w.a.home.roveDir,
    env: w.a.home.env,
    stdout: "ignore",
    stderr: "ignore",
  })
}

export function restartDaemon(w: World): void {
  rove(w.a.home, ["daemon", "restart"])
}

export async function typedCount(c: Chat, text: string, part = false): Promise<number> {
  const lines = (await readFile(c.file, "utf8")).split("\n").filter(Boolean)
  return lines.filter((l) => {
    const r = JSON.parse(l) as { type: string; message: { content: unknown } }
    const said = r.message.content
    return r.type === "user" && (part ? typeof said === "string" && said.includes(text) : said === text)
  }).length
}

export function taskApi(w: World, args: readonly string[]): unknown {
  return api(w.a.home, args)
}

function chatFirst(ids: readonly string[]): void {
  const views = Object.fromEntries(ids.map((id) => [`${id}::tab-1`, "chat"]))
  const panels = Object.fromEntries(ids.map((id) => [id, { columns: [{ kind: "chat" }] }]))
  if (!localStorage.getItem("rove.web.phoneView")) localStorage.setItem("rove.web.phoneView", JSON.stringify(views))
  if (!localStorage.getItem("rove.web.panels")) localStorage.setItem("rove.web.panels", JSON.stringify(panels))
  if (!localStorage.getItem("rove.web.panelOpen")) localStorage.setItem("rove.web.panelOpen", "1")
}

function visibilitySwitch(): void {
  let hidden = false
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") })
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
  const now = Date.now.bind(Date)
  let slept = 0
  Date.now = () => now() + slept
  Reflect.set(window, "__awaySetHidden", (on: boolean, sleptMs = 0) => {
    hidden = on
    slept += sleptMs
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event(on ? "blur" : "focus"))
  })
}

export async function open(w: World, viewport: Viewport, engine: Engine): Promise<{ context: BrowserContext; page: Page }> {
  const browser = w.browsers[engine]
  if (!browser) throw new Error(`${engine} is not running`)
  const context = await browser.newContext(
    viewport === "phone"
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: engine === "webkit" ? undefined : true,
          deviceScaleFactor: 2,
          userAgent: IPHONE_SAFARI,
        }
      : { viewport: { width: 1440, height: 900 } },
  )
  await context.addInitScript(chatFirst, [...w.a.chats.values()].map((c) => c.taskId))
  await context.addInitScript(visibilitySwitch)
  const page = await within(context.newPage(), STEP_MS, "opening a page").catch(async (err) => {
    await within(context.close(), 5000, "closing the context").catch(() => {})
    throw err
  })
  page.setDefaultTimeout(STEP_MS)
  await page.goto(pageUrl(w))
  return { context, page }
}

export async function leave(page: Page, freeze: boolean): Promise<void> {
  await page.evaluate(() => Reflect.get(window, "__awaySetHidden")(true))
  if (freeze) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" })
    await cdp.detach()
  }
}

export async function comeBack(page: Page, frozen: boolean, sleptMs = 0): Promise<void> {
  if (frozen) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Page.setWebLifecycleState", { state: "active" })
    await cdp.detach()
  }
  await page.evaluate((ms) => Reflect.get(window, "__awaySetHidden")(false, ms), sleptMs)
}

export const row = (page: Page, title: string) =>
  page.getByRole("button", { name: title }).filter({ visible: true }).first()

const ENTRIES = '[data-tp-part="transcript"] [data-tp-part="entry"]'

export async function chatShows(page: Page, text: string, ms = STEP_MS): Promise<void> {
  await page
    .locator(ENTRIES)
    .filter({ visible: true, hasText: text })
    .first()
    .waitFor({ state: "visible", timeout: ms })
}

export async function chatCount(page: Page, text: string): Promise<number> {
  return page.locator(ENTRIES).filter({ visible: true, hasText: text }).count()
}

export const composer = (page: Page) => page.locator("textarea").filter({ visible: true }).last()

export async function send(page: Page, text: string): Promise<void> {
  await composer(page).fill(text)
  await composer(page).press("Enter")
}

export async function until(what: () => Promise<boolean>, ms = STEP_MS, every = 200): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await what().catch(() => false)) return true
    await Bun.sleep(every)
  }
  return false
}

export function must(ok: boolean, why: string): void {
  if (ok) throw new Error(`broken on purpose: ${why}`)
  if (!ok) throw new StepFailed(why)
}

export async function runScenario(
  w: World,
  scenario: string,
  viewport: Viewport,
  engine: Engine,
  body: (run: Run) => Promise<void>,
): Promise<Result> {
  const opened = await open(w, viewport, engine).catch((err: unknown) => err as Error)
  if (opened instanceof Error) return { scenario, engine, steps: 0, failed: { step: "0. (open the page)", why: opened.message.split("\n")[0]!, shot: "" } }
  const { context, page } = opened
  const shoot = (path: string) => within(page.screenshot({ path, timeout: 5000 }), 8000, "screenshot").catch(() => {})
  let n = 0
  let failed: Result["failed"]
  const run: Run = {
    page,
    w,
    async step(name, check, ms = STEP_MS) {
      n++
      try {
        await Promise.race([
          check(),
          Bun.sleep(ms + 2000).then(() => {
            throw new StepFailed(`no answer within ${ms + 2000}ms`)
          }),
        ])
      } catch (err) {
        const shot = join(w.out, `${scenario}-${n}.png`)
        await shoot(shot)
        const why = err instanceof Error ? err.message.split("\n")[0]! : String(err)
        failed = { step: `${n}. ${name}`, why, shot }
        throw new StepFailed(why)
      }
    },
  }
  try {
    await body(run)
  } catch (err) {
    if (!(err instanceof StepFailed)) {
      const shot = join(w.out, `${scenario}-setup.png`)
      await shoot(shot)
      failed ??= { step: `${n + 1}. (setup)`, why: err instanceof Error ? err.message.split("\n")[0]! : String(err), shot }
    }
  } finally {
    await shoot(join(w.out, `${scenario}-end.png`))
    await within(context.close(), 8000, "closing the page").catch(() => {})
  }
  return { scenario, engine, steps: n, ...(failed ? { failed } : {}) }
}

export function sh(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}
