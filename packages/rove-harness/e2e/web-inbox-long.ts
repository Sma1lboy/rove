import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const ROWS = 31
const PHONE = { width: 390, height: 844 }
const out = process.env.ROVE_INBOX_SHOTS

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  step()
  if (!ok) failures.push(what)
}

const waiting = (page: Page, count: number) =>
  page.evaluate((count) => {
    const demo = Reflect.get(window, "__roveDemo")
    const all = structuredClone(demo.answer("tasks.subscribe"))
    const like = all.tasks.find((task: { id: string }) => task.id === "T-WAIT")
    const names = ["Retry webhook delivery", "Paginate the invoice list so exports of large accounts finish", "Rotate signing keys"]
    const states = ["permission_needed", "turn_complete", "turn_failed"]
    all.tasks = all.tasks.filter((task: { id: string }) => !task.id.startsWith("T-IN-"))
    all.attention = []
    for (let i = 1; i <= count; i++) {
      const id = `T-IN-${i}`
      const title = `${names[i % names.length]} ${i}`
      all.tasks.push({ ...like, id, title, label: title, branch: `fix/inbox-${i}` })
      const state = i > 31 ? "permission_needed" : states[i % states.length]
      all.attention.push({ episodeKey: `E-${i}`, taskId: id, tabId: "tab-1", state, at: Date.now() - (40 - i) * 60_000, unread: true })
    }
    demo.put("tasks.subscribe", all)
    demo.push("tasks", all)
  }, count)

const list = (page: Page) => page.locator("main [data-phone-list]").filter({ visible: true })
const rows = (page: Page) => list(page).locator('[data-inbox-row^="a:"]')
const tab = (page: Page, id: string) => page.locator(`[data-phone-tabs] [data-tab="${id}"]`)
const counted = (page: Page, count: number) =>
  page.waitForFunction((count) => document.querySelectorAll('main [data-phone-list] [data-inbox-row^="a:"]').length === count, count)
const drawn = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
const shoot = async (page: Page, name: string) => {
  if (!out) return
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )
  await mkdir(out, { recursive: true })
  await page.screenshot({ path: join(out, `${name}.png`) })
}

const leave = async (page: Page) => {
  await tab(page, "sessions").tap()
  await page.locator('[data-tab="sessions"][aria-current="page"]').waitFor()
  await page.locator("[data-inbox-handle-all]").waitFor({ state: "detached" })
}
const comeBack = async (page: Page) => {
  await tab(page, "inbox").tap()
  await page.locator("main h1", { hasText: "Inbox" }).filter({ visible: true }).waitFor()
  await drawn(page)
}
const served = (page: Page, count: number) =>
  page
    .waitForFunction((count) => Reflect.get(window, "__roveDemo").answer("tasks.subscribe").attention.length === count, count, { timeout: 8000 })
    .then(() => true, () => false)

const site = await openWebSite(process.env.ROVE_PHONE_TABS_URL)
const browser = await engine.launch()
try {
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
  await waiting(page, 2)
  await tab(page, "inbox").tap()
  await counted(page, 2)
  await drawn(page)
  const head = page.locator("[data-phone-head]")
  check((await head.getAttribute("data-phone-head")) === "large", "a short Inbox opens with its title in the top bar")
  await waiting(page, ROWS)
  await counted(page, ROWS)
  await drawn(page)
  check((await head.getAttribute("data-phone-head")) === "large", "rows that arrived took the title of an Inbox at its top into the top bar")

  const open = await list(page).evaluate((el) => ({
    top: el.scrollTop,
    more: el.scrollHeight - el.clientHeight,
    first: el.querySelector("[data-inbox-row]")?.getBoundingClientRect().top ?? -1,
    group: el.querySelector("[data-inbox-row]")?.closest("section")?.querySelector("h2")?.textContent ?? "",
  }))
  check(open.more > 400, `${ROWS} rows leave only ${open.more}px to scroll`)
  check(open.top <= 1, `a long Inbox rests ${open.top}px below its top`)
  check(open.first > 0 && open.first < PHONE.height / 2, `the first row of a long Inbox is ${open.first}px down the screen`)
  check(open.group.startsWith("Decisions"), `a long Inbox starts with "${open.group}", not with Decisions`)
  await shoot(page, "inbox-31-opened")

  const bar = await page.locator("[data-inbox-handle-all]").boundingBox()
  const lowest = await list(page).evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return Math.max(...[...el.querySelectorAll("[data-inbox-row]")].map((row) => row.getBoundingClientRect().bottom))
  })
  check(!!bar && bar.y - lowest >= 16, `at the end of the list Handle all sits ${bar ? bar.y - lowest : 0}px under the last row, under 16`)

  await page.addStyleTag({ content: "main [data-phone-list] { overflow-anchor: none }" })
  await drawn(page)
  const at = await list(page).evaluate((el) => {
    const row = [...el.querySelectorAll<HTMLElement>("[data-inbox-row]")].find((one) => one.getBoundingClientRect().top > 300)
    return { key: row?.dataset.inboxRow ?? "", top: row?.getBoundingClientRect().top ?? 0 }
  })
  await waiting(page, ROWS + 1)
  await counted(page, ROWS + 1)
  await drawn(page)
  const now = await page.locator(`[data-inbox-row="${at.key}"]`).evaluate((el) => el.getBoundingClientRect().top)
  check(Math.abs(now - at.top) <= 1, `a new row above the one being read moved it by ${now - at.top}px`)
  await shoot(page, "inbox-31-read-on")

  await page.locator("[data-inbox-handle-all]").tap()
  await leave(page)
  check(await page.getByRole("button", { name: "Undo" }).isVisible(), "leaving the Inbox took Undo away")
  check(await served(page, ROWS + 1), "leaving the Inbox handled the rows while Undo was still offered")
  await comeBack(page)
  check((await rows(page).count()) === 0, `${await rows(page).count()} handled rows were still there on coming back`)
  check(await served(page, 0), "the rows were not handled on the server once Undo ran out")

  await waiting(page, 2)
  await counted(page, 2)
  await page.locator("[data-inbox-handle-all]").tap()
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
    document.dispatchEvent(new Event("visibilitychange"))
    Reflect.deleteProperty(document, "hidden")
  })
  check(await served(page, 0), "putting the app in the background right after Handle all did not handle the rows")

  await waiting(page, 2)
  await counted(page, 2)
  await page.evaluate(() => Reflect.get(window, "__roveDemo").load.set("fail"))
  await page.locator("[data-inbox-handle-all]").tap()
  await leave(page)
  await page.getByText("Couldn't handle 2. Back in the Inbox.").waitFor()
  await page.evaluate(() => Reflect.get(window, "__roveDemo").load.set("live"))
  await comeBack(page)
  await counted(page, 2)
  check(await served(page, 2), "rows that could not be handled are gone from the server")
} catch (err) {
  failures.push(whereStopped(err))
} finally {
  await browser.close()
  site.close()
}
if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log("long Inbox: rests at its top with Decisions first, stays put when a row arrives above, and Undo outlives leaving after Handle all")
