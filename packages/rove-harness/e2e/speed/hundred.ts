import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "../browser.ts"
import { step } from "../steps.ts"
import { rove } from "../tour/seed.ts"
import { startBridge, stopBridge } from "../tour/shoot.ts"
import { createScaleHome } from "../web-perf-scale-home.ts"
import { type Seen, type Timing, settle, table, timed, watched } from "./timing.ts"

const ROUNDS = Number(process.env.ROVE_SPEED_ROUNDS ?? 7)
const OUT = process.env.ROVE_SPEED_OUT
const roveDir = resolve(import.meta.dirname, "../../../rove")

const rows: Timing[] = []
const failed: string[] = []
type Each = Parameters<typeof timed>[3]
async function measure(page: Page, name: string, each: Each): Promise<void> {
  step()
  try {
    const took = await timed(page, name, ROUNDS, each)
    rows.push(took)
    console.log(table([took]).split("\n")[1])
  } catch (err) {
    failed.push(`${name}: ${String(err).split("\n")[0]}`)
    console.log(`✗ ${name} never showed: ${String(err).split("\n")[0]}`)
    await page.keyboard.press("Escape").catch(() => {})
  }
}

const scale = await createScaleHome({ live: 100, archived: 200, bigTranscripts: 1, bigMb: 4 })
const bridge = await startBridge({ name: "full", root: roveDir, home: scale.env.HOME as string, env: scale.env, roveDir })
const browser = await engine.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await watched(context)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const row = (id: string) => page.locator(`[data-rail-body] [data-row="${id}"]`).first()
  const open = (id: string): Seen => ({ sel: `[data-stream^="${id}::"], [data-quote-to^="${id}/"]` })
  const live = scale.live
  await page.goto(bridge.url)
  await row(live[0] as string).waitFor()
  await settle(page, 3000)

  await measure(page, "100 sessions: open a session for the first time", (i) => {
    const id = live[10 + i] as string
    return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: open(id) }
  })
  await measure(page, "100 sessions: back to a session seen before", (i) => {
    const id = live[10 + (i % 2)] as string
    return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: open(id) }
  })
  await measure(page, "100 sessions: session menu (right click)", (i) => ({
    before: async () => {
      await page.keyboard.press("Escape")
      await settle(page, 200)
    },
    act: () => row(live[10 + i] as string).click({ button: "right" }),
    seen: { sel: '[role="menu"] [role="menuitem"]' },
  }))
  await page.keyboard.press("Escape")
  const group = page.locator('[data-rail-body] button[aria-label^="Collapse "], [data-rail-body] button[aria-label^="Expand "]').first()
  const first = `[data-rail-body] [data-row="${live[0]}"]`
  await measure(page, "100 sessions: collapse a workspace of 25", () => ({
    before: async () => {
      if ((await group.getAttribute("aria-label"))?.startsWith("Expand")) await group.click()
      await page.locator(first).waitFor()
    },
    act: () => group.click(),
    seen: { sel: first, gone: true },
  }))
  await measure(page, "100 sessions: expand a workspace of 25", () => ({
    before: async () => {
      if ((await group.getAttribute("aria-label"))?.startsWith("Collapse")) await group.click()
      await page.locator(first).waitFor({ state: "detached" })
    },
    act: () => group.click(),
    seen: { sel: first },
  }))
  const fold = page.locator('button[aria-label="Fold the session list"], button[aria-label="Unfold the session list"]').first()
  await measure(page, "100 sessions: fold the session list", () => ({
    before: async () => {
      if ((await fold.getAttribute("aria-label"))?.startsWith("Unfold")) await fold.click()
      await settle(page, 500)
    },
    act: () => fold.click(),
    seen: { sel: ".is-rail-folded" },
  }))
  await measure(page, "100 sessions: unfold the session list", () => ({
    before: async () => {
      if ((await fold.getAttribute("aria-label"))?.startsWith("Fold")) await fold.click()
      await settle(page, 500)
    },
    act: () => fold.click(),
    seen: { sel: first },
  }))
  await measure(page, "100 sessions: command search", () => ({
    before: async () => {
      await page.keyboard.press("Escape")
      await settle(page, 200)
    },
    act: async () => {
      await page.keyboard.press("Control+a")
      await page.keyboard.press("/")
    },
    seen: { sel: 'dialog[open][aria-label="Search"] input' },
  }))
  await measure(page, "100 sessions: command search narrows after a letter", (i) => ({
    act: () => page.keyboard.press("sessionabc"[i] as string),
    seen: { sel: 'dialog[open][aria-label="Search"] input' },
  }))
  await page.keyboard.press("Escape")
  step()
  const scrolled = await page.evaluate(async () => {
    let box = document.querySelector<HTMLElement>("[data-rail-body] [data-row]")
    while (box && !(box.scrollHeight > box.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    if (!box) return null
    const gaps: number[] = []
    let last = performance.now()
    for (let i = 0; i < 120; i++) {
      box.scrollTop += i < 60 ? 60 : -60
      await new Promise((done) => requestAnimationFrame(done))
      const now = performance.now()
      gaps.push(now - last)
      last = now
    }
    gaps.sort((a, b) => a - b)
    return { p50: gaps[60], worst: gaps[119], slow: gaps.filter((g) => g > 34).length, rows: document.querySelectorAll("[data-rail-body] [data-row]").length }
  })
  console.log(`100 sessions: scroll the list, per frame: ${JSON.stringify(scrolled)}`)
  if (!scrolled) failed.push("the session list has no scrolling box")

  for (const id of live.slice(40, 77)) rove({ env: scale.env, roveDir }, ["api", "tab-revive", "--task-id", id, "--tab", "tab-1"])
  for (const [label, lag] of [["no delay", 0], ["150 ms round trip", 75]] as const) {
    const far = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await watched(far)
    const chats = live.slice(55, 77)
    await far.addInitScript((ids) => {
      const root = { kind: "leaf", id: "b1", tabs: ["chat:tab-1", "term:tab-1"], active: "term:tab-1" }
      if (localStorage.getItem("rove.web.blocks") === null)
        localStorage.setItem("rove.web.blocks", JSON.stringify(Object.fromEntries(ids.map((id) => [id, { root, focus: "b1", next: 2 }]))))
    }, live.slice(40, 55))
    if (lag > 0) {
      await far.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        const server = ws.connectToServer()
        ws.onMessage((message) => void setTimeout(() => server.send(message), lag))
        server.onMessage((message) => void setTimeout(() => ws.send(message), lag))
      })
    }
    const page = await far.newPage()
    page.setDefaultTimeout(20_000)
    const row = (id: string) => page.locator(`[data-rail-body] [data-row="${id}"]`).first()
    const drawn = (id: string): Seen => ({ sel: `[data-stream^="${id}::"] [data-term-painted="1"]` })
    const said = (id: string): Seen => ({ sel: `[data-quote-to^="${id}/"] [data-tp-part="entry"]` })
    const at = lag > 0 ? 0 : 7
    await page.goto(bridge.url)
    await row(live[0] as string).waitFor()
    await settle(page, 4000)
    await measure(page, `${label}: first open, until the terminal is drawn`, (i) => {
      const id = live[40 + at + i] as string
      return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: drawn(id) }
    })
    await measure(page, `${label}: back to a terminal seen before, until drawn`, (i) => {
      const id = live[40 + at + (i % 2)] as string
      return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: drawn(id) }
    })
    await measure(page, `${label}: first open of a chat, until its messages`, (i) => {
      const id = chats[at + i] as string
      return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: said(id) }
    })
    const rest = chats.slice(ROUNDS - at, ROUNDS - at + ROUNDS)
    await measure(page, `${label}: first open of a chat, pointer resting on it first`, (i) => {
      const id = rest[i] as string
      return {
        before: async () => {
          await row(id).scrollIntoViewIfNeeded()
          await row(id).hover()
        },
        act: () => row(id).click(),
        seen: said(id),
      }
    })
    await measure(page, `${label}: first open of a chat with the arrow keys and Enter`, (i) => {
      const id = chats[14 + i] as string
      return {
        before: async () => {
          await row(id).scrollIntoViewIfNeeded()
          const from = await page.evaluate((id) => {
            const ids = [...document.querySelectorAll<HTMLElement>("[data-rail-body] [data-row]")].map((el) => el.dataset.row)
            const at = ids.indexOf(id)
            return { up: ids[at - 1], down: ids[at + 1] }
          }, id)
          const above = from.up !== undefined && live.includes(from.up)
          const near = row((above ? from.up : from.down) as string)
          await near.dispatchEvent("pointerdown")
          await near.focus()
          await page.keyboard.press(above ? "ArrowDown" : "ArrowUp")
        },
        act: () => page.keyboard.press("Enter"),
        seen: said(id),
      }
    })
    await measure(page, `${label}: back to a chat seen before, until its messages`, (i) => {
      const id = chats[at + (i % 2)] as string
      return { before: () => row(id).scrollIntoViewIfNeeded(), act: () => row(id).click(), seen: said(id) }
    })
    const files: Seen = { sel: 'section[data-kind="files"]', text: "README" }
    const closeFiles = async () => {
      const close = page.locator('[data-block-tab="files"] button[aria-label="Close"]').filter({ visible: true }).first()
      if (await close.count()) await close.click()
      await settle(page, 300)
    }
    await measure(page, `${label}: Files panel, until the file list`, (i) => {
      const id = chats[at + (i % 2)] as string
      return {
        before: async () => {
          await row(id).click()
          await closeFiles()
        },
        act: () => page.locator('[data-block-launch="files"]').filter({ visible: true }).first().click(),
        seen: files,
      }
    })
    await closeFiles()
    await measure(page, `${label}: quick open, until a file is listed`, () => ({
      before: async () => {
        await page.keyboard.press("Escape")
        await settle(page, 300)
        await page.keyboard.press("Control+a")
        await page.keyboard.press("g")
        await page.locator('dialog[open] input[aria-label="Open a file"]').waitFor()
      },
      act: () => page.keyboard.type("read"),
      seen: { sel: '.overlay:not(.is-leaving) [aria-busy="false"] button', text: "README" },
    }))
    await page.keyboard.press("Escape")
    await far.close()
  }
  await context.close()
} finally {
  await browser.close()
  await stopBridge(bridge)
  scale.close()
}
console.log(`\n${table(rows)}\n\nover 100 ms:\n${rows.filter((r) => r.p50 > 100 || r.worst > 100).map((r) => `  ${r.name}: ${r.p50} / ${r.worst}`).join("\n") || "  none"}`)
if (OUT) {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, "speed-hundred.json"), `${JSON.stringify(rows, null, 2)}\n`)
}
if (failed.length) {
  console.error(`\n${failed.length} never showed:\n${failed.join("\n")}`)
  process.exit(1)
}
