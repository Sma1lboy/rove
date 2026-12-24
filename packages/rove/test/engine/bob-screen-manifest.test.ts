import { BOB_SCREEN_MANIFEST } from "@sma1lboy/rove-core/engine/adapters/bob-local/screen.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { describe, expect, it } from "vitest"

describe("bob screen manifest", () => {
  const bob = BOB_SCREEN_MANIFEST

  const FOOTER = [
    " ─────────────────────────────────────────────",
    "  ❯   Build Anything, @ for context, / for commands, $ for skills",
    " ─────────────────────────────────────────────",
    "  Agent Mode · 74.6k / 270.0k (28%) · 0.149",
  ]

  it("reads the command-approval dialog as blocked", () => {
    const screen = [
      "  Execute Command",
      "  Command:          touch ./probe-small.txt",
      "  Approve commands:",
      "  │touch│",
      "  → Approve Once",
      "    Always Allow Command for task",
      "    Reject",
      "    ↑↓ (1/3)",
      "  Wait for input after execution: No (Tab to toggle)",
      "  Press Enter to confirm",
    ].join("\n")
    expect(classifyScreen(bob, screen)).toBe("blocked")
  })

  it("reads the browser sign-in wall as blocked", () => {
    const screen = ["  ∙∙● Complete sign-in in your browser…", "     (Press ESC or Ctrl+C to exit)"].join("\n")
    expect(classifyScreen(bob, screen)).toBe("blocked")
  })

  it("reads the first-run folder gate as blocked", () => {
    const screen = [
      "   Do you trust this folder?",
      "   Trusting a folder allows Bob Shell to execute commands it suggests.",
      "   → 1. Trust folder (hyena)",
      "     2. Trust parent folder (rove-c2566670e7c2)",
      "     3. Don't trust",
      "   Press ESC or CTRL+C to exit",
    ].join("\n")
    expect(classifyScreen(bob, screen)).toBe("blocked")
  })

  it("reads a streaming turn as working even though the idle footer is drawn", () => {
    const screen = ["   Branch splits from the trunk", " ⠸ Processing… (Enter to steer, Tab to queue)", ...FOOTER].join(
      "\n",
    )
    expect(classifyScreen(bob, screen)).toBe("working")
  })

  it("reads the resting composer as idle", () => {
    expect(classifyScreen(bob, ["• Branch splits from the trunk", ...FOOTER].join("\n"))).toBe("idle")
  })

  it("does not classify the startup splash", () => {
    const screen = [
      "  ─────────────────── Version 2.0.4 ───────────────────",
      "                      Did you know?",
      "        Use Shift+Tab to cycle through modes",
      "                   ∙∙∙ Initializing…",
      "            (Press ESC or Ctrl+C to exit)",
    ].join("\n")
    expect(classifyScreen(bob, screen)).toBeNull()
  })
})
