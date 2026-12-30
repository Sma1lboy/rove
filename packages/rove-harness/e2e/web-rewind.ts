import type { Browser, Page } from "@playwright/test"
import { openWebSite } from "./web-site.ts"

const STEP_MS = 10_000
const MINUTE = 60_000
const said = (role: string, text: string, ago: number, ref?: string) => ({
  role,
  timestamp: new Date(Date.now() - ago * MINUTE).toISOString(),
  blocks: [{ type: "text", text }],
  ...(ref ? { ref } : {}),
})
const KEPT = "/home/me/.rove/attachments"
const MINE = "Fix it by hiding the cards until the fonts are ready."
const TURNS = [
  said("user", "Find what makes the pricing page jump while it loads.", 42, "u1"),
  said("assistant", "The plan cards have no height until their fonts arrive, so everything below moves.", 40),
  said("user", `${MINE}\n\nimages[0]: ${KEPT}/attach-20261223-ab12-jump.png`, 31, "u2"),
  said("assistant", "Done: the cards stay hidden until both fonts load, and the jump is gone.", 22),
]
const FILES = [
  { path: "src/pricing/plan-card.tsx", change: "modified", owner: "mine", reverts: true, added: 24, removed: 6 },
  { path: "src/pricing/font-gate.ts", change: "added", owner: "mine", reverts: true, added: 31, removed: 0 },
  { path: "src/pricing/pricing.css", change: "modified", owner: "mixed", reverts: true, added: 8, removed: 2 },
  { path: "docs/pricing-notes.md", change: "modified", owner: "hand", reverts: false, added: 5, removed: 1 },
  { path: "src/checkout/total.ts", change: "modified", owner: "other", reverts: false, added: 12, removed: 3 },
]
const WAITING = { id: "q-1", text: `Then check the checkout page.\n\npdf[0]: ${KEPT}/attach-20261223-cd34-checkout.pdf` }
const PREVIEW = {
  running: false,
  commands: true,
  conversation: { available: true },
  files: { available: true, token: "tok", commits: 2, pushed: 1, list: FILES, large: { count: 3, names: ["public/demo.mov"] }, repos: ["vendor/icons"], cut: 7 },
}
const history = (messages: readonly object[]) => ({ messages, firstIndex: 0, totalMessages: messages.length })

export async function rewindChat(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const put = (page: Page, op: string, value: unknown) =>
    page.evaluate(([name, reply]) => Reflect.get(window, "__roveDemo").put(name, reply), [op, value] as const)
  const push = (page: Page, event: string, data: unknown) =>
    page.evaluate(([name, body]) => Reflect.get(window, "__roveDemo").push(name, body), [event, data] as const)

  const run = async (o: { name: string; phone: boolean; dark: boolean; taskId: string; row: string }) => {
    const fail = (text: string) => failures.push(`go back to a message, ${o.name}: ${text}`)
    const context = await browser.newContext({
      colorScheme: o.dark ? "dark" : "light",
      ...(o.phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
        : { viewport: { width: 1440, height: 900 } }),
    })
    await context.addInitScript((id) => localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id])), o.taskId)
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    const shot = async (name: string) => {
      if (!shots) return
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${shots}/${name}-${o.phone ? "phone" : "desktop"}.png` })
    }
    const tab = { id: "tab-1", kind: "engine", title: "claude", engineName: "Claude", alive: true, engineAlive: true }
    const tabs = (rewinds: readonly object[]) =>
      put(page, "task.tabs", { $by: "taskId", "*": { tabs: [{ ...tab, ...(rewinds.length ? { rewinds } : {}) }] } })
    const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const entry = (text: string) => chat.locator('[data-tp-part="entry"]').filter({ hasText: text })
    const reset = (messages: readonly object[]) =>
      push(page, "transcript.update", {
        taskId: o.taskId,
        ...(o.phone ? { tab: "tab-1" } : {}),
        reset: true,
        source: "history",
        history: history(messages),
        cursor: "c",
      })
    try {
      await page.goto(`${origin}/demo.html?bots`)
      await page.waitForFunction(() => Reflect.get(window, "__roveDemo"))
      await put(page, "output.read", { source: "history", history: history(TURNS), cursor: "c", olderCursor: null })
      await tabs([])
      await put(page, "chat.rewindPreview", PREVIEW)
      await put(page, "chat.rewind", { text: TURNS[2]?.blocks[0]?.text, files: FILES, queued: [WAITING] })
      await put(page, "queue.list", { items: [{ ...WAITING, tabId: "tab-1", waits: "aside" }] })
      const base64 = await page.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 200 })
        const ink = canvas.getContext("2d")
        for (const [i, color] of ["#f5c26b", "#d9603b", "#3b6fd9"].entries()) {
          if (ink) ink.fillStyle = color
          ink?.fillRect(16 + i * 100, 40 + i * 24, 88, 120)
        }
        return canvas.toDataURL("image/png").split(",")[1]
      })
      await put(page, "attachment.get", { base64 })
      await put(page, "queue.cancel", { cancelled: true })
      await page.getByRole("button", { name: o.row }).filter({ visible: true }).first().click()

      const mine = entry("Fix it by hiding")
      await mine.waitFor()
      await page.getByText("Not sent", { exact: true }).filter({ visible: true }).first().waitFor()
      if ((await page.getByText("pdf[0]").filter({ visible: true }).count()) > 0) fail("the waiting message shows the line that names its file")
      if (!o.phone) await mine.hover()
      const button = mine.locator('[data-tp-part="entry-rewind"]')
      const inside = (el: Element) => {
        const { left, right } = el.getBoundingClientRect()
        return left >= 0 && right <= window.innerWidth
      }
      const settled = await page.waitForFunction(inside, await button.elementHandle(), { timeout: 5_000 }).catch(() => null)
      if (!settled) fail(`the button is at ${JSON.stringify(await button.boundingBox())}`)
      if ((await entry("no height until").locator('[data-tp-part="entry-rewind"]').count()) > 0) fail("a reply offers to go back to it")
      await shot("rewind-message")
      await button.click()

      const dialog = page.getByRole("dialog")
      await dialog.locator('[data-tp-part="rewind-files"]').waitFor()
      const words = await dialog.innerText()
      if (words.includes("images[0]")) fail("the dialog shows the line that names the picture's file")
      for (const path of ["plan-card.tsx", "font-gate.ts", "pricing.css", "pricing-notes.md"])
        if (!words.includes(path)) fail(`the list leaves out ${path}`)
      if (!/2, 1 already pushed/.test(words)) fail("it does not say which commits stay")
      if (await dialog.getByRole("checkbox").isChecked()) fail("files only a person edited are ticked from the start")
      if (!words.includes("while it was working")) fail("it does not say that edits made during a turn go back too")
      if (!words.includes("stay as they are: public/demo.mov and 2 more")) fail("it does not name the file too large to save")
      if (!words.includes("stay as they are: vendor/icons")) fail("it does not name the submodule that stays")
      if (!words.includes("checkpoint 7 holds")) fail("it does not say that an earlier rewind broke off")
      if (!words.includes("such as a dev server")) fail("it does not say that background commands stop")
      await shot("rewind-preview")
      const wide = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
      if (wide > 1) fail(`the dialog is ${wide}px wider than it shows`)

      const act = dialog.getByRole("button", { name: "Go back to here" })
      const quote = dialog.locator('[data-tp-part="rewind-quote"]')
      const size = page.viewportSize()
      for (const height of [size?.height ?? 0, 420]) {
        await page.setViewportSize({ width: size?.width ?? 0, height })
        await dialog.evaluate((el) => Promise.all(el.getAnimations().map((one) => one.finished)))
        const list = dialog.locator("form")
        for (const end of [0, 1e6]) {
          await list.evaluate((el, top) => el.scrollTo(0, top), end)
          const whole = (el: Element) => {
            const box = el.getBoundingClientRect()
            const line = Number.parseFloat(getComputedStyle(el).lineHeight)
            const seen = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
            return box.height >= line - 1 && Boolean(seen && el.contains(seen))
          }
          const cut = !(await page.waitForFunction(whole, await quote.elementHandle(), { timeout: 2_000 }).catch(() => null))
          if (cut) fail(`the message is cut off above the list in a window ${height}px high`)
          const box = await act.boundingBox()
          if (!box || box.y + box.height > height) fail(`the buttons are out of a window ${height}px high`)
        }
        await shot(height === 420 ? "rewind-short" : "rewind-list-end")
      }
      if (size) await page.setViewportSize(size)
      await (o.phone ? act.tap() : act.click())
      await dialog.waitFor({ state: "detached" })
      const row = { id: "r1", at: Date.now(), text: MINE }
      await reset(TURNS.slice(0, 2))
      await tabs([row])
      await push(page, "tabs", { taskId: o.taskId })
      const rewound = chat.locator('[data-tp-part="rewound"]')
      await rewound.waitFor()
      await mine.first().waitFor({ state: "detached", timeout: 2_000 }).catch(() => fail("the message is still in the chat"))
      const draft = await page.locator("textarea").filter({ visible: true }).first().inputValue()
      if (draft !== `${MINE}\n\nThen check the checkout page.`)
        fail(`the message box holds ${JSON.stringify(draft)}`)
      const back = page.locator("form[data-composer] li:not([aria-hidden])").filter({ visible: true })
      if ((await back.count()) !== 2) fail(`${await back.count()} files are back in the message box, not 2`)
      await back.locator("img").waitFor({ timeout: 5_000 }).catch(() => fail("the picture is back without its preview"))
      const waiting = page.getByText("Not sent", { exact: true }).filter({ visible: true }).first()
      await waiting.waitFor({ state: "hidden", timeout: 2_000 }).catch(() => fail("a message put in the box still shows as waiting"))
      if ((await page.locator("[data-pill-toast]").count()) > 0) fail("a notice repeats what the row in the chat says")
      await shot("rewind-done")

      await push(page, "transcript.update", {
        taskId: o.taskId,
        ...(o.phone ? { tab: "tab-1" } : {}),
        reset: true,
        source: "terminal",
        terminal: { tail: ["> ready"] },
      })
      await mine.or(entry("Find what makes")).first().waitFor({ state: "detached" })
      if (!(await rewound.getByRole("button", { name: "Undo" }).isVisible())) fail("going back to the first message leaves no way to undo it")
      await reset(TURNS.slice(0, 2))

      await rewound.getByRole("button", { name: "Undo" }).click()
      await tabs([{ ...row, undone: true }])
      await reset(TURNS)
      await push(page, "tabs", { taskId: o.taskId })
      await rewound.getByRole("button", { name: "Redo" }).waitFor()
      await mine.waitFor()
    } catch (err) {
      fail(String(err).split("\n").slice(0, 3).join(" "))
      if (shots) await page.screenshot({ path: `${shots}/rewind-failed-${o.phone ? "phone" : "desktop"}.png` })
    }
    await context.close()
  }

  await run({ name: "session on desktop", phone: false, dark: false, taskId: "T-IDLE", row: "Fix layout shift on the pricing page" })
  await run({ name: "bot on a 390 phone", phone: true, dark: true, taskId: "B-MOMO", row: "Yuzu" })
  return failures
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const site = await openWebSite(process.env.ROVE_URL)
  const browser = await engine.launch()
  const failures = await rewindChat(browser, site.origin, process.env.ROVE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
