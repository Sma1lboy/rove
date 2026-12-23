import type { Browser } from "@playwright/test"
import { openWebSite } from "./web-site.ts"

const MINUTE = 60_000
const said = (role: string, text: string, ago: number, ref?: string) => ({
  role,
  timestamp: new Date(Date.now() - ago * MINUTE).toISOString(),
  blocks: [{ type: "text", text }],
  ...(ref ? { ref } : {}),
})
const TURNS = [
  said("user", "Find what makes the pricing page jump while it loads.", 42, "u1"),
  said("assistant", "Reading the page and its stylesheet first.", 41),
  said("assistant", "The plan cards have no height until their fonts arrive, so everything below moves.", 40),
  said("user", "Fix it by hiding the cards until the fonts are ready.\n\nimages[0]: /home/me/.rove/attachments/attach-20261223-ab12-jump.png", 31, "u2"),
  said("assistant", "Done: the cards stay hidden until both fonts load, and the jump is gone.", 22),
]
const page = (messages: readonly object[]) => ({
  source: "history",
  history: { messages, firstIndex: 0, totalMessages: messages.length },
  cursor: "c",
  olderCursor: null,
})
const FROM = "T-IDLE"
const TO = "T-WORK"
const made = { taskId: TO, tabId: "tab-1", files: "then", conversation: { available: true }, started: true }

export async function forkChat(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  const run = async (phone: boolean) => {
    const name = phone ? "phone" : "desktop"
    const fail = (text: string) => failures.push(`fork from a message, ${name}: ${text}`)
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: "dark" }
        : { viewport: { width: 1440, height: 900 }, colorScheme: "light" },
    )
    await context.addInitScript((id) => {
      localStorage.setItem("rove.web.chatModeTasks", JSON.stringify([id]))
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "chat" }))
    }, FROM)
    const p = await context.newPage()
    p.setDefaultTimeout(10_000)
    const put = (op: string, value: unknown) =>
      p.evaluate(([key, reply]) => Reflect.get(window, "__roveDemo").put(key, reply), [op, value] as const)
    const shot = async (what: string) => {
      if (!shots) return
      await p.waitForTimeout(500)
      await p.screenshot({ path: `${shots}/${what}-${name}.png` })
    }
    const chat = p.locator('[data-tp-part="transcript"]').filter({ visible: true })
    const entry = (text: string) => chat.locator('[data-tp-part="entry"]').filter({ hasText: text })
    const forkOn = (text: string) => entry(text).locator('[data-tp-part="entry-fork"]')
    const open = async () => {
      const row = p.getByRole("button", { name: "Fix layout shift on the pricing page" }).filter({ visible: true }).first()
      await (phone ? row.tap() : row.click())
      await entry("Fix it by hiding").waitFor()
    }
    const press = async (text: string) => {
      if (!phone) await entry(text).hover()
      await (phone ? forkOn(text).tap() : forkOn(text).click())
    }
    const box = () => p.locator("textarea").filter({ visible: true }).first()
    try {
      await p.goto(`${origin}/demo.html?bots`)
      await p.waitForFunction(() => Reflect.get(window, "__roveDemo"))
      const tab = { id: "tab-1", kind: "engine", title: "claude", engineName: "Claude", alive: true, engineAlive: true }
      await put("task.tabs", { $by: "taskId", "*": { tabs: [tab] } })
      await put("output.read", { $by: "taskId", [FROM]: page(TURNS), "*": page(TURNS.slice(0, 3)) })
      await put("chat.fork", {
        $by: "through",
        true: made,
        "*": { ...made, text: "Fix it by hiding the cards until the fonts are ready." },
      })
      const base64 = await p.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 200 })
        const ink = canvas.getContext("2d")
        for (const [i, color] of ["#f5c26b", "#d9603b", "#3b6fd9"].entries()) {
          if (ink) ink.fillStyle = color
          ink?.fillRect(16 + i * 100, 40 + i * 24, 88, 120)
        }
        return canvas.toDataURL("image/png").split(",")[1]
      })
      await put("attachment.get", { base64 })
      await open()
      if ((await forkOn("Reading the page").count()) > 0) fail("a reply in the middle of a turn offers a fork")
      for (const text of ["Find what makes", "no height until", "Fix it by hiding", "Done: the cards"])
        if ((await forkOn(text).count()) !== 1) fail(`"${text}" offers no fork`)
      if (!phone) await entry("Fix it by hiding").hover()
      await shot("fork-message")

      await press("Fix it by hiding")
      await entry("Fix it by hiding").waitFor({ state: "detached" })
      await entry("no height until").waitFor()
      await p.getByText("This is the fork.").waitFor()
      const draft = await box().inputValue()
      if (draft !== "Fix it by hiding the cards until the fonts are ready.") fail(`the box holds ${JSON.stringify(draft)}`)
      const picture = p.locator("form[data-composer] li img").filter({ visible: true })
      await picture.waitFor({ timeout: 5_000 }).catch(() => fail("the message's picture is not in the new session's box"))
      await shot("fork-made")

      if (phone) await p.locator("[data-nav=back]").filter({ visible: true }).tap()
      await open()
      if ((await box().inputValue()) !== "" || (await picture.count()) > 0) fail("the original session's message box changed")
      await box().fill("still typing here")
      await press("no height until")
      await entry("Fix it by hiding").waitFor({ state: "detached" })
      if ((await box().inputValue()) !== draft) fail("forking after a reply changed the new session's message box")
    } catch (err) {
      fail(String(err).split("\n").slice(0, 3).join(" "))
      if (shots) await p.screenshot({ path: `${shots}/fork-failed-${name}.png` })
    }
    await context.close()
  }
  await run(false)
  await run(true)
  return failures
}

if (import.meta.main) {
  const { chromium } = await import("@playwright/test")
  const site = await openWebSite(process.env.ROVE_URL)
  const browser = await chromium.launch()
  const failures = await forkChat(browser, site.origin, process.env.ROVE_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.join("\n") : "ok")
  process.exit(failures.length ? 1 : 0)
}
