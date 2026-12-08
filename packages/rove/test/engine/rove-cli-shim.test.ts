import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { roveCliShimDir, roveCliShimExport } from "@sma1lboy/rove-core/engine/rove-cli-shim.ts"
import { afterEach, describe, expect, test, vi } from "vitest"

afterEach(() => {
  vi.unstubAllEnvs()
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "rcs-"))
  vi.stubEnv("ROVE_HOME_DIR", join(root, "h"))
  const entry = join(root, "rove-run.js")
  writeFileSync(entry, "console.log(JSON.stringify(['run', ...process.argv.slice(2)]))\n")
  const launcherDir = join(root, "npm-bin")
  mkdirSync(launcherDir)
  writeFileSync(join(launcherDir, "rove"), '#!/bin/sh\nprintf \'%s\\n\' "launcher $*" "$(command -v rove)"\n')
  chmodSync(join(launcherDir, "rove"), 0o755)
  return { entry, launcherDir }
}

function inSession(exportLine: string, launcherDir: string, script: string) {
  const r = spawnSync("/bin/sh", ["-c", `export${exportLine}\n${script}`], {
    env: { PATH: `${launcherDir}:/usr/bin:/bin` },
    encoding: "utf8",
  })
  return r.stdout
}

describe.skipIf(process.platform === "win32")("rove CLI shim on an engine session's PATH", () => {
  test("`rove` in the session resolves to the shim, which runs the entry on Bun with the args untouched", () => {
    const { entry, launcherDir } = fixture()
    const line = roveCliShimExport([process.execPath, entry])
    expect(inSession(line, launcherDir, "command -v rove")).toBe(
      `${join(roveCliShimDir([process.execPath, entry]), "rove")}\n`,
    )
    const direct = spawnSync(process.execPath, [entry, "api", "get-task", "--prompt", "a b 'c'"], { encoding: "utf8" })
    expect(inSession(line, launcherDir, `rove api get-task --prompt "a b 'c'"`)).toBe(direct.stdout)
  })

  test("a Bun path that no longer exists falls back to the original launcher on PATH, with the same args", () => {
    const { entry, launcherDir } = fixture()
    const line = roveCliShimExport([join(launcherDir, "gone-bun"), entry])
    expect(inSession(line, launcherDir, "rove --version x")).toBe(
      `launcher --version x\n${join(launcherDir, "rove")}\n`,
    )
  })

  test("a source checkout runs its own entry with its flags, so the session's `rove` has the verbs its daemon has", () => {
    const { entry, launcherDir } = fixture()
    const line = roveCliShimExport([process.execPath, "--conditions=browser", entry])
    expect(inSession(line, launcherDir, "rove api bots")).toBe('["run","api","bots"]\n')
  })

  test("a second install starting a session leaves the first install's sessions on their own CLI", () => {
    const { entry, launcherDir } = fixture()
    const preview = roveCliShimExport([process.execPath, entry])
    const worktree = join(launcherDir, "worktree-rove.ts")
    writeFileSync(worktree, "console.log('worktree')\n")
    const other = roveCliShimExport([process.execPath, worktree])
    expect(inSession(other, launcherDir, "rove api bots")).toBe("worktree\n")
    expect(inSession(preview, launcherDir, "rove api bots")).toBe('["run","api","bots"]\n')
  })

  test("a compiled binary gets no shim", () => {
    fixture()
    expect(roveCliShimExport(["/usr/local/bin/rove"])).toBe("")
  })
})
