import { searchOtherMachines } from "@sma1lboy/rove-core/engine/history/search/other-machines.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import type { ApiEnvelope } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { describe, expect, it } from "vitest"

const failed = (code: string) => ({ ok: false, error: { code, message: code } }) as unknown as ApiEnvelope
const found = {
  ok: true,
  result: {
    query: "relay token",
    matches: [{ taskId: "far", title: "Relay", role: "user", at: "2026-11-05T00:00:00Z", snippet: "relay token" }],
    skipped: [{ taskId: "old", reason: "engine-unsupported" }],
    truncated: false,
  },
} as unknown as ApiEnvelope

describe("searching the other machines", () => {
  it("names the ones that never answer or are too old, lets them go at the deadline, and keeps what the rest found", async () => {
    let hung: AbortSignal | undefined
    const answers: Record<string, ApiEnvelope> = {
      deck: found,
      old: failed("MACHINE_VERSION_SKEW"),
      off: failed("MACHINE_UNREACHABLE"),
      bare: failed("NO_REMOTE_CHECKOUT"),
    }
    const result = await searchOtherMachines(
      { query: "relay token" },
      {
        machines: () => ["deck", "old", "off", "bare", "hung"].map((alias) => ({ alias }) as MachineEntry),
        ask: (entry, _params, signal) => {
          if (entry.alias !== "hung") return Promise.resolve(answers[entry.alias] ?? null)
          hung = signal
          return new Promise(() => {})
        },
        deadlineMs: 20,
      },
    )

    expect(result.matches.map((match) => [match.taskId, match.machine])).toEqual([["far", "deck"]])
    expect(result.skipped).toEqual([{ taskId: "old", reason: "engine-unsupported" }])
    expect(result.notSearched).toEqual([
      { machine: "old", reason: "too-old" },
      { machine: "off", reason: "no-answer" },
      { machine: "hung", reason: "no-answer" },
    ])
    expect(hung?.aborted).toBe(true)
  })
})
