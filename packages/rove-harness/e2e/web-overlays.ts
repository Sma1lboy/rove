import type { Locator, Page } from "@playwright/test"
import { engine, isChromium, touching } from "./browser.ts"
import { BROWSER_CRASHED, dumpingNow, shut, tellCrashes, whyStuck } from "./crash/why-stuck.ts"
import { expect } from "./steps.ts"
import { noticeClearsUntouchedComposer, noticePassesTheHeader, restoreStaysClear, restoreStaysClearOnPhone, typedLineShows, unsaved } from "./web-overlays-typing.ts"
import { openWebSite } from "./web-site.ts"
import {
  archivedPick,
  formsNameTheGap,
  kanbanCard,
  kanbanCardClick,
  routineCreatedIsSelected,
  routineNoReport,
  routinePausedByHand,
  routineResultBlocks,
  routineRunSaysWhy,
  sessionTitle,
} from "./web-session-open.ts"

const site = await openWebSite(process.env.ROVE_OVERLAYS_URL)
const origin = site.origin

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

async function nativeBars(page: Page) {
  if (!isChromium(page)) return
  const found = await page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((el) => !["auto", "none"].includes(getComputedStyle(el).scrollbarWidth))
      .map((el) => el.getAttribute("class") ?? el.tagName),
  )
  expect(found, "these draw the native scrollbar").toEqual([])
}

async function desktop(page: Page) {
  await page.goto(`${origin}/gallery.html`)
  const menus = page.locator(".menu[role=menu]")

  const opener = page.getByRole("button", { name: "Session actions" })
  await opener.press("Enter")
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
  await text.press("Enter")
  await expect(dialog.locator("input")).toBeFocused()
  await menuOver(page, "Over dialog")
  await nativeBars(page)
  await page.keyboard.press("Escape")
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
  await page.locator("[data-pill-toast]").getByRole("button", { name: "Undo" }).click()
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
  const touch = await touching(page)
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
  await expect(page.getByRole("button", { name: "Keep editing" })).toHaveCount(0)
  await screen.getByRole("button", { name: /^Something else/ }).tap()
  await expect(name).toHaveValue("Scout")
  await screen.getByRole("button", { name: "All roles" }).tap()
  step("phone: leaving New bot asks nothing, and what was typed is there on the way back in")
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
  await page.getByPlaceholder("Message the bot").waitFor()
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

async function phoneSlides(page: Page) {
  const quiet = () =>
    page.waitForFunction(() =>
      document.getAnimations().every(
        (a) => a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY,
      ),
    )
  const depth = () =>
    page.evaluate(() => {
      const state: unknown = history.state
      if (!state || typeof state !== "object" || !("roveBack" in state)) return 0
      return typeof state.roveBack === "number" ? state.roveBack : 0
    })
  const pushes = () =>
    page.evaluate(
      () =>
        Reflect.get(window, "__pushes") as {
          depth: number
          running: string[]
          tab: string | null
          dialogs: number
          heading: string
          dialogHeading: string
        }[],
    )
  const watchGhosts = () =>
    page.evaluate(() => {
      const seen: boolean[] = []
      Reflect.set(window, "__ghostFrames", seen)
      const started = performance.now()
      const tick = () => {
        seen.push(document.querySelector(".overlay.is-leaving, .menu.is-leaving") !== null)
        if (performance.now() - started < 500) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  const ghosts = () => page.evaluate(() => (Reflect.get(window, "__ghostFrames") as boolean[]).some(Boolean))
  const uaBack = async () => {
    await page.evaluate(() => {
      const proto = PopStateEvent.prototype as PopStateEvent & { hasUAVisualTransition?: boolean }
      const had = Object.getOwnPropertyDescriptor(proto, "hasUAVisualTransition")
      Reflect.set(window, "__restoreUA", () => {
        if (had) Object.defineProperty(proto, "hasUAVisualTransition", had)
        else delete proto.hasUAVisualTransition
      })
      Object.defineProperty(proto, "hasUAVisualTransition", { configurable: true, get: () => true })
      history.back()
    })
  }
  const restoreUA = () =>
    page.evaluate(() => {
      ;(Reflect.get(window, "__restoreUA") as (() => void) | undefined)?.()
      Reflect.deleteProperty(window, "__restoreUA")
    })
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await quiet()
  await page.evaluate(() => {
    const pushes: unknown[] = []
    Reflect.set(window, "__pushes", pushes)
    const original = history.pushState.bind(history)
    history.pushState = ((state: unknown, unused: string, url?: string | URL | null) => {
      const rove = new Set(["push-in", "push-out", "sheet-in", "sheet-out", "rise-in", "sink-out", "fade-in", "fade-out", "menu-in", "pop-in", "pop-out"])
      const target = (a: Animation): Element | null => {
        const t = a.effect?.target
        return t instanceof Element ? t : null
      }
      const running = document
        .getAnimations()
        .filter((a) => {
          if (a.playState !== "running" || a.effect?.getTiming().iterations === Number.POSITIVE_INFINITY) return false
          const el = target(a)
          if (!el) return false
          if (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) return rove.has(a.animationName)
          return typeof CSSTransition !== "undefined" && a instanceof CSSTransition && el.matches("[data-tab-pill],[data-tab-pill] *,[data-phone-head],[data-bottom-bar],[data-bottom-bar] *")
        })
        .map((a) => (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation ? a.animationName : "transition"))
      const back = state && typeof state === "object" && "roveBack" in state && typeof state.roveBack === "number" ? state.roveBack : -1
      pushes.push({
        depth: back,
        running,
        tab: document.querySelector('[data-phone-tabs] [aria-current="page"]')?.getAttribute("data-tab") ?? null,
        dialogs: document.querySelectorAll("dialog[open]").length,
        heading: document.querySelector("main h1")?.textContent?.trim() ?? "",
        dialogHeading: document.querySelector("dialog[open] h1")?.textContent?.trim() ?? "",
      })
      return original(state, unused, url ?? undefined)
    }) as typeof history.pushState
  })
  expect(await depth()).toBe(0)
  await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
  await page.locator("main h1", { hasText: /^More$/ }).filter({ visible: true }).waitFor()
  await page.getByRole("button", { name: "Release board" }).filter({ visible: true }).first().waitFor()
  await page.locator('[data-more-row="mods"]').filter({ visible: true }).waitFor()
  await quiet()
  let made = await pushes()
  expect(made.length, "opening More pushed one history layer").toBe(1)
  expect(made[0].depth).toBe(1)
  expect(made[0].running, `Rove animations were running at the push: ${made[0].running.join(", ")}`).toEqual([])
  expect(made[0].tab, "the push happened before More replaced the sessions tab").toBe("sessions")
  expect(made[0].dialogs).toBe(0)
  await page.locator('[data-more-row="settings"]').tap()
  await page.locator("dialog h1", { hasText: "Settings" }).waitFor()
  await quiet()
  made = await pushes()
  expect(made.length, "opening Settings pushed one history layer").toBe(2)
  expect(made[1].depth).toBe(2)
  expect(made[1].running).toEqual([])
  expect(made[1].dialogs, "Settings pushed before its dialog was on screen").toBe(0)
  expect(made[1].heading).toBe("More")
  await page.locator('[data-section="about"]').tap()
  await page.locator("dialog h1", { hasText: "About" }).waitFor()
  await quiet()
  made = await pushes()
  expect(made.length, "opening About pushed one history layer").toBe(3)
  expect(made[2].depth).toBe(3)
  expect(made[2].running).toEqual([])
  expect(made[2].dialogs).toBe(1)
  expect(made[2].dialogHeading, "About pushed while the Settings list was on screen").toBe("Settings")
  expect(await depth()).toBe(3)
  await watchGhosts()
  await uaBack()
  await page.locator("dialog h1", { hasText: "Settings" }).waitFor()
  await quiet()
  await restoreUA()
  await page.waitForTimeout(550)
  expect(await ghosts(), "a system back played the app's leaving ghost").toBe(false)
  expect(await depth(), "one system back went back one layer").toBe(2)
  await watchGhosts()
  await uaBack()
  await page.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 0)
  await page.locator("main h1", { hasText: /^More$/ }).filter({ visible: true }).waitFor()
  await quiet()
  await restoreUA()
  await page.waitForTimeout(550)
  expect(await ghosts(), "closing Settings by system back left a ghost").toBe(false)
  expect(await page.locator(".overlay").count(), "the scrim stayed behind after a system back").toBe(0)
  expect(await depth(), "closing Settings went back one layer").toBe(1)
  await uaBack()
  await page.getByText("payments-api").first().waitFor()
  await quiet()
  await restoreUA()
  expect(await depth(), "Back from More returns to Sessions and the history is at 0").toBe(0)
  expect(await page.evaluate(() => document.querySelector('[data-phone-tabs] [aria-current="page"]')?.getAttribute("data-tab"))).toBe("sessions")
  await page.evaluate(() => {
    const seen = { ghost: false }
    Reflect.set(window, "__buttonBack", seen)
    const tick = () => {
      if (document.querySelector(".overlay.is-leaving")) seen.ghost = true
      if (seen.ghost) return
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.locator('[data-phone-tabs] [data-tab="more"]').tap()
  await page.locator("main h1", { hasText: /^More$/ }).filter({ visible: true }).waitFor()
  await quiet()
  await page.locator('[data-more-row="settings"]').tap()
  await page.locator("dialog h1", { hasText: "Settings" }).waitFor()
  await quiet()
  await page.locator("dialog [data-nav=back]").filter({ visible: true }).last().tap()
  await page.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 0)
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (Reflect.get(window, "__buttonBack") as { ghost: boolean }).ghost), "button back still plays the leaving ghost").toBe(true)
  await page.waitForFunction(() => {
    const state: unknown = history.state
    return Boolean(state && typeof state === "object" && "roveBack" in state && state.roveBack === 1)
  })
  await page.locator('[data-more-row="settings"]').tap()
  await page.locator("dialog h1", { hasText: "Settings" }).waitFor()
  await quiet()
  await watchGhosts()
  await page.evaluate(() => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    })
    const proto = PopStateEvent.prototype as PopStateEvent & { hasUAVisualTransition?: boolean }
    const had = Object.getOwnPropertyDescriptor(proto, "hasUAVisualTransition")
    Reflect.set(window, "__restoreUA", () => {
      if (had) Object.defineProperty(proto, "hasUAVisualTransition", had)
      else delete proto.hasUAVisualTransition
    })
    Object.defineProperty(proto, "hasUAVisualTransition", { configurable: true, get: () => false })
    const touch = new Event("touchstart", { bubbles: true })
    Object.defineProperty(touch, "touches", { value: [{ clientX: 2 }] })
    document.body.dispatchEvent(touch)
  })
  await page.evaluate(() => history.back())
  await page.waitForFunction(() => document.querySelectorAll("dialog[open]").length === 0)
  await page.locator("main h1", { hasText: /^More$/ }).filter({ visible: true }).waitFor()
  await quiet()
  await restoreUA()
  await page.evaluate(() => Reflect.deleteProperty(navigator, "userAgent"))
  await page.waitForTimeout(550)
  expect(await ghosts(), "a missing UA flag still suppresses the ghost at an iOS edge").toBe(false)
  expect(await page.locator(".overlay").count(), "the iOS edge fallback left no scrim").toBe(0)
  expect(await depth(), "the iOS edge fallback went back one layer").toBe(1)
  step("phone: each layer pushes once before it shows, a system back lands one layer without its own ghost, and button back keeps its animation")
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

let browser = tellCrashes(await engine.launch())
const errors: string[] = []
try {
  for (const [run, options] of [
    [desktop, { viewport: { width: 1280, height: 800 } }],
    [tooltip, { viewport: { width: 1280, height: 800 } }],
    [menuInPopover, { viewport: { width: 1280, height: 800 } }],
    [confirmInView, { viewport: { width: 1280, height: 480 } }],
    [phone, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [sheetPull, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => unsaved(page, origin), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => typedLineShows(page, origin), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => restoreStaysClear(page, origin), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => noticeClearsUntouchedComposer(page, origin), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => restoreStaysClearOnPhone(page, origin), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => noticePassesTheHeader(page, origin), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [confirmLast, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [phoneSlides, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [botSetup, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [issueSheet, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => sessionTitle(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => kanbanCard(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => archivedPick(page, origin).then(step), { viewport: { width: 1280, height: 800 } }],
    [(page: Page) => kanbanCardClick(page, origin).then(step), { viewport: { width: 1280, height: 800 } }],
    [(page: Page) => formsNameTheGap(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routineResultBlocks(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routineNoReport(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routineNoReport(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => routinePausedByHand(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routinePausedByHand(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => routineCreatedIsSelected(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routineCreatedIsSelected(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => routineRunSaysWhy(page, origin).then(step), { viewport: { width: 1440, height: 900 } }],
    [(page: Page) => routineRunSaysWhy(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [(page: Page) => formsNameTheGap(page, origin).then(step), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [gateLook, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    [newBotFoot, { viewport: { width: 390, height: 600 }, hasTouch: true, isMobile: true }],
  ] as const) {
    for (let again = true; ; again = false) {
      const dumping = dumpingNow()
      const context = await browser.newContext(options)
      const page = await context.newPage()
      page.on("pageerror", (e) => e.message !== "ResizeObserver loop completed with undelivered notifications." && errors.push(String(e)))
      try {
        await run(page)
      } catch (err) {
        const why = await whyStuck([page], dumping)
        if (!again || !why?.startsWith(BROWSER_CRASHED)) throw err
        console.log(`${why}; this part runs once more in a new browser`)
        await shut(browser)
        browser = tellCrashes(await engine.launch())
        continue
      }
      await context.close()
      break
    }
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  site.close()
}
