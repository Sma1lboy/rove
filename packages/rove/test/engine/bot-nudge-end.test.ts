import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { expect, it, vi } from "vitest"

it("only a look at the unfinished list that ended quietly is kept; a message about one thing leaves the rest due", () => {
  const out = vi.spyOn(process.stdout, "write").mockReturnValue(true)
  const look = (...said: string[]) => {
    const live = createLiveState("claude", ["default"], null)
    const turn = { sessionId: "", checkin: true, since: 1, stops: 0, accept: () => {} } as unknown as HostTurnState
    const nudged = vi.fn()
    const { host } = createHeadlessHostBridge({
      engine: "claude",
      cwd: "/",
      io: createHostIO("Claude"),
      live,
      reporter: { report: async () => {}, raiseGate: async () => false } as never,
      turn,
      report: () => {},
      nudged,
    })
    live.set({ working: true, checkin: true, nudge: true })
    for (const text of said) host.settle(text)
    host.turnEnd()
    return nudged.mock.calls
  }
  try {
    expect(look("[quiet]")).toEqual([["turn-complete", 1]])
    expect(look("The essay is still on page two.")).toEqual([])
    expect(look("The essay is still on page two.", "[quiet]")).toEqual([])
  } finally {
    out.mockRestore()
  }
})
