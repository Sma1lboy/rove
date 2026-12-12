import { expect, it } from "vitest"
import { documentedCodes, sourceCodes } from "../../scripts/error-contract.ts"

const examples = [
  {
    introduced: 2789,
    resolved: 2799,
    code: "SESSION_MOVE_FORWARDED",
    source: 'new ApiError("session-move only runs on the machine that registered both ends", "SESSION_MOVE_FORWARDED"',
    line: "| `SESSION_MOVE_FORWARDED` | `session-move` run through another machine instead of the one that registered both ends |",
  },
  {
    introduced: 3178,
    resolved: 3177,
    code: "BAD_REF",
    source: 'new ApiError("--base must be a non-empty git ref", "BAD_REF"',
    line: "| `BAD_REF` | `verify`: `--base` is empty or not a commit, or no base ref could be found |",
  },
  {
    introduced: 3236,
    resolved: 3243,
    code: "VERIFY_BLOCKED",
    source: 'new ApiError(verification.summary, "VERIFY_BLOCKED"',
    line: "| `VERIFY_BLOCKED` | The reviewer blocked the merge. Check the findings and repair status in `verification` |",
  },
]
it.each(examples)(
  "detects the missing code from #$introduced and its repair in #$resolved",
  ({ source, line, code }) => {
    const header = "## Codes the CLI itself raises\n"
    const missing = (doc: string) => [...sourceCodes(source)].filter((value) => !documentedCodes(doc).has(value))
    expect(missing(header)).toEqual([code])
    expect(missing(header + line)).toEqual([])
  },
)
