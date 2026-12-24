import { type CDPSession, type Page, chromium, devices, webkit } from "@playwright/test"
import { TEXT, saved, settleTo } from "./rich/page.ts"
import { openWebSite } from "./web-site.ts"

const safari = process.argv.includes("webkit")
const site = await openWebSite(process.env.ROVE_RICH_EDITOR_URL)
const browser = await (safari ? webkit : chromium).launch()
const failures: string[] = []
const notes: string[] = []
let steps = 0

type Parts = { before: string; selected: string; after: string; whole: string }
const parts = (page: Page): Promise<Parts> =>
  page.evaluate((root) => {
    const dom = document.querySelector(root) as HTMLElement
    const clean = (text: string) => text.replace(/\u00a0/g, " ").replace(/[\u200b\ufeff]/g, "")
    const all = document.createRange()
    all.selectNodeContents(dom)
    const sel = getSelection()
    if (!sel?.rangeCount) throw new Error("nothing is selected")
    const now = sel.getRangeAt(0)
    const head = all.cloneRange()
    head.setEnd(now.startContainer, now.startOffset)
    const tail = all.cloneRange()
    tail.setStart(now.endContainer, now.endOffset)
    return {
      before: clean(head.toString()),
      selected: clean(now.toString()),
      after: clean(tail.toString()),
      whole: clean(all.toString()),
    }
  }, TEXT)

const removed = (was: string, now: string): string => {
  let a = 0
  while (a < was.length && was[a] === now[a]) a++
  let b = 0
  while (b < was.length - a && b < now.length - a && was.at(-1 - b) === now.at(-1 - b)) b++
  return was.slice(a, was.length - b)
}
const letters = (text: string) => text.replace(/\[[ xX]\]/g, "").replace(/[^\p{L}]/gu, "")
const onlyThat = (was: string, now: string, gone: string, put: string): boolean => {
  const [a, b, cut, add] = [was, now, gone, put].map(letters)
  if (b.length !== a.length - cut.length + add.length) return false
  for (let i = 0; i + cut.length <= a.length; i++)
    if (a.startsWith(cut, i) && a.slice(0, i) + add + a.slice(i + cut.length) === b) return true
  return false
}

async function walk(phone: boolean) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    hasTouch: phone,
    isMobile: phone,
    ...(safari && phone ? { userAgent: devices["iPhone 15"].userAgent } : {}),
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  if (safari && phone)
    await page.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "iPhone" }))
  const cdp: CDPSession | null = safari ? null : await context.newCDPSession(page)
  const where = `${safari ? "webkit" : "chromium"} ${phone ? "phone" : "desktop"}`
  const mod = safari && phone ? "Meta" : "ControlOrMeta"
  const open = async () => {
    await page.goto(`${site.origin}/gallery.html`)
    await page.locator(TEXT).waitFor({ timeout: 60_000 })
    await page.locator("[data-rich-tile]").scrollIntoViewIfNeeded()
  }
  const select = (from: string, to: string, end: "after" | "next") =>
    page.evaluate(
      ([root, from, to, end]) => {
        const dom = document.querySelector(root as string) as HTMLElement
        const nodes: Text[] = []
        const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) nodes.push(n as Text)
        const block = (n: Node) => (n.parentElement as Element).closest("p,h1,h2,h3,li,td,th,pre") as Element
        const a = nodes.find((n) => n.data.includes(from as string))
        const b = nodes.find((n) => n.data.includes(to as string))
        if (!a || !b) throw new Error(`no text ${from} or ${to}`)
        const first = nodes.find((n) => block(n) === block(a)) as Text
        const last = nodes.filter((n) => block(n) === block(b)).at(-1) as Text
        const next = nodes[nodes.indexOf(last) + 1]
        a.parentElement?.scrollIntoView({ block: "center" })
        dom.focus()
        if (end === "next") getSelection()?.setBaseAndExtent(first, 0, next, 0)
        else getSelection()?.setBaseAndExtent(first, 0, last, last.data.length)
      },
      [TEXT, from, to, end] as const,
    )
  const caret = async (words: string) => {
    await select(words, words, "after")
    await page.evaluate(() => getSelection()?.collapseToEnd())
    await page.waitForTimeout(60)
  }
  const twoLines = async () => {
    await caret("Release plan")
    await page.keyboard.press("Enter")
    await page.keyboard.type("two lines")
    await page.waitForTimeout(1300)
  }
  const selections: Record<string, { setup?: () => Promise<void>; pick: () => Promise<unknown> }> = {
    "line, by keys": {
      setup: twoLines,
      pick: async () => {
        await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowLeft" : "Home")
        await page.keyboard.press("Shift+ArrowDown")
      },
    },
    "end of line into the next, by keys": { setup: twoLines, pick: () => page.keyboard.press("Shift+ArrowDown") },
    "paragraph": { pick: () => select("Ship the", "Ship the", "after") },
    "paragraph up to the next block": { pick: () => select("Ship the", "Ship the", "next") },
    "heading up to the next block": { pick: () => select("Release plan", "Release plan", "next") },
    "task item": { pick: () => select("Round trip every", "Round trip every", "after") },
    "list item up to the next": { pick: () => select("on a phone", "on a phone", "next") },
    "two list items": { pick: () => select("Round trip every", "Try it with", "after") },
    "quote": { pick: () => select("Nothing merges", "Nothing merges", "after") },
  }
  if (!phone)
    selections["paragraph, triple click"] = {
      pick: () => page.locator(`${TEXT} p`).filter({ hasText: "Ship the" }).first().click({ clickCount: 3, position: { x: 30, y: 8 } }),
    }
  const paste = () =>
    page.evaluate((root) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/plain", "zqpasted")
      document
        .querySelector(root)
        ?.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
    }, TEXT)
  const compose = async () => {
    if (!cdp) return page.keyboard.insertText("你好")
    for (const text of ["n", "ni", "ni'hao"]) {
      await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length })
      await page.waitForTimeout(80)
    }
    await cdp.send("Input.insertText", { text: "你好" })
  }
  const actions: Record<string, { put: string; act: () => Promise<unknown> }> = {
    Enter: { put: "", act: () => page.keyboard.press("Enter") },
    Backspace: { put: "", act: () => page.keyboard.press("Backspace") },
    "delete without a key": { put: "", act: () => page.evaluate(() => document.execCommand("delete")) },
    typing: { put: "zq", act: () => page.keyboard.type("zq") },
    paste: { put: "zqpasted", act: paste },
    [cdp ? "Chinese input" : "Chinese text, no composing"]: { put: "你好", act: compose },
  }

  const step = async (picked: string, name: string, slip = false): Promise<string | null> => {
    const one = selections[picked]
    await one.setup?.()
    const file = await saved(page)
    await one.pick()
    const was = await parts(page)
    if (slip) await select("Before the release", "Before the release", "after")
    await actions[name].act()
    await page.waitForTimeout(150)
    const now = await parts(page)
    await page.waitForTimeout(1300)
    const written = await saved(page)
    const { put } = actions[name]
    const right = now.whole === was.before + put + was.after
    const fileRight = onlyThat(file, written, was.selected, put)
    const gone = right ? was.selected : removed(was.whole, now.whole)
    const same = was.selected.length > 0 && right && fileRight
    steps++
    console.log(
      `${same ? "same " : "DIFF "} ${where} | ${picked} | ${name}\n      selected ${JSON.stringify(was.selected)}\n      deleted  ${JSON.stringify(gone)}${fileRight ? "" : `\n      file lost ${JSON.stringify(removed(file, written))}`}`,
    )
    let back = false
    for (let i = 0; i < 8 && !back; i++) {
      await page.keyboard.press(`${mod}+z`)
      back = await settleTo(page, file, 1300)
    }
    if (!back) notes.push(`${where} | ${picked} | ${name}: undo did not bring the file back`)
    if (!back || one.setup) await open()
    return same ? null : `${where} | ${picked} | ${name}: selected and deleted differ`
  }

  await open()
  const caught = await step("paragraph", "Backspace", true)
  if (!caught) failures.push(`${where}: the check did not notice a wrong deletion`)
  else console.log(`      (that DIFF was made on purpose, to see that the check notices one)`)
  await open()
  for (const picked of Object.keys(selections))
    for (const name of Object.keys(actions)) {
      const wrong = await step(picked, name).catch(async (err) => {
        await open()
        return `${where} | ${picked} | ${name}: ${String(err).slice(0, 300)}`
      })
      if (wrong) failures.push(wrong)
    }
  await context.close()
}

try {
  for (const phone of [false, true]) await walk(phone)
} finally {
  await browser.close()
  site.close()
}
for (const note of notes) console.log(`NOTE ${note}`)
console.log(`TOTAL ${steps} steps, ${failures.length} wrong`)
for (const failure of failures) console.log(`WRONG ${failure}`)
process.exit(failures.length ? 1 : 0)
