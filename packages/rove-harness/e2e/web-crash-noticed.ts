import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { BROWSER_CRASHED, PAGE_FROZEN, dumpingNow, killedOnPurpose, pageProcesses, tellCrashes, whyStuck } from "./crash/why-stuck.ts"
import { step } from "./steps.ts"

const ENGINE = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const failures: string[] = []

async function opened(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.setContent("<h1>Here</h1>")
  return page
}

async function pressMissing(page: Page): Promise<void> {
  const pressed = await page
    .getByRole("button", { name: "Not there" })
    .click({ timeout: 3000 })
    .then(() => true, () => false)
  if (pressed) throw new Error("a button that is not there was pressed")
}

function expect(what: string, said: string | null, wanted: string | null): void {
  step()
  const ok = wanted === null ? said === null : said?.startsWith(wanted) === true
  console.log(`${ok ? "✓" : "✗"} ${ENGINE.name()}: ${what}: ${said ?? "no crash"}`)
  if (!ok) failures.push(what)
}

const told: string[] = []
const log = console.log
console.log = (...said: unknown[]) => {
  told.push(said.join(" "))
  log(...said)
}
const browser = tellCrashes(await ENGINE.launch())
try {
  const crashed = await opened(browser)
  const before = dumpingNow()
  for (const pid of pageProcesses()) process.kill(pid, "SIGILL")
  await pressMissing(crashed)
  expect("a page whose process crashed", await whyStuck([crashed], before), BROWSER_CRASHED)
  for (let i = 0; i < 60 && !told.some((line) => line.includes(`a page on screen: ${BROWSER_CRASHED}`)); i++) await Bun.sleep(500)
  expect("and the log says so by itself", told.find((line) => line.includes("a page on screen"))?.split("screen: ")[1] ?? null, BROWSER_CRASHED)

  const well = await opened(browser)
  await pressMissing(well)
  expect("a page that lacks the button, beside one that crashed earlier", await whyStuck([well], []), null)

  const frozen = await opened(browser)
  const earlier = dumpingNow()
  await frozen.evaluate(() => {
    setTimeout(() => {
      for (;;) {}
    }, 0)
  })
  await pressMissing(frozen)
  expect("a page that hangs", await whyStuck([frozen], earlier), PAGE_FROZEN)
  for (const pid of pageProcesses()) process.kill(pid, "SIGKILL")

  const killed = await opened(browser)
  killedOnPurpose(killed)
  for (const pid of pageProcesses()) process.kill(pid, "SIGKILL")
  expect("a page the walk killed itself", await whyStuck([killed], dumpingNow()), null)
} finally {
  await browser.close()
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
