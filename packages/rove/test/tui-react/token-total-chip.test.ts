import { daemonRuntime } from "@/core/daemon-runtime"
import type { EngineUsageSnapshot } from "@sma1lboy/rove-core/types/engine.ts"
import { describe, expect, test, vi } from "vitest"

vi.mock("@sma1lboy/rove-core/engine/registry.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sma1lboy/rove-core/engine/registry.ts")>()
  return { ...actual, protocolEntry: vi.fn(actual.protocolEntry) }
})

async function narrow(snapshot: EngineUsageSnapshot | undefined) {
  const { protocolEntry } = await import("@sma1lboy/rove-core/engine/registry.ts")
  vi.mocked(protocolEntry).mockReturnValueOnce({
    history: { readUsageSnapshot: async () => snapshot },
  } as unknown as ReturnType<typeof protocolEntry>)
  return await daemonRuntime.readEngineContextUsage("claude", "session-1")
}

describe("readEngineContextUsage", () => {
  test("a full snapshot carries every token count through", async () => {
    expect(
      await narrow({
        input_tokens: 41_000,
        output_tokens: 3_600,
        cache_read_input_tokens: 812_000,
        cache_creation_input_tokens: 24_500,
        context_tokens: 547_500,
        context_window_tokens: 200_000,
        context_tokens_approximate: true,
      }),
    ).toEqual({
      contextTokens: 547_500,
      contextWindowTokens: 200_000,
      approximate: true,
      inputTokens: 41_000,
      outputTokens: 3_600,
      cacheReadTokens: 812_000,
      cacheCreationTokens: 24_500,
    })
  })

  test("a field the adapter omitted is ABSENT, never zero", async () => {
    const usage = await narrow({
      input_tokens: 10,
      output_tokens: 20,
      context_tokens: 30,
    } as EngineUsageSnapshot)
    expect(usage).toEqual({ contextTokens: 30, inputTokens: 10, outputTokens: 20 })
    expect(usage && "cacheReadTokens" in usage).toBe(false)
    expect(usage && "cacheCreationTokens" in usage).toBe(false)
  })

  test("no context reading still returns null — the meter's gate is unchanged", async () => {
    expect(await narrow({ input_tokens: 10, output_tokens: 20 })).toBeNull()
    expect(await narrow(undefined)).toBeNull()
  })
})
