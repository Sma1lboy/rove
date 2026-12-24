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
const ROUNDS = 2
const GIVE_UP = 180_000
const STALL = 5_000
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
const say = (kind: string, about: Record<string, unknown>) => console.log(`${kind} ${JSON.stringify(about)}`)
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
    await page.addInitScript(
      ([id, view, kinds]) => {
        if (window !== window.top) return
        localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: (kinds as string[]).map((kind) => ({ kind })), weights: {} } }))
        localStorage.setItem("rove.web.panelOpen", "1")
        localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: view }))
      },
      [task, view, kinds] as const,
    )
    await page.goto(url)
    await page.locator(how === PHONE ? `[data-row='${task}']` : `[data-rail-body] [data-row='${task}']`).filter({ visible: true }).first().click()
    return { page, done: () => race(10_000, () => browser.close()) }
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
  for (let n = 1; n <= ROUNDS; n++) {
    await step(`${n} phone terminal`, PHONE, "terminal", ["files"], async (page) => {
      await page.waitForTimeout(3000)
      await look(page, `${n} phone terminal`, 60)
    })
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
