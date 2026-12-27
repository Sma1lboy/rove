import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { forwardParams, retryOnMachine, takeMachineFlag } from "@sma1lboy/rove-api/cli/api/runtime/forward-cli.ts"
import { parseFlags } from "@sma1lboy/rove-api/cli/api/verbs/flags.ts"
import { findVerb } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { afterEach, describe, expect, it } from "vitest"

describe("rove api --machine", () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  it("is a transport flag in both spellings, never a verb flag", () => {
    expect(takeMachineFlag(["--machine", "narwhal", "--task-id", "t1"])).toEqual({
      machine: "narwhal",
      rest: ["--task-id", "t1"],
    })
    expect(takeMachineFlag(["--machine=narwhal", "--pretty"])).toEqual({ machine: "narwhal", rest: ["--pretty"] })
  })

  it("rejects a missing or empty --machine value with BAD_FLAG instead of running locally", () => {
    expect(() => takeMachineFlag(["--machine"])).toThrow(/--machine requires a value/)
    expect(() => takeMachineFlag(["--machine", "--pretty"])).toThrow(/--machine requires a value/)
    expect(() => takeMachineFlag(["--machine="])).toThrow(/--machine requires a value/)
  })

  it("keeps a refused call's retry on the machine that refused it", () => {
    const data = { engine: "codex", nextCommandArgs: ["api", "add", "--command=claude"] }
    expect(retryOnMachine(data, "narwhal")).toEqual({
      engine: "codex",
      nextCommandArgs: ["api", "add", "--command=claude", "--machine", "narwhal"],
    })
    expect(retryOnMachine({ nextCommandArgs: ["daemon", "status"] }, "narwhal")).toEqual({
      nextCommandArgs: ["daemon", "status"],
    })
  })

  it("preserves repeatable flags as string arrays when forwarding", () => {
    const verb = findVerb("add")!
    const { flags } = parseFlags(
      ["--repo", "/srv/a", "--repo", "/srv/b", "--prompt", "hi"],
      new Set(),
      new Set(["repo"]),
    )
    expect(forwardParams(verb, flags)).toEqual({ repo: ["/srv/a", "/srv/b"], prompt: "hi" })
  })

  it("sends a prompt file's text, since the other machine cannot read this one's files", () => {
    dir = mkdtempSync(join(tmpdir(), "rove-fwd-"))
    const file = join(dir, "prompt.md")
    writeFileSync(file, "fix the flaky test\n")
    const verb = findVerb("add")!
    const { flags } = parseFlags(["--repo", "/srv/rove", "--prompt-file", file])
    expect(forwardParams(verb, flags)).toEqual({ repo: "/srv/rove", prompt: "fix the flaky test\n" })
  })
})
