import {
  type EngineHealthFacts,
  engineHealth,
  engineListed,
  engineLogin,
  engineOfferable,
} from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import { describe, expect, it } from "vitest"

const ready: EngineHealthFacts = { binaryFound: true, login: "yes", hooks: "installed", commandChosen: false }
const key = (facts: Partial<EngineHealthFacts>) =>
  engineHealth({ ...ready, ...facts })
    .key.split(".")
    .pop()

describe("engineHealth", () => {
  it("reads Ready when nothing is wrong, including an engine with no hooks or no sign-in detector", () => {
    expect(key({})).toBe("ready")
    expect(key({ hooks: "unsupported", login: "unknown" })).toBe("ready")
  })

  it("names the first thing to fix, in the order a person would fix it", () => {
    expect(key({ binaryFound: undefined })).toBe("checking")
    expect(key({ binaryFound: null })).toBe("unknown")
    expect(key({ binaryFound: false, login: "no", hooks: "outdated" })).toBe("notInstalled")
    expect(key({ binaryFound: false, commandChosen: true })).toBe("notOnPath")
    expect(key({ configIssue: "bad json", login: "no" })).toBe("integrationBlocked")
    expect(key({ login: "no", hooks: "outdated" })).toBe("signIn")
    expect(key({ hooks: "outdated" })).toBe("integrationOutdated")
    expect(key({ hooks: "not-installed" })).toBe("integrationMissing")
  })

  it("keeps an absent engine grey rather than a warning", () => {
    expect(engineHealth({ ...ready, binaryFound: false }).tone).toBe("absent")
  })
})

describe("engineLogin", () => {
  it("never reads a missing or failed detector as signed out", () => {
    expect(engineLogin(null)).toBe("unknown")
    expect(engineLogin({ account: null })).toBe("unknown")
    expect(engineLogin({ account: { kind: "oauth" }, accountError: "boom" })).toBe("unknown")
    expect(engineLogin({ account: { kind: "none" } })).toBe("no")
    expect(engineLogin({ account: { kind: "apikey" } })).toBe("yes")
  })
})

describe("engineListed", () => {
  it("hides an engine that is not installed, unless the user set it up or it is the default", () => {
    expect(engineListed(false, false, false)).toBe(false)
    expect(engineListed(false, true, false)).toBe(true)
    expect(engineListed(false, false, true)).toBe(true)
    expect(engineListed(true, false, false)).toBe(true)
    expect(engineListed(undefined, false, false)).toBe(true)
  })
})

describe("engineOfferable", () => {
  it("excludes uninstalled built-ins even when not disabled, and excludes any disabled engine", () => {
    expect(engineOfferable({ installed: false })).toBe(false)
    expect(engineOfferable({ installed: false, disabled: false })).toBe(false)
    expect(engineOfferable({ installed: true, disabled: true })).toBe(false)
    expect(engineOfferable({ installed: false, custom: true, disabled: true })).toBe(false)
    expect(engineOfferable({ installed: true })).toBe(true)
    expect(engineOfferable({ installed: undefined })).toBe(true)
    expect(engineOfferable({ installed: false, custom: true })).toBe(true)
  })
})
