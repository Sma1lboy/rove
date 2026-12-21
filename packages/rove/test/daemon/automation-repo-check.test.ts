import {
  assertRoutineBaseRef,
  assertRoutineRepo,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-repo-check.ts"
import { describe, expect, it } from "vitest"

describe("routine repo validation", () => {
  it("passes a remote project key through without probing the filesystem", async () => {
    await expect(assertRoutineRepo("ssh://me@host/srv/repo")).resolves.toBeUndefined()
    await expect(assertRoutineBaseRef("ssh://me@host/srv/repo", "nosuchbase")).resolves.toBeUndefined()
  })

  it("rejects a local path that is not there", async () => {
    await expect(assertRoutineRepo("/nonexistent/r12ae-no-such-repo")).rejects.toThrow(
      "repo does not exist: /nonexistent/r12ae-no-such-repo",
    )
  })
})
