import { existsSync } from "node:fs"
import { join } from "node:path"
import { resolveBase } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { describe, expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import { HERE, base, invoke, mcp, worktree } from "./worktree-limits-fixture.ts"

const ran = () => join(base, "ran")
const asking = (check?: string) => ({ "task-ids": HERE, ...(check ? { check } : {}) })

describe("integrate --check runs a command, so it is not a read", () => {
  it("is refused to a read-only MCP client, which can still ask whether branches merge", async () => {
    const refused = await mcp("readonly", "integrate", asking(`touch ${ran()}`))
    expect(refused).toContain("MCP_FORBIDDEN")
    expect(existsSync(ran())).toBe(false)
    expect(await mcp("readonly", "integrate", asking())).not.toContain("MCP_FORBIDDEN")
    expect(await mcp("standard", "integrate", asking("true"))).not.toContain("MCP_FORBIDDEN")
  })

  it("is refused to other machines once this one denies terminals", async () => {
    const far = (check?: string) =>
      invoke({ verb: "integrate", params: asking(check), forwarded: true }).then((reply) => JSON.stringify(reply))
    expect(await far("true")).not.toContain("INBOUND_DENIED")
    setInbound("terminals", false)
    const refused = await far(`touch ${ran()}`)
    expect(refused).toContain("INBOUND_DENIED")
    expect(refused).toContain("rove machine inbound allow terminals")
    expect(existsSync(ran())).toBe(false)
    expect(await far()).not.toContain("INBOUND_DENIED")
    const own = await invoke({ verb: "integrate", params: asking("true") })
    expect(JSON.stringify(own)).not.toContain("INBOUND_DENIED")
  })
})

it("looking for worktrees in a folder of the caller's choice is not a read: git runs what that folder's config names", async () => {
  expect(await mcp("readonly", "discover-adoptable", { repo: base })).toContain("MCP_FORBIDDEN")
  expect(await mcp("standard", "discover-adoptable", { repo: base })).not.toContain("MCP_FORBIDDEN")
})

it("a pull request's base branch that looks like an option never reaches git diff", async () => {
  expect(await resolveBase(worktree, "--output=pwn")).not.toBe("--output=pwn")
  expect(await resolveBase(worktree, "release")).toBe("release")
})
