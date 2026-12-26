import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { isChromium, skipped } from "./browser.ts"
import { PHONE, WIDE, browser, check, dir, docMenu, editor, home, list, mode, noteButton, onDisk, open, pick, quoteButton, rich, select, shoot, text, toggleMarkdown, until, visit, walk } from "./docs/stand.ts"
import { hold } from "./files/late-code.ts"
import { cutNotes } from "./files/note-fit.ts"
import { api } from "./tour/seed.ts"

const conflict = (page: Page) => page.locator("[data-text-conflict]").filter({ visible: true })
const act = (page: Page, name: string) => conflict(page).getByRole("button", { name, exact: true }).click()
const typedIn = (taskId: string) =>
  JSON.stringify(api(home, ["read-output", "--task-id", taskId, "--source", "terminal"])).replace(/","|\\n|\s/g, "")
const quoted = (taskId: string, name: string) =>
  typedIn(taskId).split(`${name}:3>Shipthelimiterfirst.`).length - 1
const topLine = (page: Page) =>
  editor(page).evaluate((el) => {
    const top = (el.closest(".cm-scroller") as Element).getBoundingClientRect().top
    const line = [...el.querySelectorAll(".cm-line")].find((row) => row.getBoundingClientRect().bottom > top + 1) as Element
    return { text: line.textContent, off: Math.round(line.getBoundingClientRect().top - top) }
  })
const end = async (page: Page) => {
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
}
const quoteBlock = async (page: Page, words: string) => {
  await select(page, words)
  await quoteButton(page).click()
}

async function clash(page: Page, mine: string, theirs: string): Promise<void> {
  await end(page)
  await page.keyboard.type(mine)
  await writeFile(join(dir, "plan.md"), theirs)
  await conflict(page).waitFor()
  await Bun.sleep(1200)
  check("unsaved text and a change on disk: nothing is overwritten", (await onDisk("plan.md")) === theirs)
}

async function desktop(context: BrowserContext, A: string, B: string): Promise<void> {
  const one = await visit(context, A)
  await list(one).getByRole("button", { name: "New document" }).click()
  await one.getByRole("dialog").locator("input").fill("plan")
  await one.getByRole("dialog").getByRole("button", { name: "Create" }).click()
  await editor(one).waitFor()
  await editor(one).click()
  await one.keyboard.type("# Plan\n\nShip the limiter first.\n\n")
  if (isChromium(one)) {
    const cdp = await context.newCDPSession(one)
    await cdp.send("Input.imeSetComposition", { text: "xian", selectionStart: 4, selectionEnd: 4 })
    await Bun.sleep(1200)
  } else skipped("a pause half-way through Chinese input", "only Chromium lets a walk compose text")
  await one.keyboard.insertText("先做限流，再改登录。")
  const first = "# Plan\n\nShip the limiter first.\n\n先做限流，再改登录。"
  check("typing saves by itself, Chinese input included", await until(async () => (await onDisk("plan.md")) === first), await onDisk("plan.md"))

  const two = await visit(await browser.newContext({ viewport: { width: 1440, height: 900 } }), B)
  await open(two, "plan.md")
  await text(two).getByText("Ship the limiter first.").waitFor()
  check("a session in another worktree opens the same document", true)
  const head = await list(two).getByRole("button", { name: "Project docs" }).evaluate((el) => {
    const [arrow, title] = [...el.children].map((one) => one.getBoundingClientRect())
    return { arrow: arrow?.bottom, title: title?.top, cut: (el.lastElementChild as Element).scrollWidth > (el.lastElementChild as Element).clientWidth }
  })
  check("beside an open document the section's arrow and title share a line", Number(head.arrow) > Number(head.title) && !head.cut, head)
  await shoot(two, "docs-head-desktop")
  await end(one)
  await one.keyboard.type("\n\nWritten by A.")
  await text(two).getByText("Written by A.").waitFor()
  check("what one session writes shows in the other without a reload", true)

  const long = `${first}\n\n${Array.from({ length: 200 }, (_, i) => `Line ${i} of a long document.`).join("\n\n")}`
  await writeFile(join(dir, "plan.md"), long)
  await text(two).getByText("Line 199 of").waitFor()
  await text(two).evaluate((el) => el.scrollTo(0, 2000))
  const typed = editor(one)
  await typed.evaluate((el) => el.closest(".cm-scroller")?.scrollTo(0, 2000))
  await Bun.sleep(300)
  const was = await topLine(one)
  await writeFile(join(dir, "plan.md"), `${long}\n\nAdded by an agent.`)
  await text(two).getByText("Added by an agent.").waitFor()
  check("a change on disk keeps the reader's place", (await text(two).evaluate((el) => el.scrollTop)) === 2000)
  await Bun.sleep(2500)
  const is = await topLine(one)
  check("a change on disk keeps the editor's place", is.text === was.text && Math.abs(is.off - was.off) <= 2, { was, is })

  await writeFile(join(dir, "plan.md"), first)
  await until(async () => (await typed.innerText()).includes("Line 5") === false)
  await clash(one, " mine", "theirs 1")
  await shoot(one, "docs-conflict-desktop")
  await act(one, "Compare")
  const dialog = one.getByRole("dialog")
  await dialog.getByText("theirs 1").waitFor()
  check("Compare shows both versions", (await dialog.innerText()).includes("mine"))
  await shoot(one, "docs-compare-desktop")
  await one.keyboard.press("Escape")
  await act(one, "Keep my edits")
  await Bun.sleep(1200)
  check("Keep my edits writes nothing yet", (await onDisk("plan.md")) === "theirs 1")
  await one.keyboard.type("")
  await end(one)
  await one.keyboard.type("!")
  check("and the next edit replaces the version on disk", await until(async () => (await onDisk("plan.md")) === `${first} mine!`), await onDisk("plan.md"))
  await clash(one, " again", "theirs 2")
  await act(one, "Overwrite")
  check("Overwrite saves this text", await until(async () => (await onDisk("plan.md")) === `${first} mine! again`))
  await clash(one, " third", "theirs 3")
  await act(one, "Reload from disk")
  await editor(one).getByText("theirs 3").waitFor()
  await one.getByRole("button", { name: "Undo", exact: true }).click()
  await conflict(one).waitFor()
  check("Undo after a reload brings the text back with its question", (await editor(one).innerText()).includes("third"))
  await act(one, "Reload from disk")
  await writeFile(join(dir, "plan.md"), first)
  await editor(one).getByText("先做限流").waitFor()

  await mode(one, "View")
  await quoteBlock(one, "Ship the limiter")
  check("Quote in the rendered view reaches the message box", await until(async () => quoted(A, "plan.md") === 1), { count: quoted(A, "plan.md"), typed: typedIn(A).slice(-900) })
  await shoot(one, "docs-view-desktop")
  await mode(one, "Edit")
  await editor(one).getByText("Ship the limiter").click({ clickCount: 3 })
  await quoteButton(one).click()
  check("Quote in the editor adds a second passage", await until(async () => quoted(A, "plan.md") >= 2), { count: quoted(A, "plan.md"), typed: typedIn(A).slice(-900) })
  await editor(one).click()
  await one.keyboard.press("ControlOrMeta+f")
  await one.locator("[data-source-find] input[name='search']").click()
  await one.keyboard.press("ControlOrMeta+a")
  await one.keyboard.type("redirect")
  check("find that matches nothing marks nothing", (await one.locator(".cm-searchMatch").count()) === 0)
  await one.keyboard.press("ControlOrMeta+a")
  await one.keyboard.type("limiter")
  check("find works inside the document", await until(async () => (await one.locator(".cm-searchMatch").count()) === 1))
  await shoot(one, "docs-edit-desktop")
  await one.keyboard.press("Escape")

  await one.reload()
  await pick(one, A)
  await editor(one).getByText("先做限流").waitFor()
  check("a reload opens the same document again", true)

  await docMenu(one, "Rename…")
  await one.getByRole("dialog").locator("input").fill("roadmap")
  await one.getByRole("dialog").getByRole("button", { name: "Rename" }).click()
  await one.locator("[data-doc='roadmap.md']").waitFor()
  check("a renamed document stays open", (await onDisk("roadmap.md")) === first && (await onDisk("plan.md")) === null)
  await docMenu(one, "Delete")
  check("Delete takes it out of the folder", await until(async () => (await onDisk("roadmap.md")) === null))
  await one.getByRole("button", { name: "Undo", exact: true }).click()
  check("Undo brings it back", await until(async () => (await onDisk("roadmap.md")) === first))
}

async function late(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "late.md"), "# Plan\n\nShip the limiter first.")
  const page = await visit(context, A, true)
  await open(page, "late.md")
  await text(page).getByText("Ship the limiter first.").waitFor()
  const again = async (code: RegExp) => {
    const release = await hold(page, code)
    await page.reload()
    const more = page.locator("[data-nav='browser-menu']").filter({ visible: true }).first()
    const row = page.locator(`[data-row='${A}']`).filter({ visible: true }).first()
    await row.or(more).first().waitFor()
    if (!(await more.isVisible())) await row.click()
    await more.waitFor()
    return { release, more }
  }
  const menu = await again(/\/assets\/lazy-panels-[\w-]+\.js/)
  await menu.more.click()
  menu.release()
  check("late: a menu asked for before the document is in has the document's actions", await until(async () => (await page.getByText("Rename…").count()) > 0))
  const quote = await again(/\/assets\/lazy-overlays-[\w-]+\.js/)
  await text(page).getByText("Ship the limiter first.").waitFor()
  await select(page, "Ship the limiter")
  await Bun.sleep(500)
  quote.release()
  check("late: text selected before the quote button is in gets it", await until(() => page.locator("[data-quote-selection][data-open='true']").isVisible()))
}

async function phone(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "roadmap.md"), "# Plan\n\nShip the limiter first.\n\n先做限流，再改登录。")
  const page = await visit(context, A, true)
  await list(page).getByRole("button", { name: "roadmap.md" }).waitFor()
  await Bun.sleep(600)
  await shoot(page, "docs-list-phone")
  await open(page, "roadmap.md")
  await text(page).getByText("Ship the limiter first.").waitFor()
  await Bun.sleep(400)
  await shoot(page, "docs-view-phone")
  await quoteBlock(page, "Ship the limiter")
  check("phone: Quote says where the text went", await until(async () => (await page.getByText("Added to the message box").count()) > 0))
  await mode(page, "Edit")
  await editor(page).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" From the phone.")
  check("phone: an edit is saved", await until(async () => (await onDisk("roadmap.md"))?.endsWith("From the phone.") === true))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check("phone: nothing is wider than the screen", wide <= 0, wide)
  await Bun.sleep(400)
  await shoot(page, "docs-edit-phone")
  await page.getByRole("button", { name: "More", exact: true }).filter({ visible: true }).click()
  check("phone: the page menu has the document's actions", await until(async () => (await page.getByText("Rename…").count()) > 0))
  await Bun.sleep(400)
  await shoot(page, "docs-menu-phone")
  await page.getByText("Views", { exact: true }).filter({ visible: true }).click()
  await page.getByText("Terminal", { exact: true }).filter({ visible: true }).click()
  const boxes = () => page.locator("[data-composer] textarea").filter({ visible: true }).evaluateAll((all) => all.map((el) => (el as HTMLTextAreaElement).value).join("\n"))
  const there = async () => (await boxes()).includes("roadmap.md:3\n> Ship the limiter first.") || quoted(A, "roadmap.md") === 1
  check("phone: the quote waits where the person types", await until(there), { box: await boxes(), typed: typedIn(A).slice(-300) })
  await Bun.sleep(400)
  await shoot(page, "docs-quoted-phone")
}

async function narrow(context: BrowserContext, A: string): Promise<void> {
  await writeFile(join(dir, "narrow.md"), "# Plan\n\nShip the limiter first.\n")
  const page = await visit(context, A, true)
  await open(page, "narrow.md")
  await quoteBlock(page, "Ship the limiter")
  check("narrow window with a mouse: the quote reaches the session", await until(async () => quoted(A, "narrow.md") === 1), typedIn(A).slice(-300))
}

async function notes(context: BrowserContext, A: string, widths: readonly number[]): Promise<void> {
  const name = `kept-${widths[0]}.md`
  await writeFile(join(dir, name), "one")
  const page = await visit(context, A, true)
  await open(page, name)
  await mode(page, "Edit")
  await end(page)
  await page.keyboard.type(" mine")
  await writeFile(join(dir, name), "theirs")
  await conflict(page).waitFor()
  await act(page, "Keep my edits")
  const cut = await cutNotes(page, "held", widths)
  check(`${widths.join(" and ")} wide: the note about edits that were kept is shown in full`, cut.length === 0, cut)
  await shoot(page, `docs-kept-${widths[0]}`)
}

async function formatted(context: BrowserContext, A: string, small: boolean): Promise<void> {
  const where = small ? "phone" : "desktop"
  const first = "---\nowner: web\n---\n\nPlan\n====\n\n*   Ship the limiter first.\n*   Then the login.\n\n\n<b>raw</b> stays\n\nSee [next](next.md)."
  await writeFile(join(dir, "formatted.md"), first)
  await writeFile(join(dir, "next.md"), "# Next\n")
  const page = await visit(context, A, small, false)
  await open(page, "formatted.md")
  await mode(page, "Edit")
  await rich(page).getByText("Then the login.").click()
  await page.keyboard.press("End")
  await page.keyboard.type(" OK")
  const typed = first.replace("the login.", "the login. OK")
  check(`${where}: formatted editing is the default and changes only what was typed`, await until(async () => (await onDisk("formatted.md")) === typed), await onDisk("formatted.md"))
  await Bun.sleep(400)
  await shoot(page, `docs-rich-${where}`)
  await writeFile(join(dir, "formatted.md"), typed.replace("Plan\n====", "Plan two\n========"))
  await rich(page).getByText("Plan two").waitFor()
  await page.keyboard.type("!")
  check(`${where}: typing goes on after an agent's change`, await until(async () => (await onDisk("formatted.md")) === typed.replace("Plan\n====", "Plan two\n========").replace("OK", "OK!")), await onDisk("formatted.md"))
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  check(`${where}: nothing is wider than the screen`, wide <= 0, wide)
  if (!small) {
    await rich(page).getByText("Ship the limiter").click({ clickCount: 3 })
    await quoteButton(page).click()
    check("a quote from formatted text names its line in the file", await until(async () => typedIn(A).includes("formatted.md:8>")), typedIn(A).slice(-300))
    await rich(page).getByText("next", { exact: true }).click({ modifiers: ["ControlOrMeta"] })
    await page.locator("[data-doc='next.md']").waitFor()
    check("a link to another document opens it", true)
    await open(page, "formatted.md").catch(() => page.goBack())
  }
  await toggleMarkdown(page)
  await editor(page).waitFor()
  check(`${where}: the Markdown button shows the source`, true)
}

const longestFrame = (page: Page, ms: number): Promise<number> =>
  page.evaluate(
    (ms) =>
      new Promise<number>((done) => {
        const start = performance.now()
        let [last, worst] = [start, 0]
        const tick = () => {
          const now = performance.now()
          worst = Math.max(worst, now - last)
          last = now
          if (now - start < ms) requestAnimationFrame(tick)
          else done(worst)
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )

async function large(context: BrowserContext, A: string): Promise<void> {
  await context.addInitScript(() => {
    if (window !== top) return
    const w = window as any
    w.tt = []
    const note = (n: string, t: number) => { const d = performance.now() - t; if (d > 25 && w.tt.length < 400) w.tt.push([n, Math.round(t), Math.round(d)]) }
    w.__note = note
    const wrap = (n: string, f: any) => typeof f !== "function" ? f : function (this: any, ...a: any[]) { const t = performance.now(); try { return f.apply(this, a) } finally { note(n + ":" + String(f).replace(/\s+/g, " ").slice(0, 60), t) } }
    const st = window.setTimeout; w.setTimeout = (f: any, ms: any, ...a: any[]) => st(wrap("timeout" + (ms ?? 0), f), ms, ...a)
    const raf = window.requestAnimationFrame; w.requestAnimationFrame = (f: any) => raf.call(window, wrap("raf", f))
    const RO = window.ResizeObserver; w.ResizeObserver = class extends RO { constructor(f: any) { super(wrap("resize", f)) } }
    const MO = window.MutationObserver; w.MutationObserver = class extends MO { constructor(f: any) { super(wrap("mutation", f)) } }
    const IO = window.IntersectionObserver; w.IntersectionObserver = class extends IO { constructor(f: any, o: any) { super(wrap("intersect", f), o) } }
    const real = EventTarget.prototype.addEventListener; const map = new WeakMap()
    EventTarget.prototype.addEventListener = function (k: any, f: any, o: any) { let g = f; if (typeof f === "function") { g = map.get(f) ?? wrap("on", f); map.set(f, g) } return real.call(this, k, g, o) }
    const rm = EventTarget.prototype.removeEventListener
    EventTarget.prototype.removeEventListener = function (k: any, f: any, o: any) { rm.call(this, k, f, o); if (map.get(f)) rm.call(this, k, map.get(f), o) }
    const op = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage")!
    Object.defineProperty(MessagePort.prototype, "onmessage", { ...op, set(f) { op.set!.call(this, wrap("port", f)) } })
    let last = performance.now(); const tick = () => { const n = performance.now(); if (n - last > 90) w.tt.push(["GAP", Math.round(last), Math.round(n - last)]); last = n; raf.call(window, tick) }; raf.call(window, tick)
  })
  for (const markdown of [false]) {
    const page = await visit(context, A, false, markdown)
    await page.evaluate((on) => localStorage.setItem("rove.web.docMarkdown", JSON.stringify({ on })), markdown)
    const field = markdown ? editor(page) : rich(page)
    for (const kb of [500, 501, 502, 503, 504, 505]) {
      const wait = kb % 2 ? 3000 : 0
      const name = `${markdown ? "big" : "rich"}-${kb}.md`
      const line = "- A task with **bold**, `code` and 一些中文 in one line.\n"
      const text = line.repeat(Math.floor((kb * 1000) / Buffer.byteLength(line)))
      await writeFile(join(dir, name), text)
      await page.reload()
      await pick(page, A)
      await list(page).getByRole("button", { name }).waitFor()
      const mark = (m: string) => page.evaluate((m) => void (window as any).tt.push([m, Math.round(performance.now()), 0]), m)
      await mark('OPEN')
      const from = Date.now()
      await open(page, name)
      await page.locator(`[data-doc='${name}'] :is([data-lines], .cm-line)`).first().waitFor({ timeout: 120_000 })
      const shown = Date.now() - from
      await mark('EDIT')
      const edit = Date.now()
      if (await page.locator("[data-doc-text]").filter({ visible: true }).count())
        await page.locator(`[data-doc='${name}']`).getByRole("button", { name: "Edit", exact: true }).click()
      await field.waitFor({ timeout: 120_000 })
      const opened = Date.now() - edit
      if (markdown) await field.click({ position: { x: 40, y: 10 } })
      else await field.locator("li").nth(3).click()
      await mark('CLICKED')
      await page.waitForTimeout(wait)
      await mark('TYPE')
      const keys: number[] = []
      let stuck = 0
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now()
        await page.keyboard.press("x")
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))))
        keys.push(performance.now() - t0)
        if (i % 5 === 4) stuck = Math.max(stuck, await longestFrame(page, 400))
      }
      if (!markdown && kb === 300) await shoot(page, "docs-rich-long")
      if (!markdown) {
        await page.keyboard.press("Shift+ArrowLeft")
        const picking = longestFrame(page, 1500)
        await noteButton(page).click()
        await page.locator("[data-doc-note-form] textarea").filter({ visible: true }).waitFor()
        const noting = await picking
        check(`${name}: noting a selection does not freeze the page`, noting < 500, noting)
        await page.locator("[data-doc-note-form]").filter({ visible: true }).getByRole("button", { name: "Cancel" }).click()
      }
      console.log(`PROBE ${name} wait ${wait} keys ${keys.map(Math.round).join(' ')}\n   ${(await page.evaluate(() => { const t = (window as any).tt; const at = t.find((x: any) => x[0] === 'EDIT')[1]; return t.filter((x: any) => x[1] > at - 3000).sort((a: any, b: any) => a[1] - b[1]).map((x: any) => `${x[1] - at}${x[2] ? '+' + x[2] : ''} ${x[0]}`).join('\n   ') }))}`)
      keys.sort((a, b) => a - b)
      const saved = await until(async () => {
        const now = (await onDisk(name)) ?? ""
        return now.includes("x".repeat(20)) && now.replace("x".repeat(20), "") === text
      }, 20_000)
      console.log(`  ${name}: shown in ${shown} ms, editor in ${opened} ms, a key takes ${Math.round(keys[10] as number)} ms (slowest ${Math.round(keys[19] as number)}), longest pause after typing ${Math.round(stuck)} ms`)
      check(`${name} stays usable and saves only the new letters`, saved && (keys[10] as number) < 200 && (keys[19] as number) < 500 && stuck < 500 && shown < 5000 && opened < 5000, { saved, shown, opened, middle: keys[10], slow: keys[19], stuck })
    }
    await page.close()
  }
}

await walk(
  [
    ["large", WIDE, large],
  ],
  {
    after: (_A, B) => {
      const { dir: listed, docs } = api(home, ["doc-list", "--task-id", B]) as { dir: string; docs: { name: string }[] }
      check("doc-list in another worktree names the same folder and documents", listed === dir && docs.length > 0)
    },
  },
)
