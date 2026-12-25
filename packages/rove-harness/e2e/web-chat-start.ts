import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const TASK = "T-LAND"
const GIVE_UP_MS = 10_000
const SHOTS = process.env.ROVE_START_SHOTS
const TERMINAL = `[data-stream="${TASK}::tab-1"]`
const CHAT = '[data-tp-part="transcript"]'
const failures: string[] = []

type Tab = Record<string, unknown>
interface Frame {
  readonly chat: boolean
  readonly terminal: boolean
  readonly last: number | null
  readonly box: number | null
}

const STOPPED: Tab = { alive: false, engineAlive: false }
const STARTING: Tab = { alive: true, engineAlive: false }
const UP: Tab = { alive: true, engineAlive: true }
const FAILED: Tab = {
  ...STARTING,
  exit: { code: 1, signal: null, failure: { cause: "signIn", engine: "Codex", fix: "codex login" } },
}

const EXITED: Tab = { ...STOPPED, exit: { code: 0, signal: null, failure: { cause: "stopped", engine: "Codex" } } }

const said = (role: string, text: string, minute: number) => ({
  role,
  timestamp: new Date(Date.UTC(2026, 11, 8, 9, minute)).toISOString(),
  blocks: [{ type: "text", text }],
})
const HISTORY = {
  source: "history",
  vendor: "codex",
  running: false,
  history: {
    totalMessages: 4,
    limited: false,
    messages: [
      said("user", "Retry failed charges on 5xx with backoff. Never retry a 4xx.", 0),
      said("assistant", "I'll add the retry to `src/charges/retry.ts` and cover it with a test.", 1),
      said("user", "Open a PR when the tests pass.", 6),
      said(
        "assistant",
        "Done. `retryCharge` now retries 5xx up to `MAX_ATTEMPTS` with exponential backoff and an idempotency key, and gives up at once on 4xx. PR #231 is open, checks are green.",
        9,
      ),
    ],
  },
}

function ownChat({ task, history }: { task: string; history: unknown }): void {
  let demo: { put: (op: string, value: unknown) => void } | undefined
  Object.defineProperty(window, "__roveDemo", {
    configurable: true,
    get: () => demo,
    set: (next) => {
      demo = next
      next.put("output.read", { $by: "taskId", [task]: history })
    },
  })
}

function record([terminal, chat]: readonly [string, string]): void {
  const frames: Frame[] = []
  Reflect.set(window, "__frames", frames)
  const shown = (sel: string) => document.querySelector(sel)?.checkVisibility({ visibilityProperty: true }) === true
  const top = (el: Element | undefined | null) => (el ? Math.round(el.getBoundingClientRect().top) : null)
  const look = () => {
    frames.push({
      chat: shown(chat),
      terminal: shown(terminal),
      last: top([...document.querySelectorAll(`${chat} [data-tp-part="entry"]`)].at(-1)),
      box: top(document.querySelector(`${chat} textarea`)),
    })
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

const put = (page: Page, tab: Tab, push = true) =>
  page.evaluate(
    ({ task, tab, push }) => {
      const demo = Reflect.get(window, "__roveDemo")
      const { tasks } = demo.answer("tasks.subscribe") as { tasks: { id: string }[] }
      const all = Object.fromEntries(tasks.map(({ id }) => [id, demo.answer("task.tabs", { taskId: id })]))
      const [first] = all[task].tabs
      const { exit: _, ...kept } = first
      demo.put("task.tabs", { $by: "taskId", ...all, [task]: { tabs: [{ ...kept, ...tab }] } })
      if (push) demo.push("tabs", { taskIds: [task] })
    },
    { task: TASK, tab, push },
  )
const frames = (page: Page): Promise<Frame[]> =>
  page.evaluate(() => (Reflect.get(window, "__frames") as Frame[]).splice(0))
const shown = (page: Page, sel: string) =>
  page
    .locator(sel)
    .filter({ visible: true })
    .first()
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    )

const site = await openWebSite(process.env.ROVE_CHAT_START_URL)
const browser = await engine.launch()

async function opened(name: string, tab: Tab, phone = false) {
  const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const context = await browser.newContext({ viewport, hasTouch: phone })
  await context.addInitScript((id) => localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id])), TASK)
  await context.addInitScript(ownChat, { task: TASK, history: HISTORY })
  await context.addInitScript(record, [TERMINAL, CHAT] as const)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots`)
  const row = page.locator(`[data-row="${TASK}"]`).filter({ visible: true }).first()
  await row.waitFor()
  if (!phone) await page.locator('[data-row="T-WORK"]').filter({ visible: true }).first().click()
  await put(page, tab)
  await page.waitForTimeout(600)
  await frames(page)
  let shot = 0
  const snap = async (what: string) => {
    if (!SHOTS) return
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name}-${++shot}-${what}.png`) })
  }
  await row.click()
  return { page, snap, close: () => context.close() }
}

async function starts(): Promise<void> {
  const { page, snap, close } = await opened("starts", EXITED)
  if (!(await shown(page, `${CHAT} [data-tp-part="entry"]`))) failures.push("a stopped session: its chat never showed")
  await snap("stopped")
  await page.waitForTimeout(500)
  if (await page.locator(`${CHAT} [data-engine-failure]`).count())
    failures.push("a stopped session: its chat says the engine stopped while it is starting")
  const opening = await frames(page)
  await put(page, STARTING)
  await page.waitForTimeout(500)
  await snap("starting")
  await put(page, UP)
  await page.waitForTimeout(900)
  await snap("up")
  const rest = await frames(page)
  const flashed = [...opening, ...rest].filter((frame) => frame.terminal).length
  if (flashed > 0) failures.push(`a stopped session: the terminal showed for ${flashed} frames before its chat`)
  const gone = rest.filter((frame) => !frame.chat).length
  if (gone > 0) failures.push(`a stopped session: its chat went away for ${gone} frames as the engine came up`)
  for (const part of ["last", "box"] as const) {
    const places = [...new Set(rest.map((frame) => frame[part]))]
    if (places.length > 1) failures.push(`a stopped session: ${part} moved as the engine came up: ${places.join(", ")}`)
  }
  await close()
}

async function fails(): Promise<void> {
  const { page, snap, close } = await opened("fails", STOPPED)
  await shown(page, `${CHAT} [data-tp-part="entry"]`)
  const box = page.locator(`${CHAT} textarea`).filter({ visible: true }).first()
  await box.fill("Also log each retry").catch(() => failures.push("no message box while the engine starts"))
  await snap("typing")
  await put(page, FAILED)
  if (!(await shown(page, `${CHAT} [data-engine-failure]`)))
    failures.push("an engine that cannot start: no reason above the typed words")
  await page.waitForTimeout(400)
  await snap("reason-and-words")
  if ((await box.inputValue().catch(() => "")) !== "Also log each retry")
    failures.push("an engine that cannot start: the typed words are gone")
  await close()
}

async function failsUntyped(): Promise<void> {
  const { page, snap, close } = await opened("fails-untyped", STOPPED)
  await shown(page, `${CHAT} [data-tp-part="entry"]`)
  await frames(page)
  await put(page, FAILED)
  if (!(await shown(page, `${CHAT} [data-engine-failure]`)))
    failures.push("an engine that cannot start: no reason in the chat")
  await page.waitForTimeout(400)
  if ((await frames(page)).some((frame) => !frame.chat || frame.terminal))
    failures.push("an engine that cannot start: the chat gave way to the terminal")
  await snap("reason")
  await close()
}

async function givesUp(): Promise<void> {
  const { page, snap, close } = await opened("silent", STOPPED)
  await page.waitForTimeout(GIVE_UP_MS + 1500)
  if (!(await shown(page, TERMINAL))) failures.push("an engine that never comes up: still on the old chat")
  await snap("gave-up")
  await close()
}

async function unreadable(): Promise<void> {
  const { page, snap, close } = await opened("unreadable", { ...STOPPED, engineProtocol: "generic" })
  if (!(await shown(page, TERMINAL))) failures.push("an engine without a readable chat: no terminal")
  if ((await frames(page)).some((frame) => frame.chat)) failures.push("an engine without a readable chat: chat showed")
  await page.waitForTimeout(1000)
  await snap("terminal")
  await close()
}

async function phone(): Promise<void> {
  const { page, snap, close } = await opened("phone", EXITED, true)
  await page.locator("[data-nav=view]").tap()
  await page.getByRole("button", { name: "Chat", exact: true }).tap()
  if (!(await shown(page, "[data-engine-failure] button")))
    failures.push("a stopped session's chat on a phone: no button to resume it")
  await page.waitForTimeout(400)
  await snap("resume")
  await close()
}

try {
  for (const run of [starts, fails, failsUntyped, givesUp, unreadable, phone]) {
    await run().catch((err) => failures.push(`${run.name}: ${String(err).split("\n")[0]}`))
    step()
  }
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.map((failure) => `FAILED: ${failure}`).join("\n"))
  process.exit(1)
}
console.log(
  "chat start: a stopped session opens on its chat and stays there; a failed start says why and keeps the draft; a phone keeps its button to resume",
)
