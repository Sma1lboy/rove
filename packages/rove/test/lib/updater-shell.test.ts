import { updaterShell, updaterShellFailureHint } from "@sma1lboy/rove-core/lib/node/process/updater-shell.ts"
import { describe, expect, it } from "vitest"

describe("updaterShell", () => {
  it("stays bare `sh` on POSIX — never $SHELL", () => {
    expect(updaterShell({ platform: "darwin", env: { SHELL: "/usr/local/bin/fish" } })).toBe("sh")
    expect(updaterShell({ platform: "linux", env: {} })).toBe("sh")
  })

  it("resolves Git for Windows' bash on win32, where `sh` is not on PATH", () => {
    const shell = updaterShell({
      platform: "win32",
      env: { ProgramFiles: "C:\\Program Files" },
      exists: (p) => p === "C:\\Program Files\\Git\\bin\\bash.exe",
    })
    expect(shell).toBe("C:\\Program Files\\Git\\bin\\bash.exe")
  })

  it("names the real path when Git for Windows is missing, so the spawn error says so", () => {
    const shell = updaterShell({ platform: "win32", env: {}, exists: () => false })
    expect(shell).toBe("C:\\Program Files\\Git\\bin\\bash.exe")
    expect(shell).not.toBe("bash.exe")
  })
})

describe("updaterShellFailureHint", () => {
  it("names the missing dependency on win32 and hands over the manual route", () => {
    const hint = updaterShellFailureHint({ platform: "win32" })
    expect(hint).toContain("Git for Windows")
    expect(hint).toContain("npm install -g")
  })
})
