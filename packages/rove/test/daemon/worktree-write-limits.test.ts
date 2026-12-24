import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import {
  HERE,
  LINKED,
  OUTSIDE,
  bootMachine,
  invoke,
  mcp,
  outward,
  secret,
  worktree,
} from "./worktree-limits-fixture.ts"

describe("where a caller may write files", () => {
  const text = "written from afar"
  const base = createHash("sha256").update(OUTSIDE).digest("hex")
  const hook = () => join(worktree, ".git", "hooks", "pre-commit")

  it("lets the owner save any file, through a link too", async () => {
    setInbound("terminals", false)
    await invoke({ verb: "worktree-write", params: { "task-id": HERE, path: "link.md", text, base } })
    expect(readFileSync(secret, "utf8")).toBe(text)
  })

  it("keeps a limited caller out of everything but the worktree's own files, on this computer and another", async () => {
    await bootMachine()
    const write = (id: string, path: string, more: ApiParams = {}): ApiParams => ({
      "task-id": id,
      path,
      text,
      ...more,
    })
    const far = (params: ApiParams) =>
      invoke({ verb: "worktree-write", params, forwarded: true }).then((reply) => JSON.stringify(reply))
    const callers: [string, (path: string, more?: ApiParams) => Promise<string>][] = [
      ["MCP_FORBIDDEN", (path, more) => mcp("standard", "worktree-write", write(HERE, path, more))],
      ["MCP_FORBIDDEN", (path, more) => mcp("standard", "worktree-write", write(LINKED, path, more))],
      ["INBOUND_DENIED", (path, more) => far(write(HERE, path, more))],
    ]
    const fresh = join(dirname(secret), "new.md")
    for (const [i, [code, ask]] of callers.entries()) {
      setInbound("terminals", code !== "INBOUND_DENIED")
      for (const path of outward()) expect(await ask(path, { base }), path).toContain(code)
      for (const path of [fresh, "linkdir/new.md", "../outside/new.md"]) expect(await ask(path), path).toContain(code)
      expect(await ask(hook())).toContain("off limits")
      expect(await ask(fresh, { more: true })).toContain(code)
      const staged = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(await ask("docs/a.md", { more: true }))?.[0]
      expect(staged).toBeDefined()
      expect(await ask(fresh, { staged: staged as string, offset: text.length })).toContain(code)
      expect(await ask(hook(), { staged: staged as string, offset: text.length })).toContain("off limits")
      const mine = `docs/new-${i}.md`
      await ask(mine)
      expect(readFileSync(join(worktree, mine), "utf8")).toBe(text)
    }
    expect(await mcp("readonly", "worktree-write", write(HERE, "docs/no.md"))).toContain("MCP_FORBIDDEN")
    expect(readFileSync(secret, "utf8")).toBe(OUTSIDE)
    for (const path of [fresh, hook(), join(worktree, "docs", "no.md")]) expect(existsSync(path), path).toBe(false)
  })
})
