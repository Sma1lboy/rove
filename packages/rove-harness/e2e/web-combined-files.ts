import { mkdir, rename, rm, truncate, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { attempt, besideDiff, files, hit, look, panel, quick, ready, said, search } from "./combined/open.ts"
import { BIG_LINE, SAMPLES, type Sample, WORD, lineOf, put, putAll } from "./combined/samples.ts"
import { PHONE, WIDE, check, home, offline, pick, shoot, until, visit, walk } from "./docs/stand.ts"
import { readable } from "./readable.ts"
import { worktree } from "./tour/seed.ts"

let work = ""
let outside = ""
const safari = process.env.ROVE_WALK_BROWSER === "webkit"

const lineShows = (page: Page, line: number, words: string, timeout = 15_000) =>
  page
    .waitForFunction(
      ([row, words]) =>
        [...document.querySelectorAll<HTMLElement>(`section[data-kind='browser'] [data-row="${row}"], [data-file-code] .cm-line`)].some((el) => {
          const box = el.closest("[data-diff-scroll], .cm-scroller")?.getBoundingClientRect()
          if (!box || el.clientHeight === 0 || !el.textContent?.includes(words as string)) return false
          const { top, bottom } = el.getBoundingClientRect()
          return top >= box.top && (bottom <= box.bottom || top < box.bottom)
        }),
      [line - 1, words] as const,
      { timeout },
    )
    .then(() => true)
    .catch(() => false)

const numbersClear = (page: Page) =>
  panel(page).locator(`[data-row="${BIG_LINE - 1}"]`).evaluate((row) => {
    const words = document.createRange()
    const [number, text] = [[...row.children].filter((one) => /^\d+$/.test(one.textContent ?? "")).at(-1), row.querySelector("[data-lines]")]
    if (!number || !text) return false
    words.selectNodeContents(number)
    return words.getBoundingClientRect().right <= text.getBoundingClientRect().left
  })

async function quoteInView(page: Page): Promise<void> {
  await quick(page, false, `mix/big.ts:${BIG_LINE}`)
  check("desktop: a file opens on the line to quote", await lineShows(page, BIG_LINE, WORD, 25_000), await said(page))
  const line = panel(page).locator(`[data-row="${BIG_LINE - 1}"]`)
  const looks = () => line.evaluate((el) => `${el.getBoundingClientRect().top} ${el.innerHTML}`)
  let was = ""
  await until(async () => {
    const before = was
    was = await looks()
    await page.waitForTimeout(300)
    return before === was
  })
  const from = await line.locator("[data-lines]").boundingBox()
  const to = await panel(page).locator(`[data-row="${BIG_LINE}"] [data-lines]`).boundingBox()
  if (!from || !to) throw new Error("the lines are not drawn")
  await page.mouse.move(Math.round(from.x + 12), Math.round(from.y + from.height / 2))
  await page.mouse.down()
  await page.mouse.move(Math.round(to.x + 130), Math.round(to.y + to.height / 2), { steps: 8 })
  await page.mouse.up()
  const quote = page.locator("[data-quote-selection][data-open='true']")
  await quote.waitFor()
  await page.waitForTimeout(300)
  await shoot(page, "desktop-quote")
  const box = await quote.boundingBox()
  const note = await panel(page).getByRole("button", { name: "Note", exact: true }).boundingBox()
  const inLine = !!box && !!note && Math.abs(box.y - note.y) <= 1 && Math.abs(box.height - note.height) <= 1
  check("desktop: Quote stands in one line with Note", inLine && box.x + box.width < note.x, { box, note })
  await quote.click()
  const typed = async () => (await page.locator("[data-composer] textarea").filter({ visible: true }).evaluateAll((all) => all.map((el) => (el as HTMLTextAreaElement).value))).join("")
  const wanted = `${work}/mix/big.ts:${BIG_LINE}-${BIG_LINE + 1}`
  check("desktop: the quote names the file in full and its lines", await until(async () => (await typed()).includes(wanted)), (await typed()).slice(-500))
}

const toPage = async (page: Page, phone: boolean, sample: Sample) => {
  if (sample.name !== "page.html") return
  await ready(page, "[data-file-code]")
  await look(page, phone, "Preview")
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
      const code = (await panel(page).locator("[data-file-code]").filter({ visible: true }).count()) > 0
      const source = code ? 1 : await panel(page).locator("[data-diff-scroll]").filter({ visible: true }).count()
      check(`${on}: opened again without a line, ${sample.name} is ${code ? "its code, as every web page opened from Files" : "a preview"}`, code === (sample.name === "page.html") && (code || source === 0))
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
      check(`${on}: line numbers of ${name} stand clear of its text`, await numbersClear(page))
      await shoot(page, `${on}-${name}`)
    })
  await attempt(page, `${on}: a one-line file`, async () => {
    await files(page, phone)
    await hit(page, "mix/one-line.json").first().click()
    check(`${on}: a result deep in one long line opens on its words`, await lineShows(page, 1, WORD), await said(page))
    await shoot(page, `${on}-one-line`)
  })
  if (!phone) await attempt(page, "desktop: a quote from the view", () => quoteInView(page))

  for (const [root, where] of [
    ["", "in the session"],
    [`${outside}/`, "outside it"],
  ] as const) {
    for (const sample of SAMPLES)
      await attempt(page, `${on}: quick open ${sample.name} ${where}`, async () => {
        await quick(page, phone, `${root}mix/${sample.name}`)
        await page.waitForTimeout(400)
        if (await panel(page).locator("[data-diff-scroll], [data-file-code]").filter({ visible: true }).count()) await look(page, phone, "Preview")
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
    await attempt(page, `${on}: ${sample.name} while it changes`, async () => {
      await put(work, sample, n)
      await quick(page, phone, `mix/${sample.name}`)
      await page.waitForTimeout(400)
      if (await panel(page).locator("[data-diff-scroll], [data-file-code]").filter({ visible: true }).count()) await look(page, phone, "Preview")
      await ready(page, sample.ready)
      await until(() => sample.shows(page, n))
      await put(work, sample, ++n)
      const from = Date.now()
      const fresh = await until(() => sample.shows(page, n), 15_000)
      check(`${on}: ${sample.name} follows a change on disk (${Date.now() - from} ms)`, fresh, await said(page))
      if (!fresh) {
        await quick(page, phone, `mix/${sample.name}`)
        await toPage(page, phone, sample)
      }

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
      await toPage(page, phone, sample)
      await ready(page, sample.ready)
      if (phone) return
      await pick(page, B)
      await page.waitForTimeout(500)
      await put(work, sample, ++n)
      await pick(page, A)
      await ready(page, sample.ready)
      check(`${on}: ${sample.name} is up to date after another session`, await until(() => sample.shows(page, n)), await said(page))
    })

  for (const sample of SAMPLES)
    await attempt(page, `${on}: ${sample.name} across a lost connection`, async () => {
      await put(work, sample, ++n)
      await quick(page, phone, `mix/${sample.name}`)
      await toPage(page, phone, sample)
      await ready(page, sample.ready)
      if (sample.ready === "audio" && !safari && !phone)
        check(`${on}: ${sample.name} can be played before the connection is cut`, await until(() => panel(page).locator("audio").first().evaluate((el: HTMLAudioElement) => el.readyState > 0)))
      await offline(async () => {
        await page.waitForTimeout(1500)
        check(`${on}: ${sample.name} stays on screen offline`, (await panel(page).locator(sample.ready).filter({ visible: true }).count()) > 0 || (safari && sample.ready === "audio" && /not connected|connection dropped/i.test(await said(page))), await said(page))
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
  const { page, inDiff } = await besideDiff(context, A)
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

const leftOut = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = phone ? "phone" : "desktop"
  const page = await visit(context, A, phone)
  await search(page)
  const status = page.getByText(/^\d+ matching lines/).filter({ visible: true })
  await status.waitFor({ timeout: 40_000 })
  const words = await readable(status)
  check(`${on}: a search says which files it left out`, words.includes("1 file over 128 MB was not searched"), words)
  await shoot(page, `left-out-${on}`)
}

const unloaded = (phone: boolean) => async (context: BrowserContext, A: string) => {
  const on = phone ? "phone" : "desktop"
  let cut = () => {}
  let back = false
  const down = new Promise<void>((done) => {
    cut = done
  })
  await context.route(/\/legacy-adopt-prompt-[\w-]+\.js$/, async (route) => {
    if (back) return route.continue()
    await down
    await route.abort()
  })
  const page = await visit(context, A, phone)
  const there = () => page.getByLabel("Search text in files").filter({ visible: true }).count().then((n) => n > 0, () => false)
  await page.waitForTimeout(3000)
  await offline(async () => {
    cut()
    await page.waitForTimeout(3000)
    check(`${on}: the page stays when some of its code cannot be loaded offline`, await there(), page.url())
    await shoot(page, `code-missing-${on}`)
    back = true
  })
  check(`${on}: and works after reconnecting`, await until(there, 25_000), page.url())
}

const frameLost = async (context: BrowserContext, A: string) => {
  let gone = true
  let asked = 0
  await context.route(/\/artifact-frame\.html$/, (route) => {
    asked++
    return gone ? route.abort() : route.continue()
  })
  const sample = SAMPLES.find((one) => one.name === "page.html") as Sample
  const page = await visit(context, A, true)
  await put(work, sample, 70)
  await quick(page, true, `mix/${sample.name}`)
  await toPage(page, true, sample)
  await until(async () => asked > 0)
  await page.waitForTimeout(5000)
  check("phone: a page whose frame did not arrive shows nothing yet", !(await sample.shows(page, 70)))
  gone = false
  check("phone: and shows once the connection is back, by itself", await until(() => sample.shows(page, 70), 15_000), await said(page))
}

await walk(
  [
    ["unloaded-desktop", WIDE, unloaded(false)],
    ["unloaded-phone", PHONE, unloaded(true)],
    ["open-desktop", WIDE, opening(false)],
    ["open-phone", PHONE, opening(true)],
    ["left-out-desktop", WIDE, leftOut(false)],
    ["left-out-phone", PHONE, leftOut(true)],
    ["beside", WIDE, beside],
    ["twice", WIDE, twice],
    ["frame-lost", PHONE, frameLost],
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
      await writeFile(join(work, "mix/session.log"), "\0")
      await truncate(join(work, "mix/session.log"), 200 * 1024 * 1024)
      await putAll(outside)
      for (const name of ["big.ts", "big.csv", "big.md", "one-line.json"]) await rm(join(outside, "mix", name))
    },
  },
)
