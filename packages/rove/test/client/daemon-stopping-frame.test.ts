import { handleOrchestratorEvent } from "@sma1lboy/rove-client/client/remote-orchestrator-events.ts"
import type { OrchestratorSignals } from "@sma1lboy/rove-client/client/remote-orchestrator-payloads.ts"
import { describe, expect, it } from "vitest"

function fakeSignals() {
  const state = { restarting: false, version: null as string | null }
  const signals = {
    setDaemonRestartingSig: (next: boolean) => {
      state.restarting = next
    },
    setDaemonVersionSig: (next: string | null) => {
      state.version = next
    },
  } as unknown as OrchestratorSignals
  return { signals, state }
}

describe("daemon.stopping", () => {
  it("a restart arms the refresh and carries the outgoing build", () => {
    const { signals, state } = fakeSignals()
    handleOrchestratorEvent("daemon.stopping", { reason: "restart", roveVersion: "0.9.160" }, signals)
    expect(state.restarting).toBe(true)
    expect(state.version).toBe("0.9.160")
  })

  it.each(["idle", "socket-lost", "stop"])("reason %s arms nothing", (reason) => {
    const { signals, state } = fakeSignals()
    handleOrchestratorEvent("daemon.stopping", { reason }, signals)
    expect(state.restarting).toBe(false)
  })

  it("a v4 daemon's empty payload arms nothing", () => {
    const { signals, state } = fakeSignals()
    handleOrchestratorEvent("daemon.stopping", {}, signals)
    expect(state.restarting).toBe(false)
    expect(state.version).toBe(null)
  })

  it("does not mistake a version for a reason", () => {
    const { signals, state } = fakeSignals()
    handleOrchestratorEvent("daemon.stopping", { roveVersion: "0.9.160" }, signals)
    expect(state.version).toBe("0.9.160")
    expect(state.restarting).toBe(false)
  })
})
