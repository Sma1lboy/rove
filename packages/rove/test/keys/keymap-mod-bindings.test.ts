import { extractModKeybindings } from "@sma1lboy/rove-client/keys/keymap-mod-bindings.ts"
import { describe, expect, it } from "vitest"

describe("extractModKeybindings", () => {
  it("parses pane: and action: values with normalized chords", () => {
    const { entries, warnings } = extractModKeybindings(
      { mods: { "Ctrl+G": "pane:examples.lazygit.git", f6: "action: examples.notify.test" } },
      "darwin",
    )
    expect(entries).toEqual([
      { chord: "ctrl+g", kind: "pane", target: "examples.lazygit.git" },
      { chord: "f6", kind: "action", target: "examples.notify.test" },
    ])
    expect(warnings).toEqual([])
  })

  it("platform overlay wins per chord", () => {
    const { entries } = extractModKeybindings(
      {
        mods: { "ctrl+g": "pane:examples.lazygit.git" },
        darwin: { mods: { "ctrl+g": "action:examples.notify.test" } },
      },
      "darwin",
    )
    expect(entries).toEqual([{ chord: "ctrl+g", kind: "action", target: "examples.notify.test" }])
    const linux = extractModKeybindings({ mods: { "ctrl+g": "pane:examples.lazygit.git" } }, "linux")
    expect(linux.entries[0]?.kind).toBe("pane")
  })

  it("warns and skips malformed values and bad chords", () => {
    const { entries, warnings } = extractModKeybindings(
      {
        mods: {
          "ctrl+g": "examples.lazygit.git",
          "": "pane:examples.lazygit.git",
          f7: { pane: "x" },
        },
      },
      "linux",
    )
    expect(entries).toEqual([])
    expect(warnings).toHaveLength(3)
  })
})
