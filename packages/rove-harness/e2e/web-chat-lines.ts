import type { Browser } from "@playwright/test"

const STEP_MS = 10_000
const DEEP = "/Users/demo/work/payments-api/packages/checkout/src/refunds/adapters/refund-callback-handler.test.tsx"
const BARE = "packages/checkout/src/refunds/callback.ts"
const CHINESE = "检查退款回调的重试次数和超时设置是否正确"
const LONG_NAME =
  "/Users/demo/work/payments-api/docs/2026-quarterly-review-of-the-refund-callback-retries-and-timeouts-final-draft.md"
const COMMAND =
  "bun test packages/checkout/test/refunds --timeout 30000 --only-failures --reporter=junit --reporter-outfile=out.xml && git status"

export async function chatLines(browser: Browser, origin: string, shots?: string): Promise<string[]> {
  const failures: string[] = []
  for (const width of [390, 360, 320, 1440]) {
    const fail = (text: string) => failures.push(`chat rows at ${width}: ${text}`)
    const phone = width < 560
    const context = await browser.newContext(
      phone
        ? { viewport: { width, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
        : { viewport: { width, height: 900 } },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(STEP_MS)
    try {
      await page.goto(`${origin}/demo.html?bots&long=2`)
      await page.getByRole("button", { name: "Yuzu" }).filter({ visible: true }).first().click()
      const chat = page.locator('[data-tp-part="transcript"]').filter({ visible: true })
      await chat.getByText("Turn 2 done").waitFor()
      const push = () => page.evaluate(
        ({ deep, long, command, bare, chinese }) => {
          const demo = Reflect.get(window, "__roveDemo")
          const now = Date.now()
          const call = (callId: string, name: string, input: object) => ({ type: "tool_call", callId, name, input })
          const calls = (turn: string) => [
            call(`${turn}1`, "Read", { file_path: deep }),
            call(`${turn}2`, "Edit", { file_path: long, old_string: "three retries", new_string: "five retries" }),
            call(`${turn}3`, "Bash", { command }),
            call(`${turn}4`, "Edit", { file_path: long, old_string: "a", new_string: "b" }),
          ]
          const short = [
            call("bare", "Read", { file_path: bare }),
            call("chinese", "Bash", { command: chinese }),
          ]
          const results = (all: ReturnType<typeof calls>) =>
            all.map(({ callId }) => ({ type: "tool_result", callId, output: "ok" }))
          const messages = [
            { role: "user", blocks: [{ type: "text", text: "Fix the refund callback." }] },
            { role: "assistant", blocks: [...calls("done"), ...short] },
            { role: "user", blocks: results([...calls("done"), ...short]) },
            { role: "assistant", blocks: [{ type: "text", text: "Fixed." }] },
            { role: "user", blocks: [{ type: "text", text: "Once more." }] },
            { role: "assistant", blocks: calls("now") },
            { role: "user", blocks: results(calls("now").slice(0, 3)) },
          ].map((message, i) => ({ ...message, index: 900 + i, timestamp: new Date(now - 90_000 + i).toISOString() }))
          demo.push("transcript.update", {
            taskId: "B-MOMO",
            tab: "tab-1",
            source: "history",
            history: { messages, firstIndex: 900 },
            cursor: "new:907",
          })
          demo.push("live.update", {
            taskId: "B-MOMO",
            tabId: "tab-1",
            live: {
              tool: null,
              ask: null,
              error: null,
              compacting: false,
              mode: "default",
              text: "",
              settled: "",
              working: true,
              progress: { startedAt: now - 400_000, movedAt: now - 90_000, phase: "tool", plan: { done: 3, total: 7 } },
            },
          })
        },
        { deep: DEEP, long: LONG_NAME, command: COMMAND, bare: BARE, chinese: CHINESE },
      )
      const status = chat.locator('[data-tp-part="live-status"]')
      for (let i = 0; i < 40 && !(await status.count()); i++) {
        await push()
        await page.waitForTimeout(100)
      }
      await status.waitFor()
      await chat.locator('[data-tp-part="tools-summary"]').last().click()
      const rows = chat.locator('[data-tp-part="tool-line"]').filter({ visible: true })
      const look = () =>
        chat.evaluate((root) => {
          const all = [...root.querySelectorAll('[data-tp-part="tool-line"], p[data-tp-part="tool"], [data-tp-part="live-status"]')]
          return all
            .filter((row) => row.getClientRects().length > 0)
            .map((row) => {
              const box = row.getBoundingClientRect()
              const text = [...row.children].find((el) => /flex-1/.test(el.className) && el.getClientRects().length > 0)
              const range = document.createRange()
              const last = text?.lastChild
              if (last) range.selectNodeContents(last)
              return {
                text: text?.textContent ?? "",
                height: box.height,
                title: row.matches("[title]") || (text?.matches("[title]") ?? false),
                name: Math.min(
                  0,
                  ...[...(text?.children ?? [])].slice(row.textContent?.includes("/") ? 1 : 0).map((el) => el.clientWidth - el.scrollWidth),
                ),
                fits: [...(text?.children ?? [])].slice(1).reduce((sum, el) => sum + el.scrollWidth, range.getBoundingClientRect().width) <= (text?.clientWidth ?? 0),
                spare: (text?.getBoundingClientRect().right ?? 0) - range.getBoundingClientRect().right,
              }
            })
        })
      const check = async (when: string) => {
        const seen = (await look()).filter((row) => /refund|bun test|step above|退款/.test(row.text))
        if (seen.length < 11) fail(`${when}: only ${seen.length} long rows: ${JSON.stringify(seen)}`)
        for (const row of seen) {
          if (row.height > 32) fail(`${when}: "${row.text}" is ${row.height}px tall, more than one line`)
          if (row.title) fail(`${when}: "${row.text}" pops its text up on hover`)
          if (/handler/.test(row.text) && row.fits && row.name < -1) fail(`${when}: "${row.text}" cuts a file name that has room`)
          if (/\.(tsx|md)$/.test(row.text) && row.spare < -1) fail(`${when}: the end of "${row.text}" is cut off`)
        }
      }
      await page.waitForTimeout(400)
      if (phone) {
        await chat.locator('[data-tp-part="transcript-thread"]').evaluate((el) => el.scrollTo({ top: 0 }))
        await status.getByText(/final-draft\.md/).waitFor()
      }
      await check("closed")
      for (const short of [BARE, CHINESE]) {
        const row = rows.filter({ hasText: short })
        if ((await row.count()) !== (phone ? 1 : 0)) fail(phone ? `"${short}" is cut and does not open` : `"${short}" opens with nothing more to show`)
        if (await row.count()) await row.click()
      }
      await page.waitForTimeout(400)
      if (shots) await page.screenshot({ path: `${shots}/${width === 390 ? "phone" : phone ? width : "desktop"}.png` })
      const plan = await status.locator('[data-tp-part="turn-plan"]').isVisible()
      if (plan === phone) fail(plan ? "the plan count takes room from the status while it is quiet" : "the plan count is gone")
      for (const row of await rows.filter({ hasNotText: /callback\.ts$|退款/ }).all()) await row.click()
      await page.waitForTimeout(400)
      await check("opened")
      const full = await chat.locator('[data-tp-part="tool-full"]').allTextContents()
      for (const whole of [DEEP, LONG_NAME, COMMAND, ...(phone ? [BARE, CHINESE] : [])]) if (!full.includes(whole)) fail(`opened: "${whole}" is not there in full`)
    } catch (err) {
      fail(String(err).split("\n").slice(0, 4).join(" "))
    }
    await context.close()
  }
  return failures
}

if (import.meta.main) {
  const { engine } = await import("./browser.ts")
  const { openWebSite } = await import("./web-site.ts")
  const site = await openWebSite(process.env.ROVE_CHAT_OPEN_URL)
  const browser = await engine.launch()
  const failures = await chatLines(browser, site.origin, process.env.ROVE_CHAT_SHOTS)
  await browser.close()
  site.close()
  console.log(failures.length ? failures.map((line) => `✗ ${line}`).join("\n") : "chat rows: every long row is one line")
  process.exit(failures.length ? 1 : 0)
}
