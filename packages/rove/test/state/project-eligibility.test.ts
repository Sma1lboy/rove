import { homedir } from "node:os"
import { join } from "node:path"
import { pathRejection, projectRejection } from "@sma1lboy/rove-core/state/project-eligibility.ts"
import { describe, expect, it } from "vitest"

const REPO_ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "")

function injectedHome(): string {
  return process.env.ROVE_HOME_DIR ?? homedir()
}

describe("pathRejection", () => {
  it("rejects the four shapes that leaked into the real sidebar", () => {
    expect(pathRejection("/private/tmp/rove-fixture-probe/repo")).toBe("temporary")
    expect(pathRejection("/tmp/rove-i18n-repo-62375")).toBe("temporary")
    expect(pathRejection("/Users/x/i/rove/packages/rove/.dev-sandbox/named/ex-gif/home/smoke-repo")).toBe(
      "insideSandbox",
    )
    expect(pathRejection(join(injectedHome(), ".rove/worktrees/rove-0aff/manatee/fixture"))).toBe("roveInternal")
  })

  it("accepts a repo Rove cloned for the user into ~/.rove/repos", () => {
    expect(pathRejection(join(injectedHome(), ".rove/repos/github.com/sma1lboy/focubili"), "explicit")).toBeNull()
  })

  it("rejects a .scratch checkout wherever it sits", () => {
    expect(pathRejection("/Users/x/i/rove/.scratch/opentui-visual-5401/fixture-repo")).toBe("insideSandbox")
  })

  it("rejects relative and empty paths", () => {
    expect(pathRejection("")).toBe("notAbsolute")
    expect(pathRejection("./relative")).toBe("notAbsolute")
  })

  it("accepts an ordinary checkout on path shape alone", () => {
    expect(pathRejection(REPO_ROOT)).toBeNull()
    expect(pathRejection("/Users/jacksonc/i/codefox")).toBeNull()
  })
})

describe("projectRejection", () => {
  it("adds the git check on top of path shape", () => {
    const durable = join(homedir(), "Documents", "not-a-repo")
    expect(pathRejection(durable)).toBeNull()
    expect(projectRejection(durable, () => false)).toBe("notGitRepo")
    expect(projectRejection(durable, () => true)).toBeNull()
  })

  it("reports the structural reason even when the git check would also fail", () => {
    expect(projectRejection("/tmp/vanished", () => false)).toBe("temporary")
  })

  it("skips the git check for remote keys", () => {
    expect(projectRejection("ssh://user@host/srv/repo", () => false)).toBeNull()
  })

  it("skips the fs question entirely when no checker is passed", () => {
    expect(projectRejection("/Users/x/not-a-repo-at-all")).toBeNull()
  })
})
