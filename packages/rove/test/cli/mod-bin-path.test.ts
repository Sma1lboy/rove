import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { resolveModBinPath } from "../../src/cli/mod/mod-bin-path.ts"

const dir = mkdtempSync(join(tmpdir(), "rove-binpath-"))

function entry(name: string, mode: number): string {
  const path = join(dir, name)
  writeFileSync(path, "#!/usr/bin/env node\n")
  chmodSync(path, mode)
  return path
}

describe("resolveModBinPath", () => {
  it("uses the running entry point when it is a runnable file", () => {
    const packaged = entry("rove.js", 0o755)
    expect(resolveModBinPath(["node", packaged, "daemon", "start"])).toBe(packaged)
  })

  it("on Windows names the launcher, which finds Bun itself; elsewhere the running file", () => {
    const launcher = entry("rove.js", 0o755)
    const packaged = entry("rove-run.js", 0o755)
    const argv = ["bun", packaged, "daemon", "start"]
    expect(resolveModBinPath(argv, undefined, "win32")).toBe(launcher)
    expect(resolveModBinPath(argv, undefined, "linux")).toBe(packaged)
  })

  it("falls back to the invoked name when the entry needs a runtime in front", () => {
    const source = entry("rove.ts", 0o644)
    expect(resolveModBinPath(["bun", source, "daemon", "start"])).toBe("rove")
  })

  it("uses the executable itself when running from a compiled binary", () => {
    expect(resolveModBinPath(["/opt/rove", "daemon"], "file:///$bunfs/root/rove")).toBe(process.execPath)
  })
})
