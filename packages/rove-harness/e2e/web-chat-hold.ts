import type { Browser, Locator, Page } from "@playwright/test"
import { whereStopped } from "./browser.ts"
import { step } from "./steps.ts"

const STEP_MS = 10_000
const HOLD_MS = 700
const QUOTE = "[data-quote-selection]"
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

const holdThenSelectLikeIos = (el: Locator, select: boolean) =>
  el.evaluate(
    async (node, [ms, select]) => {
      node.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }))
      node.scrollIntoView({ block: "center" })
      const box = node.getBoundingClientRect()
      const at = { clientX: box.x + Math.min(20, box.width / 2), clientY: box.y + Math.min(10, box.height / 2) }
      const send = (type: string) =>
        node.dispatchEvent(new PointerEvent(type, { ...at, bubbles: true, pointerType: "touch", isPrimary: true }))
      send("pointerdown")
      await new Promise((done) => setTimeout(done, ms as number))
      if (select) {
        const range = document.createRange()
        range.selectNodeContents(node)
        getSelection()?.removeAllRanges()
        getSelection()?.addRange(range)
      }
      send("pointerup")
    },
    [HOLD_MS, select] as const,
  )
const selectionNow = () => {
  const sel = getSelection()
  const node = sel?.anchorNode
  const at = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null
  const list = (node instanceof Element ? node : node?.parentElement)?.closest("[data-quote-to]")
  const over = [...document.querySelectorAll('[role="menu"], dialog[open], .overlay, [aria-haspopup][aria-expanded="true"]')]
    .filter((el) => el.getClientRects().length)
    .map((el) => `${el.tagName}.${el.getAttribute("role") ?? ""}`)
  return `selected ${JSON.stringify(sel?.toString().slice(0, 40))} at ${at && Math.round(at.top)} to ${at && Math.round(at.bottom)}, chat ${list ? `scrolled ${Math.round(list.scrollTop)} of ${list.scrollHeight - list.clientHeight}` : "not found"}, covered by ${over.join() || "nothing"}, focus ${document.activeElement?.tagName}, box ${JSON.stringify(document.querySelector("textarea")?.value.slice(0, 40))}`
}
const press = (el: Locator) => el.evaluate((node) => (node as HTMLElement).click())
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "")
const quote = (page: Page, on: boolean) => page.locator(`${QUOTE}[data-open="${on}"]`).waitFor({ state: "attached" })
const items = (page: Page) => page.getByRole("menuitem")
const open = (page: Page, row: string) =>
  page.getByRole("button", { name: row }).filter({ visible: true }).first().click()

export async function chatHold(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const run = async (
    name: string,
    phone: boolean,
    query: string,
    body: (page: Page, fail: (text: string) => void) => Promise<void>,
  ) => {
    const fail = (text: string) => failures.push(`hold a message, ${name}: ${text}`)
    const context = await browser.newContext(phone ? PHONE : { viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    try {
      await page.goto(`${origin}/demo.html?${query}`)
      await body(page, fail)
    } catch (err) {
      fail(`${whereStopped(err)}; ${await page.evaluate(selectionNow).catch(() => "page gone")}`)
    }
    await context.close()
    step()
  }
  const holdsWords = async (page: Page, fail: (text: string) => void, where: string, words: Locator, area: Locator) => {
    await holdThenSelectLikeIos(words, true)
    await page.waitForTimeout(300)
    if (await items(page).count()) {
      fail(`${where}: a menu opened over the selection`)
      await page.getByRole("button", { name: "Cancel", exact: true }).click()
      await items(page).first().waitFor({ state: "detached" })
      return
    }
    await quote(page, true)
    if (shots && where === "a reply") {
      await page.waitForTimeout(200)
      await page.screenshot({ path: `${shots}/hold-phone.png` })
    }
    const first = (await selected(page)).trim().split("\n")[0]
    await page.locator(QUOTE).tap()
    await quote(page, false)
    await page.waitForFunction((el) => (el as HTMLTextAreaElement).value !== "", await area.elementHandle()).catch(() => {})
    if (!(await area.inputValue()).includes(`> ${first}`)) fail(`${where}: Quote put ${JSON.stringify(await area.inputValue())} in the box`)
    await area.fill("")
  }
  const coveredBy = async (page: Page, fail: (text: string) => void, what: string, words: Locator, opener: Locator) => {
    await holdThenSelectLikeIos(words, true)
    await quote(page, true)
    await press(opener)
    await page.locator("dialog[open]").last().waitFor()
    await quote(page, false).catch(() => fail(`Quote stays over ${what}`))
    if (await selected(page)) fail(`the selection stays under ${what}`)
  }

  await run("bot on a 390 phone", true, "bots&rich", async (page, fail) => {
    const row = page.getByRole("button", { name: "Alfred" }).filter({ visible: true }).first()
    await row.waitFor()
    await holdThenSelectLikeIos(row, false)
    await items(page)
      .first()
      .waitFor({ timeout: 2000 })
      .catch(() => fail("holding a row of the list opened no menu"))
    await page.reload()
    await open(page, "Alfred")
    const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const area = chat.locator("textarea")
    const theirs = chat.locator('[data-tp-part="entry"][data-role="assistant"]:has([data-tp-part="entry-copy"])').last()
    const mine = chat.locator('[data-tp-part="entry"][data-role="user"]').last()
    const words = theirs.locator('[data-tp-part="entry-text"] p').first()
    await words.waitFor()
    await holdsWords(page, fail, "a reply", words, area)
    await holdsWords(page, fail, "my own message", mine.locator('[data-tp-part="entry-text"] p').first(), area)
    for (const [who, entry] of [
      ["a reply", theirs],
      ["my own message", mine],
    ] as const) {
      const said = (await entry.locator('[data-tp-part="entry-text"] p').first().innerText()).trim().split("\n")[0] ?? ""
      const names = await entry
        .locator('[data-tp-part="entry-head"] button:visible')
        .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))
      if (names.join() !== "Copy,Quote in reply,Remember this") {
        fail(`under ${who} the buttons are ${names.join()}`)
        continue
      }
      const remember = entry.locator('[data-tp-part="entry-remember"]')
      await remember.scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await remember.tap()
      await page.waitForFunction((el) => (el as HTMLTextAreaElement).value !== "", await area.elementHandle()).catch(() => {})
      if (!(await area.inputValue()).startsWith(`Remember: ${said}`))
        fail(`Remember this, under ${who}, put ${JSON.stringify(await area.inputValue())} in the box`)
      await area.fill("")
    }
    await coveredBy(page, fail, "a dialog", words, chat.locator('[aria-haspopup="menu"]').filter({ visible: true }).first())
  })

  await run("group on a 390 phone", true, "bots&rich", async (page, fail) => {
    await open(page, "Release planning")
    const group = page.locator("[data-group-chat] [data-bot]")
    const words = group.locator('[data-msg="2.2"] .msg-tail p')
    await words.waitFor()
    await holdsWords(page, fail, "a group reply", words, group.locator("textarea"))
    const more = group.locator('[data-msg="1.1"] [data-msg-action="more"]')
    await coveredBy(page, fail, "a message's More", words, more)
    await page.getByRole("menuitem", { name: "Thread" }).click()
    const thread = page.locator('[data-group-thread="1.1"]')
    const reply = thread.locator("[data-msg] .msg-tail p").first()
    await reply.waitFor()
    await holdsWords(page, fail, "in a thread", reply, thread.locator("textarea"))
    await coveredBy(page, fail, "More in a thread", reply, thread.locator('[data-msg-action="more"]').first())
  })

  const rightClickSelectsAWord = browser.browserType().name() === "webkit"
  if (!rightClickSelectsAWord)
    await run("on desktop", false, "bots&rich", async (page, fail) => {
    const lists = async (where: string, el: Locator, want: string) => {
      await el.click({ button: "right" })
      await items(page).first().waitFor({ timeout: 2000 }).catch(() => {})
      const got = (await items(page).allInnerTexts()).join()
      if (got !== want) fail(`right-clicking ${where} lists ${got}`)
      await page.keyboard.press("Escape")
    }
    await open(page, "Alfred")
    const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const words = chat.locator('[data-role="assistant"] [data-tp-part="entry-text"] p').last()
    await words.waitFor()
    await lists("a reply", words, "Copy,Quote in reply,Remember this")
    await lists(
      "my own message",
      chat.locator('[data-role="user"] [data-tp-part="entry-text"] p').last(),
      "Copy,Quote in reply,Remember this",
    )
    if (await chat.locator('[data-tp-part="entry-remember"]:visible').count()) fail("the phone's Remember this shows")
    await open(page, "Release planning")
    await lists(
      "a group message",
      page.locator('[data-group-chat] [data-msg="2.2"] .msg-tail p'),
      "Reply,Copy,Thread,Add to board,Hand off…",
    )
  })
  return failures
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const { openWebSite } = await import("./web-site.ts")
  const site = await openWebSite(process.env.ROVE_URL)
  const browser = await engine.launch()
  const failures = await chatHold(browser, site.origin, process.env.ROVE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
