import { expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import { rewindError, whyNot } from "../src/transcript/rewind/rewind-data.ts"

test("a lost connection is said as one, not as files that cannot go back", () => {
  const said = "The connection to the computer this session runs on was lost. Try again once it is back."
  expect(whyNot("CHECKPOINT_UNREACHABLE")).toBe(said)
  expect(rewindError(new BridgeRequestError("CHECKPOINT_UNREACHABLE", "CHECKPOINT_UNREACHABLE: raw"))).toBe(said)
})
