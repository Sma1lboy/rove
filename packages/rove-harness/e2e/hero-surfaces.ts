import { spawn } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Page, chromium } from "@playwright/test"
import { ROVE_DIR, heroEnv } from "./hero-env.ts"
import { electronWindow } from "./tour/electron.ts"
import type { Entry } from "./tour/manifest.ts"
import { freePort } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const OUT = join(REPO, "packages/branding/public/promo")
const TIMEOUT = "timeout"

const wanted = process.argv.slice(2)
const want = (name: string) => wanted.length === 0 || wanted.includes(name)
const save = (name: string) => join(OUT, `surfaces-${name}.png`)
const row = (page: Page, text: string) => page.getByText(new RegExp(text, "i")).first()

async function bridge(): Promise<{ url: string; stop: () => void }> {
  const port = await freePort()
  const proc = spawn("bun", ["--conditions=browser", join(ROVE_DIR, "src/cli/rove.ts"), "--web", "--port", String(port), "--no-qr"], {
    cwd: ROVE_DIR,
    env: { ...heroEnv(), ROVE_FAKE_UPDATE: "0.0.0" },
    stdio: ["ignore", "pipe", "inherit"],
  })
  const url = await new Promise<string>((ready, fail) => {
    let seen = ""
    proc.stdout.on("data", (chunk: Buffer) => {
      seen += chunk.toString()
      const found = seen.match(/^open: (\S+)/m)
      if (found) ready(found[1]!)
    })
    proc.once("exit", (code) => fail(new Error(`rove --web exited ${code}`)))
  })
  return { url, stop: () => proc.kill() }
}

await mkdir(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true })
const web = await bridge()
try {
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(web.url)
    await page.getByText(/^inbox/).first().click()
    await page.getByText("Ack all").click({ timeout: 3_000 }).catch(() => {})
    await page.waitForTimeout(1_000)
    await page.close()
  }
  if (want("phone")) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "dark" })
    const page = await context.newPage()
    await page.goto(web.url)
    await row(page, TIMEOUT).tap()
    await page.getByPlaceholder("Message the agent").waitFor()
    await page.locator('[aria-label^="Views"]').first().tap()
    await page.getByText("Chat", { exact: true }).first().tap()
    await page.locator('[data-tp-part="entry"]').first().waitFor()
    await page.waitForTimeout(2_000)
    await page.locator('[data-tp-part="entry"][data-role="user"]').last().evaluate((el) => el.scrollIntoView({ block: "start" }))
    await page.waitForTimeout(1_500)
    await page.screenshot({ path: save("phone") })
    await context.close()
  }
  if (want("desktop")) {
    const window = await electronWindow(join(tmpdir(), "rove-hero-surfaces-electron"), REPO)
    try {
      const entry = { id: "surfaces", caption: "" } as Entry
      const page = await window.open(web.url, entry).catch(() => window.open(web.url, entry))
      await page.emulateMedia({ colorScheme: "dark" })
      await page.getByText("Kanban", { exact: true }).first().click()
      await page.getByText(/^In progress/).first().waitFor()
      await page.mouse.move(700, 500)
      await page.waitForTimeout(6_000)
      await writeFile(save("desktop"), await window.capture())
    } finally {
      await window.close()
    }
  }
} finally {
  web.stop()
  await browser.close()
}
console.log(`shots in ${OUT}`)
