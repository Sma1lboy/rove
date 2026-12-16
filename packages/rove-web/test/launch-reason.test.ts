import { describe, expect, test } from "bun:test"
import { launchReason } from "../src/new-session/launch-reason.ts"

describe("a failed launch names the cause first and keeps git's output below it", () => {
  test("a known git failure becomes one short sentence, the raw lines kept apart", () => {
    const got = launchReason("CLONE_FAILED: fatal: could not read Username for 'https://github.com'\nremote: x")
    expect(got.short).toBe("The repository does not exist, or this computer has no access to it")
    expect(got.raw).toBe("fatal: could not read Username for 'https://github.com'\nremote: x")
  })

  test("an unknown one-line error is shown once, without its code", () => {
    expect(launchReason("E2B_UNAVAILABLE: no key")).toEqual({ short: "no key" })
    expect(launchReason("engine session did not start")).toEqual({ short: "engine session did not start" })
  })
})
