import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveGitBinary } from "@sma1lboy/rove-daemon/daemon/worktree/git-binary.ts"
import { describe, expect, it } from "vitest"

const real = () => process.execPath

describe.skipIf(process.platform === "win32")("resolveGitBinary", () => {
  it("swaps the macOS /usr/bin/git shim for the git xcrun points at", () => {
    expect(resolveGitBinary({ PATH: "/usr/bin" }, "darwin", real)).toBe(process.execPath)
  })

  it("keeps the git the user put first on PATH, and plain git off macOS or when xcrun fails", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-git-bin-"))
    writeFileSync(join(dir, "git"), "#!/bin/sh\n")
    chmodSync(join(dir, "git"), 0o755)
    try {
      expect(resolveGitBinary({ PATH: `${dir}:/usr/bin` }, "darwin", real)).toBe("git")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    expect(resolveGitBinary({ PATH: "/usr/bin" }, "linux", real)).toBe("git")
    const fails = () => {
      throw new Error("xcrun: error: invalid active developer path")
    }
    expect(resolveGitBinary({ PATH: "/usr/bin" }, "darwin", fails)).toBe("git")
  })
})
