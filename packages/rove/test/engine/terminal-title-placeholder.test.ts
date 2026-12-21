import { engineSessionIdFromTitle, isEnginePlaceholderTitle } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { describe, expect, it } from "vitest"

const CODEX_THREAD_TITLE = "01a00ee9-f0e9-7503-a11c-83b4eface0f6"

describe("engine placeholder titles", () => {
  it("reads codex's thread id back out of its own title", () => {
    expect(engineSessionIdFromTitle("codex", CODEX_THREAD_TITLE)).toBe(CODEX_THREAD_TITLE)
    expect(isEnginePlaceholderTitle(CODEX_THREAD_TITLE, "codex")).toBe(true)
  })

  it("a NAMED codex thread is a name, not a placeholder", () => {
    expect(engineSessionIdFromTitle("codex", "fix the flaky watcher test")).toBeNull()
    expect(isEnginePlaceholderTitle("fix the flaky watcher test", "codex")).toBe(false)
    expect(isEnginePlaceholderTitle(`resume ${CODEX_THREAD_TITLE}`, "codex")).toBe(false)
  })
})
