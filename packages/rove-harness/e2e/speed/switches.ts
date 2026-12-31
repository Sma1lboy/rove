import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "../browser.ts"
import { BROWSER_CRASHED, dumpingNow, saidWhy, shut } from "../crash/why-stuck.ts"
import { matching, step } from "../steps.ts"
import { openWebSite } from "../web-site.ts"
import { type Seen, type Timing, settle, table, timed, watched } from "./timing.ts"

const ROUNDS = Number(process.env.ROVE_SPEED_ROUNDS ?? 7)
const OUT = process.env.ROVE_SPEED_OUT
const only = process.argv[2]

const rows: Timing[] = []
const failed: string[] = []

type Each = Parameters<typeof timed>[3]
async function measure(page: Page, name: string, each: Each): Promise<void> {
  step()
  const dumping = dumpingNow()
  try {
    const took = await timed(page, name, ROUNDS, each)
    rows.push(took)
    console.log(table([took]).split("\n")[1])
  } catch (err) {
    const why = await saidWhy(err, page.context().browser(), dumping)
    failed.push(`${name}: ${why}`)
    console.log(`✗ ${name} never showed: ${why}`)
    if (why.startsWith(BROWSER_CRASHED)) process.exit(1)
    await page.keyboard.press("Escape").catch(() => {})
  }
}

const row = (page: Page, id: string) => page.locator(`[data-rail-body] [data-row="${id}"], [data-row="${id}"]`).filter({ visible: true }).first()
const terminal = (id: string, tab = "tab-1"): Seen => ({ sel: `[data-stream="${id}::${tab}"] [data-term-painted="1"]` })
const chat = (id: string, tab = "tab-1"): Seen => ({ sel: `[data-quote-to="${id}/${tab}"] [data-tp-part="entry"]` })
const blockTab = (page: Page, id: string) => page.locator(`[data-block-tab="${id}"] [role="tab"]`).filter({ visible: true }).first()
const openView = (page: Page, kind: string) => page.locator(`[data-block-launch="${kind}"]`).filter({ visible: true }).first().click()
const VIEW_TAB = '[data-block-tab]:not([data-block-tab^="chat:"]):not([data-block-tab^="term:"])'
const panel = (kind: string): Seen => ({ sel: `section[data-kind="${kind}"] > *` })
const closePanels = async (page: Page) => {
  for (let i = 0; i < 6; i++) {
    const close = page.locator(`${VIEW_TAB} button[aria-label="Close"]`).filter({ visible: true }).first()
    if (!(await close.count())) return
    await close.click()
    await settle(page, 200)
  }
}
const keys = async (page: Page, ...list: string[]) => {
  for (const key of list) await page.keyboard.press(key)
}
const escape = (page: Page) => async () => {
  await page.keyboard.press("Escape")
  await page.locator("dialog[open], [role='menu']").first().waitFor({ state: "detached" }).catch(() => {})
}

async function desktop(origin: string): Promise<void> {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await watched(context)
    await context.addInitScript(() => {
      const both = (...tabs: string[]) => ({ root: { kind: "leaf", id: "b1", tabs, active: "term:tab-1" }, focus: "b1", next: 2 })
      const [chat, terminal] = ["chat:tab-1", "term:tab-1"]
      const kept = { "T-LAND": both(chat, terminal), "T-WORK": both(chat, terminal), "T-IDLE": both(chat, terminal, "term:tab-3") }
      if (localStorage.getItem("rove.web.blocks") === null) localStorage.setItem("rove.web.blocks", JSON.stringify(kept))
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    await page.goto(`${origin}/demo.html?bots&long=200`)
    await row(page, "T-LAND").waitFor()
    await row(page, "T-LAND").click()
    await row(page, "T-WORK").click()
    await settle(page, 800)

    await measure(page, "desktop: switch session (terminal, seen before)", (i) => {
      const id = i % 2 ? "T-WORK" : "T-LAND"
      return { act: () => row(page, id).click(), seen: terminal(id) }
    })
    await measure(page, "desktop: switch to a 200-turn chat", () => ({
      before: () => row(page, "B-ALFRED").click(),
      act: () => row(page, "B-MOMO").click(),
      seen: chat("B-MOMO"),
    }))
    await measure(page, "desktop: switch from a 200-turn chat to a short one", () => ({
      before: () => row(page, "B-MOMO").click(),
      act: () => row(page, "B-ALFRED").click(),
      seen: chat("B-ALFRED"),
    }))
    await row(page, "T-IDLE").click()
    await settle(page, 600)
    await measure(page, "desktop: switch tab (ctrl+2 / ctrl+3)", (i) => {
      const [key, tab] = i % 2 ? ["Control+2", "tab-1"] : ["Control+3", "tab-3"]
      return { act: () => page.keyboard.press(key as string), seen: { sel: `[data-stream="T-IDLE::${tab}"]` } }
    })
    await row(page, "T-LAND").click()
    await settle(page, 600)
    await measure(page, "desktop: Terminal -> Chat", () => ({
      before: () => blockTab(page, "term:tab-1").click(),
      act: () => blockTab(page, "chat:tab-1").click(),
      seen: chat("T-LAND"),
    }))
    await measure(page, "desktop: Chat -> Terminal", () => ({
      before: () => blockTab(page, "chat:tab-1").click(),
      act: () => blockTab(page, "term:tab-1").click(),
      seen: { sel: `[data-quote-to="T-LAND/tab-1"]`, gone: true },
    }))
    for (const [name, kind] of [["Files", "files"], ["Diff", "diff"], ["Context", "quota"], ["Browser", "browser"]] as const) {
      await measure(page, `desktop: open ${name} in a block`, () => ({
        before: () => closePanels(page),
        act: () => openView(page, kind),
        seen: panel(kind),
      }))
    }
    await measure(page, "desktop: close a tab", () => ({
      before: async () => {
        await closePanels(page)
        await openView(page, "files")
      },
      act: () => page.locator(`${VIEW_TAB} button[aria-label="Close"]`).filter({ visible: true }).first().click(),
      seen: { sel: 'section[data-kind="files"]', gone: true },
    }))
    await closePanels(page)

    await measure(page, "desktop: session menu (right click)", () => ({
      before: escape(page),
      act: () => row(page, "T-WORK").click({ button: "right" }),
      seen: { sel: '[role="menu"] [role="menuitem"]' },
    }))
    await escape(page)()
    await measure(page, "desktop: group and sort menu", () => ({
      before: escape(page),
      act: () => page.locator('button[aria-label="Group and sort"]').last().click(),
      seen: { sel: '[role="menu"] [role^="menuitem"]' },
    }))
    await escape(page)()
    await measure(page, "desktop: close a menu", () => ({
      before: async () => {
        await row(page, "T-WORK").click({ button: "right" })
        await page.locator('[role="menu"]').waitFor()
      },
      act: () => page.keyboard.press("Escape"),
      seen: { sel: '[role="menu"]:not(.is-leaving)', gone: true },
    }))
    await measure(page, "desktop: quick open (ctrl+a g)", () => ({
      before: escape(page),
      act: () => keys(page, "Control+a", "g"),
      seen: { sel: 'dialog[open] input[aria-label="Open a file"]' },
    }))
    await escape(page)()
    await measure(page, "desktop: command search (cmd+k)", () => ({
      before: escape(page),
      act: () => keys(page, "Control+a", "/"),
      seen: { sel: 'dialog[open][aria-label="Search"] input' },
    }))
    await measure(page, "desktop: close command search", () => ({
      before: async () => {
        await keys(page, "Control+a", "/")
        await page.locator('dialog[open][aria-label="Search"] input').waitFor()
      },
      act: () => page.keyboard.press("Escape"),
      seen: { sel: ".overlay:not(.is-leaving)", gone: true },
    }))
    for (const name of ["Kanban", "Routines", "Mods", "Connectors"]) {
      await measure(page, `desktop: open ${name}`, () => ({
        before: () => row(page, "T-LAND").click(),
        act: () => page.getByRole("button", { name, exact: true }).first().click(),
        seen: { sel: '[data-tp-region="workspace"] [data-page-head]', text: name },
      }))
    }
    await measure(page, "desktop: open Settings", () => ({
      before: escape(page),
      act: () => page.getByRole("button", { name: "Settings", exact: true }).first().click(),
      seen: { sel: ".overlay [data-page-head], .overlay h1, .overlay h2, dialog[open] h2" },
    }))
    await escape(page)()
    await measure(page, "desktop: open Inbox", () => ({
      before: escape(page),
      act: () => page.locator(".inbox-chip").first().click(),
      seen: { sel: ".overlay *, dialog[open] *" },
    }))
    await escape(page)()
    await row(page, "T-LAND").click()

    const fold = page.locator('button[aria-label="Fold the session list"], button[aria-label="Unfold the session list"]').first()
    const rail: Seen = { sel: ".is-rail-folded" }
    const unfold = async () => {
      if ((await fold.getAttribute("aria-label"))?.startsWith("Unfold")) await fold.click()
      await settle(page, 500)
    }
    await measure(page, "desktop: fold the session list (button)", () => ({ before: unfold, act: () => fold.click(), seen: rail }))
    await unfold()
    await measure(page, "desktop: fold the session list (click its edge)", () => ({
      before: unfold,
      act: () => page.locator('[role="separator"][aria-label^="Drag to resize the session list"]').first().click(),
      seen: rail,
    }))
    await unfold()
    step()
    const grip = page.locator('[role="separator"][aria-label^="Drag to resize the session list"]').first()
    const edge = async () => {
      const box = await grip.boundingBox()
      if (!box) throw new Error("the session list has no edge to press")
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const start = await edge()
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 90, start.y, { steps: 5 })
    await page.mouse.up()
    await settle(page, 600)
    const wide = await edge()
    await page.mouse.dblclick(wide.x, wide.y)
    await settle(page, 900)
    const back = (await grip.count()) ? (await edge()).x : null
    console.log(`desktop: double-click the list's edge: ${start.x} -> ${wide.x} -> ${back}`)
    if (wide.x < start.x + 60 || back === null || Math.abs(back - start.x) > 2) failed.push("a double-click on the list's edge did not reset its width")
    await unfold()

    await row(page, "B-MOMO").click()
    const box = page.locator('form[data-composer="B-MOMO/tab-1"] textarea').first()
    await box.waitFor()
    await box.click()
    await measure(page, "desktop: type one letter in a long chat's message box", (i) => ({
      act: () => page.keyboard.press("abcdefghij"[i] as string),
      seen: { sel: 'form[data-composer="B-MOMO/tab-1"] [data-typed], form[data-composer="B-MOMO/tab-1"] textarea' },
    }))
    step()
    const scrolled = await page.evaluate(async () => {
      let box = document.querySelector<HTMLElement>('[data-tp-part="transcript-thread"] [data-tp-part="entry"]')
      while (box && !(box.scrollHeight > box.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      if (!box) return null
      const gaps: number[] = []
      let last = performance.now()
      for (let i = 0; i < 200; i++) {
        box.scrollTop -= 240
        await new Promise((done) => requestAnimationFrame(done))
        const now = performance.now()
        gaps.push(now - last)
        last = now
      }
      gaps.sort((a, b) => a - b)
      return { p50: gaps[100], worst: gaps[199], slow: gaps.filter((g) => g > 34).length }
    })
    console.log(`desktop: scroll a 200-turn chat up, per frame: ${JSON.stringify(scrolled)}`)
    if (!scrolled) failed.push("the long chat has no scrolling box")
  } finally {
    await shut(browser)
  }
}

async function phone(origin: string): Promise<void> {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
    await watched(context)
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    await page.goto(`${origin}/demo.html?bots`)
    await row(page, "T-LAND").waitFor()
    const back = page.locator('button[aria-label="Back"], button[aria-label="Sessions"], [data-nav="back"]').filter({ visible: true }).first()
    await measure(page, "phone: open a session from the list", (i) => {
      const id = i % 2 ? "T-WORK" : "T-LAND"
      return {
        before: async () => {
          if (!(await row(page, id).isVisible().catch(() => false))) await back.tap()
          await row(page, id).waitFor()
        },
        act: () => row(page, id).tap(),
        seen: { sel: `[data-stream^="${id}::"], [data-quote-to^="${id}/"]` },
      }
    })
    await measure(page, "phone: back to the list", () => ({
      before: async () => {
        if (await row(page, "T-LAND").isVisible().catch(() => false)) await row(page, "T-LAND").tap()
        await back.waitFor()
      },
      act: () => back.tap(),
      seen: { sel: '[data-row="T-LAND"]' },
    }))
  } finally {
    await shut(browser)
  }
}

const site = await openWebSite(process.env.ROVE_SPEED_URL)
try {
  const parts = matching([["desktop", desktop], ["phone", phone]] as const, only, ([name], asked) => name === asked)
  for (const [, run] of parts) await run(site.origin)
} finally {
  site.close()
}
const report = table(rows)
console.log(`\n${report}\n\nover 100 ms:\n${rows.filter((r) => r.p50 > 100 || r.worst > 100).map((r) => `  ${r.name}: ${r.p50} / ${r.worst}`).join("\n") || "  none"}`)
if (OUT) {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, "speed.json"), `${JSON.stringify(rows, null, 2)}\n`)
}
if (failed.length) {
  console.error(`\n${failed.length} never showed:\n${failed.join("\n")}`)
  process.exit(1)
}
process.exit(0)
