import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Page, chromium, webkit } from "@playwright/test"
import { buildFixtureEnv, fixturePaths, seedGitRepo } from "../../rove/scripts/fixture-core.ts"
import { writeNotebooks } from "./data-files/notebook-samples.ts"
import { walkNotebooks } from "./data-files/notebook-walk.ts"
import { HUGE_ROWS, LARGE_ROWS, writeSamples } from "./data-files/samples.ts"
import { matching, step } from "./steps.ts"

const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    out: { type: "string", default: resolve(import.meta.dirname, "../../../.scratch/web-data-files") },
    engine: { type: "string", default: "chromium" },
    port: { type: "string", default: "7993" },
    only: { type: "string", default: "" },
    shots: { type: "boolean", default: false },
  },
})
if (flags.only) matching(["notebooks"], flags.only as string, (one, only) => one === only)
const ROVE = resolve(import.meta.dirname, "../../rove")
const TASK = "01MA000000000000000DATA000"
const out = flags.out as string
mkdirSync(out, { recursive: true })

const root = realpathSync(mkdtempSync(join(tmpdir(), "rvd-")))
const paths = fixturePaths(root, "x")
const env = buildFixtureEnv({ root, home: paths.home, ports: {}, homePolicy: "redirect" })
const repo = join(root, "repos", "storefront")
for (const dir of [join(paths.home, ".rove"), join(paths.configDir, "rove"), join(root, "bin"), repo])
  mkdirSync(dir, { recursive: true })
await seedGitRepo(
  repo,
  [{ path: "README.md", body: "# Storefront\n" }],
  [{ message: "chore: start", paths: ["README.md"] }],
  env,
)
writeSamples(repo)
let hits = 0
const outsider = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () => {
    hits++
    return new Response("", { headers: { "access-control-allow-origin": "*" } })
  },
})
const outsideUrl = `http://127.0.0.1:${outsider.port}`
await fetch(outsideUrl)
if (hits !== 1) throw new Error("the outside server does not count")
hits = 0
writeNotebooks(repo, outsideUrl)
const engine = join(root, "bin", "claude")
writeFileSync(engine, "#!/bin/sh\nprintf 'ready\\n'\ncat\n")
chmodSync(engine, 0o755)
const at = new Date().toISOString()
const task = {
  id: TASK,
  title: "Check the order export",
  repo,
  branch: "main",
  worktreePath: repo,
  status: "backlog",
  pinned: false,
  kind: "task",
  vendor: "claude",
  command: engine,
  createdAt: at,
  updatedAt: at,
}
const { version } = JSON.parse(readFileSync(join(ROVE, "package.json"), "utf8")) as { version: string }
writeFileSync(join(paths.home, ".rove", "tasks.json"), JSON.stringify({ version: 3, tasks: [task], removed: [] }))
writeFileSync(
  join(paths.configDir, "rove", "state.json"),
  JSON.stringify({
    "app.lastRunVersion": version,
    welcomed: true,
    "hints.termEngine.seen": true,
    skillHintSeen: "1",
    savedRepos: [repo],
    [`terminalTabs.${TASK}`]: {
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, spawned: true }],
      activeId: "tab-1",
      nextOrdinal: 2,
    },
  }),
)

const server = Bun.spawn(
  process.env.ROVE_WALK_BRIDGE
    ? ["bash", process.env.ROVE_WALK_BRIDGE, flags.port as string]
    : ["bun", "--conditions=browser", "src/cli/rove.ts", "--web", "--port", flags.port as string, "--no-qr"],
  { cwd: ROVE, env, stdout: "pipe", stderr: Bun.file(join(out, "bridge.log")) },
)
let url = ""
let said = ""
for await (const chunk of server.stdout) {
  said += new TextDecoder().decode(chunk)
  url = /^open: (\S+)/m.exec(said)?.[1] ?? ""
  if (url) break
}

const failures: string[] = []
const check = (name: string, ok: boolean, saw?: unknown) => {
  step()
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` · ${JSON.stringify(saw)}`}`)
  if (!ok) failures.push(name)
}

const browser = await (flags.engine === "webkit" ? webkit : chromium).launch()

async function walk(view: "desktop" | "phone"): Promise<void> {
  const phone = view === "phone"
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 } },
  )
  await context.addInitScript((id) => {
    if (self !== top) return
    if (sessionStorage.getItem("walked")) return
    sessionStorage.setItem("walked", "1")
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "files" }], weights: {} } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.panelWidth", "860")
  }, TASK)
  const page = await context.newPage()
  const lab = (what: string) => console.log(`LAB ${new Date().toISOString().slice(11, 23)} ${what}`)
  lab("page made")
  page.on("crash", () => lab("THE PAGE CRASHED"))
  page.on("load", () => lab("loaded"))
  page.on("pageerror", (err) => lab(`page error ${err.message.slice(0, 200)}`))
  page.on("websocket", (ws) => {
    lab("socket opened")
    ws.on("close", () => lab("socket closed"))
  })
  const outside: string[] = []
  const errors: string[] = []
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).host !== new URL(url).host) outside.push(req.url())
  })
  page.on("requestfailed", (req) => {
    if (req.failure()?.errorText === "csp") outside.splice(outside.indexOf(req.url()), 1)
  })
  page.on("pageerror", (err) => errors.push(err.message))
  await page.goto(url)
  const row = page.locator(`[data-rail-body] [data-row="${TASK}"]`)
  await row.waitFor({ timeout: 30_000 })
  await row.evaluate((el) => (el.closest("button") ?? el.querySelector("button") ?? (el as HTMLElement)).click())
  await page.waitForTimeout(1200)
  const tip = page.getByText("Session rows now start").locator("xpath=ancestor::*[.//button][1]").getByRole("button")
  if (
    await tip
      .last()
      .isVisible()
      .catch(() => false)
  )
    await tip.last().click()

  const shot = async (name: string) => {
    await page.waitForTimeout(500)
    await page.screenshot({ path: join(out, `${view}-${name}.png`) })
  }
  const file = (name: string) => page.getByText(name, { exact: true }).filter({ visible: true }).first()
  const toFiles = async () => {
    if (!phone) return
    const views = page.getByRole("button", { name: /^Views: / }).filter({ visible: true })
    if (await views.count()) await views.first().click()
    else {
      await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).last().click()
      await page.waitForTimeout(400)
      await page.getByText("Views", { exact: true }).filter({ visible: true }).last().click()
      await page.waitForTimeout(400)
    }
    await page.getByText("Files", { exact: true }).filter({ visible: true }).last().click()
  }
  const open = async (name: string, ready: string) => {
    await toFiles()
    await file("data").waitFor()
    await page.waitForTimeout(700)
    if (!(await file(name).isVisible())) await file("data").click()
    await file(name).click()
    const from = Date.now()
    const tab = page.getByText(name, { exact: true }).filter({ visible: true })
    await tab.first().waitFor()
    await page.waitForTimeout(150)
    await page.locator(ready).filter({ visible: true }).first().waitFor({ timeout: 60_000 })
    return Date.now() - from
  }
  const seen = (selector: string) => page.locator(selector).filter({ visible: true })
  const CELL = '[role="gridcell"]'
  const cells = async (count: number) => (await seen(CELL).allInnerTexts()).slice(0, count)
  const search = () => seen('input[type="search"][aria-label^="Find"]').first()
  const text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ")
  const pickMenu = async (name: string) => {
    await page.getByText(name, { exact: true }).filter({ visible: true }).last().click()
    await page.waitForTimeout(400)
  }

  const finish = async () => {
    check(`${view}: nothing asked of the network`, outside.length === 0 && hits === 0, { outside, hits })
    check(`${view}: no page errors`, errors.length === 0, errors)
    await context.close()
  }

  if (flags.shots) {
    const drawn = `${CELL}, [role="treeitem"], [data-diff-scroll] [data-row], [data-cell]`
    for (const name of ["orders.csv", "settings.json", "review.ipynb"]) {
      await open(name, drawn)
      await shot(name)
    }
    await context.close()
    return
  }

  await walkNotebooks({ view, page, open, check, shot })
  if (flags.only === "notebooks") return finish()

  await open("orders.csv", CELL)
  check(`${view}: a small table opens`, (await text()).includes("40 rows"), await cells(6))
  await shot("orders")
  await page.getByRole("columnheader", { name: "total", exact: true }).filter({ visible: true }).click()
  await page.waitForTimeout(250)
  await shot("orders-menu")
  await pickMenu("Sort descending")
  const total = await seen('[role="gridcell"][aria-colindex="6"]').allInnerTexts()
  check(
    `${view}: sorting by a number column`,
    total.every((v, i) => i === 0 || Number(total[i - 1]) >= Number(v)),
    total,
  )
  await search().fill("rivera, ana")
  await page.waitForTimeout(500)
  check(`${view}: search narrows the rows`, (await text()).includes("4 of 40 rows"), await cells(12))
  await seen(CELL).nth(3).click()
  await page.waitForTimeout(400)
  await shot("orders-search")
  await page.keyboard.press("Escape")
  await search().fill("")
  await page.getByRole("columnheader", { name: "state", exact: true }).filter({ visible: true }).click()
  await pickMenu("Filter this column")
  if (phone) await page.getByPlaceholder("Value").fill("paid")
  else await page.keyboard.type("paid")
  await page.waitForTimeout(500)
  await shot("orders-filter")
  check(`${view}: a column filter`, (await text()).includes("10 of 40 rows"), (await text()).slice(-600))
  await page.getByRole("button", { name: "Remove filter" }).click()

  await open("gbk.csv", CELL)
  check(`${view}: GBK text reads right`, (await cells(3)).join() === "北京,21890000,首都", await cells(3))
  await open("cities.tsv", CELL)
  check(`${view}: a UTF-8 mark is not part of the name`, (await seen('[role="columnheader"]').first().innerText()) === "城市")
  await shot("tsv")
  await open("semicolon.csv", CELL)
  check(`${view}: semicolons with decimal commas`, (await cells(3)).join("|") === "Cork|1,25|0,3", await cells(3))
  await open("broken.csv", CELL)
  check(`${view}: a broken table keeps its rows and says why`, /Row 2 has a quote/.test(await text()), await text())
  await shot("broken-csv")
  await open("empty.csv", "text=This file is empty.")

  const largeMs = await open("large.csv", CELL)
  check(`${view}: ${LARGE_ROWS} rows open`, (await text()).includes("60,000 rows"), await cells(3))
  const scroll = await seen('[role="grid"]').evaluate(async (el) => {
    let worst = 0
    let blank = 0
    let last = performance.now()
    for (let i = 0; i < 90; i++) {
      el.scrollTop += 1300
      await new Promise((next) => requestAnimationFrame(next))
      const now = performance.now()
      worst = Math.max(worst, now - last)
      last = now
      const box = el.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + 120, box.top + box.height / 2)
      if (!hit?.closest('[role="row"]')) blank++
    }
    el.scrollTop = el.scrollHeight
    await new Promise((next) => setTimeout(next, 200))
    return { worst: Math.round(worst), blank, drawn: el.querySelectorAll('[role="row"]').length }
  })
  check(`${view}: scrolling draws only what is on screen`, scroll.blank < 3 && scroll.drawn < 80, scroll)
  check(`${view}: the last row is reachable`, (await text()).includes("160000"), await cells(3))
  const sortFrom = Date.now()
  await page.getByRole("columnheader", { name: "order", exact: true }).filter({ visible: true }).click()
  await pickMenu("Sort descending")
  await page.waitForFunction(() => {
    const grid = [...document.querySelectorAll('[role="grid"]')].find((x) => (x as HTMLElement).offsetParent)
    return grid?.closest("[aria-busy]") === null
  })
  console.log(JSON.stringify({ view, largeMs, sortMs: Date.now() - sortFrom, scroll }))
  await shot("large")

  const hugeMs = await open("huge.csv", CELL)
  check(`${view}: a huge file opens in part and says so`, /Showing the first 32\.0 MB of/.test(await text()))
  const restFrom = Date.now()
  await page.getByRole("button", { name: "Read the rest" }).click()
  await page.getByText(`${HUGE_ROWS.toLocaleString("en")} rows`).waitFor({ timeout: 90_000 })
  console.log(JSON.stringify({ view, hugeMs, restMs: Date.now() - restFrom }))
  await seen('[role="grid"]').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await page.waitForTimeout(400)
  check(`${view}: the end of a huge file`, (await cells(400)).some((cell) => cell === String(100_000 + HUGE_ROWS)))
  await shot("huge")

  await open("wide.csv", CELL)
  const drawnCells = await seen('[role="row"]').nth(1).locator(CELL).count()
  check(`${view}: a wide table draws only the columns on screen`, drawnCells < 40, drawnCells)

  await open("settings.json", '[role="treeitem"]')
  check(`${view}: a small JSON file opens in full`, (await text()).includes('name: "大阪"'), (await text()).slice(-900))
  await shot("json")
  await search().fill("oslo")
  await page.waitForTimeout(500)
  check(`${view}: JSON search shows the path`, (await text()).includes("$.regions[2].name"), (await text()).slice(-400))
  await shot("json-search")
  await page.getByRole("button", { name: "Collapse all" }).click()
  await page.waitForTimeout(300)
  check(`${view}: collapse all`, (await seen('[role="treeitem"]').count()) === 8)
  await open("tsconfig.json", '[role="treeitem"]')
  check(`${view}: comments in JSON are no fault`, !/Line \d+, column/.test(await text()))
  await open("broken.json", '[role="treeitem"]')
  check(`${view}: broken JSON names the place`, /Line 4, column 10: a value was expected/.test(await text()), await text())
  await shot("broken-json")
  await open("events.jsonl", '[role="treeitem"]')
  check(`${view}: JSON Lines, one of them broken`, /1 line is not valid JSON/.test(await text()), await text())
  await shot("jsonl")
  const jsonMs = await open("large.json", '[role="treeitem"]')
  const items = await seen('[role="treeitem"]').allInnerTexts()
  console.log(JSON.stringify({ view, jsonMs, drawn: items.length }))
  check(`${view}: a large JSON file opens`, (await text()).includes("[110,000]"), items.slice(0, 4))
  await search().fill('重试成功')
  await page.getByText(/^1 \/ 10,000\+$/).waitFor({ timeout: 20_000 })
  await shot("large-json")

  if (!phone) {
    await open("orders.csv", CELL)
    await page.getByRole("button", { name: "Source", exact: true }).filter({ visible: true }).click()
    await seen("[data-diff-scroll] [data-row]").first().waitFor()
    check(`${view}: the source is one click away`, (await text()).includes("order,date,city"))
    await page.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).click()
    await seen(CELL).first().waitFor()
    for (const [name, ready, line] of [
      ["gbk.csv", CELL, "上海,24870000"],
      ["large.csv", CELL, "100001,2026-02-02"],
      ["large.json", '[role="treeitem"]', '{"events":[{"id":0'],
    ] as const) {
      await open(name, ready)
      const from = Date.now()
      await page.getByRole("button", { name: "Source", exact: true }).filter({ visible: true }).click()
      const came = await page
        .waitForFunction((want) => document.body.innerText.includes(want), line, { timeout: 20_000 })
        .then(() => true)
        .catch(() => false)
      console.log(JSON.stringify({ view, source: name, ms: Date.now() - from }))
      await shot(`source-${name}`)
      check(`${view}: the source of ${name}`, came)
      await page.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).click()
      await seen(ready).first().waitFor()
    }
  }
  await finish()
}

try {
  for (const view of ["desktop", "phone"] as const)
    await walk(view).catch(async (err) => {
      check(`${view}: walk`, false, String(err).slice(0, 600))
      const page = browser.contexts().at(-1)?.pages().at(-1)
      await page?.screenshot({ path: join(out, `${view}-stuck.png`) }).catch(() => {})
    })
} finally {
  await browser.close()
  await outsider.stop(true)
  server.kill()
  await server.exited
  for (const file of [paths.daemonPidPath, paths.ptyPidPath])
    try {
      process.kill(Number.parseInt(readFileSync(file, "utf8"), 10), "SIGTERM")
    } catch {}
  await Bun.sleep(1000)
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
