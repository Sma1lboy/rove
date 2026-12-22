import { resolve } from "node:path"
import { type Locator, type Page, chromium, expect } from "@playwright/test"


const WEB = resolve(import.meta.dirname, "../../rove-web")
const server = process.env.ROVE_OVERLAYS_URL
  ? null
  : Bun.spawn(["bunx", "vite", "dev", "--port", "5531"], {
      cwd: WEB,
      env: { ...process.env, ROVE_BRIDGE_URL: "ws://127.0.0.1:9" },
      stdout: "pipe",
      stderr: "ignore",
    })
let origin = process.env.ROVE_OVERLAYS_URL ?? ""
if (server) {
  const decoder = new TextDecoder()
  let seen = ""
  for await (const chunk of server.stdout as unknown as AsyncIterable<Uint8Array>) {
    seen += decoder.decode(chunk).replace(/\x1b\[[0-9;]*m/g, "")
    origin = /Local:\s+(http:\/\/\S+?)\/?\s/.exec(seen)?.[1] ?? ""
    if (origin) break
  }
  if (!origin) throw new Error(`vite did not start:\n${seen}`)
}

const step = (name: string) => console.log(`ok  ${name}`)
const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "")
const settled = (el: Locator) =>
  el.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)))
const menuOver = (page: Page, label: string) =>
  page.evaluate(
    async ([label, path]) => {
      const ui = await import(path)
      ui.menu.set({ x: 300, y: 300, fromKeyboard: true, items: [{ label, run: () => {} }] })
    },
    [label, "/src/ui.ts"],
  )

async function desktop(page: Page) {
  await page.goto(`${origin}/gallery.html`)
  const menus = page.locator(".menu[role=menu]")

  const opener = page.getByRole("button", { name: "Session actions" })
  await opener.click()
  await page.keyboard.press("ArrowDown")
  expect(await focusedText(page)).toContain("Rename")
  await page.keyboard.press("d")
  expect(await focusedText(page)).toBe("Delete")
  await page.keyboard.press("m")
  expect(await focusedText(page)).toBe("Move to")
  step("menu: typing a label moves to it, and a key that misses starts over")
  await page.keyboard.press("ArrowRight")
  await expect(menus).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(menus).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(menus).toHaveCount(0)
  await expect(opener).toBeFocused()
  step("menu: Escape closes the submenu, then the menu, and focus goes back to the opener")
  await opener.click()
  await opener.click()
  await expect(menus).toHaveCount(0)
  await opener.click()
  await page.mouse.click(1200, 780)
  await expect(menus).toHaveCount(0)
  await opener.click()
  await page.keyboard.press("Shift+R")
  await expect(menus).toHaveCount(0)
  await expect(page.getByText("picked: Rename")).toBeVisible()
  step("menu: the opener toggles it, a press outside closes it, a shortcut key runs its item")

  const chip = page.locator(`button[title="Engine"], button[data-tip="Engine"]`).first()
  await chip.click()
  await expect(chip).toHaveAttribute("aria-expanded", "true")
  await menuOver(page, "Over popover")
  await page.getByRole("menuitem", { name: "Over popover", exact: true }).click()
  await expect(chip).toHaveAttribute("aria-expanded", "true")
  await menuOver(page, "Over popover")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: "Over popover" })).toHaveCount(0)
  await expect(chip).toHaveAttribute("aria-expanded", "true")
  await page.keyboard.press("Escape")
  await expect(chip).toHaveAttribute("aria-expanded", "false")
  await expect(chip).toBeFocused()
  step("popover: a menu over it takes the press and the first Escape; the next Escape closes it")
  await page.evaluate(() => {
    Object.assign(window, { leaked: 0 })
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") Object.assign(window, { leaked: (window as unknown as { leaked: number }).leaked + 1 })
    })
  })
  await chip.click()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press("Escape")
  await expect(chip).toHaveAttribute("aria-expanded", "false")
  expect(await page.evaluate(() => (window as unknown as { leaked: number }).leaked)).toBe(0)
  await chip.click()
  await page.mouse.click(1200, 780)
  await expect(chip).toHaveAttribute("aria-expanded", "false")
  step("popover: Escape from outside it stops there; a press outside closes it")

  const text = page.getByRole("button", { name: "Text", exact: true })
  const dialog = page.locator("dialog[open]")
  await text.click()
  await expect(dialog.locator("input")).toBeFocused()
  await page.evaluate(() =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }),
    ),
  )
  await expect(dialog).toBeVisible()
  await menuOver(page, "Over dialog")
  await page.getByRole("menuitem", { name: "Over dialog", exact: true }).click()
  await expect(dialog).toBeVisible()
  await menuOver(page, "Over dialog")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(text).toBeFocused()
  step("dialog: IME Escape and a menu over it leave it open; Escape closes it and focus goes back")
  await page.getByRole("button", { name: "with an action" }).click()
  await text.click()
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(dialog).toBeVisible()
  await page.mouse.click(10, 10)
  await expect(dialog).toHaveCount(0)
  step("dialog: a toast's button leaves it open, the backdrop closes it")
}

async function tooltip(page: Page) {
  await page.clock.install()
  await page.goto(`${origin}/demo.html?bots`)
  await page.locator("button[title]").first().waitFor()
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA")
  const tip = page.locator("#rove-tip[data-open=true]")
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab")
    if (await page.evaluate(() => Boolean((document.activeElement as HTMLElement | null)?.dataset.tip))) break
  }
  await page.clock.runFor(1000)
  await expect(tip).toBeVisible()
  await page.mouse.click(1, 1)
  await expect(tip).toHaveCount(0)
  await page.keyboard.press("Tab")
  await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")))
  await page.locator("[data-tip]").first().evaluate((el: HTMLElement) => el.focus())
  await page.clock.runFor(1000)
  await expect(tip).toHaveCount(0)
  step("tooltip: Tab shows it; focus that comes back with the window does not")
}

async function phone(page: Page) {
  await page.goto(`${origin}/gallery.html`)
  const sheet = page.locator("dialog[aria-modal=true]")
  const opener = page.getByRole("button", { name: "Session actions" })
  await opener.tap()
  await settled(sheet)
  await page.touchscreen.tap(195, 60)
  await expect(sheet).toHaveCount(0)
  await opener.tap()
  await sheet.getByRole("menuitem", { name: "Move to" }).tap()
  await sheet.getByRole("menuitem", { name: "Done" }).tap()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText("picked: Move to: Done")).toBeVisible()
  step("phone: MenuSheet closes on a scrim tap and runs a submenu pick")
  const pick = page.getByRole("button", { name: /Pick sheet/ })
  await pick.tap()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await pick.tap()
  await sheet.getByRole("button", { name: "16px" }).tap()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole("button", { name: /Pick sheet, 16px/ })).toBeVisible()
  const chip = page.locator(`button[title="Engine"], button[data-tip="Engine"]`).first()
  await chip.tap()
  await settled(sheet)
  await page.touchscreen.tap(195, 60)
  await expect(sheet).toHaveCount(0)
  step("phone: PickSheet closes on Escape and picks; a popover's sheet closes on a scrim tap")
}

async function sheetPull(page: Page) {
  await page.goto(`${origin}/gallery.html`)
  const sheet = page.locator("dialog[aria-modal=true]")
  const pick = page.getByRole("button", { name: /Pick sheet/ })
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number; id: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points })
  for (const broken of ["the pressed node is removed", "a second finger lands"]) {
    await pick.tap()
    await settled(sheet)
    const box = await sheet.evaluate((node) => {
      const pressed = document.createElement("div")
      pressed.dataset.pressed = ""
      pressed.style.cssText = "position:absolute;inset:0;z-index:9"
      const head = node.firstElementChild as HTMLElement
      head.style.position = "relative"
      head.append(pressed)
      return pressed.getBoundingClientRect().toJSON() as DOMRect
    })
    const finger = (down: number) => ({ x: 150, y: box.top + 15 + down, id: 0 })
    await touch("touchStart", finger(0))
    for (const down of [20, 40, 60]) await touch("touchMove", finger(down))
    await page.waitForTimeout(200)
    expect(await sheet.evaluate((node) => (node as HTMLElement).style.transform)).toBe("translateY(60px)")
    if (broken === "a second finger lands") {
      await touch("touchStart", finger(60), { x: 300, y: finger(70).y, id: 1 })
      await touch("touchEnd", finger(60))
    } else await sheet.evaluate((node) => node.querySelector("[data-pressed]")?.remove())
    await touch("touchEnd")
    await expect(sheet, broken).toHaveCSS("transform", "none")
    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
  }
  step("phone: a short pull on a sheet springs back when the pressed node is removed or a second finger lands")
}

async function dialogFoot(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: "Add bot" }).tap()
  const dialog = page.locator("dialog[open]")
  await settled(dialog)
  const foot = () =>
    dialog.evaluate((node) => {
      const body = node.querySelector(".dialog-body") as HTMLElement
      const bar = (body.querySelector(":scope > .actions") as HTMLElement).getBoundingClientRect()
      const rows = [...body.querySelectorAll(":scope > :not(.actions) button")].map((row) => row.getBoundingClientRect())
      return {
        top: bar.top,
        bottom: bar.bottom,
        room: body.scrollHeight - body.clientHeight,
        lastRow: Math.max(...rows.map((row) => row.bottom)),
        x: bar.left + bar.width / 2,
        y: bar.top + bar.height / 2,
      }
    })
  const before = await foot()
  expect(before.room).toBeGreaterThan(40)
  await dialog.locator(".dialog-body").evaluate((body) => body.scrollTo(0, body.scrollHeight))
  const after = await foot()
  expect([after.top, after.bottom]).toEqual([before.top, before.bottom])
  expect(after.lastRow).toBeLessThan(after.top + 1)
  await page.touchscreen.tap(after.x, after.y)
  await expect(dialog).toHaveCount(0)
  step("phone: a dialog's buttons stay where they are when its list is scrolled to the end, clear of the last row")
}

async function botSetup(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: "Add bot" }).tap()
  const dialog = page.locator("dialog[open]")
  await dialog.getByRole("button", { name: /^Something else/ }).tap()
  const name = dialog.getByRole("textbox", { name: "Name" })
  await name.waitFor()
  const read = () =>
    dialog.evaluate((node) => {
      const body = node.querySelector(".dialog-body") as HTMLElement
      const right = (el: Element) => Math.round(el.getBoundingClientRect().right)
      const engine = body.querySelector("[aria-haspopup]")
      return {
        engine: engine ? right(engine) : -1,
        switches: [...body.querySelectorAll("[role=switch]")].map(right),
        on: [...body.querySelectorAll("[role=switch]")].map((el) => el.getAttribute("aria-checked")),
        room: body.scrollHeight - body.clientHeight,
        left: body.scrollLeft,
        words: (body.innerText.match(/[A-Za-z0-9:'-]+/g) ?? []).length,
        back: (body.querySelector("button") as HTMLElement).innerText.trim(),
        hint: (body.querySelector("textarea") as HTMLTextAreaElement).placeholder,
      }
    })
  const first = await read()
  expect(first.switches.length).toBe(2)
  expect(first.switches).toEqual([first.engine, first.engine])
  expect(first.room).toBe(0)
  expect(first.words).toBeLessThan(70)
  expect(first.hint.startsWith(first.back)).toBe(false)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove", x: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x, y: 430 }] })
  await touch("touchStart", 300)
  for (const x of [270, 240, 210, 180, 150]) {
    await touch("touchMove", x)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  expect((await read()).left).toBe(0)
  await dialog.getByRole("switch").nth(1).tap()
  expect((await read()).on).toEqual(["true", "true"])
  await dialog.getByRole("switch").nth(0).tap()
  expect((await read()).on).toEqual(["false", "true"])
  await name.fill("Scout")
  await dialog.locator("[aria-haspopup]").first().tap()
  const over = page.locator("dialog[aria-modal=true]")
  await settled(over)
  const top = (await over.boundingBox())?.y ?? 0
  const pull = (down: number) => ({ touchPoints: [{ x: 150, y: top + 15 + down }] })
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", ...pull(0) })
  for (const down of [20, 40, 60]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", ...pull(down) })
  await expect(over).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 60)")
  await expect(dialog.first()).toHaveCSS("transform", "none")
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", ...pull(400) })
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await expect(over).toHaveCount(0)
  await expect(name).toHaveValue("Scout")
  step("phone: pulling down a sheet opened from a dialog leaves the dialog and its text in place")
  await dialog.getByRole("button", { name: first.back }).tap()
  await expect(dialog.getByRole("button", { name: /^Something else/ })).toBeVisible()
  step("phone: New bot's second step fits one screen, its engine and switches share a right edge, and each switch moves alone")
}

async function menuInPopover(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  const field = (name: string) => page.locator(`form [data-field="${name}"]`)
  await field("repo").click()
  await page.getByRole("option", { name: /payments-api/ }).first().click()
  await field("repo").click()
  await page.getByRole("option", { name: /marketing-site/ }).first().click({ modifiers: ["Meta"] })
  await page.keyboard.press("Escape")
  await field("branch").click()
  const base = page.getByRole("button", { name: /^marketing-site:/ })
  await base.click()
  const pick = page.getByRole("menuitemradio", { checked: false }).last()
  const branch = (await pick.textContent()) ?? ""
  await pick.click()
  await expect(base).toHaveText(branch)
  await base.click()
  await page.keyboard.press("Escape")
  await expect(page.locator(".menu[role=menu]")).toHaveCount(0)
  await expect(base).toBeVisible()
  step("menu: a menu opened inside a popover draws above it, and picking or Escape leaves the popover open")
}

async function confirmInView(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const status = structuredClone(demo.answer("voice.status"))
    status.setup.backend = "cloud"
    status.setup.cloud = { baseURL: "https://api.openai.com/v1", model: "gpt-transcribe", hasKey: true }
    demo.put("voice.status", status)
  })
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("button", { name: "Voice", exact: true }).click()
  const forget = page.getByRole("button", { name: "Forget", exact: true }).first()
  await forget.waitFor()
  await forget.evaluate((el) => {
    el.scrollIntoView({ block: "end" })
  })
  await forget.click()
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport({ ratio: 1 })
  step("confirm: one that opens below the fold scrolls into view")
}

async function confirmLast(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(`${origin}/gallery.html`)
  await page.getByRole("button", { name: "Disconnect…" }).tap()
  await page.locator("dialog[aria-modal=true]").getByRole("button", { name: "Disconnect", exact: true }).tap()
  const last = () => page.evaluate(async (path) => (await import(path)).toasts.get().at(-1)?.text, "/src/ui.ts")
  await expect.poll(last).toBe("Confirmed")
  step("phone: with reduced motion, a confirm sheet closes before its action runs, so closing cannot undo the action")
}

const browser = await chromium.launch()
const errors: string[] = []
try {
  for (const [run, options] of [
    [desktop, { viewport: { width: 1280, height: 800 } }],
    [tooltip, { viewport: { width: 1280, height: 800 } }],
    [menuInPopover, { viewport: { width: 1280, height: 800 } }],
    [confirmInView, { viewport: { width: 1280, height: 480 } }],
    [phone, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [sheetPull, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [confirmLast, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [botSetup, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [dialogFoot, { viewport: { width: 390, height: 600 }, hasTouch: true, isMobile: true }],
  ] as const) {
    const page = await (await browser.newContext(options)).newPage()
    page.on("pageerror", (e) => errors.push(String(e)))
    await run(page)
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  server?.kill()
}
