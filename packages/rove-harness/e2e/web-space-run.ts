import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Page, chromium, webkit } from "@playwright/test"
import { within } from "./away/cleanup.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    out: { type: "string", default: join(REPO, ".scratch", "web-space-run") },
    browser: { type: "string", default: "chromium" },
    size: { type: "string", default: "desktop" },
  },
})
const phone = flags.size === "phone"
const kind = flags.browser === "webkit" ? webkit : chromium
const name = `${kind.name()}-${flags.size}`
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const failures: string[] = []
const check = (ok: boolean, what: string, detail: unknown = "") => {
  step()
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

const PAGE = `<!doctype html><h1>Release board</h1>
<button id="cut">Cut release</button><button id="note">Write notes</button><p id="said"></p><div id="cards"></div>
<script>
const said = document.querySelector("#said")
const run = (job, params) => rove.run(job, params).then((r) => { said.textContent = r.state }, (e) => { said.textContent = "error " + e.message })
document.querySelector("#cut").onclick = () => run("cut", { version: "1.2.3" })
document.querySelector("#note").onclick = () => run("note", { text: "Say it works" })
rove.ready.then(() => rove.data.on("card/", (rows) => {
  document.querySelector("#cards").innerHTML = rows.map((row) => row.value).join("")
}))
</script>`
const JOBS = (repo: string) => `
[[spaces.jobs]]
id = "cut"
label = "Cut release"
repo = "${repo}"
prompt = "Release {version} now"
params.version = { type = "text", pattern = "[0-9.]+", label = "Version" }
[[spaces.jobs]]
id = "note"
label = "Write notes"
repo = "${repo}"
prompt = "Notes: {text}"
params.text = { type = "text" }
`

const GUEST_WRITE = `
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { defaultDaemonSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
const client = new RoveDaemonClient(defaultDaemonSocketPath())
await client.request("space.write", JSON.parse(process.env.GUEST_WRITE))
process.exit(0)
`
function asGuest(home: Home, write: unknown): void {
  const env = { ...home.env, GUEST_WRITE: JSON.stringify(write) }
  execFileSync("bun", ["-e", GUEST_WRITE], { cwd: home.roveDir, env, stdio: ["ignore", "inherit", "inherit"] })
}

async function walk(page: Page, home: Home, url: string, space: string, prompts: () => string, relabel: () => Promise<void>): Promise<void> {
  const shot = async (what: string) => {
    const moving = () => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
    await page.evaluate(`Promise.allSettled((${moving})().map((a) => a.finished))`)
    await page.screenshot({ path: join(out, `${name}-${what}.png`) })
  }
  const press = async (css: string) => {
    const at = page.locator(css).filter({ visible: true }).first()
    await (phone ? at.tap() : at.click())
  }
  const inside = page.frameLocator("[data-space-seen]").last().frameLocator("iframe")
  const line = page.locator("[data-space-run]")
  const button = (text: string) => line.getByRole("button", { name: text, exact: true })
  const says = (text: string) => inside.locator("#said").filter({ hasText: text }).waitFor()
  const quiet = async (what: string) => {
    await page.waitForTimeout(1_500)
    check(prompts() === "", what, prompts())
  }
  await page.goto(url)
  await page.getByText("Dark mode for settings page").filter({ visible: true }).first().waitFor()
  if (phone) await press('[data-tab="more"]')
  await press(phone ? `[data-more-row="space:${space}"]` : 'button:has-text("Release board")')
  await inside.getByRole("heading", { name: "Release board" }).waitFor()

  const script = `<img src=x onerror="rove.run('cut', { version: '6.6.6' })">`
  const actor = { role: "operate", by: { kind: "guest", id: "l1#1", name: "Mina" } }
  asGuest(home, { space, actor, writes: [{ key: "card/1", value: script }] })
  await line.waitFor()
  check(((await line.textContent()) ?? "").includes("6.6.6"), "a guest's script in the owner's page only gets the line", await line.textContent())
  check(await button("Run").isDisabled(), "the line cannot be pressed the moment it slides under the pointer")
  await quiet("no session starts while the line waits")
  await shot("script")
  await button("Cancel").click()
  await line.waitFor({ state: "detached" })
  await quiet("cancelling starts nothing")

  await inside.locator("#note").click()
  await line.waitFor()
  check((await button("Don't ask again for this button").count()) === 0, "a button with free text is always asked about")
  await shot("free-text")
  await button("Cancel").click()
  await says("declined")
  await line.waitFor({ state: "detached" })

  await inside.locator("#cut").click()
  await line.waitFor()
  await page.waitForTimeout(800)
  const said = (await line.textContent()) ?? ""
  check(
    said.includes("Version: 1.2.3") && said.includes("Release 1.2.3 now"),
    "the line says what would run and with what",
    said,
  )
  await shot("ask")
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(wide <= 0, "nothing sticks out sideways", wide)
  await button("Run").click()
  await says("started")
  for (let i = 0; i < 200 && !prompts(); i++) await page.waitForTimeout(100)
  check(prompts().includes("Release 1.2.3 now"), "the session starts with the prompt that was shown", prompts())

  await inside.locator("#cut").click()
  await button("Don't ask again for this button").click()
  await line.waitFor({ state: "detached" })
  await says("started")
  await inside.locator("#cut").click()
  await page.waitForTimeout(1_000)
  check((await line.count()) === 0, "a button that was let through does not ask again")

  await relabel()
  await inside.locator("#note").click()
  await line.waitFor()
  const renamed = (await line.textContent()) ?? ""
  check(renamed.includes("Draft notes"), "a button renamed while the space is open is asked about by its new name", renamed)
}

const root = await mkdtemp(join(tmpdir(), "rove-run-"))
try {
  const { version } = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8"))
  const home = await seedHome("full", root, join(REPO, "packages/rove"), version)
  const log = join(root, "prompts.log")
  const engine = join(home.home, "stand-in-claude")
  writeFileSync(engine, `#!/bin/bash\nprintf '%s\\n' "$@" >> "${log}"\nexec tee -a "${log}"\n`)
  chmodSync(engine, 0o755)
  const state = join(home.home, ".config", "rove", "state.json")
  writeFileSync(state, JSON.stringify({ ...JSON.parse(readFileSync(state, "utf8")), "engineCommand.claude": engine }))
  const made = api(home, ["space-create", "--title", "Release board", "--icon", "rocket"]) as Record<string, string>
  const { space, page: file, manifest } = made as { space: string; page: string; manifest: string }
  if (!file.startsWith(home.home)) throw new Error(`the space was made outside the throwaway home: ${file}`)
  writeFileSync(manifest, `${readFileSync(manifest, "utf8")}\n${JOBS(join(root, "acme-api"))}`)
  writeFileSync(file, PAGE)
  const jobs = () => (api(home, ["space-get", "--space", space]).jobs ?? []) as { label: string }[]
  const relabel = async () => {
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace('"Write notes"', '"Draft notes"'))
    for (let i = 0; i < 50 && !jobs().some(({ label }) => label === "Draft notes"); i++) await Bun.sleep(200)
  }
  for (let i = 0; i < 50 && jobs().length < 2; i++) await Bun.sleep(200)
  const bridge = await startBridge(home)
  const browser = await kind.launch()
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "dark" }
      : { viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  try {
    await walk(page, home, bridge.url, space, () => (existsSync(log) ? readFileSync(log, "utf8") : ""), relabel)
  } catch (err) {
    check(false, String(err).slice(0, 500))
    await page.screenshot({ path: join(out, `${name}-stuck.png`) }).catch(() => {})
  }
  await Promise.race([browser.close(), Bun.sleep(20_000)])
  await within(stopBridge(bridge), 15_000, "stopping the bridge").catch((err) => console.log(`info ${err}`))
  stopHome(home)
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch((err) => console.log(`info kept ${root}: ${err}`))
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
