import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Page, chromium, webkit } from "@playwright/test"
import { stopChildren, within } from "./away/cleanup.ts"
import { localRelay } from "./away/relay.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    out: { type: "string", default: join(REPO, ".scratch", "web-space") },
    browser: { type: "string", default: "chromium" },
    size: { type: "string", default: "desktop" },
    relay: { type: "boolean", default: false },
  },
})
const phone = flags.size === "phone"
const kind = flags.browser === "webkit" ? webkit : chromium
const name = `${flags.relay ? "relay-" : ""}${kind.name()}-${flags.size}`
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string, detail: unknown = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

interface Made {
  readonly space: string
  readonly page: string
}

async function walk(page: Page, home: Home, url: string, made: Made): Promise<void> {
  const shot = (what: string) => page.screenshot({ path: join(out, `${name}-${what}.png`) })
  const press = async (css: string) => {
    const at = page.locator(css).filter({ visible: true }).first()
    await (phone ? at.tap() : at.click())
  }
  const inside = page.frameLocator("[data-space-seen]").last().frameLocator("iframe")
  const row = phone ? `[data-more-row="space:${made.space}"]` : 'button:has-text("Release board")'
  await page.goto(url)
  await page.getByText("Dark mode for settings page").filter({ visible: true }).first().waitFor()
  if (phone) await press('[data-tab="more"]')
  await page.locator(row).filter({ visible: true }).first().waitFor()
  check(new URL(page.url()).origin === new URL(url).origin, `Rove is open at ${new URL(url).origin}`, page.url().split("#")[0])
  for (const text of ["Kanban", "Issues"]) {
    await page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor()
  }
  await page.waitForTimeout(600)
  await shot("row")
  const checked = () => api(home, ["space-check", "--space", made.space]) as { version: number; clients: number; ok: boolean; errors: string[] }
  const unopened = checked()
  check(unopened.ok && unopened.clients === 1, "a space nobody opened can be checked", unopened)
  await press(row)

  await inside.getByRole("heading", { name: "First version" }).waitFor()
  check(true, "the row opens the space, and the page is shown")
  for (const text of ["Notes for 0.9.347", "Try it on the phone", "Tell the testers"]) {
    await inside.getByLabel("New item").fill(text)
    const add = inside.getByRole("button", { name: "Add" })
    if (text.startsWith("Try")) await inside.getByLabel("New item").press("Enter")
    else await (phone ? add.tap() : add.click())
    await inside.getByRole("listitem").filter({ hasText: text }).waitFor()
  }
  const saved = JSON.stringify(api(home, ["space-get", "--space", made.space]))
  check(saved.includes("Tell the testers"), "what is typed in the page is in the space's data", saved)
  api(home, ["space-set", "--space", made.space, "--key", "item/zz", "--value", '{"text":"Written by an agent"}'])
  await inside.getByRole("listitem").filter({ hasText: "Written by an agent" }).waitFor()
  check(true, "what an agent writes shows up without a reload")
  await page.waitForTimeout(400)
  await shot("open")

  const field = inside.getByLabel("New item")
  await field.fill("half a sentence")
  await field.press("End")
  await field.press("!")
  const second = readFileSync(made.page, "utf8").replace("First version", "Second version")
  writeFileSync(made.page, second)
  await page.waitForTimeout(2_000)
  check((await inside.getByRole("heading").textContent()) === "First version", "a new version waits while someone types")
  await inside.getByRole("heading", { name: "Second version" }).waitFor()
  check(true, "the new version takes over by itself afterwards")
  await page.waitForTimeout(600)
  const frames = await page.locator("[data-space-version]").count()
  check(frames === 1, "the old version is taken away", frames)
  await inside.getByRole("listitem").filter({ hasText: "Written by an agent" }).waitFor()

  writeFileSync(made.page, second.replace("await rove.ready", "await rove.nothing.here"))
  await page.getByText("The newest version did not load").waitFor()
  check((await inside.getByRole("heading").textContent())?.includes("Second version") === true, "a broken version leaves the one before it on screen")
  await page.waitForTimeout(400)
  await shot("broken")
  const listed = api(home, ["space-list"]).spaces[0] as { version: number; good: number }
  check(listed.good > 0 && listed.good === listed.version - 1, "Rove knows which version works", listed)
  const broken = checked()
  check(!broken.ok && broken.clients === 1 && broken.errors.join().includes("here"), "a check says what is wrong with the page", broken)
  check((await page.locator("[data-space-check]").count()) === 0, "a check leaves nothing behind")

  const ground = () => inside.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor)
  const rove = () => page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.style.color = "var(--paper)"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })
  const dark = await ground()
  check(dark === (await rove()), "the page has Rove's background", [dark, await rove()])
  await page.evaluate(() => document.documentElement.style.setProperty("--paper", "#fafafa"))
  await page.waitForTimeout(400)
  check((await ground()) === "rgb(250, 250, 250)", "another theme reaches the page that is open", await ground())
  writeFileSync(made.page, second)
  await page.getByText("The newest version did not load").waitFor({ state: "detached" })
  check(true, "a repaired version clears the line")

  if (!phone) {
    await page.evaluate(() => localStorage.setItem("rove.web.railWidth", "200"))
    await page.setViewportSize({ width: 900, height: 900 })
    await page.reload()
    await inside.getByRole("heading").waitFor()
    await page.waitForTimeout(600)
    await shot("narrow")
    check((await inside.getByRole("listitem").count()) === 4, "a reload comes back to the space with its data")
    await page.getByRole("button", { name: "Kanban" }).first().click()
    await page.locator("[data-space]").waitFor({ state: "detached" })
    const { url: link } = api(home, ["space-list"]).spaces[0] as { url: string }
    await page.goto(flags.relay ? `${new URL(url).origin}/${new URL(link).search}` : link)
    await inside.getByRole("heading").waitFor()
    check(!page.url().includes("space="), `the address ${flags.relay ? "of the relay with the space in it" : "space-list gives"} opens the space`, page.url())
  }
}

const pidsOf = (home: Home): number[] =>
  readdirSync(home.home, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".pid"))
    .map((path) => Number.parseInt(readFileSync(join(home.home, path), "utf8"), 10))
    .filter((pid) => pid > 1)
const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

const root = await mkdtemp(join(tmpdir(), "rove-space-"))
let clean = true
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  const home = await seedHome("full", root, join(REPO, "packages/rove"), version)
  const made = api(home, ["space-create", "--title", "Release board", "--icon", "rocket"]) as Made
  if (!made.page.startsWith(home.home)) throw new Error(`the space was made outside the throwaway home: ${made.page}`)
  const sample = readFileSync(made.page, "utf8")
  if (!sample.includes("<form>")) throw new Error("the sample page has no form any more")
  writeFileSync(made.page, sample.replace("<form>", "<h2>First version</h2><form>"))
  const relay = flags.relay ? `http://127.0.0.1:${await localRelay(root)}` : undefined
  const bridge = await startBridge(home, undefined, relay)
  const browser = await kind.launch()
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "dark" }
      : { viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const errors: string[] = []
  page.on("console", (line) => line.type() === "error" && errors.push(line.text().slice(0, 300)))
  page.on("pageerror", (err) => errors.push(String(err).slice(0, 300)))
  try {
    await walk(page, home, bridge.url, made)
  } catch (err) {
    check(false, String(err).slice(0, 500), errors)
    await page.screenshot({ path: join(out, `${name}-stuck.png`) }).catch(() => {})
  }
  if (errors.length) console.log(`info console: ${errors.slice(0, 8).join("\n")}`)
  await Promise.race([browser.close(), Bun.sleep(20_000)])
  await within(stopBridge(bridge), 15_000, "stopping the bridge").catch((err) => console.log(`info ${err}`))
  const left = await stopChildren()
  if (left.length) console.log(`info still running: ${left.join(", ")}`)
  const pids = pidsOf(home)
  stopHome(home)
  for (let i = 0; i < 50 && pids.some(alive); i++) await Bun.sleep(100)
  clean = pids.length > 0 && !pids.some(alive)
  console.log(`info stopped ${pids.join(", ")}${clean ? "" : `, still there: ${pids.filter(alive).join(", ")}`}`)
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  if (clean) rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  else console.log(`info kept ${root}`)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
