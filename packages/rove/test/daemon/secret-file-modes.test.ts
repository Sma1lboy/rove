import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AgentTurnsStore } from "@sma1lboy/rove-daemon/daemon/activity/agent-turns-store.ts"
import { recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { fileFreezeSink, freezeSession } from "@sma1lboy/rove-daemon/daemon/pty/pty-freeze-store.ts"
import { modConfigDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { writeModSettings } from "@sma1lboy/rove-daemon/mods/settings-env.ts"
import { afterEach, describe, expect, it } from "vitest"

const dirs: string[] = []
function tmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mode(path: string): number {
  return statSync(path).mode & 0o777
}

describe("stores that hold agent output or credentials are owner-only", () => {
  it("freezes a PTY session ring into a 0600 file inside a 0700 dir", () => {
    const dir = join(tmp("rove-modes-freeze-"), "pty-sessions")
    fileFreezeSink(dir).save(
      freezeSession({
        key: "t::tab-1",
        cwd: "/tmp",
        command: ["bash"],
        cols: 80,
        rows: 24,
        title: "t",
        totalBytes: 5,
        exit: null,
        chunks: [Buffer.from("AWS_SECRET_ACCESS_KEY=wJalr")],
        bytes: 26,
      }),
    )
    expect(mode(join(dir, "t%3A%3Atab-1.json"))).toBe(0o600)
    expect(mode(dir)).toBe(0o700)
  })

  it("writes pty-exits.json (which carries the dying process's last output) as 0600", () => {
    const path = join(tmp("rove-modes-exits-"), "pty-exits.json")
    recordPtyExit(
      {
        key: "t::tab-1",
        pid: 4242,
        exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" },
        tail: "GITHUB_TOKEN=ghp_x\nexiting",
      },
      path,
    )
    expect(mode(path)).toBe(0o600)
  })

  it("writes a mod's settings .env as 0600 inside a 0700 config dir", () => {
    const home = tmp("rove-modes-mod-")
    writeModSettings("p", { API_KEY: "sk-live-123" }, home)
    expect(mode(join(modConfigDir("p", home), ".env"))).toBe(0o600)
    expect(mode(modConfigDir("p", home))).toBe(0o700)
  })

  it("writes agent-turns.json as 0600", async () => {
    const path = join(tmp("rove-modes-turns-"), "agent-turns.json")
    const store = new AgentTurnsStore(path)
    await store.record([{ id: "turn-1", taskId: "task-1", startedAt: 1, endedAt: 2 }])
    expect(mode(path)).toBe(0o600)
  })
})
