import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { deliveryLockPath, withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { type HostedSessionRpc, writeHostedPrompt } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { acquire, release } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import { describe, expect, it, vi } from "vitest"

function recordingRpc(log: string[]): HostedSessionRpc {
  return {
    request: async <T>(name: string, payload?: unknown): Promise<T> => {
      if (name === "pty.write") log.push((payload as { data?: string })?.data ?? "")
      return {} as T
    },
  }
}

function interleaved(log: readonly string[]): boolean {
  return log.some((data, i) => data.startsWith("\x1b[200~") && !(log[i + 1] ?? "").endsWith("\r"))
}

describe("concurrent delivery into one session", () => {
  it("does not interleave two senders' paste/submit pairs on the same key", async () => {
    const log: string[] = []
    const rpc = recordingRpc(log)
    await Promise.all([
      writeHostedPrompt(rpc, "task::tab-1", "report A", { ready: true }),
      writeHostedPrompt(rpc, "task::tab-1", "report B", { ready: true }),
    ])
    expect(log).toHaveLength(4)
    expect(interleaved(log)).toBe(false)
    expect(log.filter((d) => d.startsWith("\x1b[200~")).sort()).toEqual([
      "\x1b[200~report A\x1b[201~",
      "\x1b[200~report B\x1b[201~",
    ])
  })

  it("waits its turn however long the line is, and never types into another sender's message", async () => {
    const log: string[] = []
    const held = deliveryLockPath("task::tab-9")
    const token = await acquire(held)
    const sent = writeHostedPrompt(recordingRpc(log), "task::tab-9", "report", { ready: true })
    await new Promise((resolve) => setTimeout(resolve, 200))
    const now = Date.now()
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now + 20_000)
    await new Promise((resolve) => setTimeout(resolve, 200))
    clock.mockRestore()
    const typedWhileHeld = log.length
    await release(held, token)
    await sent
    expect(typedWhileHeld).toBe(0)
    expect(log).toHaveLength(2)
  })

  it("delivers anyway when the lock never comes free", async () => {
    const lockDir = mkdtempSync(path.join(tmpdir(), "rove-deliver-lock-"))
    const held = deliveryLockPath("task::tab-1", lockDir)
    await acquire(held)
    let ran = false
    await withDeliveryLock(
      "task::tab-1",
      async () => {
        ran = true
      },
      { lockDir, timeoutMs: 60 },
    )
    expect(ran).toBe(true)
  })
})
