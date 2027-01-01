import { join } from "node:path"
import type { Page } from "@playwright/test"
import { engine } from "./browser.ts"
import { step } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_TAB_KEYS_SHOTS
const WORDS = "half a thought"
const site = await openWebSite(process.env.ROVE_TAB_KEYS_URL)
const failures: string[] = []
const same = (what: string, got: unknown, want: unknown) => {
  step()
  const ok = JSON.stringify(got) === JSON.stringify(want)
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${JSON.stringify({ got, want })}`}`)
  if (!ok) failures.push(what)
}

const box = (page: Page) => page.locator("form[data-composer] textarea").filter({ visible: true }).first()
const front = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      document.querySelector("[data-block-focused]")?.getAttribute("data-block-body")?.replace(/^(chat|term|page):.*/, "$1") ?? "",
  )
const inBox = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement?.matches("form[data-composer] textarea") === true)
const taken = (page: Page): Promise<boolean> =>
  page.evaluate(() => (Reflect.get(window, "__lastKey") as KeyboardEvent).defaultPrevented)
const settle = async (page: Page, want: string): Promise<string> => {
  for (const end = Date.now() + 2_000; Date.now() < end; await page.waitForTimeout(50)) if ((await front(page)) === want) break
  await page.waitForTimeout(150)
  return front(page)
}
const press = async (page: Page, chord: string, want: string): Promise<string> => {
  await page.keyboard.press(chord)
  return settle(page, want)
}
async function until(ready: () => Promise<boolean>): Promise<boolean> {
  for (const end = Date.now() + 2_000; Date.now() < end; await Bun.sleep(50)) if (await ready()) return true
  return ready()
}
async function addPage(page: Page): Promise<void> {
  await page.locator("[data-block-add]").first().click()
  const item = page.getByRole("menuitem", { name: "New web page", exact: true })
  await item.or(page.locator("[data-block-tab^='page:']")).first().waitFor()
  if ((await item.count()) > 0) await item.click()
  await page.locator("[data-block-tab^='page:']").first().waitFor()
}

const browser = await engine.launch()
async function open(row: string, platform = "MacIntel"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 } })
  await context.addInitScript((name) => {
    Object.defineProperty(navigator, "platform", { get: () => name })
    window.addEventListener("keydown", (e) => Reflect.set(window, "__lastKey", e), true)
  }, platform)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${site.origin}/demo.html?bots`)
  await page.locator(`[data-rail-body] [data-row='${row}']`).click()
  await page.locator("[data-blocks]").waitFor()
  await page.addStyleTag({ content: "[data-demo-load] { display: none }" })
  return page
}

try {
  for (const [who, row] of [
    ["a session", "T-WORK"],
    ["a bot's chat", "B-ALFRED"],
  ] as const) {
    const page = await open(row)
    await addPage(page)
    await page.locator("[data-block-tab^='chat:']").first().click()
    await box(page).click()
    await page.keyboard.type(WORDS)
    await page.keyboard.press("ArrowLeft")
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${row}-1-writing.png`) })
    same(`${who}: ctrl+2 in the message box goes to the second tab`, await press(page, "Control+2", "page"), "page")
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${row}-2-ctrl-2.png`) })
    same(`${who}: ctrl+1 comes back to the chat`, await press(page, "Control+1", "chat"), "chat")
    same(`${who}: with the cursor in the message box again`, await until(() => inBox(page)), true)
    await page.keyboard.type("!")
    same(`${who}: where it was, in the words typed before`, await box(page).inputValue(), "half a though!t")
    same(`${who}: ctrl+] in the message box steps to the next tab`, await press(page, "Control+]", "page"), "page")
    same(`${who}: and ctrl+[ steps back`, await press(page, "Control+[", "chat"), "chat")
    await until(() => inBox(page))
    await page.keyboard.press("Control+1")
    await page.waitForTimeout(150)
    same(`${who}: the key of the tab you are on leaves the cursor in the box`, await inBox(page), true)
    await page.keyboard.press("Control+7")
    same(`${who}: the key of a tab that is not there is left to the browser`, await taken(page), false)
    for (const chord of ["Control+a", "Control+e"]) {
      await page.keyboard.press(chord)
      same(`${who}: ${chord} stays with the text`, [await taken(page), await front(page)], [false, "chat"])
    }
    const choosing = await box(page).evaluate((field) => {
      const key = (init: KeyboardEventInit) => {
        const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ctrlKey: true, ...init })
        field.dispatchEvent(e)
        return e.defaultPrevented
      }
      return [key({ key: "2", isComposing: true }), key({ key: "2", keyCode: 229 } as KeyboardEventInit), key({ key: "]", isComposing: true })]
    })
    same(`${who}: half-typed Chinese is left alone`, [choosing, await front(page)], [[false, false, false], "chat"])

    await press(page, "Control+2", "page")
    await page.locator("section[data-kind='browser'] input").filter({ visible: true }).first().click()
    await page.keyboard.type("localhost:3")
    same(`${who}: ctrl+1 in a web page's address field goes to the chat`, await press(page, "Control+1", "chat"), "chat")

    await page.locator(".rail").getByRole("button", { name: /^New session/ }).first().click()
    await page.locator("[data-blocks]").filter({ visible: true }).waitFor({ state: "detached" })
    const start = page.locator(".workspace textarea").filter({ visible: true }).first()
    await start.click()
    await start.fill(WORDS)
    await page.keyboard.press("Control+2")
    same(
      `${who}: New session has no tabs, so ctrl+2 there is the browser's and the words stay`,
      [await taken(page), await start.inputValue()],
      [false, WORDS],
    )
    await page.context().close()
  }

  const shell = await open("T-IDLE")
  await box(shell).click()
  same("ctrl+2 in the message box goes to a terminal tab", await press(shell, "Control+2", "term"), "term")
  const inTerminal = () => until(() => shell.evaluate(() => !!document.activeElement?.closest("[data-stream]")))
  same("and the terminal has the keyboard, on the first visit too", await inTerminal(), true)
  same("ctrl+1 in a terminal goes back to the chat", await press(shell, "Control+1", "chat"), "chat")
  same("with the cursor in the message box", await until(() => inBox(shell)), true)
  await shell.context().close()

  for (const [name, platform, inText] of [
    ["a Mac", "MacIntel", false],
    ["Linux", "Linux x86_64", true],
  ] as const) {
    const page = await open("T-WORK", platform)
    await page.locator("[data-block-launch='files']").first().click()
    await page.getByRole("button", { name: "Open a file", exact: true }).filter({ visible: true }).first().click()
    await page.locator('input[aria-label="Open a file"]').fill("retry.ts")
    await page.locator('.palette [title="src/charges/retry.ts"]').click()
    const file = page.locator("section[data-kind='browser']").filter({ visible: true }).first()
    await file.getByRole("button", { name: "Edit", exact: true }).click()
    const code = page.locator("[data-text-editor] .cm-content")
    await code.waitFor()
    const beside = page.locator("[data-block-tab^='page:']")
    await page.locator("[data-block-add]").last().click()
    await page.getByRole("menuitem", { name: "New web page", exact: true }).click()
    await beside.nth(1).waitFor()
    const at = () => beside.evaluateAll((all) => all.findIndex((tab) => tab.querySelector("[aria-selected='true']")))
    const write = async () => {
      await beside.first().click()
      await code.click()
    }
    const tried: unknown[] = []
    for (const chord of ["Control+2", "Control+]"]) {
      await write()
      const before = await code.innerText()
      await page.keyboard.press(chord)
      await page.waitForTimeout(300)
      tried.push({ tab: (await at()) + 1, indented: (await code.textContent()) !== before.replaceAll("\n", "") })
    }
    same(`in the code editor on ${name}, ctrl+2 switches tabs and ctrl+] ${inText ? "indents the line" : "does too"}`, tried, [
      { tab: 2, indented: false },
      { tab: inText ? 1 : 2, indented: inText },
    ])
    await page.context().close()
  }
} catch (err) {
  failures.push(err instanceof Error ? err.message : String(err))
} finally {
  await browser.close()
  site.close()
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("tab keys: all steps passed")
