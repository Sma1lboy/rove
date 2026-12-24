import type { Browser } from "@playwright/test"

const STEP_MS = 10_000

export async function groupPull(browser: Browser, origin: string): Promise<string[]> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  page.setDefaultTimeout(STEP_MS)
  const failures: string[] = []
  try {
    await page.goto(`${origin}/demo.html?bots&rich`)
    await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().tap()
    const chat = page.locator("[data-group-chat] [data-quote-to]").filter({ visible: true })
    const last = chat.locator("[data-msg]").last()
    await last.waitFor()
    const below = () => chat.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))
    const frame = () =>
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const grow = () =>
      last
        .locator(".msg-tail")
        .evaluate((el) => el.append(Object.assign(document.createElement("p"), { textContent: "one more line" })))
    await page.waitForFunction(
      (el) => el && el.scrollHeight - el.scrollTop - el.clientHeight < 1,
      await chat.elementHandle(),
    )
    await grow()
    await frame()
    if ((await below()) > 1)
      failures.push(`group chat on a 390 phone: new text at the end is ${await below()}px out of view`)
    const cdp = await context.newCDPSession(page)
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] })
    await touch("touchStart", 350)
    for (let y = 356; y <= 470; y += 6) {
      await touch("touchMove", y)
      await frame()
      await grow()
      await frame()
    }
    const before = await chat.evaluate((el) => el.scrollTop)
    await touch("touchEnd")
    await grow()
    await frame()
    const after = await chat.evaluate((el) => el.scrollTop)
    if ((await below()) < 300 || after > before + 1)
      failures.push(
        `group chat on a 390 phone: pulling up while a bot writes went back down (${before} to ${after}, ${await below()}px from the end)`,
      )
    await page
      .locator("[data-group-chat]")
      .getByRole("button", { name: /latest/i })
      .filter({ visible: true })
      .first()
      .tap()
    await page.waitForFunction(
      (el) => el && el.scrollHeight - el.scrollTop - el.clientHeight < 1,
      await chat.elementHandle(),
    )
    await grow()
    await frame()
    if ((await below()) > 1)
      failures.push("group chat on a 390 phone: after going back to the latest message, new text is not followed")
    const reflow = (change: "shorter, then longer" | "scrollbar up, then longer") =>
      chat.evaluate(async (el, change) => {
        const tail = [...el.querySelectorAll(".msg-tail")].at(-1) as HTMLElement
        const block = (height: number) => {
          const added = Object.assign(document.createElement("div"), { textContent: "a drawing" })
          added.style.height = `${height}px`
          tail.append(added)
          return added
        }
        const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        const first = block(300)
        await frames()
        if (change === "shorter, then longer") {
          first.remove()
          const end = el.scrollHeight - el.clientHeight
          block(500)
          el.scrollTop = end
        } else {
          el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", buttons: 1 }))
          el.scrollTop -= 200
          block(200)
        }
        await frames()
        el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }))
      }, change)
    const latest = async () => {
      await page
        .locator("[data-group-chat]")
        .getByRole("button", { name: /latest/i })
        .filter({ visible: true })
        .first()
        .tap()
      await page.waitForFunction(
        (el) => el && el.scrollHeight - el.scrollTop - el.clientHeight < 1,
        await chat.elementHandle(),
      )
    }
    await reflow("shorter, then longer")
    if ((await below()) > 1) {
      failures.push(
        `group chat on a 390 phone: a message that got shorter and then longer left the newest one ${await below()}px out of view`,
      )
      await latest()
    }
    await reflow("scrollbar up, then longer")
    if ((await below()) < 350)
      failures.push(
        `group chat on a 390 phone: dragging the scrollbar up while a bot writes went back down (${await below()}px from the end)`,
      )
    else await latest()
    await chat.evaluate((el) => {
      ;(el as HTMLElement).tabIndex = -1
      ;(el as HTMLElement).focus()
    })
    await last.locator(".msg-tail").evaluate((el) => {
      const more = setInterval(() => el.append(Object.assign(document.createElement("p"), { textContent: "more" })), 5)
      setTimeout(() => clearInterval(more), 600)
    })
    await page.keyboard.press("PageUp")
    await page.waitForTimeout(800)
    if ((await below()) < 300)
      failures.push(
        `group chat on a 390 phone: PageUp while a bot writes went back down (${await below()}px from the end)`,
      )
    else await latest()
    const old = chat.locator("[data-msg]").first()
    const found = await old.evaluate(async (el) => {
      const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (node) =>
        (node.textContent ?? "").trim().length > 15 && node.parentElement?.closest("p") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
      )
      const text = (words.nextNode()?.textContent ?? "").trim()
      const tail = [...document.querySelectorAll("[data-group-chat] .msg-tail")].at(-1)
      tail?.append(Object.assign(document.createElement("p"), { textContent: "one more line" }))
      const find = Reflect.get(window, "find") as (text: string, exact: boolean, back: boolean, wrap: boolean) => boolean
      const hit = text !== "" && find.call(window, text, false, true, true)
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      return hit && el.contains(getSelection()?.anchorNode ?? null)
    })
    if (!found) failures.push("group chat on a 390 phone: the browser's find did not reach the first message, nothing was tested")
    else if ((await below()) < 400)
      failures.push(
        `group chat on a 390 phone: finding an older message while a bot writes went back down (${await below()}px from the end)`,
      )
    else await latest()
    const box = page.locator("[data-group-chat] [data-bot] textarea")
    await box.fill("a line\n".repeat(6))
    await frame()
    await box.evaluate((el) => Promise.all(el.getAnimations().map((grow) => grow.finished)))
    await frame()
    if ((await below()) > 1)
      failures.push(`group chat on a 390 phone: a taller message box covers ${await below()}px of the newest message`)
  } catch (err) {
    failures.push(`group chat on a 390 phone: ${String(err).split("\n")[0]}`)
  }
  await context.close()
  return failures
}
