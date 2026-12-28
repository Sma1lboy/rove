import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_DOCS_SHOTS
const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? "webkit" : "chromium"
const LINK = "https://example.com/sharedfiles/filedetails/?id=3141592653"
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${ENGINE}: ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const until = async (ask: () => Promise<boolean>, ms = 15_000): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ask().catch(() => false)) return true
  return false
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
const script = join(root, "link")
const printed = join(root, "printed")
const go = join(root, "go")
await writeFile(
  script,
  `#!/bin/sh\nclear\necho 'see ${LINK}'\necho\necho done > '${printed}'\nif [ "$1" = scroll ]; then while [ ! -e '${go}' ]; do sleep 0.2; done; seq 200; fi\n`,
)
await chmod(script, 0o755)

let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
  bridge = await startBridge(home)
  browser = await (ENGINE === "webkit" ? webkit : chromium).launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route("https://example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "ok" }))
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await page.goto(bridge.url)
  await page.locator(`[data-row='${task}']`).first().click()
  const terminal = page.locator("[data-stream]").filter({ visible: true }).first()
  const screen = terminal.locator(".xterm-screen, .gespenst canvas").first()
  await screen.waitFor()
  await page.waitForTimeout(2000)

  const run = async (arg = "") => {
    await writeFile(printed, "")
    await terminal.click({ position: { x: 300, y: 200 } })
    await page.keyboard.type(`${script} ${arg}`)
    await page.keyboard.press("Enter")
    if (!(await until(async () => (await readFile(printed, "utf8")).trim() === "done"))) throw new Error("nothing printed")
    await page.mouse.move(5, 5)
    await page.waitForTimeout(1000)
  }
  const tip = page.getByRole("tooltip").filter({ hasText: LINK })
  const shown = () => tip.isVisible()
  const gone = () => until(async () => !(await shown()), 3_000)
  const left = () =>
    page.evaluate((link) => [...document.querySelectorAll("[data-stream] *, [data-stream]")].flatMap((el) => [el, el.parentElement as Element]).filter((el) => ["title", "data-tip", "aria-label"].some((a) => el.getAttribute(a)?.includes(link)) || el.getAttribute("aria-describedby") === "rove-tip").length, LINK)
  const at = async () => {
    const box = await screen.boundingBox()
    if (!box) throw new Error("the terminal is not on screen")
    return { box, x: box.x + 90, y: box.y + 8 }
  }
  const hover = async (what: string) => {
    const { x, y } = await at()
    await page.mouse.move(x - 2, y)
    await page.mouse.move(x, y)
    check(what, await until(shown, 3_000))
    await page.waitForTimeout(250)
  }
  const shoot = async (name: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  }

  await run()
  await hover("resting on the link shows its address")
  const { x, y } = await at()
  const box = await tip.boundingBox({ timeout: 1_000 }).catch(() => null)
  const beside = !!box && Math.min(Math.abs(box.y - y), Math.abs(box.y + box.height - y)) < 30 && box.x < x + 500 && box.x + box.width > x
  check("the address is right beside the link", beside, { box, x, y })
  await shoot("hover")

  const away = await at()
  await page.mouse.move(away.box.x + away.box.width / 2, away.box.y + away.box.height / 2)
  check("moving off the link hides it", await gone())
  await page.mouse.move(5, 5)
  await page.mouse.move(away.box.x + away.box.width / 3, away.box.y + away.box.height - 20)
  await page.waitForTimeout(900)
  await shoot("away")
  check("it does not come back elsewhere in the terminal", !(await shown()))
  const kept = await left()
  check("nothing is left on the terminal", kept === 0, kept)

  await hover("it shows again")
  await page.mouse.move(5, 5)
  check("leaving the terminal straight from the link hides it", await gone())
  const back = await at()
  await page.mouse.move(back.box.x + back.box.width / 2, back.box.y + back.box.height - 20)
  await page.waitForTimeout(900)
  await shoot("back")
  check("coming back to the terminal does not bring it back", !(await shown()))
  const stale = await left()
  check("nothing is left on the terminal after leaving", stale === 0, stale)

  await run("scroll")
  await hover("it shows again")
  await writeFile(go, "")
  check("the link scrolling away hides it", await gone())
  await shoot("scrolled")

  await run()
  await hover("it shows before a click")
  await page.mouse.down()
  await page.mouse.up()
  check("a click hides it", await gone())
  await page.waitForTimeout(900)
  check("and it stays hidden while the pointer rests", !(await shown()))
  for (const other of context.pages()) if (other !== page) await other.close()
  await page.bringToFront()

  await page.mouse.move(5, 5)
  await hover("it shows before a session switch")
  await page.evaluate((id) => document.querySelector<HTMLElement>(`[data-row]:not([data-row='${id}'])[data-row^='${id.slice(0, 1)}']`)?.click(), task)
  check("switching sessions hides it", await gone())
  await shoot("switched")
  const after = await left()
  check("nothing is left after the switch", after === 0, after)
} catch (err) {
  check("finished", false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
console.log(failures.length ? `${failures.length} failed:\n${failures.join("\n")}` : "terminal link tip: all steps passed")
process.exit(failures.length ? 1 : 0)
