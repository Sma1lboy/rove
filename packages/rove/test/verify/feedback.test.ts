import type { OutcomeRecord } from "@sma1lboy/rove-core/verify/types.ts"
import { expect, it } from "vitest"
import { ciEvidence, judgment } from "../../../../scripts/review-feedback.ts"

const row = { head: "abc", branch: "fix", findingCount: 1 } as OutcomeRecord
const pr = {
  number: 2,
  headRefOid: "abc",
  commits: [{ oid: "abc" }],
  mergedAt: null,
  url: "pr",
  statusCheckRollup: [{ name: "unit-gate", conclusion: "FAILURE", detailsUrl: "job" }],
}
it("never credits the replacement head's checks to the original review", () => {
  expect(ciEvidence(row, pr)).toMatchObject({ status: "FAILURE", evidence: "job" })
  expect(ciEvidence(row, { ...pr, headRefOid: "new" })).toMatchObject({ status: "superseded", evidence: "pr" })
  expect(ciEvidence({ ...row, head: "unrelated" }, pr)).toBeUndefined()
  expect(ciEvidence({ ...row, head: undefined }, pr)).toBeUndefined()
})
it("requires evidence and a real finding for a fix or false positive", () => {
  expect(() => judgment(row, "fixed", "2", "commit")).toThrow()
  expect(() => judgment(row, "false-positive", "1", " ")).toThrow()
  expect(judgment(row, "fixed", "1", "proof")).toMatchObject({ finding: 1, kind: "fixed" })
  expect(judgment(row, "regression", "-", "issue")).toEqual({ kind: "regression", evidence: "issue" })
})
