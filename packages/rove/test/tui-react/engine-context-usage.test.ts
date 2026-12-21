import { daemonRuntime } from "@/core/daemon-runtime"
import type { EngineContextSnapshot } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, test, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/engine/core/registry.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/core/registry.ts")>()
  return { ...actual, protocolEntry: vi.fn(actual.protocolEntry) }
})

async function narrow(snapshot: EngineContextSnapshot | undefined) {
  const { protocolEntry } = await import("@sma1lboy/rove-core/engine/core/registry.ts")
  vi.mocked(protocolEntry).mockReturnValueOnce({
    history: { readUsageSnapshot: async () => snapshot },
  } as unknown as ReturnType<typeof protocolEntry>)
  return await daemonRuntime.readEngineContextUsage("claude", "session-1")
}

describe("readEngineContextUsage", () => {
  test("a snapshot carries the context reading through", async () => {
    expect(
      await narrow({ context_tokens: 547_500, context_window_tokens: 200_000, context_tokens_approximate: true }),
    ).toEqual({ contextTokens: 547_500, contextWindowTokens: 200_000, approximate: true })
  })

  test("no context reading still returns null — the meter's gate is unchanged", async () => {
    expect(await narrow({ context_window_tokens: 200_000 })).toBeNull()
    expect(await narrow(undefined)).toBeNull()
  })
})
