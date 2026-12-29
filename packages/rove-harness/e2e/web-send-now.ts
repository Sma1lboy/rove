import type { Browser, Page } from "@playwright/test"
import { engine, whereStopped } from "./browser.ts"
import { expect } from "./steps.ts"
import { openWebSite } from "./web-site.ts"

const BOT = "Alfred"
const IDLE_BOT = "Yuzu"
const SESSION = "Add pagination to invoices"
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
const shots = process.env.ROVE_SEND_NOW_SHOTS

interface Sent {
  readonly op: string
  readonly prompt?: string
  readonly followUp?: unknown
  readonly queue?: boolean
}

const box = (page: Page) => page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).first()
const sent = (page: Page) => page.evaluate(() => Reflect.get(globalThis, "__sent") as Sent[])
const ops = async (page: Page) => (await sent(page)).map(({ op }) => op)
const demo = (page: Page, name: "put" | "hold" | "live" | "fail", op?: string, reply?: unknown) =>
  page.evaluate(
    ([name, op, reply]) => {
      const it = Reflect.get(globalThis, "__roveDemo")
      if (name === "put") it.put(op, reply)
      else it.load.set(name)
    },
    [name, op, reply] as const,
  )
const settle = (page: Page) => page.waitForTimeout(300)

async function setTask(page: Page, id: string, change: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    ([id, change]) => {
      const it = Reflect.get(globalThis, "__roveDemo")
      const now = structuredClone(it.answer("tasks.subscribe"))
      Object.assign(
        now.tasks.find((row: { id: string }) => row.id === id),
        change,
      )
      it.put("tasks.subscribe", now)
      it.push("tasks", now)
    },
    [id, change] as const,
  )
}

async function open(browser: Browser, origin: string, name: string, engineId?: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/demo.html?bots`)
  await page.addStyleTag({ content: "[data-demo-load]{display:none!important}" })
  await page.waitForFunction(() => Reflect.get(globalThis, "__roveDemo"))
  await page.evaluate(() => {
    const socket = Reflect.get(globalThis, "__roveRelay").WebSocket.prototype
    const log: unknown[] = []
    Reflect.set(globalThis, "__sent", log)
    const send = socket.send
    socket.send = function (data: string) {
      const { op, args } = JSON.parse(data)
      if (["tab.send", "tab.interrupt", "attachment.put"].includes(op)) log.push({ op, ...args, data: undefined })
      return send.call(this, data)
    }
  })
  if (engineId) {
    await setTask(page, "T-WORK", { engine: { id: engineId, name: engineId, protocol: engineId } })
    await demo(page, "put", "tab.send", engineId === "claude" ? { delivered: true } : { delivered: false, queued: true, queueId: "q-9" })
    await demo(page, "put", "tab.interrupt", {})
  }
  await page.getByRole("button", { name }).filter({ visible: true }).first().click()
  if (engineId) await page.getByRole("button", { name: "Chat", exact: true }).or(page.getByRole("tab", { name: "Chat", exact: true })).filter({ visible: true }).first().click()
  await box(page).waitFor()
  await box(page).click()
  return page
}

const checks: Record<string, (browser: Browser, origin: string) => Promise<Page>> = {
  async "a busy bot gets the message once, ahead of the ones already waiting, and stops"(browser, origin) {
    const page = await open(browser, origin, BOT)
    for (const text of ["first in line", "second in line"]) {
      await page.keyboard.type(text)
      await page.keyboard.press("Enter")
      await expect(box(page)).toHaveValue("")
    }
    await expect.poll(() => ops(page)).toEqual(["tab.send", "tab.send"])
    await page.keyboard.type("do this now")
    await page.keyboard.press("Alt+Enter")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(() => ops(page)).toEqual(["tab.send", "tab.send", "tab.send", "tab.interrupt"])
    await settle(page)
    const all = await sent(page)
    expect(all.length).toBe(4)
    expect(all[2]?.prompt).toBe("do this now")
    const line = await page.evaluate(() =>
      Reflect.get(globalThis, "__roveDemo")
        .liveOf("B-ALFRED", "tab-1")
        .followUpsWaiting.map((one: { text: string }) => one.text),
    )
    expect(line).toEqual(["do this now", "first in line", "second in line"])
    await expect(page.locator('[data-tp-part="unsent"]').filter({ hasText: "do this now" })).toBeVisible()
    if (shots) await page.screenshot({ path: `${shots}/bot.png` })
    return page
  },
  async "a bot at rest gets a plain send"(browser, origin) {
    const page = await open(browser, origin, IDLE_BOT)
    await page.keyboard.type("good morning")
    await page.keyboard.press("Alt+Enter")
    await expect(box(page)).toHaveValue("")
    await settle(page)
    expect(await ops(page)).toEqual(["tab.send"])
    return page
  },
  async "a session on Claude Code gets it, then stops"(browser, origin) {
    const page = await open(browser, origin, SESSION, "claude")
    await page.keyboard.type("do this now")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(() => ops(page)).toEqual(["tab.send", "tab.interrupt"])
    expect((await sent(page))[0]?.queue).toBeUndefined()
    return page
  },
  async "a session on Codex has it held first, then stops"(browser, origin) {
    const page = await open(browser, origin, SESSION, "codex")
    await page.keyboard.type("do this now")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(() => ops(page)).toEqual(["tab.send", "tab.interrupt"])
    expect((await sent(page))[0]?.queue).toBe(true)
    return page
  },
  async "an image goes up first, and a failed one sends and stops nothing"(browser, origin) {
    const page = await open(browser, origin, SESSION, "claude")
    await demo(page, "put", "attachment.put", { path: "/tmp/demo/cat.png", kind: "image" })
    await demo(page, "hold")
    const chosen = page.waitForEvent("filechooser")
    await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).first().click()
    await (await chosen).setFiles({ name: "cat.png", mimeType: "image/png", buffer: PNG })
    await box(page).click()
    await page.keyboard.type("look at this")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(async () => (await ops(page)).length).toBeGreaterThan(0)
    await settle(page)
    expect(await ops(page)).not.toContain("tab.send")
    expect(await ops(page)).not.toContain("tab.interrupt")
    await demo(page, "live")
    await expect.poll(async () => (await ops(page)).slice(-2)).toEqual(["tab.send", "tab.interrupt"])
    expect((await sent(page)).find(({ op }) => op === "tab.send")?.prompt).toContain("/tmp/demo/cat.png")
    const before = (await ops(page)).length
    await demo(page, "fail")
    const again = page.waitForEvent("filechooser")
    await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).first().click()
    await (await again).setFiles({ name: "dog.png", mimeType: "image/png", buffer: PNG })
    await box(page).click()
    await page.keyboard.type("and this")
    await page.keyboard.press("Alt+Enter")
    await expect(page.getByRole("button", { name: "Retry" }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 })
    await settle(page)
    const after = (await ops(page)).slice(before)
    expect(after.filter((op) => op !== "attachment.put")).toEqual([])
    await expect(box(page)).toHaveValue("and this")
    return page
  },
  async "a menu takes the key first, words being composed keep it, and a code block does not"(browser, origin) {
    const page = await open(browser, origin, SESSION, "claude")
    await demo(page, "put", "files.list", { files: ["src/app.ts"] })
    await page.keyboard.type("@app")
    await expect(page.locator('[data-tp-part="composer-picker"] button').first()).toBeVisible()
    await page.keyboard.press("Alt+Enter")
    await expect(box(page)).toHaveValue("@src/app.ts ")
    await box(page).evaluate((el) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", altKey: true, isComposing: true, bubbles: true, cancelable: true })),
    )
    await settle(page)
    expect(await ops(page)).toEqual([])
    await box(page).fill("```\nconst a = 1")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(() => ops(page)).toEqual(["tab.send", "tab.interrupt"])
    return page
  },
  async "a session waiting on a permission is sent to, never stopped"(browser, origin) {
    const page = await open(browser, origin, SESSION, "claude")
    await setTask(page, "T-WORK", {
      tabStatus: { "tab-1": { kind: "needs-input", state: "permission_needed", since: Date.now(), alive: true, restored: false, tracked: true } },
    })
    await page.keyboard.type("a word first")
    await page.keyboard.press("Alt+Enter")
    await expect.poll(() => ops(page)).toEqual(["tab.send"])
    await settle(page)
    expect(await ops(page)).toEqual(["tab.send"])
    return page
  },
}

const site = await openWebSite(process.env.ROVE_SEND_NOW_URL)
const browser = await engine.launch()
const failures: string[] = []
await Promise.all(
  Object.entries(checks).map(async ([what, check]) => {
    try {
      await (await check(browser, site.origin)).context().close()
      console.log(`✓ ${engine.name()}: ${what}`)
    } catch (err) {
      failures.push(what)
      console.log(`✗ ${engine.name()}: ${what}: ${whereStopped(err)}\n${(err as Error).message.slice(0, 900)}`)
    }
  }),
)
await browser.close()
site.close()
process.exit(failures.length ? 1 : 0)
