import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Locator, type Page, chromium, webkit } from "@playwright/test"
import { claim, release, within } from "./away/cleanup.ts"
import { localRelay } from "./away/relay.ts"
import { readable } from "./readable.ts"
import { step } from "./steps.ts"
import { type Home, api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    out: { type: "string", default: join(REPO, ".scratch", "web-space-versions") },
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
  step()
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}

interface Made {
  readonly space: string
  readonly page: string
}

const unfolded = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((run) => {
      const { target } = run.effect as KeyframeEffect
      return run.playState !== "running" || !target?.closest("dialog") || !target.querySelector("button")
    }),
  )

async function walk(page: Page, home: Home, url: string, made: Made): Promise<void> {
  const press = async (at: Locator) => {
    const shown = at.filter({ visible: true }).first()
    await (phone ? shown.tap() : shown.click())
  }
  const inside = page.frameLocator("[data-space-seen]").last().frameLocator("iframe")
  const set = (key: string, text: string) =>
    api(home, ["space-set", "--space", made.space, "--key", key, "--value", JSON.stringify({ text })])
  const items = async () => (await inside.getByRole("listitem").allInnerTexts()).join("|")
  await page.goto(url)
  check(new URL(page.url()).origin === new URL(url).origin, `Rove is open at ${new URL(url).origin}`)
  if (phone) await press(page.locator('[data-tab="more"]'))
  await press(page.locator(phone ? `[data-more-row="space:${made.space}"]` : 'button:has-text("Release board")'))
  await inside.getByRole("heading", { name: "Board one" }).waitFor()
  set("item/a", "alpha")
  await inside.getByText("alpha", { exact: true }).waitFor()
  const sample = readFileSync(made.page, "utf8")
  const has = async (want: string, no: string, what: string) => {
    const words = (list: string) => list.split(",").filter(Boolean)
    const now = async () => items().catch(() => "")
    const right = async () => {
      const said = await now()
      return words(want).every((word) => said.includes(word)) && !words(no).some((word) => said.includes(word))
    }
    for (let tries = 0; tries < 60; tries++) {
      if (await right()) {
        await page.waitForTimeout(900)
        if (await right()) return check(true, what)
      }
      await page.waitForTimeout(250)
    }
    check(false, what, await now())
  }
  const listed = () => api(home, ["space-list"]).spaces[0] as { version: number; good: number }
  const settled = async () => {
    for (let tries = 0; tries < 40; tries++) {
      const { version, good } = listed()
      if (version === good) break
      await page.waitForTimeout(400)
    }
    await page.waitForTimeout(700)
  }
  await settled()
  const old = listed().version
  writeFileSync(made.page, sample.replace("Board one", "Board two"))
  await inside.getByRole("heading", { name: "Board two" }).waitFor()
  await settled()
  set("item/b", "beta")
  await has("alpha,beta", "", "both items are there")
  const openVersions = async () => {
    if (phone) await press(page.locator('[data-nav="space-more"]'))
    await press(phone ? page.getByText("Versions", { exact: true }).filter({ visible: true }) : page.getByRole("button", { name: "Versions", exact: true }))
  }
  await openVersions()
  const rows = () => page.locator("[data-version]").evaluateAll((all) => all.map((el) => (el as HTMLElement).innerText.replace(/\n/g, " ")))
  const back = async (version: number | null, both: boolean) => {
    const row = version === null ? page.locator("[data-version]").first() : page.locator(`[data-version="${version}"]`)
    await press(row.locator("button"))
    await page.locator("[data-go-back]").first().waitFor()
    await unfolded(page)
    if (both) await press(page.getByRole("radio").nth(1))
    await press(page.locator("[data-go-back] button").last())
    await page.locator("[data-go-back]").first().waitFor({ state: "detached" })
    await settled()
  }
  await page.locator(`[data-version="${old + 1}"]`).waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(out, `${name}-versions.png`) })
  check(new RegExp(`Version ${old + 1} +In use`).test((await rows())[0] ?? ""), "the newest is in use", await rows())
  await back(null, false)
  await has("alpha", "beta", "data of the newest version: what came after is gone")
  await back(null, false)
  await has("alpha,beta", "", "and that is undone from the version it left")
  await back(old, false)
  check(readFileSync(made.page, "utf8") === sample, "the old page is back in its folder")
  await has("alpha,beta", "", "only the page: the data stays")
  check(/In use/.test((await rows())[0] ?? ""), "the restored version is in use", await rows())
  set("item/c", "gamma")
  await has("gamma", "", "written after that")
  const kept = listed().version + 1
  await back(old + 1, true)
  await inside.getByRole("heading", { name: "Board two" }).waitFor()
  await has("alpha", "beta,gamma", "page and data go back together")
  await back(kept, true)
  await has("alpha,beta,gamma", "", "and that is undone too")
  check(readFileSync(made.page, "utf8") === sample, "with its page")
  check((await page.locator("[data-shared-data]").count()) === 0, "nothing to clear when it was never shared")
  await press(page.getByRole("button", { name: "Close", exact: true }))

  writeFileSync(made.page, sample.replace("await rove.ready", "await rove.nothing.here"))
  const said = page.getByText("The newest version did not load")
  await said.waitFor()
  const why = await readable(said)
  check(/here/.test(why), "the space's page says why its newest version failed", why)
  await openVersions()
  await page.locator(`[data-version="${listed().version}"]`).waitFor()
  await page.waitForTimeout(600)
  check(/Hasn't opened yet/.test((await rows())[0] ?? ""), "the list says it has not opened yet", await rows())
  await page.screenshot({ path: join(out, `${name}-not-opened.png`) })
  await press(page.getByRole("button", { name: "Close", exact: true }))
  writeFileSync(made.page, sample)
  await said.waitFor({ state: "detached" })
  await settled()
  if (flags.relay) await clearShared(page, home, made)
}

async function clearShared(page: Page, home: Home, made: Made): Promise<void> {
  const press = async (at: Locator) => {
    const shown = at.filter({ visible: true }).first()
    await (phone ? shown.tap() : shown.click())
  }
  const inside = (of: Page) => of.locator("[data-space-seen]").last().contentFrame().locator("iframe").contentFrame()
  const mine = inside(page)
  const row = page.locator('[data-share-row="operate"]')
  const close = async () => {
    await press(page.getByRole("button", { name: "Close", exact: true }))
    await page.locator("dialog").waitFor({ state: "detached" })
  }
  const clear = async () => {
    await openVersions()
    await press(page.locator("[data-shared-data] button"))
    const sure = page.getByRole("button", { name: "Clear shared data", exact: true })
    await page.getByText("What you wrote after sharing goes too").waitFor()
    await unfolded(page)
    await (phone ? sure.last().tap() : sure.last().click())
  }
  await press(page.getByRole("button", { name: "Share", exact: true }))
  await press(page.locator('[data-role="operate"]'))
  await press(page.locator('[data-share-go="operate"]'))
  const link = page.locator('[data-share-created="operate"] input')
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>('[data-share-created="operate"] input')?.value)
  const address = await link.inputValue()
  await close()

  const context = await page.context().browser()!.newContext({ viewport: { width: 1000, height: 800 }, colorScheme: "dark" })
  const guest = await context.newPage()
  guest.setDefaultTimeout(30_000)
  await guest.goto(address)
  await guest.getByPlaceholder("Your name").fill("Mina")
  await guest.getByRole("button", { name: "Enter", exact: true }).click()
  await inside(guest).getByLabel("New item").fill("from a guest")
  await inside(guest).getByRole("button", { name: "Add" }).click()
  await mine.getByText("from a guest", { exact: true }).waitFor()
  api(home, ["space-set", "--space", made.space, "--key", "item/z", "--value", '{"text":"mine after sharing"}'])
  await mine.getByText("mine after sharing", { exact: true }).waitFor()
  check(true, "a guest writes into the shared space, and the owner sees it")

  await clear()
  await page.getByText("Stop the link that lets people make changes first.").waitFor()
  check((await mine.getByText("from a guest", { exact: true }).count()) === 1, "with the link open, clearing is refused and nothing goes")
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(out, `${name}-link-open.png`) })
  await close()
  await press(page.getByRole("button", { name: "Share", exact: true }))
  await press(row.getByRole("button", { name: "Stop", exact: true }))
  await press(page.getByRole("button", { name: "Stop", exact: true }).last())
  await row.waitFor({ state: "detached" })
  await close()

  await clear()
  await page.locator("[data-shared-data]").waitFor({ state: "detached" })
  await mine.getByText("from a guest", { exact: true }).waitFor({ state: "detached" })
  check((await mine.getByText("mine after sharing").count()) === 0, "with the link stopped, everything since sharing goes")
  const left = (await mine.getByRole("listitem").allInnerTexts()).join("|")
  check(["alpha", "beta", "gamma"].every((word) => left.includes(word)), "what was there before sharing is back", left)
  const kept = JSON.stringify(api(home, ["space-get", "--space", made.space]))
  check(!kept.includes("from a guest"), "the guest's words are not in the stored data either")
  await page.waitForFunction(() => [...document.querySelectorAll("[data-version]")].every((row) => (row as HTMLElement).innerText.includes("only the page can go back")))
  check((await page.locator("[data-version] button").count()) === (await page.locator("[data-version]").count()) - 1, "earlier versions can only bring back the page")
  const { shared } = api(home, ["space-list"]).spaces[0] as { shared: boolean }
  check(!shared, "the space no longer counts as shared")
  await page.screenshot({ path: join(out, `${name}-cleared.png`) })
  await context.close()
}

const root = await mkdtemp(join(tmpdir(), "rove-space-"))
claim(root)
try {
  const { version } = JSON.parse(readFileSync(join(REPO, "packages/rove/package.json"), "utf8"))
  const home = await seedHome("full", root, join(REPO, "packages/rove"), version)
  const made = api(home, ["space-create", "--title", "Release board", "--icon", "rocket"]) as Made
  if (!made.page.startsWith(home.home)) throw new Error(`the space was made outside the throwaway home: ${made.page}`)
  const sample = readFileSync(made.page, "utf8")
  if (!sample.includes("<form>")) throw new Error("the sample page has no form any more")
  writeFileSync(made.page, sample.replace("<form>", "<h2>Board one</h2><form>"))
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
  stopHome(home)
} catch (err) {
  check(false, err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  for (const problem of await release(root, false)) console.log(`info ${problem}`)
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
