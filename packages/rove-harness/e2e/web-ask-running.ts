import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const TASK = "T-WORK"
const ROW = "Add pagination to invoices"
const LONG =
  "The staging export only has the first page of invoices, so the totals cannot be checked against the old report yet. Open the export page, look at whether “Include archived invoices” is on, and if it asks for a new access grant, allow it for this workspace only. Which of these do you see now?"
const FEW = ["It is on, check again", "It is on, but nothing asked for access", "I am not at my computer"]
const MANY = [
  "It is on, check again (Recommended)",
  "It is on, but nothing asked for access",
  "It is off and I cannot change it",
  "The export page does not open",
  "I see a different setting there",
  "I am not at my computer",
]
const DETAIL = "Rove reads the export again from the first page and compares every total with the old report before it writes anything"

const site = await openWebSite(process.env.ROVE_ASK_RUNNING_URL)
const shots = process.env.ROVE_ASK_RUNNING_SHOTS
const browser = await engine.launch()
const failures: string[] = []

const still = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
  )

const runNow = (page: Page) =>
  page.evaluate((taskId) => {
    const now = Date.now()
    Reflect.get(window, "__roveDemo").push("live.update", {
      taskId,
      tabId: "tab-1",
      live: {
        tool: "Bash bun test invoices",
        ask: null,
        error: null,
        compacting: false,
        mode: "default",
        text: "",
        settled: "",
        working: true,
        progress: { startedAt: now - 33_000, movedAt: now, phase: "tool" },
      },
    })
  }, TASK)

const ask = (page: Page, id: string, labels: readonly string[], detail?: string) =>
  page.evaluate(
    ({ taskId, id, question, labels, detail }) => {
      const demo = Reflect.get(window, "__roveDemo")
      const gate = {
        id,
        taskId,
        tabId: "tab-1",
        status: "open",
        label: "Add pagination to invoices",
        createdAt: new Date().toISOString(),
        question,
        options: labels.map((label, i) => ({ key: `k${i + 1}`, label, ...(detail ? { detail } : {}) })),
      }
      demo.put("tasks.subscribe", { ...demo.answer("tasks.subscribe"), gates: [gate] })
      demo.push("tasks", demo.answer("tasks.subscribe"))
    },
    { taskId: TASK, id, question: LONG, labels, detail },
  )

const edges = (page: Page) =>
  page.evaluate(() => {
    const card = [...document.querySelectorAll('[data-tp-part="gate-ask"]:not([aria-hidden] *)')].find((el) => el.getClientRects().length)
    const status = [...document.querySelectorAll('[data-tp-part="live-status"], [data-tp-part="tool"]:has([data-row-lead="running"])')].find((el) => el.getClientRects().length)
    if (!card || !status) return null
    const box = card.getBoundingClientRect()
    const hit = (x: number, y: number) => card.contains(document.elementFromPoint(x, y))
    const across = [0.1, 0.5, 0.9].map((part) => box.left + box.width * part)
    const down = [0.1, 0.5, 0.9].map((part) => box.top + box.height * part)
    return {
      top: across.every((x) => hit(x, box.top + 1)),
      bottom: across.every((x) => hit(x, box.bottom - 1.5)),
      left: down.every((y) => hit(box.left + 1, y)),
      right: down.every((y) => hit(box.right - 1.5, y)),
      gap: Math.round(box.top - status.getBoundingClientRect().bottom),
      above: Math.round(box.top),
      below: Math.round(innerHeight - box.bottom),
    }
  })

async function look(width: 1440 | 390, colorScheme: "light" | "dark") {
  const at = `${width}-${colorScheme}`
  const phone = width === 390
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 },
    colorScheme,
    ...(phone ? { hasTouch: true, deviceScaleFactor: 2 } : {}),
  })
  await context.addInitScript((id) => {
    localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id]))
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" }))
  }, TASK)
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const check = (ok: boolean, what: string, saw: unknown = "") => {
    step()
    console.log(`${ok ? "✓" : "✗"} ${at}: ${what}${ok ? "" : ` ${JSON.stringify(saw)}`}`)
    if (!ok) failures.push(`${at}: ${what}`)
  }
  const shot = async (name: string) => {
    if (shots) await page.screenshot({ path: `${shots}/${at}-${name}.png` })
  }
  try {
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
    await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
    await page.getByRole("button", { name: ROW }).filter({ visible: true }).first().click()
    const status = page.locator('[data-tp-part="live-status"], [data-tp-part="tool"]:has([data-row-lead="running"])').filter({ visible: true })
    for (let i = 0; i < 80 && !(await status.count()); i++) {
      await runNow(page)
      await page.waitForTimeout(100)
    }
    await status.first().waitFor()
    const card = page.locator('[data-tp-part="gate-ask"]:not([aria-hidden] *)').filter({ visible: true })
    for (const [name, labels, detail] of [
      ["few", FEW, undefined],
      ["many", MANY, DETAIL],
    ] as const) {
      await ask(page, `g-${name === "few" ? 1 : 2}`, labels, detail)
      await card.waitFor()
      await runNow(page)
      await still(page)
      const seen = await edges(page)
      await shot(name)
      check(!!seen, `${name}: the question and the running line are both on screen`)
      if (!seen) continue
      for (const side of ["top", "bottom", "left", "right"] as const)
        check(seen[side], `${name}: nothing covers the ${side} edge of the card`, seen)
      check(seen.gap >= 4, `${name}: the card stands clear of the running line`, seen)
      check(seen.above >= 0 && seen.below >= 0, `${name}: the whole card is on screen`, seen)
    }
    await page.getByRole("button", { name: MANY[1], exact: true }).filter({ visible: true }).click()
    const selected = await card.getByText("Selected").waitFor({ timeout: 1000 }).then(
      () => true,
      () => false,
    )
    check(selected, "the pressed option says Selected before the card leaves")
    const left = await card.waitFor({ state: "detached", timeout: 1500 }).then(
      () => true,
      () => false,
    )
    check(left, "then the card leaves")
  } catch (err) {
    check(false, String(err).split("\n").slice(0, 3).join(" "))
    await shot("failed").catch(() => {})
  }
  await context.close()
}

for (const width of [1440, 390] as const) for (const scheme of ["light", "dark"] as const) await look(width, scheme)
await browser.close()
site.close()
if (failures.length) {
  console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
  process.exit(1)
}
console.log("a question over a running session: whole card at 1440 and 390, light and dark")
