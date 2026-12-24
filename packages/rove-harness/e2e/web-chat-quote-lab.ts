import type { Browser, Locator, Page } from "@playwright/test"

const STEP_MS = 10_000
const QUOTE = "[data-quote-selection]"

const sweep = async (page: Page, from: Locator, to: Locator, end = 0.6) => {
  const a = await from.boundingBox()
  const b = await to.boundingBox()
  if (!a || !b) throw new Error("nothing to select")
  await page.mouse.move(a.x + 2, a.y + 8)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * end, b.y + b.height - 8, { steps: 6 })
  await page.mouse.up()
}
const centre = (el: Locator) => el.evaluate((node) => node.scrollIntoView({ block: "center" }))
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "")
const asQuote = (text: string) =>
  text
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n")

export async function chatQuote(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const run = async (name: string, phone: boolean, query: string, body: (page: Page, fail: (text: string) => void) => Promise<void>) => {
    const fail = (text: string) => failures.push(`quote a selection, ${name}: ${text}`)
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    try {
      await page.goto(`${origin}/demo.html?${query}`)
      await body(page, fail)
    } catch (err) {
      const state = await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>("[data-quote-selection]")
        const box = el?.getBoundingClientRect()
        return { open: el?.dataset.open, shown: el ? getComputedStyle(el).visibility + " " + getComputedStyle(el).opacity : null, box: box && [box.x, box.y, box.width, box.height], selection: getSelection()?.toString(), seen: Reflect.get(window, "__quoteSeen") }
      }).catch(String)
      const at = String((err as Error).stack).split("\n").filter((l) => l.includes("web-chat-quote")).slice(0, 3).join(" ")
      fail(`${String(err).split("\n").slice(0, 6).join(" ")} AT ${at} STATE ${JSON.stringify(state)}`)
      await page.screenshot({ path: `${process.env.ROVE_DOCS_SHOTS}/quote-${Date.now()}.png` }).catch(() => {})
    }
    await context.close()
  }
  const open = (page: Page, row: string) => page.getByRole("button", { name: row }).filter({ visible: true }).first().click()
  const button = async (page: Page, on: boolean) => {
    await page.locator(`${QUOTE}[data-open="${on}"]`).waitFor({ state: "attached" })
    if (!on) await page.locator(QUOTE).waitFor({ state: "hidden" })
  }
  const field = async (area: Locator) => {
    const read = () =>
      area.evaluate((el) => {
        const box = el as HTMLTextAreaElement
        return { text: box.value, ready: document.activeElement === box && box.selectionStart === box.value.length }
      })
    const until = Date.now() + 2000
    let now = await read()
    while (!now.ready && Date.now() < until) now = await read()
    return now
  }
  const live = (page: Page, text: string, settled = "", working = true) =>
    page.evaluate(
      (l) =>
        Reflect.get(window, "__roveDemo").push("live.update", {
          taskId: "B-MOMO",
          tabId: "tab-1",
          live: { tool: null, ask: null, error: null, compacting: false, mode: "default", ...l },
        }),
      { text, settled, working },
    )

  await run("group on desktop", false, "bots&rich", async (page, fail) => {
    await open(page, "Release planning")
    const group = page.locator("[data-group-chat] [data-bot]")
    const area = group.locator("textarea")
    const said = group.locator('[data-msg="2.2"] .msg-tail p')
    await said.waitFor()
    await area.fill("Before that:")
    await sweep(page, said, said)
    await button(page, true)
    const one = await selected(page)
    if (shots) {
      await page.waitForTimeout(200)
      await page.screenshot({ path: `${shots}/quote-desktop.png` })
    }
    await page.locator(QUOTE).click()
    await button(page, false)
    let now = await field(area)
    if (now.text !== `Before that:\n\n${asQuote(one)}\n\n` || !now.ready) fail(`the draft became ${JSON.stringify(now)}`)

    await page.keyboard.type("Why?")
    const code = group.locator('[data-msg="2.1"] pre')
    await centre(code)
    await sweep(page, code, code)
    await button(page, true)
    const two = await selected(page)
    await page.locator(QUOTE).click()
    await button(page, false)
    now = await field(area)
    if (!two.includes("\n") || now.text !== `Before that:\n\n${asQuote(one)}\n\nWhy?\n\n${asQuote(two)}\n\n`)
      fail(`a second quote, from code, made ${JSON.stringify(now.text)}`)

    const above = group.locator('[data-msg="2.1"] .msg-tail p').first()
    await centre(above)
    await sweep(page, above, said, 0.9)
    await button(page, true)
    const both = await selected(page)
    if (both.indexOf("clock fix") === -1 || both.indexOf("On it") < both.indexOf("clock fix"))
      fail(`two messages selected as ${JSON.stringify(both)}`)
    await page.evaluate(() =>
      window.addEventListener("keydown", (e) => Reflect.set(window, "__escLeft", !e.defaultPrevented), { once: true }),
    )
    await page.keyboard.press("Escape")
    await button(page, false)
    if (await page.evaluate(() => Reflect.get(window, "__escLeft"))) fail("Esc went on to the page, where it stops a running reply")
    if ((await selected(page)) !== both) fail("Esc dropped the selection along with the button")

    await sweep(page, area, area)
    await page.waitForTimeout(200)
    if ((await page.locator(`${QUOTE}[data-open="true"]`).count()) > 0) fail("it offers to quote the message box")

    await group.locator('[data-msg="1.1"]').hover()
    await group.locator('[data-msg="1.1"] [data-msg-action="more"]').click()
    await page.getByRole("menuitem", { name: "Thread" }).click()
    const thread = page.locator('[data-group-thread="1.1"]')
    const reply = thread.locator("[data-msg] .msg-tail p").first()
    await reply.waitFor()
    await sweep(page, reply, reply)
    await button(page, true)
    const inside = await selected(page)
    await page.locator(QUOTE).click()
    if ((await field(thread.locator("textarea"))).text !== `${asQuote(inside)}\n\n`) fail("the thread's box did not get the quote")
  })

  await run("while a bot replies", false, "bots&long=30", async (page, fail) => {
    await open(page, "Yuzu")
    const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const thread = chat.locator('[data-tp-part="transcript-thread"]')
    await thread.getByText("Turn 30 done").waitFor()
    let text = "The first line of this reply is long enough to select from.\n\nThen"
    const line = thread.locator('[data-tp-part="live-text"] p').first()
    for (let i = 0; i < 40 && !(await line.count()); i++) {
      await live(page, text)
      await page.waitForTimeout(100)
    }
    await line.getByText("select from.").waitFor()
    await page.waitForFunction(() => /Then/.test(document.querySelector('[data-tp-part="live-text"]')?.textContent ?? ""))
    await sweep(page, line, line)
    await button(page, true)
    const words = await selected(page)
    await page.evaluate((sel) => {
      const el = document.querySelector<HTMLElement>(sel)
      const seen: string[] = []
      Reflect.set(window, "__quoteSeen", seen)
      if (el) new MutationObserver(() => seen.push(el.dataset.open ?? "")).observe(el, { attributeFilter: ["data-open"] })
    }, QUOTE)
    for (let i = 0; i < 20; i++) {
      text += i % 5 ? ` word ${i}` : `\n\nPart ${i}`
      await live(page, text)
      await page.waitForTimeout(50)
    }
    if ((await selected(page)) !== words) fail(`the selection went from ${JSON.stringify(words)} to ${JSON.stringify(await selected(page))}`)
    await live(page, "", text)
    await page.waitForTimeout(200)
    if ((await selected(page)) !== words) fail("the selection was lost when a part of the reply ended")
    await page.evaluate((t) => Reflect.get(window, "__roveDemo").say("assistant", t), text)
    await page.waitForFunction(() => !document.querySelector('[data-tp-part="live-text"]'))
    await page.waitForTimeout(200)
    if ((await selected(page)) !== words) fail("the selection was lost when the reply was saved")
    const flashes = await page.evaluate(() => Reflect.get(window, "__quoteSeen") as string[])
    if (flashes.length) fail(`the button flashed: ${flashes.join()}`)

    await thread.evaluate((el) => el.scrollTo(0, 0))
    await button(page, false)
    const shown = page.locator(`${QUOTE}[data-open="true"]`)
    for (let i = 0; i < 40 && !(await shown.count()); i++) {
      await thread.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      await page.waitForTimeout(100)
    }
    await button(page, true)

    await thread.getByText("word 19").waitFor()
    await page.waitForTimeout(500)
    const mine = thread.locator('[data-role="user"] [data-tp-part="entry-text"] p').last()
    await mine.scrollIntoViewIfNeeded()
    await thread.evaluate((el) => {
      const seen: string[] = []
      Reflect.set(window, "__quoteDrawn", seen)
      new MutationObserver((all) => {
        for (const m of all) seen.push(`${m.type} ${m.attributeName ?? ""} ${(m.target as Element).outerHTML?.slice(0, 80) ?? ""}`)
      }).observe(el, { subtree: true, childList: true, characterData: true, attributes: true })
    })
    await sweep(page, mine, mine)
    await button(page, true)
    const drawn = await page.evaluate(() => Reflect.get(window, "__quoteDrawn") as string[])
    if (drawn.length) fail(`selecting drew the chat again: ${drawn.slice(0, 3).join(" | ")}`)
    const own = await selected(page)
    await page.locator(QUOTE).click()
    await button(page, false)
    const now = await field(chat.locator("textarea"))
    if (now.text !== `${asQuote(own)}\n\n` || !now.ready) fail(`quoting my own message made ${JSON.stringify(now)}`)

    await sweep(page, mine, mine)
    await button(page, true)
    await page.mouse.click(700, 60)
    await button(page, false)
  })

  await run("on a 390 phone", true, "bots&rich", async (page, fail) => {
    await open(page, "Release planning")
    const group = page.locator("[data-group-chat] [data-bot]")
    const said = group.locator('[data-msg="2.2"] .msg-tail p')
    await said.waitFor()
    await said.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    })
    await button(page, true)
    await page.waitForTimeout(200)
    const [words, box] = await Promise.all([said.boundingBox(), page.locator(QUOTE).boundingBox()])
    if (!words || !box || box.height < 44 || box.x < 0 || box.x + box.width > 390) fail(`the button is at ${JSON.stringify(box)}`)
    else if (box.y < words.y + words.height + 80) fail("the button sits under iOS's own Copy bar")
    if (shots) await page.screenshot({ path: `${shots}/quote-phone.png` })
    await page.locator(QUOTE).tap()
    await button(page, false)
    const now = await field(group.locator("textarea"))
    if (now.text !== "> On it.\n\n" || !now.ready) fail(`the draft became ${JSON.stringify(now)}`)
  })
  return failures
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const browser = await engine.launch()
  const failures = await chatQuote(browser, process.env.ROVE_URL ?? "http://localhost:5741", process.env.ROVE_SHOTS)
  await browser.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
