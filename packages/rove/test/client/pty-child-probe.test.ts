
import {
  type ChildProbeDeps,
  childProbeCommand,
  liveChildCount,
  runChildProbe,
} from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { describe, expect, it } from "vitest"

const ENV = { SystemRoot: "C:\\Windows", PATH: "C:\\tools\\bin" }
const norm = (path: string) => path.replace(/\\/g, "/").replace(/^[A-Za-z]:/, "")
const PS = "/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
const diskWith = (...present: string[]) => {
  const set = new Set(present)
  return (path: string) => set.has(norm(path))
}
const win = (over: ChildProbeDeps = {}): ChildProbeDeps => ({ platform: "win32", env: ENV, ...over })
const table = (out: string, seen: string[][] = []) => {
  const run = async (command: readonly string[]): Promise<string> => {
    seen.push([...command])
    return out
  }
  return { run, seen }
}

describe("childProbeCommand", () => {
  it("keeps POSIX on `ps`", () => {
    expect(childProbeCommand({ platform: "linux" })).toEqual(["ps", "-A", "-o", "ppid="])
    expect(childProbeCommand({ platform: "darwin" })).toEqual(["ps", "-A", "-o", "ppid="])
  })

  it("reads the Windows table with PowerShell 5.1 by absolute path", () => {
    const cmd = childProbeCommand(win({ exists: diskWith(PS) }))
    expect(norm(cmd[0] ?? "")).toBe(PS)
    expect(cmd.slice(1, 3)).toEqual(["-NoProfile", "-NonInteractive"])
    const script = cmd[cmd.length - 1] ?? ""
    expect(script).toContain("Get-CimInstance -ClassName Win32_Process")
    expect(script).not.toContain("&&")
    expect(script).toContain("Select-Object -ExpandProperty ParentProcessId")
    expect(script).toContain("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8")
  })

  it("falls back to a bare `powershell` when System32 is not where SystemRoot says", () => {
    expect(childProbeCommand(win({ exists: diskWith() }))[0]).toBe("powershell.exe")
    expect(childProbeCommand(win({ env: {}, exists: diskWith() }))[0]).toBe("powershell.exe")
  })
})

describe("liveChildCount", () => {
  it("counts the rows whose ppid is the host", async () => {
    const { run } = table(" 1 \n4242\n7\n4242\r\n")
    expect(await liveChildCount(4242, { platform: "linux", run })).toBe(2)
    expect(await liveChildCount(999, { platform: "linux", run })).toBe(0)
  })

  it("answers null — never zero — when the table could not be read", async () => {
    const { run } = table("")
    expect(await liveChildCount(1, { platform: "linux", run })).toBeNull()
    expect(
      await liveChildCount(1, {
        platform: "linux",
        run: async () => {
          throw new Error("ENOENT")
        },
      }),
    ).toBeNull()
  })

  it("answers null for a table with a row that is not a pid", async () => {
    const { run } = table("4242\ninvalid table\n")
    expect(await liveChildCount(4242, { platform: "linux", run })).toBeNull()
  })

  it("answers null when the probe fails after printing a partial table", async () => {
    const command = [process.execPath, "-e", "process.stdout.write('1\\n'); process.exit(7)"]
    await expect(runChildProbe(command, 10_000)).rejects.toThrow(/code 7/)
    const run = (_: readonly string[], timeoutMs: number) => runChildProbe(command, timeoutMs)
    expect(await liveChildCount(4242, { platform: "linux", run })).toBeNull()
  })

  it("asks Windows for the same number, and reads it with the same parser", async () => {
    const { run, seen } = table("4242\n8\n")
    expect(await liveChildCount(4242, win({ run, exists: diskWith(PS) }))).toBe(1)
    expect(seen[0]?.[0]).toContain("powershell")
  })

  it("bounds a probe that never answers, and kills the child it gave up on", async () => {
    const started = Date.now()
    await expect(runChildProbe([process.execPath, "-e", "setTimeout(() => {}, 30000)"], 200)).rejects.toThrow(
      /did not answer within 200ms/,
    )
    expect(Date.now() - started).toBeLessThan(5_000)
  })

  it("reads a real child's stdout to completion", async () => {
    const out = await runChildProbe([process.execPath, "-e", "process.stdout.write('7\\n9\\n')"], 10_000)
    expect(out.split("\n").filter((row) => row.trim() === "9")).toHaveLength(1)
  })
})
