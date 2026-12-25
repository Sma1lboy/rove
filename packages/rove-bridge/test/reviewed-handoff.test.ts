import { expect, test } from "bun:test"
import { argvToParams } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { newTabInvocation, newTabRequest } from "../src/feeds/new-tab.ts"

test("reviewed handoffs carry exactly the edited message to the selected target", () => {
  const args = { kind: "handoff", engine: "codex", prompt: "approved only" }
  const child = newTabInvocation("T1", newTabRequest({ ...args, model: "example", effort: "high" }))
  expect(argvToParams(child.verb, child.argv)).toEqual({
    parent: "T1",
    "no-worktree": "true",
    "no-dispatcher": "true",
    command: "codex",
    model: "example",
    effort: "high",
    prompt: "approved only",
  })
  const pins = { model: "example", effort: "high" }
  const replace = newTabInvocation("T1", newTabRequest({ ...args, ...pins, replaceTab: "tab-3" }))
  expect(argvToParams(replace.verb, replace.argv)).toEqual({
    "task-id": "T1",
    tab: "tab-3",
    replace: "true",
    plain: "true",
    "reviewed-handoff": "true",
    command: "codex",
    model: "example",
    effort: "high",
    prompt: "approved only",
  })
  const defaults = newTabInvocation("T1", newTabRequest({ ...args, model: "", effort: "" }))
  expect(argvToParams(defaults.verb, defaults.argv)).toMatchObject({ model: "", effort: "" })
  expect(() => newTabRequest({ ...args, engine: "" })).toThrow()
  expect(() => newTabRequest({ ...args, prompt: "  " })).toThrow()
})
