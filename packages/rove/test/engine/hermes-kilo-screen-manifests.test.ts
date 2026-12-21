import { CONTRIB_ENGINES } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import { type EngineScreenManifest, classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { describe, expect, it } from "vitest"

function manifest(id: string): EngineScreenManifest {
  const found = CONTRIB_ENGINES[id]?.screenManifest
  if (!found) throw new Error(`no screen manifest for ${id}`)
  return found
}

describe("hermes screen manifest", () => {
  const hermes = manifest("hermes")

  it("reads a dangerous-command approval as blocked", () => {
    expect(
      classifyScreen(
        hermes,
        ["This command is dangerous:", "  rm -rf /tmp/build", "↑/↓ to select   enter confirm"].join("\n"),
      ),
    ).toBe("blocked")
  })

  it("reads a clarification prompt and a confirmation dialog as blocked", () => {
    expect(classifyScreen(hermes, "Hermes needs your input:\n  Which branch?\n  press enter to send")).toBe("blocked")
    expect(classifyScreen(hermes, "Approve once, or cancel?\n  type 1/2/3")).toBe("blocked")
  })

  it("reads a credential prompt as blocked without needing a key hint", () => {
    expect(classifyScreen(hermes, "sudo password required to continue")).toBe("blocked")
    expect(classifyScreen(hermes, "\u{1F511} for anthropic api")).toBe("blocked")
  })

  it("reads a streaming turn as working", () => {
    expect(classifyScreen(hermes, "Editing src/app.ts…\n  ctrl+c to interrupt")).toBe("working")
    expect(classifyScreen(hermes, "Thinking…\n  ctrl+c cancel")).toBe("working")
  })

  it("does not claim blocked on a trigger word with no dialog footer", () => {
    expect(classifyScreen(hermes, "I'll skip that — running it would be dangerous.")).toBeNull()
    expect(classifyScreen(hermes, "The approval workflow lives in .github/workflows.")).toBeNull()
    expect(classifyScreen(hermes, "Read the \u{1F511} emoji docs")).toBeNull()
  })

  it("does not claim blocked on a bare footer hint", () => {
    expect(classifyScreen(hermes, "Pick a file\n  ↑/↓ to select   enter confirm")).toBeNull()
  })

  it("answers null on a resting screen (no idle rule, by design)", () => {
    expect(classifyScreen(hermes, "Hermes Agent v2.1\n❯ ")).toBeNull()
  })
})

describe("kilo screen manifest", () => {
  const kilo = manifest("kilo")

  it("reads the permission banner as blocked", () => {
    expect(classifyScreen(kilo, "△ Permission required\n  write src/app.ts")).toBe("blocked")
  })

  it("reads a selection dialog as blocked when the navigation hint is there too", () => {
    expect(classifyScreen(kilo, "Choose a tool\n  ↑↓ select   enter confirm   esc dismiss")).toBe("blocked")
    expect(classifyScreen(kilo, "Choose a tool\n  ⇆ tab   enter toggle   esc dismiss")).toBe("blocked")
  })

  it("reads a running turn as working", () => {
    expect(classifyScreen(kilo, "working...   esc interrupt")).toBe("working")
  })

  it("does not claim blocked on a partial dialog", () => {
    expect(classifyScreen(kilo, "Choose a tool\n  enter confirm   esc dismiss")).toBeNull()
    expect(classifyScreen(kilo, "Choose a tool\n  ↑↓ select   esc dismiss")).toBeNull()
    expect(classifyScreen(kilo, "Choose a tool\n  ↑↓ select   enter confirm")).toBeNull()
  })

  it("answers null on a resting screen (no idle rule, by design)", () => {
    expect(classifyScreen(kilo, "Kilo\n❯ type a message")).toBeNull()
  })
})

describe("mastracode catalog entry", () => {
  it("declares no screen rules and classifies nothing", () => {
    const mastracode = manifest("mastracode")
    expect(mastracode.rules).toEqual([])
    expect(classifyScreen(mastracode, "anything at all\n  esc to cancel")).toBeNull()
  })
})
