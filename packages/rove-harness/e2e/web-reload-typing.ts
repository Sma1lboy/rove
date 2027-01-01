import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { matching, step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_RELOAD_SHOTS ?? "/tmp/shots"
const AHEAD = /\/assets\/inbox-view-[\w-]+\.js$/
const WORDS = "Words nobody has saved"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 300)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ask: () => Promise<boolean>, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask().catch(() => false)) return true
  return ask().catch(() => false)
}

const shown = (page: Page, css: string) => page.locator(css).filter({ visible: true })
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).or(page.getByText(name, { exact: true })).filter({ visible: true }).first().click()
const box = (page: Page) => shown(page, "textarea").last()

interface Field {
  readonly name: string
  readonly open: (page: Page) => Promise<void>
}

const FIELDS: readonly Field[] = [
  {
    name: "message box",
    open: async (page) => {
      await press(page, "Alfred")
      await box(page).click()
    },
  },
  {
    name: "New session",
    open: async (page) => {
      await press(page, "New session")
      await box(page).click()
    },
  },
  {
    name: "routine form",
    open: async (page) => {
      await press(page, "Routines")
      await press(page, "New routine")
      await shown(page, "dialog textarea").first().click()
    },
  },
  {
    name: "bot form",
    open: async (page) => {
      await press(page, "Add bot")
      await page.getByRole("button", { name: /^Something else/ }).click()
      await shown(page, "dialog textarea").first().click()
    },
  },
  {
    name: "comment on a document",
    open: async (page) => {
      const form = shown(page, "[data-doc-note-form] textarea")
      await press(page, "Add pagination to invoices")
      if (await until(async () => (await form.count()) > 0, 1500)) return form.first().click()
      if (!(await until(async () => (await shown(page, "[data-docs]").count()) > 0, 1500))) await press(page, "Files")
      await shown(page, "[data-docs]").getByText("payment-retries.md", { exact: true }).first().click()
      await shown(page, "[data-doc-text]").locator("p", { hasText: "A failed charge" }).evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        getSelection()?.removeAllRanges()
        getSelection()?.addRange(range)
      })
      await page.getByRole("button", { name: "Write a note on this passage" }).filter({ visible: true }).first().click()
      await form.first().click()
    },
  },
  {
    name: "rename dialog",
    open: async (page) => {
      await page.getByText("Add pagination to invoices", { exact: true }).filter({ visible: true }).first().click({ button: "right" })
      await page.getByText("Rename", { exact: false }).filter({ visible: true }).first().click()
      await shown(page, "dialog input").first().waitFor()
    },
  },
]

const site = await openWebSite(process.env.ROVE_RELOAD_URL)
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium

async function visit(browser: Browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10_000)
  let takeAway = () => {}
  const gone = new Promise<void>((resolve) => {
    takeAway = resolve
  })
  let loads = 0
  let refused = 0
  page.on("domcontentloaded", () => void loads++)
  await page.route(AHEAD, async (route) => {
    if (loads > 1) return route.continue()
    await gone
    refused++
    await route.fulfill({ status: 404, body: "" }).catch(() => {})
  })
  await page.goto(`${site.origin}/demo.html?bots`)
  return { page, takeAway, refused: () => refused, loads: () => loads }
}

const holds = (page: Page) => () =>
  page.evaluate(
    (words) => [...document.querySelectorAll<HTMLInputElement>("textarea, input")].some((el) => el.offsetWidth > 0 && el.value.includes(words)),
    WORDS,
  )
const typing = (page: Page) =>
  page.evaluate((words) => (document.activeElement as HTMLInputElement | null)?.value?.includes(words) === true, WORDS)

async function field(browser: Browser, { name, open }: Field): Promise<void> {
  const { page, takeAway, refused, loads } = await visit(browser)
  const shoot = (what: string) => page.screenshot({ path: join(SHOTS, `${name.replaceAll(" ", "-")}-${what}.png`) }).catch(() => {})
  try {
    await open(page)
    await page.keyboard.press("ControlOrMeta+A")
    await page.keyboard.type(WORDS)
    if (!(await until(holds(page), 2000))) throw new Error("the words are not in the field")
    await shoot("typed")
    takeAway()
    if (!(await until(async () => refused() > 0))) throw new Error("the page never asked for the file")
    await page.waitForTimeout(3000)
    const itself = loads() > 1
    check(`${name}: a missing file nobody opened does not reload the page under the typing`, !itself && (await typing(page)), { loads: loads() })
    if (!itself) await page.reload()
    const back = await until(holds(page), 3000)
    const again = back || (await open(page).then(() => until(holds(page), 2000), (err: Error) => (console.log(`  ${err.message.split("\n")[0]}`), false)))
    await shoot("after")
    console.log(`  after ${itself ? "the page's own" : "a"} reload the words are ${back ? "there" : again ? "there once it is opened again" : "LOST"}`)
  } catch (err) {
    await shoot("failed")
    check(`${name}: the walk reaches it`, false, (err as Error).message.split("\n").slice(0, 4).join(" "))
  } finally {
    await page.close()
  }
}

async function reloadsInTheEnd(browser: Browser, how: string, leave: (page: Page) => Promise<void>, there: (page: Page) => Promise<boolean>) {
  const { page, takeAway, refused, loads } = await visit(browser)
  try {
    await FIELDS[0]?.open(page)
    await page.keyboard.type(WORDS)
    takeAway()
    await until(async () => refused() > 0)
    await page.waitForTimeout(500)
    await leave(page)
    check(`${how}: the page reloads`, await until(async () => loads() > 1), { loads: loads() })
    check(`${how}: and is where it should be`, await until(() => there(page)))
    await page.waitForTimeout(1500)
    check(`${how}: once`, loads() === 2, { loads: loads() })
    await page.screenshot({ path: join(SHOTS, `${how.replaceAll(" ", "-")}.png`) })
  } catch (err) {
    check(`${how}: the walk reaches the end`, false, (err as Error).message.split("\n").slice(0, 4).join(" "))
  } finally {
    await page.close()
  }
}

await mkdir(SHOTS, { recursive: true })
const browser = await kind.launch()
try {
  const only = process.argv[2]
  for (const one of matching(FIELDS, only, ({ name }, asked) => name.includes(asked))) await field(browser, one)
  if (!only) {
    await reloadsInTheEnd(
      browser,
      "after the typing",
      (page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()),
      (page) => holds(page)(),
    )
    await reloadsInTheEnd(
      browser,
      "opening what is missing",
      (page) => page.getByRole("button", { name: /^Inbox/ }).filter({ visible: true }).first().click(),
      (page) => holds(page)(),
    )
  }
} finally {
  await browser.close()
  site.close()
}
for (const failure of failures) console.error(`✗ ${failure}`)
process.exit(failures.length ? 1 : 0)
