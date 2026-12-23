import { describe, expect, it, spyOn } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runLarkCli } from "../src/cli.ts"
import { LarkStore } from "../src/store.ts"

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit(${code})`)
  }
}

describe("rove lark cli guards", () => {
  it("prints usage for verb --help without running or mutating config", async () => {
    const out: string[] = []
    const outSpy = spyOn(process.stdout, "write").mockImplementation(((s: string) => {
      out.push(s)
      return true
    }) as never)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await runLarkCli(["allow", "--help"])
      await runLarkCli(["tone", "--help"])
      expect(out.join("")).toContain("Usage: rove lark")
      expect(exitSpy).not.toHaveBeenCalled()
    } finally {
      outSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })

  it("rejects bad --brand and unknown flags with exit 2", async () => {
    const errSpy = spyOn(process.stderr, "write").mockImplementation(() => true)
    const exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new ExitError(code)
    }) as never)
    try {
      await expect(runLarkCli(["connect", "--brand=invalid"])).rejects.toThrow("exit(2)")
      await expect(runLarkCli(["allow"])).rejects.toThrow("exit(2)")
      await expect(runLarkCli(["allow", "--bogus"])).rejects.toThrow("exit(2)")
    } finally {
      errSpy.mockRestore()
      exitSpy.mockRestore()
    }
  })
})

it("rove lark status does not say messages arrive while Rove's daemon is not running", async () => {
  const saved = { home: process.env.ROVE_HOME_DIR, socket: process.env.ROVE_DAEMON_SOCKET_PATH }
  const home = mkdtempSync(join(tmpdir(), "rove-lark-status-"))
  process.env.ROVE_HOME_DIR = home
  process.env.ROVE_DAEMON_SOCKET_PATH = join(home, "none.sock")
  const out: string[] = []
  const outSpy = spyOn(process.stdout, "write").mockImplementation(((s: string) => out.push(s) > 0) as never)
  try {
    new LarkStore().writeConfig({ botOpenId: "ou", botName: "Team", allow: [], tone: "direct", savedAt: "2026-12-20" })
    await runLarkCli(["status"])
    expect(out.join("")).toContain("Lark: Not receiving messages. ")
    expect(out.join("")).toContain("rove daemon restart")
  } finally {
    outSpy.mockRestore()
    for (const [key, value] of [
      ["ROVE_HOME_DIR", saved.home],
      ["ROVE_DAEMON_SOCKET_PATH", saved.socket],
    ] as const) {
      if (value === undefined) Reflect.deleteProperty(process.env, key)
      else process.env[key] = value
    }
    rmSync(home, { recursive: true, force: true })
  }
})
