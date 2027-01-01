import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { memberScript } from "@sma1lboy/rove-core/bots/group-session.ts"
import {
  keepSharedRoveCliShim,
  roveCliShimDir,
  roveCliShimExport,
} from "@sma1lboy/rove-core/engine/core/rove-cli-shim.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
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

  test("a session that outlives every Rove runs its hooks in silence, and says so for any other command", () => {
    const { entry, launcherDir } = fixture()
    const line = roveCliShimExport([join(launcherDir, "gone-bun"), entry])
    const nowhere = join(launcherDir, "nowhere")
    expect(inSession(line, nowhere, "rove hook turn-complete --engine claude 2>&1; echo $?")).toBe("0\n")
    expect(inSession(line, nowhere, "rove api bots 2>&1; echo $?")).toMatch(/rove[\s\S]*127\n$/)
  })

  test("when its Rove is gone, the one Rove Desktop keeps comes before PATH", () => {
    const { entry, launcherDir } = fixture()
    const line = roveCliShimExport([join(launcherDir, "gone-bun"), entry])
    const store = join(launcherDir, ".rove/core")
    mkdirSync(store, { recursive: true })
    writeFileSync(join(store, "rove"), '#!/bin/sh\necho "store $*"\n', { mode: 0o755 })
    expect(inSession(line, launcherDir, `HOME='${launcherDir}' rove api bots`)).toBe("store api bots\n")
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

  test("a session from before per-install shims runs the daemon's install, even after an older install repoints the shared script", async () => {
    const { entry, launcherDir } = fixture()
    const shared = join(process.env.ROVE_HOME_DIR as string, ".rove", "bin")
    const legacySession = ` PATH='${shared}':"$PATH"`
    const olderInstall = (): void =>
      writeFileSync(join(shared, "rove"), "#!/bin/sh\necho older-install\n", { mode: 0o755 })
    mkdirSync(shared, { recursive: true })
    olderInstall()
    expect(inSession(legacySession, launcherDir, "rove api send")).toBe("older-install\n")

    const stop = keepSharedRoveCliShim([process.execPath, entry])
    try {
      expect(inSession(legacySession, launcherDir, "rove api send")).toBe('["run","api","send"]\n')
      olderInstall()
      await vi.waitFor(() => expect(readFileSync(join(shared, "rove"), "utf8")).toContain(entry), { timeout: 5_000 })
      expect(inSession(legacySession, launcherDir, "rove api send")).toBe('["run","api","send"]\n')
    } finally {
      stop()
    }
  })

  test("a session started before an update runs the new install's commands once its daemon is up, also after an older `daemon start` was turned away", async () => {
    const { entry, launcherDir } = fixture()
    const old = join(launcherDir, "old-run.js")
    writeFileSync(old, "console.log('old')\n")
    const session = roveCliShimExport([process.execPath, old])
    expect(inSession(session, launcherDir, "rove api memory-add")).toBe("old\n")
    const stop = keepSharedRoveCliShim([process.execPath, entry])
    try {
      expect(inSession(session, launcherDir, "rove api memory-add")).toBe('["run","api","memory-add"]\n')
      keepSharedRoveCliShim([process.execPath, old])()
      expect(inSession(session, launcherDir, "rove api memory-add")).toBe("old\n")
      await vi.waitFor(
        () => expect(inSession(session, launcherDir, "rove api memory-add")).toBe('["run","api","memory-add"]\n'),
        { timeout: 5_000 },
      )
    } finally {
      stop()
    }
  })

  test("a bot's group session runs the same install's `rove` as its private chat", () => {
    const { launcherDir } = fixture()
    const script = memberScript("T-1", "grp-1", ["/bin/sh", "-c", "command -v rove"])
    const { stdout } = spawnSync("/bin/sh", ["-c", script], {
      env: { PATH: `${launcherDir}:/usr/bin:/bin` },
      encoding: "utf8",
    })
    expect(stdout).toBe(`${join(roveCliShimDir(roveCliInvocation({ sameInstall: true })), "rove")}\n`)
  })

  test("a compiled binary gets no shim", () => {
    fixture()
    expect(roveCliShimExport(["/usr/local/bin/rove"])).toBe("")
  })
})
