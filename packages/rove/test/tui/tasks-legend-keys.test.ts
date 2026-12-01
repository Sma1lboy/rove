import { legendCap, legendRowCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { RoveKeymap, resetKeymapToDefaults } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { applyKeymapOverrides } from "@sma1lboy/rove-client/keys/keymap-overrides.ts"
import { afterEach, describe, expect, test } from "vitest"

describe("tasks-pane legend keycap derivation", () => {
  afterEach(() => resetKeymapToDefaults())

  test("an override re-points the cap (hint.keys is refreshed in place)", () => {
    applyKeymapOverrides(RoveKeymap, [{ id: "task.new", keys: ["c"] }])
    expect(legendCap("task.new")).toBe("c")
    resetKeymapToDefaults()
    expect(legendCap("task.new")).toBe("n")
  })

  test("a composite row drops only the unbound id, keeping the survivors", () => {
    applyKeymapOverrides(RoveKeymap, [{ id: "tasks.renameBranch", keys: [] }])
    expect(legendCap("tasks.renameBranch")).toBeNull()
    expect(legendRowCap(["sidebar.rename", "tasks.renameBranch", "tasks.cycleEngine"])).toBe("r/v")
  })

  test("a fully-unbound row resolves to null so the caller drops it entirely", () => {
    applyKeymapOverrides(RoveKeymap, [{ id: "tasks.openWorktree", keys: [] }])
    expect(legendCap("tasks.openWorktree")).toBeNull()
    expect(legendRowCap(["tasks.openWorktree"])).toBeNull()
  })

  test("unknown id resolves to null (typo drops its row, never throws)", () => {
    expect(legendCap("tasks.doesNotExist")).toBeNull()
    expect(legendRowCap(["tasks.doesNotExist"])).toBeNull()
  })
})
