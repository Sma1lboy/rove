import { expect, test } from "bun:test"
import { argvToParams } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { newTabInvocation, newTabRequest } from "../src/feeds/new-tab.ts"

test("reviewed handoffs carry exactly the edited message to the selected target", () => {
  const args = { kind: "handoff", engine: "codex", prompt: "approved only" }
  const child = newTabInvocation("T1", newTabRequest({ ...args, model: "example" }))
  expect(argvToParams(child.verb, child.argv)).toEqual({
    parent: "T1",
    "no-worktree": "true",
    "no-dispatcher": "true",
    command: "codex",
    model: "example",
    prompt: "approved only",
  })
  const replace = newTabInvocation("T1", newTabRequest({ ...args, replaceTab: "tab-3" }))
  expect(argvToParams(replace.verb, replace.argv)).toEqual({
    "task-id": "T1",
    tab: "tab-3",
    replace: "true",
    plain: "true",
    "reviewed-handoff": "true",
    command: "codex",
    prompt: "approved only",
  })
  expect(() => newTabRequest({ ...args, engine: "" })).toThrow()
  expect(() => newTabRequest({ ...args, prompt: "  " })).toThrow()
})
