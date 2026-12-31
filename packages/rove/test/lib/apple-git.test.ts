import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  QUIET_GIT,
  appleGitMissing,
  keepAppleGitQuiet,
  quietGitLine,
} from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { validateRepoPath } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const newMac = { platform: "darwin", tools: () => false } as const
const setUpMac = { platform: "darwin", tools: () => true } as const
let home = ""
let was: string | undefined

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-apple-git-"))
  was = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
})
afterEach(() => {
  if (was === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = was
  rmSync(home, { recursive: true, force: true })
})

describe.skipIf(process.platform !== "darwin")("Apple's git stub on a new Mac", () => {
  it("never runs the stub: git answers that it is missing, in Rove and in the sessions it starts", () => {
    const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" }
    keepAppleGitQuiet(env, newMac)
    keepAppleGitQuiet(env, newMac)
    const dir = join(home, ".rove", "bin", "no-git")
    expect(env.PATH).toBe(`${dir}:/usr/bin:/bin`)
    expect(quietGitLine(env)).toBe(`export PATH='${dir}':"$PATH"\n`)
    expect(appleGitMissing(env, newMac)).toBe(true)
    const out = spawnSync("/bin/sh", ["-c", QUIET_GIT.replace("/usr/bin/xcode-select", "/usr/bin/false")])
    expect(out.status).toBe(127)
    expect(out.stderr.toString()).toContain("xcode-select --install")
  })

  it("leaves a Mac with the tools alone, and a git that is not Apple's", () => {
    const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" }
    keepAppleGitQuiet(env, setUpMac)
    expect(env.PATH).toBe("/usr/bin:/bin")
    expect(quietGitLine(env)).toBe("")
    expect(appleGitMissing({ PATH: "/nowhere:/usr/bin" }, { platform: "linux", tools: () => false })).toBe(false)
  })

  it("a folder is not called 'not a repository' when git is what is missing", () => {
    const path = process.env.PATH
    try {
      process.env.PATH = "/usr/bin:/bin"
      keepAppleGitQuiet(process.env, newMac)
      writeFileSync(join(home, ".rove", "bin", "no-git", "git"), "#!/bin/sh\nexit 127\n")
      expect(validateRepoPath(home)).toMatch(/git not found/)
    } finally {
      process.env.PATH = path
    }
  })
})
