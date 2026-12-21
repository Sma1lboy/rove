import { KimiHookAdapter } from "@sma1lboy/rove-core/engine/adapters/kimi-local/hook-adapter.ts"
import { reduceActivity } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { describe, expect, it } from "vitest"

const adapter = new KimiHookAdapter()
const stateFor = (payload: Record<string, unknown>) =>
  reduceActivity("running", "turn-failed", adapter.activityDetailFromPayload("turn-failed", payload))

describe("kimi turn-failed classification", () => {
  it("reaches rate_limited for a provider rate limit", () => {
    expect(stateFor({ error_type: "APIProviderRateLimitError", error_message: "[provider.rate_limit] 429" })).toBe(
      "rate_limited",
    )
  })

  it("reaches rate_limited for quota exhaustion, which rides a 429 under a different code", () => {
    expect(
      stateFor({ error_type: "APIProviderQuotaExhaustedError", error_message: "[provider.api_error] quota" }),
    ).toBe("rate_limited")
  })

  it("treats the 5-hour usage wall (a 403 auth error) as needing a human, not a timer", () => {
    const detail = adapter.activityDetailFromPayload("turn-failed", {
      error_type: "APIStatusError",
      error_message: "[provider.auth_error] 403 You've reached your 5-hour usage limit.",
    })
    expect(detail?.failure).toBe("billing")
    expect(reduceActivity("running", "turn-failed", detail)).toBe("rate_limited")
  })

  it("still reduces an ordinary failure to error", () => {
    expect(stateFor({ error_type: "TypeError", error_message: "boom" })).toBe("error")
    expect(stateFor({})).toBe("error")
  })
})
