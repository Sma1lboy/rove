import { mergeActivityHooks, roveHookArgs } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { LEGACY_PRE_RENAME_RUNTIME_NAME as OLD } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"
import { describe, expect, it } from "vitest"
import { hookLine } from "./hook-line.ts"

const events = [{ event: "SessionStart", verb: "session-start" }] as const
const group = (command: string) => ({ hooks: [{ type: "command", command }] })
const current = group(hookLine("rove hook session-start --engine codex --hook-version 1"))
const merge = (doc: Record<string, unknown>) =>
  mergeActivityHooks(doc, true, events, ["rove"], { extraArgs: roveHookArgs("codex") })

describe("legacy hook migration", () => {
  it("collapses duplicate Codex SessionStart groups and stays stable on the next launch", () => {
    const migrated = merge({
      hooks: {
        SessionStart: [
          group(`${OLD} hook session-start --engine codex --hook-version 1`),
          group(`${OLD} hook session-start --engine codex`),
          current,
        ],
      },
    })
    expect(migrated).toEqual({ hooks: { SessionStart: [current] } })
    expect(merge(migrated)).toEqual(migrated)
  })

  it("preserves user commands and group metadata alongside legacy hooks", () => {
    const userHooks = [
      { type: "command", command: `${OLD} hook session-start && echo user` },
      { type: "command", command: `${OLD} hook session-start --custom-option` },
      { type: "command", command: `node /user/${OLD}.js hook session-start` },
      { type: "command", command: "echo user", timeout: 10 },
    ]
    expect(
      merge({
        extra: true,
        hooks: {
          SessionStart: [{ matcher: "*", hooks: [...group(`${OLD} hook session-start`).hooks, ...userHooks] }],
        },
      }),
    ).toEqual({ extra: true, hooks: { SessionStart: [{ matcher: "*", hooks: userHooks }, current] } })
  })
})
