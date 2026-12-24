import { appendFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { type Browser, type BrowserContextOptions, type Page, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const lab = (at: string, data: string, key?: string) => appendFileSync("/tmp/lab-keys.log", `${JSON.stringify({ t: Date.now(), at, data, key })}\n`)
const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_LATE_TERMINAL_SHOTS
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)?.slice(0, 300)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ready: () => boolean | Promise<boolean>, ms = 15_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ready()) return true
  return ready()
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null

interface Scene {
  readonly page: Page
  readonly task: string
  readonly path: string
  readonly start: (seen?: boolean) => Promise<void>
  readonly agentGot: (word: string, ms?: number) => Promise<boolean>
}

async function open(look: BrowserContextOptions, task: string, path: string, site = ""): Promise<Scene> {
  const context = await (browser as Browser).newContext(look)
  await context.addInitScript(
    ([task, path, site]) => {
      if (window !== window.top || localStorage.getItem("rove.web.panels") || !(path || site)) return
      const tab = { id: "t1", urls: [site || `file:${path}`], at: 0 }
      const column = { kind: "browser", tabs: [tab], active: "t1", recent: ["t1"], next: 2 }
      localStorage.setItem("rove.web.panels", JSON.stringify({ [task as string]: { columns: [column], weights: {} } }))
      localStorage.setItem("rove.web.panelOpen", "1")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${task}::tab-1`]: "browser" }))
      localStorage.setItem("rove.web.fileEditing", JSON.stringify({ [`${task}\0${path}`]: 1 }))
    },
    [task, path && basename(path), site],
  )
  let go = () => {}
  const held = new Promise<void>((done) => {
    go = done
  })
  let waits = 0
  await context.route(/\.wasm(\?|$)/, async (route) => {
    waits++
    await held
    await route.continue().catch(() => {})
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const text = String(payload)
      if (!text.includes('"term.input"')) return
      const { args } = JSON.parse(text) as { args?: { data?: string; stream?: string } }
      lab("page", args?.data ?? text.slice(0, 200), args?.stream)
    })
    ws.on("close", () => lab("socket-closed", ""))
  })
  await page.goto((bridge as Bridge).url)
  const rail = look === WIDE ? "[data-rail-body] " : ""
  await page.locator(`${rail}[data-row='${task}']`).filter({ visible: true }).first().click()
  const started = () => page.locator("[data-term-ready='1']").count()
  const screen = () =>
    JSON.stringify(api(home as Home, ["read-output", "--task-id", task, "--source", "terminal"])).replace(/","|\\n|\s/g, "")
  return {
    page,
    task,
    path,
    async start(seen = true) {
      check("the terminal is still held back", (await until(() => waits > 0)) && (await started()) === 0, waits)
      go()
      if (!seen) return page.waitForTimeout(3_000)
      const ready = await until(async () => (await started()) > 0)
      check("the terminal starts while the text is typed", ready)
      await page.waitForTimeout(500)
    },
    async agentGot(word, ms = 1_500) {
      const got = await until(() => screen().includes(word), ms)
      if (got) {
        lab("ctrl-u", word)
        await page.keyboard.press("Control+u")
      }
      if (!got && ms > 1_500) {
        console.log(`LAB screen ${word}: ${screen().slice(0, 500)}`)
        await page.screenshot({ path: join(process.env.ROVE_DOCS_SHOTS ?? "/tmp", `${process.env.LAB_NAME ?? "lab"}-${word}.png`) }).catch(() => {})
      }
      return got
    },
  }
}

async function editor({ page, path, start, agentGot }: Scene, name: string, word: string, seen = true): Promise<void> {
  const text = page.locator("[data-text-editor] .cm-content").filter({ visible: true })
  await text.click({ position: { x: 60, y: 12 } })
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(` ${word}early`)
  await start(seen)
  await page.keyboard.type(` ${word}late`)
  const onDisk = () => readFile(path, "utf8")
  check(
    `${name}: every letter typed in the editor is in the file`,
    await until(async () => (await onDisk()) === `one ${word}early ${word}late`),
    await onDisk(),
  )
  check(`${name}: and none is in the agent's prompt`, !(await agentGot(word)))
}

async function field({ page, start, agentGot }: Scene, name: string, word: string, selector: string): Promise<void> {
  const input = page.locator(selector).filter({ visible: true }).first()
  await input.click()
  await page.keyboard.type(`${word}early`)
  await start()
  await page.keyboard.type(`${word}late`)
  const got = await input.inputValue()
  check(`${name}: every letter is in it`, got === `${word}early${word}late`, got)
  check(`${name}: and none is in the agent's prompt`, !(await agentGot(word)))
}

const READ = "Ship the login fix first"
const passage = (page: Page) => page.locator(".side-panel p", { hasText: READ }).filter({ visible: true })
const chosen = (page: Page) => page.evaluate(() => String(getSelection()).trim())
async function drag(page: Page, half?: () => Promise<void>): Promise<void> {
  const box = await passage(page).boundingBox()
  if (!box) throw new Error("the passage is not on screen")
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 1, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 30, y, { steps: 5 })
  await half?.()
  await page.mouse.move(box.x + box.width - 2, y, { steps: 10 })
  await page.mouse.up()
}

const inTerminal = (page: Page) =>
  until(() => page.evaluate(() => Boolean(document.activeElement?.closest(".gespenst, .xterm"))), 5_000)

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
  const task = idOf("Dark mode for settings page")
  const other = idOf("Fix login redirect loop")
  const dir = await worktree(home, task)
  bridge = await startBridge(home)
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  if (SHOTS) await mkdir(SHOTS, { recursive: true })
  const file = async (name: string) => {
    await writeFile(join(dir, name), "one")
    return join(dir, name)
  }
  const play = async (name: string, look: BrowserContextOptions, path: string, run: (scene: Scene) => Promise<void>, site?: string) => {
    if (!name.startsWith("dialog while")) return
    const before = failures.length
    let scene: Scene | null = null
    try {
      scene = await open(look, task, path, site)
      await run(scene)
    } catch (err) {
      check(name, false, err instanceof Error ? err.message.split("\n").slice(0, 4).join(" ") : String(err))
    }
    if (SHOTS && failures.length > before)
      await scene?.page.screenshot({ path: join(SHOTS, `${name.replace(/\W+/g, "-")}.png`) }).catch(() => {})
    await scene?.page.context().close()
  }

  const still = (page: Page) =>
    until(() =>
      page.evaluate(() =>
        document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
      ),
    )
  for (const [size, look] of [["desktop", WIDE], ["phone", PHONE]] as const)
    await play(`files that do not arrive, ${size}`, look, "", async ({ page, agentGot }) => {
      const what = `terminal files that do not arrive, ${size}`
      const unhandled: string[] = []
      page.on("pageerror", (err) => unhandled.push(err.message))
      await page.context().unroute(/\.wasm(\?|$)/)
      await page.context().route(/\.wasm(\?|$)/, (route) => route.abort())
      await page.reload()
      const row = page.locator(`${look === WIDE ? "[data-rail-body] " : ""}[data-row='${task}']`).filter({ visible: true }).first()
      const stream = page.locator("[data-stream]").filter({ visible: true }).first()
      await row.or(stream).first().waitFor()
      if (look === WIDE || !(await stream.isVisible())) await row.click()
      const notice = page.getByText("Could not open this session").filter({ visible: true }).first()
      check(`${what}: the session says so`, await until(() => notice.isVisible()))
      await still(page)
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `files-missing-${size}.png`) })
      check(`${what}: no error is left unhandled`, unhandled.length === 0, unhandled)
      await page.context().unroute(/\.wasm(\?|$)/)
      await page.getByRole("button", { name: "Retry" }).filter({ visible: true }).first().click()
      check(`${what}: Retry starts it`, await until(async () => (await page.locator("[data-term-ready='1']").count()) > 0))
      check(`${what}: and the message is gone`, await until(async () => !(await notice.isVisible()), 2_000))
      await still(page)
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `files-back-${size}.png`) })
      if (look !== WIDE) return
      await page.locator("[data-stream]").filter({ visible: true }).first().click()
      await inTerminal(page)
      await page.keyboard.type("zagain")
      check(`${what}: then typing goes to the agent`, await agentGot("zagain", 8_000))
    })
  await play("editor", WIDE, await file("desktop.txt"), (scene) => editor(scene, "editor", "zdesk"))
  await play("editor on a phone", PHONE, await file("phone.txt"), (scene) => editor(scene, "editor on a phone", "zhand", false))
  await play("session search", WIDE, "", async (scene) => {
    await scene.page.locator(".rail").first().focus()
    await scene.page.keyboard.press("/")
    await field(scene, "session search", "zlook", ".rail input[type=text]")
  })
  await play("dialog", WIDE, "", async (scene) => {
    await scene.page.locator(".rail").first().focus()
    await scene.page.keyboard.press("Control+k")
    await field(scene, "dialog", "zquiz", ".palette input")
  })
  await play("open a file", WIDE, await file("wanted.txt"), async ({ page, start }) => {
    await page.locator(".rail").first().focus()
    await page.keyboard.press("Control+a")
    await page.keyboard.press("g")
    await page.locator(".palette input").waitFor()
    await page.keyboard.type("READ")
    await start()
    await page.keyboard.type("ME.md")
    await page.keyboard.press("Enter")
    check("open a file: Enter after the terminal started opens the typed file", await until(async () => (await page.locator('[data-file-view$="README.md"]').filter({ visible: true }).count()) > 0, 5_000))
  })
  await play("message box on a phone", PHONE, "", (scene) => field(scene, "message box on a phone", "zsay", "form[data-composer] textarea"))
  const site = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("<!doctype html><input id=box autocomplete=off>", { headers: { "content-type": "text/html" } }),
  })
  await play("page in the side panel", WIDE, "", async ({ page, start, agentGot }) => {
    const box = page.locator(".side-panel iframe").first().contentFrame().locator("#box")
    await box.click()
    await page.keyboard.type("zsiteearly")
    await start()
    await page.keyboard.type("zsitelate")
    const got = await box.inputValue()
    check("page in the side panel: every letter is in its field", got === "zsiteearlyzsitelate", got)
    check("page in the side panel: and none is in the agent's prompt", !(await agentGot("zsite")))
  }, `http://127.0.0.1:${site.port}/`)
  await site.stop(true)
  await writeFile(join(dir, "read.md"), `# Plan\n\n${READ}\n`)
  await play("selected text", WIDE, "", async ({ page, start }) => {
    await drag(page)
    check("selected text: a drag selects the passage", (await chosen(page)) === READ, await chosen(page))
    await start()
    check("selected text: it stays selected when the terminal is ready", (await chosen(page)) === READ, await chosen(page))
    await page.locator(`[data-rail-body] [data-row='${other}']`).click()
    check("selected text: the next session's terminal still gets the keyboard", await inTerminal(page))
  }, "file:read.md")
  await writeFile(join(dir, "links.md"), "# Plan\n\nSee [the reading list](read.md).\n")
  await play("link reached by keyboard", WIDE, "", async ({ page, start }) => {
    const link = page.locator(".side-panel").getByRole("link", { name: "the reading list" }).filter({ visible: true })
    await link.waitFor()
    await page.keyboard.press("Tab")
    await link.focus()
    await start()
    check("link reached by keyboard: it keeps the focus", await link.evaluate((el) => el === document.activeElement))
    await page.keyboard.press("Enter")
    check("link reached by keyboard: Enter opens it", await until(async () => (await passage(page).count()) > 0, 5_000))
  }, "file:links.md")
  await play("split with text selected", WIDE, "", async ({ page, start }) => {
    await start()
    await drag(page)
    await page.keyboard.press("Control+\\")
    check("split with text selected: it opens", await until(async () => (await page.locator(".split-leaf").count()) === 2))
    check("split with text selected: it gets the keyboard", await inTerminal(page))
    await page.waitForTimeout(1_000)
    check("split with text selected: and is the active pane", await page.evaluate(() => Boolean(document.activeElement?.closest(".split-leaf.is-active"))))
  }, "file:read.md")
  await play("half-way through a drag", WIDE, "", async ({ page, start }) => {
    await drag(page, start)
    check("half-way through a drag: the drag goes on to the end", (await chosen(page)) === READ, await chosen(page))
  }, "file:read.md")
  await play("pressed, not moved yet", WIDE, "", async ({ page, start }) => {
    await passage(page).hover()
    await page.mouse.down()
    await start()
    check("pressed, not moved yet: the terminal waits", !(await page.evaluate(() => Boolean(document.activeElement?.closest(".gespenst, .xterm")))))
    await page.mouse.up()
  }, "file:read.md")
  await play("split from the palette", WIDE, await file("split.txt"), async ({ page, start }) => {
    await start()
    await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).click()
    await page.keyboard.press("Control+k")
    await page.locator(".palette input").fill("split right")
    await page.locator(".palette input").press("Enter")
    check("a split opens", await until(async () => (await page.locator(".split-leaf").count()) === 2))
    check("a split opened from the palette gets the keyboard", await inTerminal(page))
    await page.waitForTimeout(1_000)
    check("and is the active pane", await page.evaluate(() => Boolean(document.activeElement?.closest(".split-leaf.is-active"))))
  })
  await play("terminal", WIDE, "", async (scene) => {
    await scene.page.locator("[data-stream]").filter({ visible: true }).first().click()
    await scene.start()
    check("terminal: it has the keyboard once it is ready", await inTerminal(scene.page))
    await scene.page.keyboard.type("typedhere")
    check("terminal: what is typed then goes to the agent", await scene.agentGot("typedhere", 8_000))
  })
  const thereAndBack = async (page: Page) => {
    for (const look of [PHONE, WIDE, PHONE, WIDE]) {
      await page.setViewportSize(look.viewport as { width: number; height: number })
      await page.waitForTimeout(700)
    }
  }
  const inDialog = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest("dialog")))
  const askName = async ({ page, start }: Scene) => {
    await start()
    await page.locator("[data-stream]").filter({ visible: true }).first().click()
    check("a dialog: the terminal has the keyboard before it", await inTerminal(page))
    await page.keyboard.press("F2")
    const name = page.locator("dialog input").filter({ visible: true })
    await name.waitFor()
    return name
  }
  const closes = async (page: Page, what: string) => {
    await page.keyboard.press("Escape")
    const discard = page.locator("[data-discard-ask]").getByRole("button").last()
    if (await until(() => discard.isVisible(), 500)) await discard.click()
    check(`${what}: Escape closes it`, await until(async () => (await page.locator("dialog[open]").count()) === 0, 3_000))
  }
  for (let n = 0; n < Number(process.env.LAB_TIMES ?? 5); n++) {
  await play("dialog while the window changes width", WIDE, await file(`width${n}.txt`), async (scene) => {
    const { page, agentGot } = scene
    const name = await askName(scene)
    await thereAndBack(page)
    await page.keyboard.type(`zbeh${n}ind`)
    check("dialog while the window changes width: what is typed is in it", (await name.inputValue()).includes(`zbeh${n}ind`), await name.inputValue())
    await page.locator("dialog button").filter({ visible: true }).last().focus()
    await thereAndBack(page)
    check("dialog while the window changes width: a button in it keeps the keyboard", await inDialog(page))
    await page.keyboard.type(`zbeh${n}ind`)
    await closes(page, "dialog while the window changes width")
    check("dialog while the window changes width: none is in the agent's prompt", !(await agentGot(`zbeh${n}ind`)))
    check("dialog while the window changes width: then the terminal has the keyboard", await inTerminal(page))
    const from = Date.now()
    const focus = await page.evaluate(() => {
      const at = document.activeElement
      return JSON.stringify({ tag: at?.tagName, leaf: [...document.querySelectorAll(".split-leaf")].indexOf(at?.closest(".split-leaf") as Element), active: [...document.querySelectorAll(".split-leaf")].findIndex((one) => one.classList.contains("is-active")) })
    })
    await page.keyboard.type(`zaft${n}er`)
    check("dialog while the window changes width: and goes on typing", await agentGot(`zaft${n}er`, 8_000))
    const rows = (await readFile("/tmp/lab-keys.log", "utf8")).trim().split("\n").map((row) => JSON.parse(row) as { t: number; at: string; data: string; key?: string; error?: string })
    const during = rows.filter((row) => row.t >= from)
    const said = (at: string) => during.filter((row) => row.at === at).map((row) => row.data).join("")
    const word = `zaft${n}er`
    const lost = ["page", "bridge", "pty", "engine"].filter((at) => !said(at).includes(word))
    console.log(`LAB ${n}: ${lost.length ? `NOT IN ${lost.join(",")}` : "all four got it"} focus ${focus} ${JSON.stringify(Object.fromEntries(["page", "bridge", "bridge-refused", "pty", "engine"].map((at) => [at, said(at)])))}`)
    if (lost.length || failures.at(-1)?.includes("goes on typing")) console.log(`LAB rows ${n}: ${JSON.stringify(rows.filter((row) => row.t >= from - 15_000))}`)
  })
  }
  await play("something behind a dialog asks for the keyboard", WIDE, await file("behind.txt"), async (scene) => {
    const { page } = scene
    const name = await askName(scene)
    for (const behind of [".rail", "[data-stream] textarea", ".side-panel .cm-content"]) {
      await page.locator(behind).first().evaluate((el) => (el as HTMLElement).focus())
      check(`behind a dialog, ${behind} does not keep the keyboard`, await until(() => inDialog(page), 1_000))
    }
    await page.keyboard.type("zback")
    check("behind a dialog: typing goes on in the same field", (await name.inputValue()).includes("zback"), await name.inputValue())
  })
  await play("menu while the window changes width", WIDE, await file("menu.txt"), async ({ page, start, agentGot }) => {
    await start()
    await page.locator("[data-stream]").filter({ visible: true }).first().click()
    await inTerminal(page)
    await page.locator(`[data-rail-body] [data-row='${task}']`).click({ button: "right" })
    const menu = page.locator("[role=menu]").filter({ visible: true })
    await menu.first().waitFor()
    await page.setViewportSize(PHONE.viewport as { width: number; height: number })
    check("menu while the window changes width: it is a sheet on a phone", await until(async () => (await page.locator("dialog[aria-modal=true]").count()) > 0, 3_000))
    await page.setViewportSize(WIDE.viewport as { width: number; height: number })
    await page.waitForTimeout(700)
    await page.keyboard.press("Escape")
    check("menu while the window changes width: Escape closes it", await until(async () => (await menu.count()) === 0, 3_000))
    check("menu while the window changes width: then the terminal has the keyboard", await inTerminal(page))
    await page.keyboard.type("zmenu")
    check("menu while the window changes width: and goes on typing", await agentGot("zmenu", 8_000))
  })
  await play("next session", WIDE, await file("next.txt"), async ({ page, start }) => {
    await start()
    await page.locator("[data-text-editor] .cm-content").filter({ visible: true }).click()
    await page.locator(`[data-rail-body] [data-row='${other}']`).click()
    check("a session opened from the list gives its terminal the keyboard", await inTerminal(page))
  })
} catch (err) {
  check("the walk ran to its end", false, err instanceof Error ? err.message : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  await release(root, false)
}
console.log(failures.length === 0 ? "late terminal: ok" : `late terminal: ${failures.length} failed`)
process.exit(failures.length === 0 ? 0 : 1)
