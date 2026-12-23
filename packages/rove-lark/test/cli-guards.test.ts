import { describe, expect, it, spyOn } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runLarkCli } from "../src/cli.ts"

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

it("rove lark status does not say messages arrive while Rove's daemon is not running", () => {
  const home = mkdtempSync(join(tmpdir(), "rove-lark-status-"))
  try {
    mkdirSync(join(home, ".rove", "lark"), { recursive: true })
    writeFileSync(
      join(home, ".rove", "lark", "config.json"),
      JSON.stringify({ botOpenId: "ou", botName: "Team", allow: [], tone: "direct", savedAt: "2026-12-20" }),
    )
    const cli = JSON.stringify(join(import.meta.dir, "../src/cli.ts"))
    const run = Bun.spawnSync([process.execPath, "-e", `await (await import(${cli})).runLarkCli(["status"])`], {
      cwd: join(import.meta.dir, ".."),
      env: { ...process.env, ROVE_HOME_DIR: home, ROVE_DAEMON_SOCKET_PATH: join(home, "none.sock") },
    })
    const out = run.stdout.toString()
    expect(run.exitCode).toBe(0)
    expect(run.stderr.toString()).toBe("")
    expect(out).toContain("Lark: Not receiving messages. ")
    expect(out).toContain("rove daemon restart")
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
