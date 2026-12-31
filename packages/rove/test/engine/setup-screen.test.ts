import { asksTrust, engineWait } from "@sma1lboy/rove-core/engine/screen/setup-screen.ts"
import { describe, expect, it } from "vitest"

const themePicker = ["WelcometoClaudeCodev2.1.358", "", "Let'sgetstarted.", "", "❯✔Auto(matchterminal)", "Darkmode"]
const trust = ["Trustthisfolder?", "/private/tmp/h-flag/w", "❯No,exit", "Yes,Itrustthisfolder"]
const signed = (kind: string) => async () => ({ account: { kind } })

describe("an engine that stops at its own first screens", () => {
  it("is waiting for a sign-in while nobody is signed in, and for an answer after that", async () => {
    expect(await engineWait("claude", { live: true, tail: themePicker }, signed("none"))).toBe("signIn")
    expect(await engineWait("claude", { live: true, tail: themePicker }, signed("oauth"))).toBe("setup")
    expect(await engineWait("claude", { live: true, tail: trust }, signed("oauth"))).toBe("setup")
    expect(await engineWait("claude", { live: true, tail: trust }, signed("none"))).toBe("setup")
    expect([asksTrust("claude", trust), asksTrust("claude", themePicker)]).toEqual([true, false])
  })

  it("is not waiting once it works, after it ended, or when Rove does not know its screens", async () => {
    const working = ["✳ Baking…", "❯ make a website", "? for shortcuts"]
    expect(await engineWait("claude", { live: true, tail: working }, signed("none"))).toBeUndefined()
    expect(await engineWait("claude", { live: false, tail: themePicker }, signed("none"))).toBeUndefined()
    expect(await engineWait("bob", { live: true, tail: themePicker }, signed("none"))).toBeUndefined()
  })
})
