import type { Browser, BrowserContextOptions, Locator, Page } from "@playwright/test"
import { touching, whereStopped } from "./browser.ts"
import { step } from "./steps.ts"

const STEP_MS = 10_000

function stubClipboard(): void {
  const log: string[] = []
  Reflect.set(window, "__copied", log)
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (text: string) =>
        sessionStorage.getItem("copy.fail") ? Promise.reject(new Error("denied")) : (log.push(text), Promise.resolve()),
    },
  })
}

async function tickOf(button: Locator, press: () => Promise<void>): Promise<string> {
  const seen = await button.evaluateHandle((el) => {
    const ticks: string[] = []
    const began = performance.now()
    const note = () => ticks.push(`${el.hasAttribute("data-copied") ? "on" : "off"} at ${Math.round(performance.now() - began)} ms`)
    new MutationObserver(note).observe(el, { attributes: true, attributeFilter: ["data-copied"] })
    const pressed: string[] = []
    for (const type of ["pointerdown", "pointerup", "click"])
      document.addEventListener(
        type,
        (e) => {
          const at = e.target as Element
          const where = el.contains(at) ? "the button" : `${at.tagName.toLowerCase()}.${at.getAttribute("class")?.slice(0, 40)}`
          pressed.push(`${type} y=${Math.round((e as MouseEvent).clientY)} on ${where}, button at ${Math.round(el.getBoundingClientRect().y)}`)
        },
        true,
      )
    let was = ""
    const look = () => {
      const status = document.querySelector("[data-tp-part=live-status]")?.getBoundingClientRect().height
      const now = `y=${Math.round(el.getBoundingClientRect().y)} status=${status ?? "none"} focus=${document.activeElement?.tagName}`
      if (now !== was) pressed.push(`${Math.round(performance.now() - began)} ms ${now}`)
      was = now
      if (performance.now() - began < 10_000) requestAnimationFrame(look)
    }
    look()
    return { ticks, pressed, el }
  })
  await press()
  await button.page().waitForFunction(({ ticks }) => ticks.length > 0, seen).catch(() => {})
  return seen.evaluate(({ ticks, pressed, el }) =>
    ticks[0]?.startsWith("on")
      ? ""
      : `no tick (${ticks.join(", ") || "never changed"}, button ${el.isConnected ? "still there" : "replaced"}; ${pressed.join("; ") || "no press seen"})`,
  )
}

const copied = (page: Page) => page.evaluate(() => (Reflect.get(window, "__copied") as string[]).slice())

export async function messageCopy(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const shot = async (page: Page, name: string) => {
    if (!shots) return
    await page
      .waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY),
      )
      .catch(() => {})
    await page.screenshot({ path: `${shots}/${name}.png` })
  }
  const go = async (opts: BrowserContextOptions, query = "bots&rich") => {
    const context = await browser.newContext(opts)
    await context.addInitScript(stubClipboard)
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    await page.goto(`${origin}/demo.html?${query}`)
    return { context, page }
  }

  {
    const fail = (text: string) => failures.push(`group message copy at 1440: ${text}`)
    const { context, page } = await go({ viewport: { width: 1440, height: 900 } })
    try {
      await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().click()
      const row = page.locator('[data-group-chat] [data-msg="1.1"]')
      await row.hover()
      const parts = await row.locator("[data-msg-action]").evaluateAll((els) => els.map((e) => e.getAttribute("data-msg-action")))
      if (parts.join() !== "reply,copy,more") fail(`the row shows ${parts.join()} instead of reply,copy,more`)
      const look = await row.locator("[data-msg-action] svg").evaluateAll((els) =>
        els.map((e) => {
          const cs = getComputedStyle(e)
          return `${cs.color} ${e.getAttribute("stroke-width")} ${getComputedStyle(e.firstElementChild ?? e).vectorEffect}`
        }),
      )
      if (new Set(look).size !== 1) fail(`the icons differ: ${look.join(" | ")}`)
      const copy = row.locator('[data-msg-action="copy"]')
      await copy.hover()
      const hoverBg = await copy.evaluate((e) => getComputedStyle(e).backgroundColor)
      if (!/rgba\(0, 0, 0, 0\)|transparent/.test(hoverBg)) fail(`hovering copy paints a box (${hoverBg})`)
      await copy.dblclick()
      await page.locator('[data-group-chat] [data-msg="1.1"] [data-msg-action="copy"][data-copied]').waitFor()
      if ((await page.getByRole("button", { name: "Copy", exact: true }).count()) < 1)
        fail("while it shows the tick the button has no name")
      await shot(page, "group-copied")
      const text = await row.locator(".msg-tail").innerText()
      const got = await copied(page)
      if (got.length !== 2 || got.some((one) => one.trim() !== text.trim())) fail(`copied ${JSON.stringify(got)} for "${text}"`)
      const others = await page.locator("[data-copied]").count()
      if (others !== 1) fail(`${others} buttons show copied`)
      const t0 = Date.now()
      await page.locator('[data-msg="1.1"] [data-copied]').waitFor({ state: "detached", timeout: 3000 })
      const held = Date.now() - t0
      if (held < 1000) fail(`the tick went back after ${held}ms`)


      await page.locator('[data-group-chat] [data-msg="1.1"] [data-msg-action="reply"]').focus()
      const tab = process.platform === "darwin" && browser.browserType().name() === "webkit" ? "Alt+Tab" : "Tab"
      await page.keyboard.press(tab)
      await page.keyboard.press(tab)
      await page.keyboard.press("Enter")
      const more = await page.locator('[data-group-chat] [data-msg="1.1"] [data-msg-action="more"]').boundingBox()
      const sheet = await page.locator("[role=menu]").first().boundingBox()
      if (!more || !sheet || Math.abs(sheet.y - (more.y + more.height)) > 8 || Math.abs(sheet.x + sheet.width - (more.x + more.width)) > 8)
        fail(`Enter on More opened the menu at ${JSON.stringify(sheet)}, not under the button ${JSON.stringify(more)}`)
      if (!(await page.getByRole("menuitem", { name: "Thread" }).evaluate((e) => e === document.activeElement)))
        fail("Enter on More did not put focus on the first item")
      await shot(page, "group-more-keyboard")
      await page.keyboard.press("Escape")

      const code = page.locator('[data-group-chat] [data-msg="2.1"] [data-md-code]')
      await code.hover()
      const before = (await copied(page)).length
      await code.locator("[data-md-copy]").click()
      await code.locator("[data-md-copy][data-copied]").waitFor()
      const raw = (await copied(page))[before]
      if (raw !== "const now = Date.now()\nawait handleRefundWebhook(event, { now })")
        fail(`the code block copied ${JSON.stringify(raw)}`)
      const [pre, btn] = await Promise.all([code.locator("pre").boundingBox(), code.locator("[data-md-copy]").boundingBox()])
      if (pre && btn && btn.x < pre.x + pre.width) fail("the code copy button sits over the code")
      await shot(page, "group-code-copied")
      await row.hover()
      await copy.click()
      await page.locator('[data-msg="1.1"] [data-msg-action="copy"][data-copied]').waitFor()
      await page.evaluate(() => sessionStorage.setItem("copy.fail", "1"))
      await copy.click()
      await page.getByText("The browser refused the clipboard").first().waitFor()
      if ((await copy.getAttribute("data-copied")) !== null) fail("a failed copy right after a good one kept the tick")
      await shot(page, "group-copy-refused")
      await page.evaluate(() => sessionStorage.removeItem("copy.fail"))

      await row.hover()
      await row.locator('[data-msg-action="more"]').click()
      const items = await page.getByRole("menuitem").allInnerTexts()
      if (items.join() !== "Thread,Add to board,Hand off…") fail(`More lists ${items.join()}`)
      await shot(page, "group-more")
      await page.getByRole("menuitem", { name: "Thread" }).click()
      await page.locator('[data-group-thread="1.1"]').waitFor()

      const rich = page.locator('[data-group-chat] [data-msg="2.1"]')
      await page.evaluate(() =>
        window.addEventListener("contextmenu", (e) => Reflect.set(window, "__menuTaken", e.defaultPrevented), { once: true }),
      )
      await rich.locator("a[href]").first().click({ button: "right" })
      if (await page.evaluate(() => Reflect.get(window, "__menuTaken")))
        fail("right-clicking a link in a message took its menu over")
      await page.keyboard.press("Escape")
    } catch (err) {
      fail(whereStopped(err))
    }
    await context.close()
    step()
  }

  {
    const fail = (text: string) => failures.push(`group message on a 390 phone: ${text}`)
    const { context, page } = await go({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    try {
      await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().tap()
      const row = page.locator('[data-group-chat] [data-msg="1.1"]')
      const body = row.locator(".msg-tail")
      await body.waitFor()
      await body.scrollIntoViewIfNeeded()
      await page.waitForFunction(
        (el) => {
          const r = (el as Element).getBoundingClientRect()
          return r.top >= 0 && r.bottom <= innerHeight
        },
        await body.elementHandle(),
      )
      const box = await body.boundingBox()
      if (!box) throw new Error("no message body")
      const touch = await touching(page)
      await touch("touchStart", { x: box.x + 20, y: box.y + box.height / 2 })
      await page.waitForTimeout(900)
      await touch("touchEnd")
      if (await page.getByRole("menuitem").count()) fail("a long press on the words opened the menu")
      await page.evaluate(() => getSelection()?.removeAllRanges())
      await body.tap()
      const parts = await row.locator("[data-msg-action]").evaluateAll((els) => els.map((e) => e.getAttribute("data-msg-action")))
      if (parts.join() !== "reply,copy,more") fail(`a tapped message shows ${parts.join()}`)
      await row.locator('[data-msg-action="more"]').tap()
      const items = await page.getByRole("menuitem").allInnerTexts()
      if (items.join() !== "Thread,Add to board,Hand off…") fail(`More lists ${items.join()}`)
      await shot(page, "phone-more")
      await page.getByRole("button", { name: "Cancel", exact: true }).tap()
      await page.getByRole("menuitem").first().waitFor({ state: "detached" })
      await row.locator('[data-msg-action="copy"]').tap()
      const got = await copied(page)
      if (got[0]?.trim() !== (await body.innerText()).trim()) fail(`Copy copied ${JSON.stringify(got)}`)
    } catch (err) {
      fail(whereStopped(err))
    }
    await context.close()
    step()
  }

  {
    const fail = (text: string) => failures.push(`copy with reduced motion: ${text}`)
    const { context, page } = await go({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })
    try {
      await page.getByRole("button", { name: "Release planning" }).filter({ visible: true }).first().click()
      const row = page.locator('[data-group-chat] [data-msg="1.1"]')
      await row.hover()
      const copy = row.locator('[data-msg-action="copy"]')
      for (let i = 0; i < 5; i++) await copy.click()
      await row.locator('[data-msg-action="copy"][data-copied]').waitFor()
      const moving = await copy.evaluate((e) => e.getAnimations({ subtree: true }).length)
      if (moving) fail(`${moving} animations ran on the button`)
      if ((await copied(page)).length !== 5) fail(`five clicks copied ${(await copied(page)).length} times`)
      await row.locator("[data-copied]").waitFor({ state: "detached", timeout: 3000 })
    } catch (err) {
      fail(whereStopped(err))
    }
    await context.close()
    step()
  }

  {
    const fail = (text: string) => failures.push(`single bot reply copy: ${text}`)
    const { context, page } = await go({ viewport: { width: 1440, height: 900 } })
    try {
      await page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first().click()
      const entry = page.locator('[data-tp-part="transcript"] [data-tp-part="entry"]:has([data-tp-part="entry-copy"])').last()
      await entry.hover()
      const copy = entry.locator('[data-tp-part="entry-copy"]')
      const missing = await tickOf(copy, () => copy.click())
      if (missing) fail(missing)
      await shot(page, "single-copied")
      if ((await copied(page)).length !== 1) fail("nothing reached the clipboard")
    } catch (err) {
      fail(whereStopped(err))
    }
    await context.close()
    step()
  }

  for (const phone of [false, true])
    for (const [chat, query, row, act] of [
      ["Alfred", "bots&rich", '[data-tp-part="transcript"] [data-tp-part="entry"]:has([data-tp-part="entry-copy"])', '[data-tp-part="entry-copy"]'],
      ["Launch archive", "bots&archive", "[data-group-chat] [data-msg]", '[data-msg-action="copy"]'],
    ] as const) {
      const fail = (text: string) => failures.push(`the end of ${chat} on ${phone ? "a phone" : "desktop"}: ${text}`)
      const { context, page } = await go(
        phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } },
        query,
      )
      try {
        await page.getByRole("button", { name: chat }).filter({ visible: true }).first().click()
        const last = page.locator(row).last()
        await last.waitFor()
        await last.evaluate((el) => {
          let list = el.parentElement as HTMLElement
          while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement as HTMLElement
          Reflect.set(window, "__list", list)
          list.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }))
          list.scrollTop -= 1200
        })
        const latest = page.getByRole("button", { name: "Latest", exact: true }).filter({ visible: true })
        await latest.waitFor()
        await shot(page, `end-${chat === "Alfred" ? "bot" : "group"}-${phone ? 390 : 1440}`)
        const seen = await last.evaluate(async (el) => {
          const list = Reflect.get(window, "__list") as HTMLElement
          list.scrollTop = list.scrollHeight
          const ys: number[] = []
          const steps: string[] = []
          const began = performance.now()
          const look = () => {
            const { y, height } = el.getBoundingClientRect()
            const rows = list.firstElementChild?.getBoundingClientRect().height
            if (ys.at(-1) !== y)
              steps.push(
                `${Math.round(performance.now() - began)} ms y ${y.toFixed(2)} height ${height.toFixed(2)} scrolled ${list.scrollTop} of ${list.scrollHeight - list.clientHeight} rows ${rows?.toFixed(2)} under ${getComputedStyle(list).paddingBottom}`,
              )
            ys.push(y)
          }
          look()
          while (performance.now() - began < 500) {
            await new Promise(requestAnimationFrame)
            look()
          }
          return { moved: Math.max(...ys) - Math.min(...ys), left: list.scrollHeight - list.clientHeight - list.scrollTop, steps }
        })
        if (seen.moved > 1.01) fail(`the last message moved ${seen.moved.toFixed(1)}px after the chat reached its end: ${seen.steps.join("; ")}`)
        if (seen.left > 1) fail(`the chat rests ${seen.left}px above its end`)
        if (await latest.count()) fail("the button to the latest message is still there")
        if (phone) await last.tap({ position: { x: 20, y: 8 } })
        else await last.hover()
        await last.locator(act).last().click()
        if ((await copied(page)).length !== 1) fail("Copy copied nothing")
      } catch (err) {
        fail(String(err).split("\n")[0] ?? "failed")
      }
      await context.close()
      step()
    }
  return failures
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const { openWebSite } = await import("./web-site.ts")
  const site = await openWebSite(process.env.ROVE_URL)
  const browser = await engine.launch()
  const failures = await messageCopy(browser, site.origin, process.env.ROVE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
