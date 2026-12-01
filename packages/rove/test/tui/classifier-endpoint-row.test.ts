import { displayEndpoint } from "@sma1lboy/rove-client/settings/model.ts"
import { describe, expect, it } from "vitest"

describe("displayEndpoint", () => {
  it("never shows the mode NAME as an address", () => {
    expect(displayEndpoint("jev", "jev", "")).toBe("")
    expect(displayEndpoint("jev", "jev", "https://remembered/pick")).toBe("https://remembered/pick")
    expect(displayEndpoint("off", "off", "")).toBe("")
  })

  it("shows the live URL in custom mode", () => {
    expect(displayEndpoint("url", "https://live/pick", "https://remembered/pick")).toBe("https://live/pick")
  })

  it("shows a REFUSED address, which is the only way to see the typo", () => {
    expect(displayEndpoint("refused", "http://tiers.internal/pick", "")).toBe("http://tiers.internal/pick")
  })

  it("falls back to the remembered address when the mode points elsewhere", () => {
    expect(displayEndpoint("off", "off", "https://remembered/pick")).toBe("https://remembered/pick")
  })
})
