import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { BIG_LINE, SAMPLES, type Sample, WORD, lineOf, put, putAll } from "./combined/samples.ts"
import { PHONE, READER, WIDE, check, home, offline, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { worktree } from "./tour/seed.ts"

let work = ""
let outside = ""

const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true })
const field = (page: Page) => page.locator('input[aria-label="Search text in files"]').filter({ visible: true })
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()
const ready = (page: Page, selector: string) => panel(page).locator(selector).filter({ visible: true }).first().waitFor()

async function files(page: Page, phone: boolean): Promise<void> {
  if (!phone || (await field(page).count())) return
  await button(page, READER).click()
  await field(page).waitFor()
}

const hit = (page: Page, path: string) => page.locator(`[data-hit][title^="${path}:"], [data-hit][data-tip^="${path}:"]`)
const search = async (page: Page) => {
  await field(page).fill(WORD)
  await hit(page, "mix/notes.md").first().waitFor()
}

async function quick(page: Page, phone: boolean, typed: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  if (phone) {
    await files(page, phone)
    await button(page, "Open a file").click()
  } else {
    await page.keyboard.press("Control+a")
    await page.keyboard.press("g")
  }
  const input = page.locator('input[aria-label="Open a file"]')
  await input.fill(typed)
  await input.press("Enter")
  await page.getByRole("dialog").waitFor({ state: "detached" })
}

async function look(page: Page, phone: boolean, name: "Preview" | "Source"): Promise<void> {
  if (!phone) return button(page, name).click()
  await button(page, "More").click()
  await page.getByText(name, { exact: true }).filter({ visible: true }).last().click()
}

const lineShows = (page: Page, line: number, words: string, timeout = 15_000) =>
  page
    .waitForFunction(
      ([row, words]) =>
        [...document.querySelectorAll<HTMLElement>(`section[data-kind='browser'] [data-row="${row}"]`)].some((el) => {
          const box = el.closest("[data-diff-scroll]")?.getBoundingClientRect()
          if (!box || el.clientHeight === 0 || !el.textContent?.includes(words as string)) return false
          const { top, bottom } = el.getBoundingClientRect()
          return top >= box.top && (bottom <= box.bottom || top < box.bottom)
        }),
      [line - 1, words] as const,
      { timeout },
    )
    .then(() => true)
    .catch(() => false)

const said = async (page: Page) => (await panel(page).first().innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)

async function attempt(page: Page, what: string, body: () => Promise<void>): Promise<void> {
  try {
    await body()
  } catch (err) {
    check(what, false, `${String(err).split("\n").slice(0, 3).join(" ")} | ${await said(page)}`)
    await shoot(page, `stuck-${what.replace(/\W+/g, "-")}`)
    await page.keyboard.press("Escape")
  }
}

const opening = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = phone ? "phone" : "desktop"
  const page = await visit(context, A, phone)
  await search(page)

  for (const sample of SAMPLES.filter((one) => one.line !== undefined))
    await attempt(page, `${on}: ${sample.name} from a result`, async () => {
      const line = lineOf(sample)
      await files(page, phone)
      await hit(page, `mix/${sample.name}`).first().click()
      check(`${on}: a result in ${sample.name} lands on line ${line}`, await lineShows(page, line, WORD), await said(page))
      await look(page, phone, "Preview")
      await ready(page, sample.ready)
      check(`${on}: ${sample.name} turns into its preview`, await until(() => sample.shows(page, 1)), await said(page))
      await hitAgain(sample, line)
      await quick(page, phone, `mix/${sample.name}`)
      await page.waitForTimeout(600)
      const source = await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()
      check(`${on}: opened again without a line, ${sample.name} is a preview`, source === 0)
      if (source) await look(page, phone, "Preview")
    })
  async function hitAgain(sample: Sample, line: number): Promise<void> {
    await files(page, phone)
    await hit(page, `mix/${sample.name}`).first().click()
    check(`${on}: the same result lands again in ${sample.name}`, await lineShows(page, line, WORD), await said(page))
  }

  for (const [name, words] of [
    ["big.ts", WORD],
    ["big.csv", WORD],
    ["big.md", WORD],
  ] as const)
    await attempt(page, `${on}: ${name} from a result`, async () => {
      await files(page, phone)
      await hit(page, `mix/${name}`).first().click()
      const from = Date.now()
      const landed = await lineShows(page, BIG_LINE, words, 25_000)
      check(`${on}: a result in the very large ${name} lands on its line (${Date.now() - from} ms)`, landed, await said(page))
      await shoot(page, `${on}-${name}`)
    })
  await attempt(page, `${on}: a one-line file`, async () => {
    await files(page, phone)
    await hit(page, "mix/one-line.json").first().click()
    check(`${on}: a result deep in one long line opens the file`, await lineShows(page, 1, "items"), await said(page))
    await shoot(page, `${on}-one-line`)
  })

  for (const [root, where] of [
    ["", "in the session"],
    [`${outside}/`, "outside it"],
  ] as const) {
    for (const sample of SAMPLES)
      await attempt(page, `${on}: quick open ${sample.name} ${where}`, async () => {
        await quick(page, phone, `${root}mix/${sample.name}`)
        await page.waitForTimeout(400)
        if (await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()) await look(page, phone, "Preview")
        await ready(page, sample.ready)
        check(`${on}: ${sample.name} opens ${where}`, await until(() => sample.shows(page, 1)), await said(page))
        if (sample.line === undefined) {
          await quick(page, phone, `${root}mix/${sample.name}:12`)
          await ready(page, sample.ready)
          check(`${on}: ${sample.name} has no lines, a line number still opens it ${where}`, true)
        } else {
          const line = lineOf(sample)
          await quick(page, phone, `${root}mix/${sample.name}:${line}`)
          check(`${on}: ${sample.name}:${line} lands ${where}`, await lineShows(page, line, WORD), await said(page))
        }
      })
    await attempt(page, `${on}: clip.webm ${where}`, async () => {
      await quick(page, phone, `${root}mix/clip.webm:3`)
      await ready(page, "video")
      check(`${on}: clip.webm plays ${where}`, await until(() => panel(page).locator("video").first().evaluate((el: HTMLVideoElement) => {
        el.preload = "metadata"
        return el.readyState > 0 && el.duration > 11
      })))
    })
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${on}: nothing is wider than the screen`, wide <= 0, wide)
}

const changing = (phone: boolean) => async (context: BrowserContext, A: string, B: string) => {
  const on = phone ? "phone" : "desktop"
  const page = await visit(context, A, phone)
  let n = phone ? 20 : 1
  for (const sample of SAMPLES) {
    if (sample.name === "paper.pdf") continue
    await attempt(page, `${on}: ${sample.name} while it changes`, async () => {
      await put(work, sample, n)
      await quick(page, phone, `mix/${sample.name}`)
      await page.waitForTimeout(400)
      if (await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()) await look(page, phone, "Preview")
      await ready(page, sample.ready)
      await until(() => sample.shows(page, n))
      await put(work, sample, ++n)
      const from = Date.now()
      const fresh = await until(() => sample.shows(page, n), 15_000)
      check(`${on}: ${sample.name} follows a change on disk (${Date.now() - from} ms)`, fresh, await said(page))
      if (!fresh) await quick(page, phone, `mix/${sample.name}`)

      const at = join(work, "mix", sample.name)
      await rename(at, `${at}.away`)
      const gone = await until(async () => (await said(page)).includes("The file is gone."), 15_000)
      check(`${on}: ${sample.name} says so when it is renamed away`, gone, await said(page))
      await shoot(page, `${on}-gone-${sample.name}`)
      await rename(`${at}.away`, at)
      await put(work, sample, ++n)
      const back = await until(() => sample.shows(page, n), 15_000)
      check(`${on}: ${sample.name} comes back with the file`, back, await said(page))
    })
  }

  for (const sample of SAMPLES.filter((one) => ["notes.md", "rows.csv", "tone.wav", "page.html"].includes(one.name)))
    await attempt(page, `${on}: ${sample.name} away and back`, async () => {
      await quick(page, phone, `mix/${sample.name}`)
      await ready(page, sample.ready)
      if (phone) return
      await pick(page, B)
      await page.waitForTimeout(500)
      await put(work, sample, ++n)
      await pick(page, A)
      await ready(page, sample.ready)
      check(`${on}: ${sample.name} is up to date after another session`, await until(() => sample.shows(page, n)), await said(page))
    })

  for (const sample of SAMPLES.filter((one) => one.name !== "paper.pdf"))
    await attempt(page, `${on}: ${sample.name} across a lost connection`, async () => {
      await put(work, sample, ++n)
      await quick(page, phone, `mix/${sample.name}`)
      await ready(page, sample.ready)
      await offline(async () => {
        await page.waitForTimeout(1500)
        check(`${on}: ${sample.name} stays on screen offline`, (await panel(page).locator(sample.ready).filter({ visible: true }).count()) > 0, await said(page))
        await put(work, sample, ++n)
      })
      const now = await until(() => sample.shows(page, n), 25_000)
      check(`${on}: ${sample.name} is up to date after reconnecting`, now, await said(page))
    })
}

async function beside(context: BrowserContext, A: string): Promise<void> {
  const page = await visit(context, A)
  await quick(page, false, "mix/rows.csv")
  await ready(page, '[role="gridcell"]')
  const kinds = async () => page.locator("section[data-kind]").filter({ visible: true }).evaluateAll((all) => all.map((el) => el.getAttribute("data-kind")))
  const before = await kinds()
  await page.locator("section[data-kind='files']").getByText("README.md", { exact: true }).first().click()
  await panel(page).getByText("Demo project").first().waitFor()
  await quick(page, false, "mix/tree.json")
  await ready(page, '[role="treeitem"]')
  await shoot(page, "beside-desktop")
  check("files and the preview stay side by side", (await kinds()).join() === before.join() && before.includes("files"), await kinds())
  await search(page)
  await hit(page, "mix/rows.csv").first().click()
  check("a result beside an open preview still lands", await lineShows(page, 900, WORD), await said(page))
  for (const width of [1024, 760]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(500)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    check(`${width} wide: nothing runs off the page`, over <= 0, over)
    await shoot(page, `beside-${width}`)
  }
}

async function twice(context: BrowserContext, A: string): Promise<void> {
  const [notes, rows, tree] = ["notes.md", "rows.csv", "tree.json"].map((name) => SAMPLES.find((one) => one.name === name) as Sample)
  await context.addInitScript(
    ([id]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      const columns = [{ kind: "files" }, { kind: "diff", path: "mix/rows.csv", scope: "working" }]
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns, weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
    },
    [A],
  )
  const page = await visit(context, A)
  const diff = page.locator("section[data-kind='diff']").filter({ visible: true })
  const inDiff = async (n: number) => (await diff.first().innerText()).includes(`Edition ${n}`)
  await quick(page, false, "mix/rows.csv")
  await put(work, rows as Sample, 60)
  check("one file open twice: both follow the first change", (await until(() => inDiff(60))) && (await until(() => (rows as Sample).shows(page, 60))))
  await put(work, rows as Sample, 61)
  check("one file open twice: both follow the next change", (await until(() => inDiff(61))) && (await until(() => (rows as Sample).shows(page, 61))))
  await shoot(page, "twice")

  const full = join(work, "mix/notes.md")
  await quick(page, false, `${full}:120`)
  check("a full path with a line lands on it", await lineShows(page, 120, WORD), await said(page))
  await quick(page, false, full)
  await ready(page, (notes as Sample).ready)
  check("the same full path without a line is a preview", (await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()) === 0)

  await panel(page).getByRole("button", { name: "Edit", exact: true }).click()
  await panel(page).locator(".cm-content").waitFor()
  await page.waitForTimeout(1500)
  await page.reload()
  await panel(page).locator(".cm-content").waitFor()
  await page.waitForTimeout(1500)
  await put(work, notes as Sample, 62)
  await page.waitForTimeout(500)
  await panel(page).getByRole("button", { name: "Preview", exact: true }).click()
  check("a change made while the editor was open shows in the preview", await until(() => (notes as Sample).shows(page, 62)), await said(page))

  const listed = page.locator("section[data-kind='files']")
  await listed.getByText("mix", { exact: true }).first().click()
  const row = listed.getByText("tree.json", { exact: true }).first()
  await row.waitFor()
  await offline(async () => {
    await page.waitForTimeout(1500)
    await row.click()
    await page.waitForTimeout(1000)
    check("a table opened offline is not there yet", !(await (tree as Sample).shows(page, 1)), await said(page))
    await shoot(page, "opened-offline")
    await put(work, tree as Sample, 63)
  })
  check("a table opened offline fills in after reconnecting", await until(() => (tree as Sample).shows(page, 63), 25_000), await said(page))
}

const pictured = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = phone ? "phone" : "desktop"
  const rows = ["endpoint,before ms,after ms", "/login,412,96", "/session,188,71", "/refresh,240,88"]
  const at = join(work, "mix/latency.csv")
  await writeFile(at, `${rows.join("\n")}\n`)
  const page = await visit(context, A, phone)
  await quick(page, phone, "mix/latency.csv")
  await ready(page, '[role="gridcell"]')
  await writeFile(at, `${[...rows, "/logout,95,34", "/callback,530,120"].join("\n")}\n`)
  const from = Date.now()
  const fresh = await until(async () => (await said(page)).includes("/callback"), 6_000)
  check(`${on}: rows added by an agent appear in the open table (${Date.now() - from} ms)`, fresh, await said(page))
  await page.mouse.move(phone ? 195 : 570, 700)
  await page.locator("[role='tooltip']").filter({ visible: true }).first().waitFor({ state: "hidden" })
  await shoot(page, `picture-${on}`)
}

await walk(
  [
    ["open-desktop", WIDE, opening(false)],
    ["open-phone", PHONE, opening(true)],
    ["beside", WIDE, beside],
    ["twice", WIDE, twice],
    ["change-desktop", WIDE, changing(false)],
    ["change-phone", PHONE, changing(true)],
    ["picture-desktop", WIDE, pictured(false)],
    ["picture-phone", PHONE, pictured(true)],
  ],
  {
    prepare: async (root, A) => {
      work = await worktree(home, A)
      outside = join(root, "elsewhere")
      await mkdir(outside)
      await putAll(work)
      await putAll(outside)
      for (const name of ["big.ts", "big.csv", "big.md", "one-line.json"]) await rm(join(outside, "mix", name))
    },
  },
)
