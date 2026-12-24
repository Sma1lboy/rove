import { expect, test } from "bun:test"
import type { Entry } from "../src/transcript/transcript-data.ts"
import { hitStep } from "../src/transcript/transcript-focus.ts"

const entry = (index: number, at: string, text: string) => ({ index, at, role: "assistant", text }) as Entry
const entries = [entry(4, "2026-11-04T00:00:00Z", "Refunds go out nightly."), entry(5, "2026-11-05T00:00:00Z", "Done.")]
const at = (when: string, snippet: string) => ({ at: when, role: "assistant", snippet })

test("a search match is shown, looked for further back, looked for in a fresh read, and only then called missing", () => {
  const here = { entries, older: true, fresh: false }
  expect(hitStep(at("2026-11-04T00:00:00Z", "Refunds"), here)).toEqual({ show: 4 })
  const apart = [{ ...entries[0], text: "Refunds go out nightly, after the ledger closes." }] as Entry[]
  expect(hitStep(at("", "…Refunds go … ledger closes…"), { ...here, entries: apart })).toEqual({ show: 4 })
  const earlier = at("2026-10-01T00:00:00Z", "Ledger")
  expect(hitStep(earlier, here)).toBe("older")
  expect(hitStep(earlier, { ...here, older: false })).toBe("refresh")
  expect(hitStep(earlier, { entries, older: false, fresh: true })).toBe("missing")
  expect(hitStep(at("2026-11-06T00:00:00Z", "Ledger"), here)).toBe("refresh")
})
