import { type Locator, type Page } from "@playwright/test"
import { expect } from "./steps.ts"

const step = (name: string) => console.log(`ok  ${name}`)
const settled = (el: Locator) =>
  el.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)))

const lineRoom = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const field = document.activeElement as HTMLTextAreaElement
    const style = getComputedStyle(field)
    const copy = document.createElement("div")
    for (const name of ["font", "letter-spacing", "padding", "border", "box-sizing", "overflow-wrap"])
      copy.style.setProperty(name, style.getPropertyValue(name))
    Object.assign(copy.style, {
      position: "fixed",
      top: "0",
      width: `${field.offsetWidth}px`,
      whiteSpace: "pre-wrap",
      visibility: "hidden",
    })
    const mark = document.createElement("span")
    mark.textContent = "|"
    copy.append(field.value.slice(0, field.selectionStart), mark)
    document.body.append(copy)
    const at = mark.getBoundingClientRect()
    copy.remove()
    const box = field.getBoundingClientRect()
    const form = field.closest(".dialog-body") as HTMLElement
    const bar = (form.querySelector(".actions") as HTMLElement).getBoundingClientRect()
    const top = box.top + at.top - field.scrollTop
    const bottom = top + at.height
    return {
      below: Math.min(bar.top, box.bottom) - bottom,
      above: top - Math.max(form.getBoundingClientRect().top, box.top),
      bar: window.innerHeight - bar.bottom,
    }
  })

export async function typedLineShows(page: Page, origin: string) {
  for (const [place, button] of [
    ["kanban", "New issue"],
    ["routines", "New routine"],
  ] as const) {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${origin}/demo.html?bots&archive`)
    await page.locator('[data-tab="more"]').tap()
    await page.locator(`[data-more-row="${place}"]`).tap()
    await page.getByRole("button", { name: button }).last().tap()
    const field = page.locator("dialog textarea")
    await field.tap()
    await page.setViewportSize({ width: 390, height: 508 })
    await expect(page.locator("html[data-keyboard]")).toHaveCount(1)
    await field.evaluate((node) =>
      Promise.all((node.closest("dialog") as HTMLElement).getAnimations().map((a) => a.finished)),
    )
    const type = async (text: string) => {
      await page.keyboard.type(text)
      const room = await lineRoom(page)
      expect(Math.min(room.below, room.above, room.bar), `${button}: ${text} ${JSON.stringify(room)}`).toBeGreaterThan(-1)
    }
    for (let i = 1; i <= 40; i++) await type(`line ${i}\n`)
    await type("last")
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowUp")
    for (let i = 1; i <= 3; i++) await type(`middle ${i}\n`)
  }
  step("phone: with the keyboard up, the line being typed stays above the buttons at the end and in the middle")
}

export async function unsaved(page: Page, origin: string) {
  await page.goto(`${origin}/gallery.html`)
  await page.addStyleTag({ content: "::-webkit-scrollbar{display:none}" })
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
  const screen = await page.evaluate(() => [visualViewport?.width, visualViewport?.height])
  expect([box?.x, box?.width, (box?.y ?? 0) + (box?.height ?? 0)]).toEqual([0, ...screen])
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

const notices = (page: Page) => page.locator("[data-sonner-toast][data-removed=false]")

const frontNotice = (page: Page) => notices(page).and(page.locator("[data-front=true]"))

async function noticeAtRest(page: Page) {
  const pill = frontNotice(page).locator("[data-pill-toast]")
  let last = ""
  await expect
    .poll(
      async () => {
        const was = last
        last = JSON.stringify(await pill.boundingBox())
        return last === was
      },
      { intervals: [300] },
    )
    .toBe(true)
}

async function onlyThePillTakesPresses(page: Page) {
  const front = frontNotice(page)
  await noticeAtRest(page)
  const hit = await front.evaluate((row) => {
    const pill = (row.querySelector("[data-pill-toast]") as HTMLElement).getBoundingClientRect()
    const whole = row.getBoundingClientRect()
    const isNotice = (x: number) => document.elementFromPoint(x, pill.top + pill.height / 2)?.closest("[data-sonner-toast]") === row
    return { room: pill.left - whole.left, beside: isNotice((whole.left + pill.left) / 2), pill: isNotice(pill.left + 20) }
  })
  expect(hit.room).toBeGreaterThan(8)
  expect({ beside: hit.beside, pill: hit.pill }).toEqual({ beside: false, pill: true })
}

async function swipeAway(page: Page, dx: number, dy: number) {
  const words = frontNotice(page).locator("[data-pill-toast] > span").first()
  await noticeAtRest(page)
  const before = await notices(page).count()
  const box = await words.boundingBox()
  if (!box) throw new Error("no notice to swipe")
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y + (dy * i) / 5)
  await page.mouse.up()
  await expect(notices(page)).toHaveCount(before - 1, { timeout: 1_000 })
}

export async function restoreStaysClear(page: Page, origin: string) {
  page.setDefaultTimeout(15_000)
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("Alfred", { exact: true }).filter({ visible: true }).first().click()
  await page.getByRole("button", { name: "Bot", exact: true }).click()
  const file = page.locator('[data-tp-part="bot-file"]').filter({ hasText: "MEMORY.md" })
  for (const action of ["Edit MEMORY.md", "Have the bot change MEMORY.md"]) {
    await file.getByRole("button", { name: action, exact: true }).click()
    await file.getByRole("textbox").fill("Send the weekly report")
    await file.getByRole("button", { name: "Cancel", exact: true }).click()
  }
  await frontNotice(page).locator("[data-pill-toast]").hover()
  await expect(notices(page).last()).toHaveAttribute("data-expanded", "true")
  await page.getByRole("button", { name: "Restore", exact: true }).last().click()
  await expect(file.getByRole("textbox")).toHaveValue("Send the weekly report")
  await file.getByRole("button", { name: "Cancel", exact: true }).click()
  await onlyThePillTakesPresses(page)
  await swipeAway(page, 160, 0)
  step("desktop: a Restore notice leaves the next form's Cancel free to press, still works, and swipes away; the space beside it takes no presses")
}

export async function restoreStaysClearOnPhone(page: Page, origin: string) {
  page.setDefaultTimeout(15_000)
  await page.goto(`${origin}/demo.html?bots&archive`)
  const asWideAsOnLinux = "[data-pill-toast]{letter-spacing:0.4px}"
  await page.addStyleTag({ content: asWideAsOnLinux })
  await page.locator('[data-tab="more"]').tap()
  await page.locator('[data-more-row="routines"]').tap()
  const dialog = page.locator(".overlay:not(.is-leaving) > dialog")
  const open = async () => {
    await page.getByRole("button", { name: "New routine" }).last().tap()
    await settled(dialog)
  }
  await open()
  await dialog.locator("textarea").fill("Read the failed runs")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).tap()
  await onlyThePillTakesPresses(page)
  await open()
  await dialog.getByRole("button", { name: "Close", exact: true }).tap()
  await open()
  await noticeAtRest(page)
  await page.getByRole("button", { name: "Restore", exact: true }).tap()
  await expect(dialog.locator("textarea")).toHaveValue("Read the failed runs")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).tap()
  await swipeAway(page, 0, -120)
  step("phone: a Restore notice leaves the sheet's Close free to press, still works over it, and swipes away; the space beside it takes no presses")
}

export async function noticeClearsUntouchedComposer(page: Page, origin: string) {
  page.setDefaultTimeout(15_000)
  await page.addInitScript(() => {
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options) {
      if (!this.matches("textarea")) focus.call(this, options)
    }
  })
  await page.goto(`${origin}/demo.html`)
  await page.getByRole("button", { name: "New session" }).first().click()
  const covered = () =>
    page.evaluate(() => {
      const pill = document.querySelector("[data-pill-toast]")?.getBoundingClientRect()
      if (!pill) return ["no notice on the page"]
      const form = [...document.querySelectorAll("textarea")].find((el) => el.offsetWidth > 4)?.closest("form")
      const buttons = [...(form?.querySelectorAll("button") ?? [])].filter((el) => el.offsetWidth > 0)
      if (!buttons.some((el) => el.type === "submit")) return ["no Send on the page"]
      return buttons
        .filter((el) => {
          const at = el.getBoundingClientRect()
          return at.left < pill.right && at.right > pill.left && at.top < pill.bottom && at.bottom > pill.top
        })
        .map((el) => el.textContent || el.title || el.ariaLabel)
    })
  await page.locator("textarea").filter({ visible: true }).first().waitFor()
  const raise = (where = "") =>
    page.evaluate(async ([path, where]) => {
      const ui = await import(path)
      ui.toast(`Session rows now start with the engine's icon. Change it in Settings → Appearance.${where}`, "info", undefined, 20_000)
    }, ["/src/ui.ts", where] as const)
  await raise()
  for (const width of [1440, 700]) {
    await page.setViewportSize({ width, height: 900 })
    await noticeAtRest(page)
    await expect.poll(covered, { message: `buttons under a notice at ${width}`, timeout: 1_500 }).toEqual([])
  }
  step("desktop: a notice leaves every button of the new session form free on a page whose text field was never focused")
  const text = page.locator("textarea").filter({ visible: true }).first()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator("main.workspace section").first().waitFor({ state: "attached" })
  await text.click()
  for (const [width, height] of [[1440, 900], [1024, 600]] as const) {
    await text.fill("")
    await page.setViewportSize({ width, height })
    await raise(` ${width}`)
    for (const line of Array.from({ length: 5 }, (_, i) => `${i} ${"what the person writes ".repeat(5)}`)) {
      await page.keyboard.insertText(`${line}\n`)
      await noticeAtRest(page)
      await expect.poll(() => onTheBox(page), { message: `the notice on the message box at ${width}x${height}`, timeout: 1_500 }).toBe(0)
    }
    await expect(text).toBeFocused()
  }
  step("desktop: a notice stays off the message box while the person's text makes it grow")
}

const onTheBox = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const field = [...document.querySelectorAll("textarea")].find((el) => el.offsetWidth > 4 && el.checkVisibility())
    let box: HTMLElement | null | undefined = field
    while (box && getComputedStyle(box).borderTopWidth === "0px") box = box.parentElement
    const pill = document.querySelector("[data-front=true] [data-pill-toast]")?.getBoundingClientRect()
    if (!box || !pill) return -1
    const at = box.getBoundingClientRect()
    const across = Math.min(at.right, pill.right) - Math.max(at.left, pill.left)
    return across > 0 ? Math.max(0, Math.round(Math.min(at.bottom, pill.bottom) - Math.max(at.top, pill.top))) : 0
  })

export async function noticePassesTheHeader(page: Page, origin: string) {
  page.setDefaultTimeout(15_000)
  await page.goto(`${origin}/demo.html?bots`)
  await page.getByText("payments-api").first().waitFor()
  await page.getByText("Verify refund webhook signatures").first().tap()
  const views = page.locator('[data-nav="view"]').filter({ visible: true }).first()
  await views.waitFor()
  await page.waitForTimeout(500)
  const raise = () =>
    page.evaluate(async (path) => {
      const ui = await import(path)
      ui.toast("phone-a.ts isn't saved. Edit it here again to get your text back.", "error", undefined, 20_000)
    }, "/src/ui.ts")
  const watch = () =>
    page.evaluate(() => {
      const seen = { slid: 0, blocked: [] as string[], done: false }
      Reflect.set(window, "__header", seen)
      const buttons = ["back", "view"].map((kind) => [...document.querySelectorAll(`[data-nav="${kind}"]`)].find((el) => el.getClientRects().length > 0) as HTMLElement)
      const giveUp = performance.now() + 5_000
      let until = giveUp
      const look = () => {
        const pill = document.querySelector("[data-pill-toast]")?.getBoundingClientRect()
        if (pill && until === giveUp) until = performance.now() + 900
        for (const button of buttons) {
          const { left, top, width, height } = button.getBoundingClientRect()
          const [x, y] = [left + width / 2, top + height / 2]
          if (pill && pill.left < x && pill.right > x && pill.top < y && pill.bottom > y) seen.slid++
          if (!button.contains(document.elementFromPoint(x, y))) seen.blocked.push(`${button.dataset.nav} by a notice at ${Math.round(pill?.top ?? 0)}`)
        }
        if (performance.now() < until) requestAnimationFrame(look)
        else seen.done = true
      }
      requestAnimationFrame(look)
    })
  const blocked = async (when: string) => {
    await page.waitForFunction(() => (Reflect.get(window, "__header") as { done: boolean }).done)
    const seen = await page.evaluate(() => Reflect.get(window, "__header") as { slid: number; blocked: string[] })
    expect(seen.slid, `the notice never passed the header ${when}`).toBeGreaterThan(0)
    expect(seen.blocked, `header buttons blocked ${when}`).toEqual([])
  }
  await watch()
  await raise()
  await blocked("while a notice came in")
  await noticeAtRest(page)
  await watch()
  await frontNotice(page).locator("[data-pill-toast]").click()
  await blocked("while a notice left")
  step("phone: a notice sliding over the header on its way in or out leaves Back and Views free to press")
}
