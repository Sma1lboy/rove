import { say } from "./fixture.ts"
import { chat, chatShows, comeBack, leave } from "./harness.ts"
import { A, type Scenario, caughtUp, missed, openChat, phoneCaughtUp } from "./steps.ts"

const NOTICED_MS = 13_000

const scenario = (viewport: Scenario["viewport"], engine: Scenario["engine"], relay = false): Scenario => ({
  id: `${viewport}-short-away${relay ? "-relay" : ""}`,
  viewport,
  engine,
  ci: true,
  relay,
  async body(run) {
    const { page, w } = run
    const tag = `${viewport} short${relay ? " relay" : ""}`
    await openChat(run, A)
    await run.step("a reply has just arrived", async () => {
      await say(chat(w, A), "assistant", `${tag}: before leaving`)
      await chatShows(page, `${tag}: before leaving`)
    })
    await run.step("the page is left and its connection dies without closing", async () => {
      await leave(page, false)
      w.hop.zombify()
    })
    await missed(run, tag)
    await run.step("back at once", () => comeBack(page, false))
    await (viewport === "phone" ? phoneCaughtUp : caughtUp)(run, tag, NOTICED_MS)
  },
})

export const SHORT_AWAY: readonly Scenario[] = [scenario("desktop", "chromium"), scenario("phone", "webkit")]

export const SHORT_AWAY_OVER_RELAY: readonly Scenario[] = [scenario("desktop", "chromium", true), scenario("phone", "webkit", true)]
