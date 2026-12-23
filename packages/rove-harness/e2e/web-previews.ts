import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { copyFile, mkdir, mkdtemp, open as openFile, readFile, realpath, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { fakeSsh } from "../../rove/test/daemon/fake-ssh.ts"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { type AwayHome, api, rove, say, seedAway, stopHome } from "./away/fixture.ts"
import { type World, bridgeCall } from "./away/harness.ts"
import { sh } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: "string", default: join(REPO, ".scratch", "web-previews") }, only: { type: "string", default: "" }, engine: { type: "string", default: "" } },
})
const out = flags.out as string
await mkdir(out, { recursive: true })

const failures: string[] = []
const check = (what: string, ok: boolean, saw: unknown = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` · ${JSON.stringify(saw)?.slice(-500)}`}`)
  if (!ok) failures.push(what)
}

const SESSION = "Page the audit log"
const HOUR = 3600
const FLOW = "flowchart TD\n  A[Start] --> B[Check the order]\n  B --> C[Done]"
const block = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``
const BOOK = JSON.stringify({
  cells: [{ cell_type: "markdown", metadata: {}, source: [`# Latency notes\n\n${block(FLOW)}`] }],
  metadata: {},
  nbformat: 4,
  nbformat_minor: 5,
})

async function hoursOfSound(path: string): Promise<number> {
  const rate = 48_000
  const bytes = rate * 2 * 5 * HOUR
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + bytes, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write("data", 36)
  head.writeUInt32LE(bytes, 40)
  const file = await openFile(path, "w")
  await file.write(head)
  await file.truncate(44 + bytes)
  await file.close()
  return bytes
}

const LINKED = [
  ["orders.csv", '[role="gridcell"]'],
  ["orders.tsv", '[role="gridcell"]'],
  ["settings.json", '[role="treeitem"]'],
  ["events.jsonl", '[role="treeitem"]'],
  ["notes.ipynb", "[data-cell]"],
  ["flow.mmd", 'img[alt="Diagram"]'],
] as const
const OUTSIDE = "http://127.0.0.1:9/never.webm"

async function put(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  const write = (name: string, body: string) => writeFile(join(dir, name), body)
  await write("orders.csv", 'id,city,note\n1,北京,"a, b"\n2,Oslo,"two\nlines"\n')
  await write("orders.tsv", "id\tcity\n1\t大阪\n2\tOslo\n")
  await write("settings.json", '{"name":"storefront","open":true}')
  await write("events.jsonl", '{"id":1}\n{"id":2}\n')
  await write("notes.ipynb", BOOK)
  await write("flow.mmd", FLOW)
  await write("broken.mmd", "flowchart TD\n  A[Start --> B\n")
  await write("huge.mmd", `flowchart TD\n${Array.from({ length: 4000 }, (_, i) => `  a${i} --> a${i + 1}`).join("\n")}\n`)
  await write("plan.md", `# Plan\n\n${block(FLOW)}\n\n${block("flowchart TD\n  A[Start --> B")}\n`)
  await write("big.json", JSON.stringify({ rows: Array.from({ length: 420_000 }, (_, id) => ({ id, name: `Order ${id}`, note: "a line of text that takes some room" })), last: "the end" }))
  await copyFile(join(import.meta.dirname, "fixtures/clip.webm"), join(dir, "clip.webm"))
  await writeFile(join(dir, "cut.webm"), (await readFile(join(import.meta.dirname, "fixtures/clip.webm"))).subarray(0, 300))
}

interface Look {
  readonly browser: Browser
  readonly name: string
  readonly phone: boolean
  readonly url: string
  readonly task: string
  readonly dir: string
  readonly long: string
}

const LAZY = /(mermaid\.min|katex|math|notebook|data-view|data\.worker|prism)[\w.-]*\.(js|css)/i

async function visit(look: Look, kind: "chat" | "files") {
  const context = await look.browser.newContext(
    look.phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
      : { viewport: { width: 1440, height: 900 } },
  )
  await context.addInitScript(
    ([id, kind]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels")) return
      localStorage.setItem("rove.web.panels", JSON.stringify({ [id as string]: { columns: [{ kind }], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.panelWidth", "760")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: kind }))
    },
    [look.task, kind] as const,
  )
  if (look.phone)
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (query) => real(query.includes("pointer: coarse") ? "all" : query)
    })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const asked: string[] = []
  const errors: string[] = []
  page.on("request", (req) => Object.keys(req.headers()).length && asked.push(req.url()))
  page.on("pageerror", (err) => errors.push(err.message))
  await page.goto(look.url)
  return { page, asked, errors }
}

const panel = (page: Page) => page.locator("section[data-kind='browser']").filter({ visible: true }).first()
const pick = async (look: Look, page: Page, id: string) => {
  await page.locator(look.phone ? `[data-row="${id}"]` : `[data-rail-body] [data-row="${id}"]`).filter({ visible: true }).first().click()
}
const seen = (run: () => Promise<unknown>) => run().then(() => true, () => false)

async function chats(look: Look, title: string, id: string): Promise<void> {
  const { page, asked, errors } = await visit({ ...look, task: id }, "chat")
  const at = `${look.name}, ${title}`
  await page.waitForTimeout(1500)
  check(`${at}: the first screen loads none of the preview code`, !asked.some((url) => LAZY.test(url)), asked.filter((url) => LAZY.test(url)))
  await pick(look, page, id)
  const last = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
  const toggle = page.locator("button:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first()
  if (!(await seen(() => last.first().waitFor({ timeout: 5000 })))) await toggle.click()
  check(`${at}: a diagram in a reply is drawn`, await seen(() => last.locator('[data-md-diagram="drawn"]').first().waitFor()))
  check(`${at}: a broken one shows its text and why`, await seen(() => last.locator('[data-md-diagram="failed"]').first().waitFor()))
  const video = last.locator("video")
  check(`${at}: a recording has a player`, await seen(() => video.first().waitFor()))
  if (look.phone) check(`${at}: nothing of it is downloaded before play`, !asked.some((url) => url.includes("/media/")), asked.filter((url) => url.includes("/media/")))
  const played = await video.first().evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
    for (let i = 0; i < 80 && el.currentTime < 0.3; i++) await new Promise((next) => setTimeout(next, 100))
    const long = el.duration
    el.currentTime = 8
    for (let i = 0; i < 80 && (el.seeking || el.currentTime < 8.1); i++) await new Promise((next) => setTimeout(next, 100))
    const now = el.currentTime
    el.pause()
    return { long, now }
  }).catch((err) => String(err))
  check(`${at}: it plays and seeks`, typeof played === "object" && played.long > 11 && played.now > 8, played)
  check(`${at}: an outside recording is not fetched`, !asked.some((url) => url.startsWith(OUTSIDE)))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${at}: nothing is wider than the screen`, wide <= 0, wide)
  await page.screenshot({ path: join(out, `${at.replace(/\W+/g, "-")}-chat.png`) })
  for (const [name, ready] of LINKED) {
    const own = look.phone ? await visit({ ...look, task: id }, "chat") : null
    const on = own?.page ?? page
    const opened = await seen(async () => {
      if (own) await pick(look, on, id)
      await on.locator('[data-tp-part="transcript"] [data-mention="file"]', { hasText: name }).filter({ visible: true }).first().click()
      await panel(on).locator(ready).filter({ visible: true }).first().waitFor()
    })
    check(`${at}: a link to ${name} opens its preview`, opened)
    if (!opened) await on.screenshot({ path: join(out, `${at.replace(/\W+/g, "-")}-${name}.png`) })
    errors.push(...(own?.errors ?? []))
    await own?.page.context().close()
  }
  check(`${at}: no page errors`, errors.length === 0, errors)
  await page.context().close()
}

const finder = (look: Look, page: Page, title: string) => async (name: string, ready: string, ms = 30_000) => {
  if (look.phone) {
    if (!(await page.getByLabel("Search text in files").filter({ visible: true }).count())) await page.getByRole("button", { name: title, exact: true }).filter({ visible: true }).first().click()
    await page.getByRole("button", { name: "Open a file", exact: true }).filter({ visible: true }).first().click()
  } else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press("Control+a")
    await page.keyboard.press("g")
  }
  const input = page.locator('input[aria-label="Open a file"]')
  await input.fill(name.startsWith("/") ? name : join(look.dir, name))
  await input.press("Enter")
  await input.waitFor({ state: "detached" })
  return seen(() => panel(page).locator(ready).filter({ visible: true }).first().waitFor({ timeout: ms }))
}

async function files(look: Look): Promise<void> {
  const { page, asked, errors } = await visit(look, "files")
  const at = look.name
  await pick(look, page, look.task)
  const field = page.getByLabel("Search text in files").filter({ visible: true })
  const open = finder(look, page, SESSION)
  await field.first().waitFor()
  const shot = (name: string) => page.screenshot({ path: join(out, `${at.replace(/\W+/g, "-")}-${name}.png`) })
  const part = async (what: string, run: () => Promise<void>) => {
    try {
      await run()
    } catch (err) {
      check(`${at}: ${what}`, false, String(err))
      await shot(`stuck-${what.replace(/\W+/g, "-")}`)
      await page.keyboard.press("Escape")
    }
  }
  await part("Markdown", async () => {
    check(`${at}: a diagram in a Markdown file is drawn`, await open("plan.md", '[data-md-diagram="drawn"]'))
    check(`${at}: a broken one there shows its text`, await seen(() => panel(page).locator('[data-md-diagram="failed"] pre').waitFor()))
    await shot("plan")
  })
  await part("a broken .mmd", async () => {
    check(`${at}: a broken .mmd shows its text and why`, (await open("broken.mmd", "pre")) && (await panel(page).innerText()).includes("Can’t draw this diagram"), await panel(page).innerText())
    check(`${at}: a very large .mmd shows its text and why`, (await open("huge.mmd", 'pre:has-text("a3999")')) && (await panel(page).innerText()).includes("Can’t draw this diagram"), (await panel(page).innerText()).slice(0, 200))
  })
  await part("a notebook with a diagram", async () => {
    check(`${at}: a diagram in a notebook's Markdown is drawn`, await open("notes.ipynb", '[data-md-diagram="drawn"]'))
    await shot("notebook-diagram")
  })
  await part("a JSON file over 32 MB", async () => {
    check(`${at}: a JSON file over 32 MB opens in part`, (await open("big.json", '[role="treeitem"]', 60_000)) && /Showing the first 32\.0 MB of/.test(await panel(page).innerText()), (await panel(page).innerText()).slice(0, 300))
    await page.getByRole("button", { name: "Read the rest" }).click()
    check(`${at}: and then in full`, await seen(() => panel(page).getByText('"the end"').first().waitFor({ timeout: 90_000 })), (await panel(page).innerText()).slice(-300))
    await shot("big-json")
  })
  await part("a cut recording", async () => {
    await open("cut.webm", "video, [data-media='failed']")
    if (look.phone) await panel(page).locator("video").first().evaluate((el: HTMLVideoElement) => el.play()).catch(() => {})
    check(`${at}: a cut recording says so and can be saved`, await seen(() => panel(page).locator("[data-media='failed'] a[download]").waitFor()))
  })
  await part("a very long sound", async () => {
    asked.length = 0
    const from = Date.now()
    await open(look.long, "audio")
    const seeks = look.browser.browserType().name() !== "webkit"
    const got = await panel(page).locator("audio").first().evaluate(async (el: HTMLAudioElement, seeks) => {
      el.muted = true
      await el.play()
      for (let i = 0; i < 100 && !(el.duration > 0); i++) await new Promise((next) => setTimeout(next, 100))
      const long = el.duration
      const start = seeks ? long / 2 : 0
      if (seeks) el.currentTime = start
      for (let i = 0; i < 100 && (el.seeking || el.currentTime < start + 0.2); i++) await new Promise((next) => setTimeout(next, 100))
      const now = el.seeking ? 0 : el.currentTime
      el.pause()
      return { long: Math.round(long), now }
    }, seeks)
    check(`${at}: a 1.6 GB sound plays from ${seeks ? "the middle" : "the start; seeking in it is not checked here"} (${Date.now() - from} ms, ${asked.filter((url) => url.includes("/media/")).length} requests)`, got.long === 5 * HOUR && got.now > (seeks ? 2.5 * HOUR : 0) + 0.1, got)
  })
  check(`${at}: no page errors`, errors.length === 0, errors)
  await page.context().close()
}

async function docs(look: Look, folder: string): Promise<void> {
  const { page, errors } = await visit(look, "files")
  await pick(look, page, look.task)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, "design.md"), `# Design\n\n${block(FLOW)}\n\nAfter.\n`)
  const list = page.locator("[data-docs]").filter({ visible: true })
  await list.first().waitFor()
  await list.getByRole("button", { name: "design.md" }).click()
  const text = page.locator("[data-doc-text]").filter({ visible: true })
  check(`${look.name}: a diagram in a project document is drawn`, await seen(() => text.locator('[data-md-diagram="drawn"]').waitFor()))
  await page.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-doc.png`) })
  check(`${look.name}: no page errors in the document`, errors.length === 0, errors)
  await page.context().close()
}

async function group(look: Look, name: string): Promise<void> {
  const enter = async () => {
    const seat = await visit(look, "chat")
    await seat.page.getByRole("button", { name }).filter({ visible: true }).first().click()
    const said = (who: string) => seat.page.locator("[data-group-chat] [data-msg]", { hasText: `files from ${who}` }).filter({ visible: true }).last()
    await said("Alfred").waitFor()
    return { ...seat, said }
  }
  const { page, said, errors } = await enter()
  const at = `${look.name}, group`
  for (const who of ["me", "Alfred"]) {
    check(`${at}: a diagram from ${who} is drawn`, await seen(() => said(who).locator('[data-md-diagram="drawn"]').waitFor()))
    check(`${at}: a recording from ${who} has a player`, await seen(() => said(who).locator("video").waitFor({ timeout: 6000 })))
  }
  const played = await said("Alfred").locator("video").evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
    for (let i = 0; i < 80 && el.currentTime < 0.3; i++) await new Promise((next) => setTimeout(next, 100))
    el.pause()
    return el.currentTime
  }).catch(String)
  check(`${at}: it plays`, typeof played === "number" && played >= 0.3, played)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${at}: nothing is wider than the screen`, wide <= 0, wide)
  await page.mouse.move(2, 2)
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-group.png`) })
  check(`${at}: no page errors`, errors.length === 0, errors)
  await page.context().close()
  for (const [who, city] of [["Alfred", "北京"], ["Yuzu", "京都"]] as const) {
    const seat = await enter()
    check(`${at}: orders.csv from ${who} is that bot's own`, await seen(async () => {
      await seat.said(who).locator('[data-mention="file"]', { hasText: "orders.csv" }).click()
      await panel(seat.page).locator('[role="gridcell"]', { hasText: city }).filter({ visible: true }).first().waitFor()
    }))
    await seat.page.waitForTimeout(500)
    await seat.page.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-group-${who}.png`) })
    await seat.page.context().close()
  }
}

const FAR = "Prices on the far computer"
async function remote(look: Look): Promise<void> {
  const { page, errors } = await visit(look, "files")
  const at = `${look.name}, over ssh`
  await pick(look, page, look.task)
  const open = finder(look, page, FAR)
  if (look.phone) {
    await page.getByRole("button", { name: /^Views: / }).filter({ visible: true }).first().click()
    await page.getByText("Files", { exact: true }).filter({ visible: true }).last().click()
  }
  await page.getByLabel("Search text in files").filter({ visible: true }).first().waitFor()
  for (const [name, ready] of LINKED) {
    const opened = await open(name, ready)
    check(`${at}: ${name} opens`, opened, await page.locator("body").innerText())
    if (!opened) await page.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-ssh-${name}.png`) })
  }
  check(`${at}: a diagram in a Markdown file is drawn`, await open("plan.md", '[data-md-diagram="drawn"]'))
  await open("clip.webm", "video")
  const played = await panel(page).locator("video").first().evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
    for (let i = 0; i < 80 && el.currentTime < 0.3; i++) await new Promise((next) => setTimeout(next, 100))
    el.pause()
    return el.currentTime
  }).catch(String)
  check(`${at}: a recording plays`, typeof played === "number" && played >= 0.3, played)
  await page.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-ssh.png`) })
  check(`${at}: no page errors`, errors.length === 0, errors)
  await page.context().close()
}

async function farSession(a: AwayHome, root: string): Promise<{ task: string; dir: string }> {
  const [here, there] = [join(root, "shared"), join(root, "elsewhere")]
  const repo = join(there, "shop")
  await mkdir(repo, { recursive: true })
  await writeFile(join(repo, "README.md"), "# shop\n")
  sh(root, repo, "git init -q -b main && git add -A && git commit -qm start", a.home.env)
  await symlink(join(fakeSsh(root, here, there), "ssh"), join(a.home.home, "stand-in", "ssh"))
  const state = join(a.home.home, ".config", "rove", "state.json")
  await writeFile(state, JSON.stringify({ ...JSON.parse(await readFile(state, "utf8")), "experimental.remoteProjects": true }))
  rove(a.home, ["add", "--remote", "--host", "far.test", "--user", "dev", "--path", join(here, "shop"), "--key"])
  const { taskId } = api(a.home, ["add", "--repo", `ssh://dev@far.test${join(here, "shop")}`, "--no-parent", "--title", FAR, "--worktree-only"]) as { taskId: string }
  const list = `import { connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
const daemon = await connectOrStartDaemon()
await daemon.request("task.worktreeOnly", { taskId: "${taskId}", on: false })
process.exit(0)`
  execFileSync("bun", ["--conditions=browser", "-e", list], { cwd: a.home.roveDir, env: a.home.env })
  let worktreePath = ""
  for (let i = 0; i < 50 && !worktreePath; i++) {
    worktreePath = (api(a.home, ["get-task", "--task-id", taskId]) as { task: { worktreePath?: string } }).task.worktreePath ?? ""
    if (!worktreePath) await Bun.sleep(200)
  }
  await put(join(worktreePath.replace(here, there), "out"))
  check("the ssh session's files are not on this computer", worktreePath.startsWith(here) && !existsSync(worktreePath), worktreePath)
  return { task: taskId, dir: join(worktreePath, "out") }
}

const root = await realpath(await mkdtemp(join(tmpdir(), PREFIX)))
await sweepStale(tmpdir(), console.log)
claim(root)
let a: AwayHome | null = null
let bridge: Bridge | null = null
let closing = false
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  a = await seedAway(root, join(REPO, "packages/rove"), version)
  const session = a.chats.get(SESSION)!
  const bot = a.chats.get("Alfred")!
  const yuzu = a.chats.get("Yuzu")!
  for (const chat of [session, bot, yuzu]) {
    const dir = join(chat.cwd, "out")
    await put(dir)
    const links = LINKED.map(([name]) => `[${name}](${join(dir, name)})`).join(" ")
    await say(chat, "assistant", `${links}\n\n${block(FLOW)}\n\n${block("flowchart TD\n  A[Start --> B")}\n\n[clip.webm](${join(dir, "clip.webm")}) and [never](${OUTSIDE})`)
  }
  await writeFile(join(yuzu.cwd, "out/orders.csv"), "id,city\n1,京都\n")
  const dir = join(session.cwd, "out")
  const long = join(root, "long.wav")
  const bytes = await hoursOfSound(long)
  console.log(`long.wav: ${bytes} bytes`)
  const folder = (api(a.home, ["doc-list", "--task-id", session.taskId]) as { dir: string }).dir
  bridge = await startBridge(a.home)
  let last = ""
  bridge.proc.stderr?.on("data", (chunk: Buffer) => {
    last = (last + chunk.toString()).slice(-2000)
  })
  bridge.proc.on("exit", (code, signal) => {
    if (!closing) check(`the bridge keeps running (${code ?? signal})`, false, last)
  })
  const w = { a, bridge } as unknown as World
  const far = !flags.only || flags.only === "ssh" ? await farSession(a, root) : null
  const members = ["Yuzu", "Alfred"].map((title) => ({ id: title.toLowerCase(), taskId: a!.chats.get(title)!.taskId }))
  const made = await bridgeCall<{ id: string }>(w, "bots.groupSave", { name: "Release planning", members })
  const words = (who: string, cwd: string) => `files from ${who} [orders.csv](${join(cwd, "out/orders.csv")})\n\n${block(FLOW)}\n\n[clip.webm](${join(cwd, "out/clip.webm")})`
  const store = join(dirname(dirname(bot.cwd)), "bot-groups", made.id)
  const saved = JSON.parse(await readFile(join(store, "group.json"), "utf8")) as { members: { taskId: string }[] }
  const at = Date.now()
  const replies = [yuzu, bot].map((chat, i) => ({ id: i + 1, member: saved.members.find((m) => m.taskId === chat.taskId), state: "done", at, text: words(chat.title, chat.cwd) }))
  await writeFile(join(store, "1.json"), JSON.stringify({ seq: 1, at, text: words("me", bot.cwd), replies }))
  await writeFile(join(store, "group.json"), JSON.stringify({ ...saved, seq: 1 }))
  for (const engine of [chromium, webkit].filter((e) => !flags.engine || e.name() === flags.engine)) {
    const browser = await engine.launch()
    for (const phone of [false, true]) {
      const look: Look = { browser, name: `${engine.name()}${phone ? " phone" : ""}`, phone, url: bridge.url, task: session.taskId, dir, long }
      const steps: [string, () => Promise<void>][] = [
        ["session", () => chats(look, "session", session.taskId)],
        ["bot", () => chats(look, "bot", bot.taskId)],
        ["files", () => files(look)],
        ["docs", () => docs(look, folder)],
        ["group", () => group(look, "Release planning")],
        ["ssh", () => remote({ ...look, ...far! })],
      ]
      for (const [name, run] of steps) {
        if (flags.only && flags.only !== name) continue
        await run().catch(async (err) => {
          check(`${look.name}: ${name}`, false, String(err))
          const page = browser.contexts().at(-1)?.pages().at(-1)
          await page?.screenshot({ path: join(out, `${look.name.replace(/\W+/g, "-")}-${name}-stuck.png`) }).catch(() => {})
        })
        for (const context of browser.contexts()) await context.close()
      }
    }
    await browser.close()
  }
  if (!flags.only || flags.only === "heavy") {
    await hoursOfSound(join(dir, "long.wav"))
    const browser = await chromium.launch()
    const { page } = await visit({ browser, name: "", phone: false, url: bridge.url, task: session.taskId, dir, long }, "files")
    await page.locator(`[data-rail-body] [data-row="${session.taskId}"]`).first().click()
    await page.waitForTimeout(15_000)
    const rss = Number((await Bun.$`ps -o rss= -p ${bridge.proc.pid}`.nothrow().text()).trim()) / 1024
    check(`a 1.6 GB recording in the session leaves the bridge small (${Math.round(rss)} MB)`, rss > 0 && rss < 800)
    await browser.close()
  }
} catch (err) {
  check(`the walk (${err instanceof Error ? err.stack : err})`, false)
} finally {
  closing = true
  if (bridge) await stopBridge(bridge)
  if (a) stopHome(a.home)
  await release(root, false)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
