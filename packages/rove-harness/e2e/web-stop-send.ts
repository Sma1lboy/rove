import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"
import { api, type Home, seedHome, sh, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const FIRST = "take your time with the first question"
const SECOND = "here is the second message"
const TYPED = "half typed"
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const shots = process.env.ROVE_SHOTS
const failures: string[] = []
const check = (what: string, ok: boolean, saw = ""): void => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${engine.name()}: ${what}${ok ? "" : `: ${saw}`}`)
  if (!ok) failures.push(what)
}
const shown = (page: Page, part: string) => page.locator(`[data-tp-part="${part}"]`).filter({ visible: true })

async function walk(browser: Browser, url: string, home: Home, phone: boolean, taskId: string): Promise<void> {
  const where = phone ? "phone" : "desktop"
  const title = `Rivers on ${where}`
  const page = await (await browser.newContext(phone ? PHONE : { viewport: { width: 1440, height: 900 } })).newPage()
  page.setDefaultTimeout(20_000)
  const picture = async (name: string) => {
    if (shots) await page.screenshot({ path: join(shots, `stop-send-${where}-${name}.png`) })
  }
  const asked = (text: string) =>
    readFileSync(join(home.home, "asked.jsonl"), "utf8").split("\n").filter((line) => line === JSON.stringify(`${where}: ${text}`)).length
  const press = async (name: RegExp) => {
    const button = page.getByRole("button", { name }).filter({ visible: true }).first()
    await (phone ? button.tap() : button.click())
  }
  try {
    await page.addInitScript((id) => localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" })), taskId)
    await page.goto(url)
    await page.getByRole("button", { name: title }).filter({ visible: true }).first().click()
    const box = shown(page, "composer-input").first()
    if (!phone) await page.locator("[data-block-tab^='chat:']").filter({ visible: true }).first().click()
    await box.fill(`${where}: ${FIRST}`)
    await press(/^Send/)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-tp-part="live-status"]')].some((el) => (el as HTMLElement).offsetParent !== null),
    )
    if (phone) await box.blur()
    await press(/^Stop$/)
    const keyboard = () => box.evaluate((el) => document.activeElement === el)
    check(`${where}: ${phone ? "Stop does not pull the keyboard up" : "the box has the keyboard after Stop"}`, (await keyboard()) === !phone)
    await box.fill(`${where}: ${SECOND}`)
    await press(/^Send/)
    await page.waitForFunction((el) => (el as HTMLTextAreaElement).value === "", await box.elementHandle())
    check(`${where}: the box is free as soon as the second message is sent`, await box.isEnabled())
    await box.pressSequentially(TYPED)
    writeFileSync(join(home.home, `let-go-${where}`), "")
    await picture("waiting")
    const wanted = `${where}: ${FIRST}\n${TYPED}`
    await page
      .waitForFunction(([el, text]) => (el as HTMLTextAreaElement).value === text, [await box.elementHandle(), wanted] as const)
      .catch(() => {})
    const inBox = await box.inputValue()
    check(`${where}: the stopped message is back above the half-typed one`, inBox === wanted, JSON.stringify(inBox))
    await shown(page, "transcript-thread").getByText(`Answered: ${where}: ${SECOND}`).waitFor()
    check(`${where}: the engine got the second message once, on its own`, asked(SECOND) === 1, String(asked(SECOND)))
    check(`${where}: the engine got the first message once`, asked(FIRST) === 1, String(asked(FIRST)))
    const bubbles = await shown(page, "transcript-thread")
      .locator('[data-role="user"], [data-tp-part="unsent"]')
      .filter({ hasText: SECOND })
      .count()
    check(`${where}: the chat shows the second message once`, bubbles === 1, String(bubbles))
    check(`${where}: the half-typed words are still there`, (await box.inputValue()) === wanted, await box.inputValue())
    await picture("done")
  } catch (err) {
    check(`${where}: the walk finished`, false, whereStopped(err))
    await picture("failed").catch(() => {})
  }
  await page.context().close()
}

if (shots) mkdirSync(shots, { recursive: true })
const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "stop-")))
const home = await seedHome("empty", root, roveDir, version)
const bin = join(home.home, ".stand-ins/claude")
writeFileSync(bin, `#!/bin/bash\nexec -a claude node "${join(import.meta.dirname, "stop/claude.mjs")}" "$@"\n`, { mode: 0o755 })
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
const repo = join(root, "demo")
mkdirSync(repo)
sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m first", home.env)
const bridge = await startBridge(home)
const browser = await engine.launch()
try {
  for (const phone of [false, true]) {
    const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", `Rivers on ${phone ? "phone" : "desktop"}`, "--command", "claude", "--start"]) as { taskId: string }
    await walk(browser, bridge.url, home, phone, taskId)
  }
} finally {
  await browser.close()
  await stopBridge(bridge)
  stopHome(home)
  if (existsSync(root)) rmSync(root, { recursive: true, force: true })
}
if (failures.length) console.error(`\n${failures.length} failed:\n${failures.join("\n")}`)
process.exit(failures.length ? 1 : 0)
