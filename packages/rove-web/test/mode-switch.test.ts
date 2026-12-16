import { expect, test } from "bun:test"
import { modeVerdict, wantMode } from "../src/transcript/headless-live.ts"

test("a refused mode switch rolls the shown mode back and carries the engine's reason", () => {
  const before = { mode: "plan", modeError: null } as const
  const want = wantMode("bypassPermissions", before)
  expect(modeVerdict(want, before)).toEqual({ state: "pending" })
  const refused = {
    mode: "plan",
    modeError: { mode: "bypassPermissions", message: "not launched for it", at: 5 },
  } as const
  expect(modeVerdict(want, refused)).toEqual({ state: "failed", message: "not launched for it" })
  const again = wantMode("bypassPermissions", refused)
  expect(modeVerdict(again, refused)).toEqual({ state: "pending" })
  expect(modeVerdict(again, { ...refused, modeError: { ...refused.modeError, at: 9 } }).state).toBe("failed")
  expect(modeVerdict(want, { mode: "bypassPermissions", modeError: null })).toEqual({ state: "done" })
  expect(modeVerdict(null, refused)).toEqual({ state: "idle" })
})
