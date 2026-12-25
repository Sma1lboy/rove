import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type World, bridgeCall, sh } from "./away/harness.ts"
import { ENGINE } from "./cross/page.ts"
import { PHONE, WIDE, address, check, home, pick, shoot, until, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

const lines = (name: string, changed: readonly number[]) =>
  `${Array.from({ length: 60 }, (_, i) => `export const ${name}${i + 1} = ${changed.includes(i + 1) ? (i + 1) * 10 : i + 1}`).join("\n")}\n`
const FILES = { "src/refund.ts": "refund", "src/ledger.ts": "ledger", "test/refund.test.ts": "expected" } as const
const FIRST = "Why ten times the old value here?"
const SECOND = "Cover the retry path as well."

const tool = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
const scroller = (page: Page) => page.locator("[data-diff-scroll]").filter({ visible: true })
const topOf = (page: Page) => scroller(page).evaluate((el) => el.scrollTop)
const inView = (page: Page, text: string) =>
  scroller(page).evaluate((el, wanted) => {
    const box = el.getBoundingClientRect()
    return [...el.querySelectorAll("*")].some((node) => {
      if (node.children.length || !node.textContent?.includes(wanted)) return false
      const at = node.getBoundingClientRect()
      return at.height > 0 && at.top >= box.top && at.bottom <= box.bottom
    })
  }, text)

const still = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
  )

async function openDiff(context: BrowserContext, task: string, phone: boolean): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.addInitScript((id) => {
    const diff = { kind: "diff", path: ".", scope: "working" }
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [diff], weights: {}, width: 560 } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "diff" }))
  }, task)
  await page.goto(address())
  await pick(page, task, phone)
  await tool(page, "Next file").waitFor()
  await page.getByText(FIRST).filter({ visible: true }).first().waitFor()
  return page
}

const toolsOn = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const at = `${ENGINE}-${phone ? 390 : 1440}`
  const page = await openDiff(context, A, phone)
  await still(page)
  await shoot(page, `${at}-diff`)
  const press = (name: string) => (phone ? tool(page, name).tap() : tool(page, name).click())

  await press("Next file")
  check(`${at}: Next file moves down the diff`, await until(async () => (await topOf(page)) > 0), await topOf(page))
  await shoot(page, `${at}-next-file`)
  await press("Next comment")
  const seen = async () => (await inView(page, FIRST)) || (await inView(page, SECOND))
  check(`${at}: Next comment brings a comment on screen`, await until(seen))
  await still(page)
  await shoot(page, `${at}-next-comment`)
  await press("Fold all")
  check(`${at}: Fold all leaves only the file rows`, await until(async () => !(await inView(page, "export const"))))
  await tool(page, "Unfold all").waitFor()
  await still(page)
  await shoot(page, `${at}-folded`)
  await press("Unfold all")
  await tool(page, "Fold all").waitFor()

  const names = ["Next file", "Next comment", "Fold all"]
  if (phone) {
    for (const name of names) {
      const hit = await tool(page, name).evaluate((el) => {
        const [box, more] = [el.getBoundingClientRect(), getComputedStyle(el, "::after")]
        const grow = (side: string) => (more.content === "none" ? 0 : Math.max(0, -Number.parseFloat(side) || 0))
        return { w: box.width + grow(more.left) + grow(more.right), h: box.height + grow(more.top) + grow(more.bottom) }
      })
      check(`${at}: ${name} is at least 44px to press`, hit.w >= 43.5 && hit.h >= 43.5, hit)
    }
    return
  }
  const tip = page.getByRole("tooltip")
  for (const name of names) {
    await tool(page, name).hover()
    check(`${at}: hovering ${name} says its name`, await until(async () => (await tip.isVisible()) && (await tip.textContent()) === name, 3000))
    if (name === "Next file") {
      await page.waitForTimeout(250)
      await shoot(page, `${at}-hover`)
    }
  }
  await page.mouse.move(0, 0)
  await page.locator("[data-diff-scroll]").filter({ visible: true }).evaluate((el) => el.scrollTo(0, 0))
  await page.getByPlaceholder(/Search/).filter({ visible: true }).last().focus()
  const reached: string[] = []
  for (let i = 0; i < 8 && reached.length < names.length; i++) {
    await page.keyboard.press(ENGINE === "webkit" ? "Alt+Tab" : "Tab")
    const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "")
    if (names.includes(name)) reached.push(name)
  }
  check(`${at}: Tab reaches all three, in order`, reached.join() === names.join(), reached)
  await shoot(page, `${at}-focus`)
  await page.keyboard.press("Enter")
  check(`${at}: Enter presses the one in focus`, await until(() => tool(page, "Unfold all").isVisible(), 3000))
}

await walk(
  [
    ["wide", WIDE, toolsOn(false)],
    ["phone", PHONE, toolsOn(true)],
  ],
  {
    prepare: async (_, A) => {
      const work = await worktree(home, A)
      const write = async (changed: readonly number[]) => {
        for (const [path, name] of Object.entries(FILES)) {
          await mkdir(dirname(join(work, path)), { recursive: true })
          await writeFile(join(work, path), lines(name, changed))
        }
      }
      await write([])
      sh("git", ["add", "-A"], work)
      sh("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "commit", "-qm", "Add refund values"], work)
      await write([4, 5, 30, 31, 55])
    },
    ready: async (A) => {
      const world = { a: { home }, bridge: { url: address() } } as World
      for (const [filePath, line, body] of [
        ["src/ledger.ts", 5, FIRST],
        ["test/refund.test.ts", 31, SECOND],
      ] as const)
        await bridgeCall(world, "review.add", { taskId: A, filePath, line, body })
    },
  },
)
