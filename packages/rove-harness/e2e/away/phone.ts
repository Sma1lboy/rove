import { LONG, say } from "./fixture.ts"
import { chat, chatCount, chatShows, comeBack, composer, leave, must, restartBridge, row, taskApi, typedCount, until } from "./harness.ts"
import { A, B, type Scenario, go, missed, openChat, phoneCaughtUp, sendOnce, toList } from "./steps.ts"

export const PHONE: readonly Scenario[] = [
  {
    id: "phone-baseline",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      await openChat(run, B)
      await sendOnce(run, B, "a phone send with nobody away")
    },
  },
  {
    id: "phone-short-background",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page } = run
      await run.step(`open ${LONG}`, async () => {
        await row(page, LONG).click()
        await chatShows(page, "Long reply 40")
      })
      const thread = page.locator('[data-tp-part="transcript-thread"]').filter({ visible: true }).first()
      let scrolled = 0
      await run.step("scroll up and start a draft", async () => {
        const box = await thread.boundingBox()
        if (!box) throw new Error("the chat has no box")
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        const half = await thread.evaluate((el) => el.scrollHeight / 2)
        for (let i = 0; i < 60 && (await thread.evaluate((el) => el.scrollTop)) > half; i++) {
          await page.mouse.wheel(0, -400)
          await Bun.sleep(50)
        }
        await Bun.sleep(500)
        scrolled = await thread.evaluate((el) => el.scrollTop)
        must(scrolled <= half + 400, `the wheel left the chat at ${scrolled}, not near ${half}`)
        await composer(page).fill("draft kept across a short trip away")
      })
      await run.step("the phone goes to the home screen", () => leave(page, false))
      await say(chat(run.w, LONG), "assistant", "short: reply while away")
      await Bun.sleep(3000)
      await run.step("back to the browser", () => comeBack(page, false))
      await run.step("still in the same chat", () => page.getByText(LONG).filter({ visible: true }).first().waitFor())
      await run.step("the draft is still there", async () =>
        must((await composer(page).inputValue()) === "draft kept across a short trip away", "the draft is gone"),
      )
      await run.step("the scroll position is kept", async () => {
        await Bun.sleep(1500)
        const now = await thread.evaluate((el) => el.scrollTop)
        must(Math.abs(now - scrolled) < 80, `scrolled from ${scrolled} to ${now}`)
      })
      await run.step("the reply that came meanwhile is there", () => chatShows(page, "short: reply while away"))
    },
  },
  {
    id: "phone-long-background",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("start a draft", () => composer(page).fill("sent after a long trip away"))
      await run.step("the phone sleeps: hidden, its connection cut, no network for a while", async () => {
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      await missed(run, "long")
      await Bun.sleep(8000)
      w.hop.offline(false)
      await run.step("back to the browser", () => comeBack(page, false))
      await run.step("the draft is still there", async () =>
        must((await composer(page).inputValue()) === "sent after a long trip away", "the draft is gone"),
      )
      await run.step("the open chat shows what came while away", () => chatShows(page, "long: reply to A while away", 25_000), 25_000)
      await run.step("send the draft", () => composer(page).press("Enter"))
      await run.step("it reaches the engine once", async () => {
        must(await until(async () => (await typedCount(chat(w, A), "sent after a long trip away")) >= 1), "never reached the engine")
        await Bun.sleep(1500)
        must((await typedCount(chat(w, A), "sent after a long trip away")) === 1, "reached the engine twice")
      })
      await toList(run)
      await run.step(`opening ${B} shows its missed reply`, async () => {
        await go(page, B)
        await chatShows(page, "long: reply to B while away")
      })
    },
  },
  {
    id: "phone-discarded",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page } = run
      await openChat(run, A)
      await run.step("start a draft", () => composer(page).fill("draft kept across a discard"))
      await run.step("the phone hides the page", () => leave(page, false))
      await missed(run, "discard")
      await run.step("the system drops the page; coming back loads it again", async () => {
        await page.reload()
        await page.locator("[data-rail-body], [data-tp-part=transcript]").filter({ visible: true }).first().waitFor()
      })
      await run.step(`${A} is on screen or one tap away`, async () => {
        if (!(await page.locator('[data-tp-part="transcript"]').filter({ visible: true }).count())) await go(page, A)
        await chatShows(page, "discard: reply to A while away")
      })
      await run.step("the draft is still there", async () =>
        must((await composer(page).inputValue()) === "draft kept across a discard", "the draft is gone"),
      )
    },
  },
  {
    id: "phone-send-then-background",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const text = "sent just before leaving"
      await openChat(run, A)
      await run.step("send, and leave at once: hidden, connection cut, offline", async () => {
        await composer(page).fill(text)
        await composer(page).press("Enter")
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      await Bun.sleep(5000)
      w.hop.offline(false)
      await run.step("back to the browser", () => comeBack(page, false))
      await run.step("the message reached the engine exactly once", async () => {
        must(await until(async () => (await typedCount(chat(w, A), text)) >= 1, 20_000), "never reached the engine")
        await Bun.sleep(3000)
        const n = await typedCount(chat(w, A), text)
        must(n === 1, `reached the engine ${n} times`)
      }, 25_000)
      await run.step("the chat shows it once", async () => {
        await chatShows(page, text)
        await Bun.sleep(500)
        must((await chatCount(page, text)) === 1, "shown twice")
      })
    },
  },
  {
    id: "phone-reply-while-away",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const c = chat(w, A)
      await openChat(run, A)
      taskApi(w, ["engine-report", "--task-id", c.taskId, "--tab", "tab-1", "--kind", "turn-start"])
      await say(c, "assistant", "generating: first part")
      await run.step("the reply starts", () => chatShows(page, "generating: first part"))
      await run.step("the phone goes away mid-reply, its connection cut", async () => {
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      await say(c, "assistant", "generating: second part")
      await say(c, "assistant", "generating: the end")
      taskApi(w, ["engine-report", "--task-id", c.taskId, "--tab", "tab-1", "--kind", "turn-complete"])
      await Bun.sleep(4000)
      w.hop.offline(false)
      await run.step("back to the browser", () => comeBack(page, false))
      await run.step("the whole reply is there", () => chatShows(page, "generating: the end", 25_000), 25_000)
      await run.step("the middle of it too", () => chatShows(page, "generating: second part"))
    },
  },
  {
    id: "phone-network-change",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("hidden; Wi-Fi drops, the old connection is cut", async () => {
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      await missed(run, "net")
      await run.step("back to the browser before the cellular link is up", () => comeBack(page, false))
      await Bun.sleep(4000)
      w.hop.offline(false)
      await phoneCaughtUp(run, "net", 25_000)
      await sendOnce(run, B, "sent after a network change")
    },
  },
  {
    id: "phone-send-then-bridge-restart",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const text = "sent just before a bridge restart"
      await openChat(run, A)
      await run.step("send, and the phone loses the reply at once", async () => {
        await composer(page).fill(text)
        await composer(page).press("Enter")
        await Bun.sleep(150)
        w.hop.zombify()
        w.hop.offline(true)
        await leave(page, false)
      })
      await run.step("the bridge delivers it, then restarts while the phone is away", async () => {
        must(await until(async () => (await typedCount(chat(w, A), text)) === 1, 10_000), "the first delivery never landed")
        await restartBridge(w)
      })
      w.hop.offline(false)
      await run.step("back to the browser", () => comeBack(page, false))
      await run.step("the message reached the engine exactly once", async () => {
        must(await until(async () => (await typedCount(chat(w, A), text)) >= 1, 20_000), "never reached the engine")
        await Bun.sleep(8000)
        const n = await typedCount(chat(w, A), text)
        must(n === 1, `reached the engine ${n} times`)
      }, 30_000)
    },
  },
  {
    id: "phone-bridge-killed-between-paste-and-enter",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const text = "pasted just before the bridge was killed"
      await openChat(run, A)
      const pasted = chat(w, A).file.replace(/\.jsonl$/, ".pasted")
      await run.step("send; the bridge dies after the paste and before Enter", async () => {
        await composer(page).fill(text)
        await composer(page).press("Enter")
        const seen = async () => (await Bun.file(pasted).text()).includes(text)
        must(await until(seen, 10_000, 5), "the paste never reached the engine")
        w.bridge.proc.kill("SIGKILL")
        await restartBridge(w)
      })
      await run.step("the engine got it once, whole and submitted", async () => {
        must(await until(async () => (await typedCount(chat(w, A), text, true)) >= 1, 20_000), "never submitted")
        await Bun.sleep(8000)
        const whole = await typedCount(chat(w, A), text)
        const any = await typedCount(chat(w, A), text, true)
        must(whole === 1 && any === 1, `submitted ${any} times, ${whole} of them as the message alone`)
      }, 30_000)
    },
  },
  {
    id: "phone-send-then-discarded",
    viewport: "phone",
    engine: "webkit",
    ci: true,
    async body(run) {
      const { page, w } = run
      const text = "sent just before the page was dropped"
      await openChat(run, B)
      await run.step("send, then the network goes and the system drops the page", async () => {
        w.hop.offline(true)
        w.hop.cut()
        await composer(page).fill(text)
        await composer(page).press("Enter")
        await leave(page, false)
        await page.evaluate(() => window.dispatchEvent(new Event("pagehide")))
      })
      await Bun.sleep(1000)
      w.hop.offline(false)
      await run.step("coming back loads the page again", async () => {
        await page.reload()
        await page.locator("[data-rail-body], [data-tp-part=transcript]").filter({ visible: true }).first().waitFor()
        if (!(await page.locator('[data-tp-part="transcript"]').filter({ visible: true }).count())) await go(page, B)
        await chatShows(page, `First answer in ${B}`)
      })
      await run.step("the message either arrived once or says it was not sent", async () => {
        const arrived = await until(async () => (await typedCount(chat(w, B), text)) === 1, 10_000)
        if (arrived) return
        const flagged = await page.getByText(/not sent|didn.t send|retry/i).filter({ visible: true }).count()
        must(flagged > 0, "the message never arrived and its bubble still looks sent")
      }, 15_000)
    },
  },
]
