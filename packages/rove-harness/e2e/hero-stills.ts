
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { clickText } from "./hero-capture.ts"
import { fixtureAuthHeaders, HERO_PTY_PORT, HERO_WEB_PORT } from "./hero-env.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const ASSETS = join(REPO_ROOT, "docs", "assets")

const SEEDED_TASK = "add-a-request-timeout"

type Still = {
  readonly name: string
  readonly width?: number
  readonly height?: number
  readonly scale?: number
  readonly subject: string
  readonly drive: (page: Page) => Promise<void>
}

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof chromium.launch>>["newPage"]>>

const STILL_SCALE = 1

const KEYS: Record<string, string> = {
  enter: "Enter",
  esc: "Escape",
  tab: "Tab",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
}
const MODS: Record<string, string> = { ctrl: "Control", alt: "Alt", shift: "Shift" }

async function press(page: Page, ...tokens: string[]): Promise<void> {
  for (const token of tokens) {
    const parts = token.toLowerCase().split("+")
    const key = parts.pop() ?? ""
    await page.keyboard.press([...parts.map((p) => MODS[p] ?? p), KEYS[key] ?? key].join("+"))
    await page.waitForTimeout(400)
  }
}

async function look(page: Page, needle: string, timeout = 20_000): Promise<void> {
  const buffer = await page.getByTestId("opentui-buffer").elementHandle()
  try {
    await page.waitForFunction(
      ([el, text]) => (el as Element | null)?.textContent?.includes(text as string) ?? false,
      [buffer, needle] as const,
      { timeout },
    )
  } catch {
    console.error(`[hero:stills] never saw ${JSON.stringify(needle)} — shooting anyway`)
  }
}

const STILLS: readonly Still[] = [
  {
    name: "workspace",
    subject: "the three panes: tasks, the live engine session, changed files",
    drive: async (page) => {
      await clickText(page, SEEDED_TASK, 0, { below: 1 })
      await look(page, "Worked for")
      await page.waitForTimeout(3_000)
    },
  },
  {
    name: "kanban",
    subject: "Backlog / In progress / Done with the cursor on an in-progress story",
    drive: async (page) => {
      await clickText(page, "Kanban")
      await look(page, "In progress")
      await page.waitForTimeout(1_200)
      await page.waitForTimeout(1_500)
    },
  },
  {
    name: "kanban-story",
    subject: "the story drawer: editable fields above the engine/workspace choices",
    drive: async (page) => {
      await clickText(page, "Kanban")
      await look(page, "In progress")
      await page.waitForTimeout(1_200)
      await press(page, "left")
      await page.waitForTimeout(700)
      await press(page, "down")
      await page.waitForTimeout(800)
      await press(page, "enter")
      await look(page, "WORKSPACE")
      await page.waitForTimeout(2_000)
    },
  },
  {
    name: "routines",
    height: 560,
    subject: "three scheduled prompts with next-run times and the selected one's detail",
    drive: async (page) => {
      await clickText(page, "Routines")
      await look(page, "Nightly dependency audit")
      await page.waitForTimeout(2_000)
    },
  },
  {
    name: "routines-composer",
    height: 560,
    subject: "the New routine composer with the hour cell selected and the schedule restated",
    drive: async (page) => {
      await clickText(page, "Routines")
      await look(page, "Nightly dependency audit")
      await page.waitForTimeout(1_000)
      await press(page, "n")
      await look(page, "New routine")
      await page.waitForTimeout(800)
      await page.keyboard.type("Weekday dependency audit", { delay: 30 })
      await page.waitForTimeout(500)
      await press(page, "tab")
      await press(page, "tab")
      await press(page, "tab")
      await page.keyboard.type("Audit dependencies and summarize risky changes.", { delay: 30 })
      await page.waitForTimeout(500)
      await press(page, "tab")
      await page.waitForTimeout(600)
      await press(page, "right")
      await page.waitForTimeout(1_800)
    },
  },
]

const args = process.argv.slice(2)
const selected = args.filter((arg) => !arg.startsWith("--"))
const queue = selected.length > 0 ? STILLS.filter((s) => selected.includes(s.name)) : STILLS
if (queue.length === 0) throw new Error(`no such still: ${selected.join(", ")}`)

const browser = await chromium.launch({ headless: true })
try {
  for (const still of queue) {
    const width = still.width ?? 1280
    const height = still.height ?? 800
    const runId = `still-${still.name}-${queue.indexOf(still)}`
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: still.scale ?? STILL_SCALE,
    })
    await page.goto(`http://localhost:${HERO_WEB_PORT}/harness?run=${runId}`)
    await page.getByTestId("opentui-harness").waitFor({ timeout: 15_000 })
    await look(page, "orbit-sdk", 60_000)
    await page.getByTestId("opentui-terminal").click({ position: { x: 24, y: Math.min(400, height - 80) } })
    await page.waitForTimeout(2_000)
    await still.drive(page)
    const out = join(ASSETS, `${still.name}.png`)
    await page.screenshot({ path: out })
    await page.request
      .post(`http://127.0.0.1:${HERO_PTY_PORT}/pty/close`, { data: { tab: `visual-${runId}` }, headers: fixtureAuthHeaders() })
      .catch(() => {})
    await page.close()
    console.log(`${out}  — ${still.subject}`)
  }
} finally {
  await browser.close()
}
