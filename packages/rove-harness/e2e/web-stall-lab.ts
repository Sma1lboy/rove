import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { loadavg, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContextOptions, type Page, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const OUT = process.env.ROVE_DOCS_SHOTS ?? tmpdir()
const ONLY = process.argv[2] ?? "all"
const ROUNDS = ONLY === "all" ? 2 : ONLY === "straight" ? 5 : 4
const STAY = ONLY === "straight" ? 100 : 60
const GIVE_UP = 180_000
const STALL = 5_000
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
const say = (kind: string, about: Record<string, unknown>) => console.log(`${new Date().toISOString().slice(11, 23)} ${kind} ${JSON.stringify(about)}`)
const tally = { looks: 0, stalls: 0, never: 0 }

const race = async (ms: number, act: () => Promise<unknown>) => {
  const from = Date.now()
  const got = await Promise.race([act().then(() => "ok", (e) => String(e).split("\n")[0] as string), Bun.sleep(ms).then(() => "no answer")])
  return { got, ms: Date.now() - from }
}

const ticks = () => {
  const rows = execFileSync("bash", ["-c", "cat /proc/[0-9]*/stat 2>/dev/null || true"], { encoding: "utf8", maxBuffer: 1 << 24 }).split("\n")
  const found = new Map<string, number>()
  for (const row of rows) {
    const [, pid, name, rest] = /^(\d+) \((.*)\) (.*)$/.exec(row) ?? []
    if (!rest || !/WebKit|MiniBrowser|WPE/i.test(name as string)) continue
    const at = rest.split(" ")
    found.set(`${name}:${pid}:${at[0]}`, Number(at[11]) + Number(at[12]))
  }
  return found
}
const cpu = async () => {
  const before = ticks()
  await Bun.sleep(1000)
  return Object.fromEntries([...ticks()].map(([who, n]) => [who, `${n - (before.get(who) ?? n)}%`]))
}

const memory = () =>
  execFileSync("ps", ["-eo", "pid=,rss=,comm="], { encoding: "utf8" })
    .split("\n")
    .filter((row) => /WPE|WebKit/.test(row))
    .map((row) => row.trim().split(/\s+/))
    .map(([pid, rss, name]) => `${name}:${pid} ${Math.round(Number(rss) / 1024)}MB`)

const look = async (page: Page, where: string, seconds: number) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(1000)) {
    const from = Date.now()
    let text = false
    let picture = false
    const reading = page.locator("body").innerText({ timeout: GIVE_UP }).then(() => { text = true; return Date.now() - from }, (e) => String(e).split("\n")[0])
    const drawing = page.screenshot({ timeout: GIVE_UP }).then(() => { picture = true; return Date.now() - from }, (e) => String(e).split("\n")[0])
    const both = Promise.all([reading, drawing])
    await Promise.race([both, Bun.sleep(STALL)])
    tally.looks++
    if (tally.looks % 5 === 0) say("memory", { where, now: memory() })
    if (text && picture) continue
    tally.stalls++
    say("STALL", { where, text, picture, load: loadavg()[0]?.toFixed(1), cpu: await cpu() })
    while (!(text && picture) && Date.now() - from < GIVE_UP) {
      await Promise.race([both, Bun.sleep(10_000)])
      if (!(text && picture)) say("still", { where, after: Date.now() - from, text, picture, load: loadavg()[0]?.toFixed(1), cpu: await cpu() })
    }
    const [read, drew] = await Promise.race([both, Bun.sleep(1000).then(() => ["no answer", "no answer"])])
    if (text && picture) say("RECOVERED", { where, read, drew })
    else {
      tally.never++
      say("NEVER", { where, read, drew, waited: Date.now() - from })
      return false
    }
  }
  say("looked", { where, load: loadavg()[0]?.toFixed(1) })
  return true
}

if (ONLY === "blank") {
  for (let n = 1; n <= 5; n++) {
    const browser = await webkit.launch()
    const page = await (await browser.newContext(PHONE)).newPage()
    page.on("crash", () => say("CRASH", { where: `blank ${n}` }))
    await look(page, `blank ${n}`, 60)
    say("closing", { n })
    await race(10_000, () => browser.close())
    say("closed", { n })
    await Bun.sleep(8000)
  }
  say("TOTAL", tally)
  process.exit(0)
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
let home: Home | undefined
let bridge: Awaited<ReturnType<typeof startBridge>> | undefined
try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  say("version", { version })
  home = await seedHome("full", root, roveDir, version)
  const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((one) => one.title === "Fix login redirect loop")?.id as string
  const work = await worktree(home, task)
  await mkdir(OUT, { recursive: true })
  await writeFile(join(work, "long.ts"), Array.from({ length: 400 }, (_, i) => `export const v${i + 1} = ${i + 1}`).join("\n"))
  bridge = await startBridge(home)
  const url = bridge.url
  const enter = async (how: BrowserContextOptions, view: string, kinds: string[]) => {
    const browser = await webkit.launch()
    const page = await (await browser.newContext(how)).newPage()
    page.setDefaultTimeout(20_000)
    page.on("crash", () => say("CRASH", { view, kinds }))
    await page.addInitScript(
      ([id, view, kinds]) => {
        if (window !== window.top) return
        localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: (kinds as string[]).map((kind) => ({ kind })), weights: {} } }))
        localStorage.setItem("rove.web.panelOpen", "1")
        localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: view }))
      },
      [task, view, kinds] as const,
    )
    if (ONLY === "straight")
      await page.addInitScript(() => {
        if (window !== window.top) return
        let frames = 0
        const tick = () => {
          frames++
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        setInterval(() => {
          console.log(`BEAT frames=${frames} canvases=${document.querySelectorAll("canvas").length}`)
          frames = 0
        }, 1000)
      })
    let beats = 0
    let last = ""
    page.on("console", (msg) => {
      if (!msg.text().startsWith("BEAT")) return
      last = msg.text()
      if (++beats % 20 === 0) say("beat", { last })
    })
    await page.goto(url)
    await page.locator(how === PHONE ? `[data-row='${task}']` : `[data-rail-body] [data-row='${task}']`).filter({ visible: true }).first().click()
    return {
      page,
      done: async () => {
        say("closing", { view })
        await race(10_000, () => browser.close())
        say("closed", { view })
        await Bun.sleep(8000)
      },
    }
  }
  const step = async (name: string, how: BrowserContextOptions, view: string, kinds: string[], body: (page: Page) => Promise<void>) => {
    const { page, done } = await enter(how, view, kinds)
    try {
      await body(page)
      await race(20_000, () => page.screenshot({ path: join(OUT, `${name.replace(/\W+/g, "-")}.png`) }))
    } catch (e) {
      say("skipped", { name, why: String(e).split("\n").slice(0, 3).join(" ") })
      await race(20_000, () => page.screenshot({ path: join(OUT, `skipped-${name.replace(/\W+/g, "-")}.png`) }))
    }
    await done()
  }
  const files = (page: Page) => page.locator("section[data-kind='files']").filter({ visible: true })
  if (ONLY === "unloaded")
    for (let n = 1; n <= 5; n++)
      await step(`${n} desktop code missing offline`, WIDE, "terminal", ["files"], async (page) => {
        let cut = () => {}
        let back = false
        let asked = 0
        const down = new Promise<void>((done) => { cut = done })
        await page.context().route(/\/legacy-adopt-prompt-[\w-]+\.js$/, async (route) => {
          asked++
          if (back) return route.continue()
          await down
          await route.abort()
        })
        await page.reload()
        await files(page).waitFor()
        await page.waitForTimeout(3000)
        await stopBridge(bridge as NonNullable<typeof bridge>)
        say("offline", { n, asked })
        cut()
        await page.waitForTimeout(3000)
        say("offline for 3 s", { n, filesShown: await race(15_000, () => files(page).waitFor({ timeout: 1000 })), address: page.url().split("#")[0] })
        await look(page, `${n} offline`, 10)
        back = true
        bridge = await startBridge(home as Home, Number(new URL(url).port))
        say("online", { n, files: await race(30_000, () => files(page).waitFor({ timeout: 25_000 })) })
      })
  for (let n = 1; ONLY !== "unloaded" && n <= ROUNDS; n++) {
    await step(`${n} phone terminal`, PHONE, "terminal", ["files"], async (page) => {
      await page.waitForTimeout(3000)
      await look(page, `${n} phone terminal`, STAY)
    })
    if (ONLY === "terminal" || ONLY === "straight") continue
    await step(`${n} phone file`, PHONE, "files", ["files"], async (page) => {
      await files(page).getByText("long.ts", { exact: true }).first().waitFor()
      if (!(await look(page, `${n} phone files`, 15))) return
      await files(page).getByText("long.ts", { exact: true }).first().click()
      await page.getByText("v1 = 1").filter({ visible: true }).first().waitFor()
      await look(page, `${n} phone open file`, 30)
    })
    await step(`${n} desktop diff`, WIDE, "terminal", ["files", "diff"], async (page) => {
      await page.locator("section[data-kind='diff']").filter({ visible: true }).waitFor()
      for (let i = 0; i < 6; i++) {
        await writeFile(join(work, "long.ts"), Array.from({ length: 400 }, (_, k) => `export const v${k + 1} = ${k === 60 ? `"turn ${n}.${i}"` : k + 1}`).join("\n"))
        if (!(await look(page, `${n} desktop diff, change ${i}`, 6))) return
      }
    })
    const edits = join(import.meta.dirname, "cross/page.ts")
    if (!existsSync(edits)) say("skipped", { name: `${n} phone edit, then terminal`, why: "this version has no editor on the web" })
    else
      await step(`${n} phone edit then terminal`, PHONE, "files", ["files"], async (page) => {
        const { conflict, hand, has } = await import(edits)
        const { menu, mode, quick, typeEnd } = hand(true)
        const name = `edit${n}.ts`
        const text = Array.from({ length: 400 }, (_, i) => `export const v${i + 1} = ${i + 1}`).join("\n")
        await writeFile(join(work, name), text)
        await quick(page, name)
        await mode(page, "Edit")
        await has(page, "v1 = 1")
        await typeEnd(page, "\nMINE")
        await writeFile(join(work, name), `// agent\n${text}`)
        await conflict(page).first().waitFor()
        if (!(await look(page, `${n} phone unsaved file`, 20))) return
        await menu(page, "Terminal")
        await look(page, `${n} phone terminal after editing`, 60)
      })
  }
} finally {
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
say("TOTAL", tally)
process.exit(tally.stalls ? 1 : 0)
