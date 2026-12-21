import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { type HostedSessionRpc, pastePromptWhenEngineUp } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { describe, expect, it, vi } from "vitest"

function session(key: string) {
  return { key, alive: true, pid: 42, command: ["engine"], title: "engine" }
}

function echoingEngine(): HostedSessionRpc {
  let written = ""
  const request = (name: string, payload: unknown) => {
    if (name === "pty.peek")
      return Promise.resolve({
        exists: true,
        alive: true,
        offset: 0,
        data: Buffer.from(`\x1b[?2004h${written}`).toString("base64"),
      })
    if (name === "pty.write") {
      written += (payload as { data?: string })?.data ?? ""
      return Promise.resolve({})
    }
    return Promise.resolve({ sessions: [session("task-a::tab-1")] })
  }
  return { request: request as HostedSessionRpc["request"] }
}

function markerLandsAfter(marker: string, nth: number, code: string) {
  let sleepsUntilMarker = 0
  const sleep = async () => {
    if (sleepsUntilMarker === nth) return
    sleepsUntilMarker += 1
    if (sleepsUntilMarker === nth) fs.writeFileSync(marker, code)
  }
  return { sleep, sleepsUntilMarker: () => sleepsUntilMarker }
}

describe("pastePromptWhenEngineUp repo-init marker wait", () => {
  const noSleep = () => Promise.resolve()
  const withEngine = "  42   1 /bin/zsh -ilc kimi\n  43  42 kimi\n"

  it("waits for the init marker before budgeting engine-startup time", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-hosted-init-marker-"))
    const marker = path.join(tmp, "marker")
    const rpc = echoingEngine()

    const { sleep, sleepsUntilMarker } = markerLandsAfter(marker, 1, "0")
    const snapshot = vi.fn().mockResolvedValue(withEngine)

    const delivered = await pastePromptWhenEngineUp(rpc, "task-a::tab-1", "kimi", "fix it", {
      initMarkerPath: marker,
      initTimeoutMs: 50,
      sleep,
      snapshot,
    })

    expect(delivered).not.toBeNull()
    expect(sleepsUntilMarker()).toBe(1)
    expect(snapshot).toHaveBeenCalled()
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it("stops waiting on the first poll after a FAILING init records its outcome", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-hosted-init-failed-"))
    const marker = path.join(tmp, "marker")
    const rpc = echoingEngine()

    const { sleep, sleepsUntilMarker } = markerLandsAfter(marker, 2, "1")

    const delivered = await pastePromptWhenEngineUp(rpc, "task-a::tab-1", "kimi", "fix it", {
      initMarkerPath: marker,
      initTimeoutMs: 600_000,
      sleep,
      snapshot: async () => withEngine,
    })

    expect(delivered).not.toBeNull()
    expect(sleepsUntilMarker()).toBe(2)
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it("keeps waiting through an EMPTY pre-0.9.101 marker until a code is recorded", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-hosted-init-empty-"))
    const marker = path.join(tmp, "marker")
    fs.writeFileSync(marker, "")
    const rpc = echoingEngine()

    const { sleep, sleepsUntilMarker } = markerLandsAfter(marker, 3, "0")

    const delivered = await pastePromptWhenEngineUp(rpc, "task-a::tab-1", "kimi", "fix it", {
      initMarkerPath: marker,
      initTimeoutMs: 600_000,
      sleep,
      snapshot: async () => withEngine,
    })

    expect(delivered).not.toBeNull()
    expect(sleepsUntilMarker()).toBe(3)
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it("returns false if the session dies while waiting for the init marker", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rove-hosted-init-marker-"))
    const marker = path.join(tmp, "marker")
    const request = vi.fn().mockResolvedValue({ sessions: [{ ...session("task-a::tab-1"), alive: false }] })
    const rpc: HostedSessionRpc = { request }

    const delivered = await pastePromptWhenEngineUp(rpc, "task-a::tab-1", "kimi", "fix it", {
      initMarkerPath: marker,
      initTimeoutMs: 50,
      sleep: noSleep,
    })

    expect(delivered).toBeNull()
    fs.rmSync(tmp, { recursive: true, force: true })
  })
})
