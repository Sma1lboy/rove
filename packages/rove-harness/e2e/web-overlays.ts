import { resolve } from "node:path"
import { type Locator, type Page, chromium, expect } from "@playwright/test"
import { typedLineShows } from "./web-overlays-typing.ts"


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
const landed = (el: Locator) =>
  el.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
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

async function unsaved(page: Page) {
  await page.goto(`${origin}/gallery.html`)
  const dialog = page.locator(".overlay:not(.is-leaving) > dialog")
  const field = dialog.locator("input")
  const ask = dialog.filter({ hasText: "Discard what you typed?" })
  const opener = page.getByRole("button", { name: "Text", exact: true })
  const outside = async () => {
    await settled(dialog.last())
    await page.touchscreen.tap(195, 5)
  }
  await opener.tap()
  await settled(dialog)
  const box = await dialog.boundingBox()
  expect([box?.x, box?.width, (box?.y ?? 0) + (box?.height ?? 0)]).toEqual([0, 390, 844])
  const was = await field.inputValue()
  await field.fill("Typed")
  await field.fill(was)
  await outside()
  await expect(dialog).toHaveCount(0)
  step("phone: a dialog sits on the bottom edge at full width, and one whose text is back as it was closes at once")
  await opener.tap()
  await field.fill("Typed")
  await field.evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 2))
  for (const dismiss of [outside, () => page.keyboard.press("Escape"), () => dialog.first().getByRole("button", { name: "Close" }).tap()]) {
    await dismiss()
    await expect(ask).toBeVisible()
    await settled(ask)
    await ask.getByRole("button", { name: "Keep editing" }).tap()
    await expect(dialog).toHaveCount(1)
    await expect(field).toBeFocused()
    expect(await field.evaluate((el: HTMLInputElement) => [el.value, el.selectionStart])).toEqual(["Typed", 2])
  }
  await outside()
  await ask.getByRole("button", { name: "Discard", exact: true }).tap()
  await expect(dialog).toHaveCount(0)
  step("phone: typed text is asked about before a tap outside, Escape or the close button drops it, and Keep editing keeps the text and cursor")
}

async function newBotFoot(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: "Add bot" }).tap()
  const screen = page.locator("dialog[data-new-bot]")
  await screen.getByRole("button", { name: /^Researcher/ }).tap()
  await expect(screen).toHaveAttribute("data-new-bot", "form")
  await landed(screen)
  const body = screen.locator("[data-new-bot-body]")
  const create = screen.getByRole("button", { name: "Create", exact: true })
  const foot = async () => {
    const box = (await create.boundingBox()) as { y: number; height: number }
    const { room, last } = await body.evaluate((node) => ({
      room: node.scrollHeight - node.clientHeight,
      last: (node.lastElementChild as HTMLElement).getBoundingClientRect().bottom,
    }))
    return { top: box.y, bottom: box.y + box.height, room, last }
  }
  const before = await foot()
  expect(before.room).toBeGreaterThan(40)
  await body.evaluate((node) => node.scrollTo(0, node.scrollHeight))
  const after = await foot()
  expect([after.top, after.bottom]).toEqual([before.top, before.bottom])
  expect(after.last).toBeLessThan(after.top + 1)
  const name = screen.getByRole("textbox", { name: "Name" })
  await body.evaluate((node) => node.scrollTo(0, 0))
  await name.focus()
  await page.setViewportSize({ width: 390, height: 380 })
  await expect.poll(async () => (await foot()).bottom).toBeLessThanOrEqual(380)
  await expect(name).toBeInViewport()
  step("phone: New bot's Create stays put while the form scrolls, clear of the last row, and above the keyboard")
}

async function botSetup(page: Page) {
  await page.addInitScript(() => {
    const sent: { op: string; args: Record<string, unknown> }[] = []
    Reflect.set(window, "__sent", sent)
    const parse = JSON.parse
    JSON.parse = function (text: string, reviver?: (k: string, v: unknown) => unknown) {
      const v = parse.call(this, text, reviver)
      if (v && typeof v.op === "string" && v.op.startsWith("bots.create")) sent.push({ op: v.op, args: v.args })
      return v
    }
  })
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: "Add bot" }).waitFor()
  await page.evaluate(() => Reflect.get(window, "__roveDemo").put("bots.create", { taskId: "B-NEW", checkins: true }))
  await page.getByRole("button", { name: "Add bot" }).tap()
  const screen = page.locator("dialog[data-new-bot]")
  await expect(screen).toHaveAttribute("data-new-bot", "roles")
  const box = await screen.boundingBox()
  expect([box?.x, box?.width]).toEqual([0, 390])
  await expect(screen.getByRole("button", { name: "Cancel" })).toHaveCount(0)
  await screen.getByRole("button", { name: /^Researcher/ }).tap()
  await screen.getByRole("button", { name: "All roles" }).tap()
  await expect(screen).toHaveAttribute("data-new-bot", "roles")
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0)
  await screen.getByRole("button", { name: /^Something else/ }).tap()
  const name = screen.getByRole("textbox", { name: "Name" })
  await name.waitFor()
  await expect(screen.locator("h1")).toHaveCount(1)
  await expect(screen.getByRole("switch")).toHaveCount(0)
  const runs = screen.locator("[data-bot-runs]")
  await expect(runs).toContainText("Acts without asking")
  await expect(runs).toContainText("uses quota")
  await expect(screen).not.toContainText("not connected")
  step(
    "phone: New bot is one full screen with one head, and its setup folds into one line that still says it acts unasked and spends quota",
  )

  const face = screen.getByRole("button", { name: "Change look" })
  const drawn = () => face.evaluate((el) => el.innerHTML)
  const was = await drawn()
  await face.tap()
  const look = page.locator("dialog[aria-modal=true]").filter({ has: page.locator("[data-look-sheet]") })
  await landed(look)
  await look.locator("[data-look-sheet] button[aria-pressed=false]").first().tap()
  await look.getByRole("button", { name: "Done" }).tap()
  await expect(look).toHaveCount(0)
  expect(await drawn()).not.toBe(was)
  step("phone: tapping the face opens Change look as a sheet, and what is picked there shows on the face")

  await runs.tap()
  const sheet = page.locator("dialog[aria-modal=true]")
  await settled(sheet)
  const read = () =>
    sheet.evaluate((node) => {
      const right = (el: Element) => Math.round(el.getBoundingClientRect().right)
      const engine = node.querySelector("[aria-haspopup]")
      return {
        engine: engine ? right(engine) : -1,
        switches: [...node.querySelectorAll("[role=switch]")].map(right),
        on: [...node.querySelectorAll("[role=switch]")].map((el) => el.getAttribute("aria-checked")),
      }
    })
  const first = await read()
  expect(first.switches.length).toBe(2)
  expect(first.switches).toEqual([first.engine, first.engine])
  await sheet.getByRole("switch").nth(1).tap()
  expect((await read()).on).toEqual(["true", "true"])
  await sheet.getByRole("switch").nth(0).tap()
  expect((await read()).on).toEqual(["false", "true"])
  await sheet.getByRole("button", { name: "Done" }).tap()
  await expect(sheet).toHaveCount(0)
  await expect(runs).toContainText("No check-ins")
  await expect(runs).toContainText("Asks first")
  step("phone: the setup sheet keeps engine and switches on one right edge, each switch moves alone, and the line follows")

  await name.fill("Scout")
  await screen.getByRole("button", { name: "All roles" }).tap()
  await page.getByRole("button", { name: "Keep editing" }).tap()
  await expect(name).toHaveValue("Scout")
  await screen.getByRole("button", { name: "All roles" }).tap()
  await page.getByRole("button", { name: "Discard" }).tap()
  step("phone: leaving New bot asks first only once something was changed")
  await screen.getByRole("button", { name: /^Researcher/ }).tap()
  await screen.getByRole("button", { name: "Create", exact: true }).tap()
  await expect(screen).toHaveCount(0)
  const sent = (await page.evaluate(() => Reflect.get(window, "__sent"))) as { args: { look?: unknown } }[]
  expect(sent.length).toBe(1)
  expect(sent[0].args.look).toBeTruthy()
  step("phone: Add bot, a role, Create is still three taps and sends a look")
}

async function gateLook(page: Page) {
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: /^Alfred/ }).first().tap()
  await page.getByPlaceholder("Message the agent").waitFor()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo")
    const tasks = demo.answer("tasks.subscribe")
    const gate = {
      id: "g-look",
      taskId: "B-ALFRED",
      tabId: "tab-1",
      status: "open",
      label: "Alfred",
      createdAt: new Date().toISOString(),
      question: "Create a bot called Scout?",
      look: { hair: "bob", color: "#7a5cff" },
      options: [{ key: "y", label: "Create" }],
    }
    demo.put("tasks.subscribe", { ...tasks, gates: [gate] })
    demo.push("tasks", demo.answer("tasks.subscribe"))
  })
  const ask = page.locator('[data-tp-part="gate-ask"]')
  await ask.getByRole("button", { name: "Change look" }).tap()
  const sheet = page.locator("dialog[aria-modal=true]").filter({ has: page.locator("[data-look-sheet]") })
  await landed(sheet)
  await expect(ask.locator("[data-look-sheet]")).toHaveCount(0)
  await sheet.getByRole("button", { name: "Done" }).tap()
  await expect(sheet).toHaveCount(0)
  step("phone: an approval card's Change look opens the same sheet as New bot, not a grid inside the card")
}

async function issueSheet(page: Page) {
  await page.addInitScript(() => {
    const sent: string[] = []
    Reflect.set(window, "__starts", sent)
    const parse = JSON.parse
    JSON.parse = function (text: string, reviver?: (k: string, v: unknown) => unknown) {
      const v = parse.call(this, text, reviver)
      if (v && v.op === "workitem.start") sent.push(String(v.args?.number))
      return v
    }
  })
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByRole("button", { name: /^More/ }).tap()
  await page.getByRole("button", { name: "Issues", exact: true }).tap()
  const title = "Refund webhook retries forever on 410"
  await page.getByText(title).tap()
  const sheet = page.locator("dialog[aria-modal=true]").filter({ has: page.locator("[data-issue-sheet]") })
  await expect(sheet.getByRole("heading", { name: title })).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, "__starts"))).toEqual([])
  await sheet.getByRole("button", { name: "Start work" }).tap()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__starts"))).toEqual(["214"])
  await expect(page.getByText(`Created ${title}`)).toBeVisible()
  step("phone: tapping an issue opens its sheet; only Start work there starts it, and the notice names it")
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
    [unsaved, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => typedLineShows(page, origin), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [confirmLast, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [botSetup, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [issueSheet, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [gateLook, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [newBotFoot, { viewport: { width: 390, height: 600 }, hasTouch: true, isMobile: true }],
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
