import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { alreadyFollowed, coreToFollow, followedBy } from "@sma1lboy/rove-daemon/client/follow.ts"
import { type DaemonCore, daemonCorePath } from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-follow-"))
  mkdirSync(join(home, ".rove"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("HOME", home)
  vi.stubEnv("ROVE_DEV", "")
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function core(version: string, folder = version): DaemonCore {
  const root = join(home, folder)
  mkdirSync(join(root, "dist/cli"), { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ version }))
  writeFileSync(join(root, "dist/cli/rove-run.js"), "")
  return { version, invocation: [process.execPath, join(root, "dist/cli/rove-run.js")] }
}

const follow = (own: DaemonCore, running: Partial<DaemonCore> | null, mine = own.version) =>
  coreToFollow(mine, { own: () => own, running: async () => running })

it("is the running daemon's Rove when that is newer", async () => {
  const theirs = core("0.9.361")
  expect(await follow(core("0.9.360"), theirs)).toEqual(theirs)
  expect(await follow(core("0.9.361", "same"), theirs)).toBeNull()
  expect(await follow(core("0.9.362"), theirs)).toBeNull()
})

it("is nothing when the daemon does not say its command line, or its files are another version by now", async () => {
  expect(await follow(core("0.9.360"), { version: "0.9.361" })).toBeNull()
  const replaced = core("0.9.361", "npm")
  const own = core("0.9.355", "npm")
  expect(await follow(own, replaced)).toBeNull()
})

it("is the new files in one's own folder, for a window that still runs the old ones", async () => {
  const own = core("0.9.361", "npm")
  expect(await follow(own, own, "0.9.360")).toEqual(own)
})

it("is never a source checkout, and never for one", async () => {
  const source = { version: "0.9.361", invocation: [process.execPath, "/work/rove/src/cli/rove.ts"] }
  expect(await follow(core("0.9.360"), source)).toBeNull()
  expect(await follow({ ...source, version: "0.9.350" }, core("0.9.361"))).toBeNull()
})

it("is the newest Rove this home had when no daemon runs", async () => {
  const last = core("0.9.361")
  writeFileSync(daemonCorePath(home), JSON.stringify(last))
  expect(await follow(core("0.9.360"), null)).toEqual(last)
})

it("hands over once", () => {
  const { proc, env } = followedBy(core("0.9.361"), ["--web", "--port", "1"])
  expect(proc.argv.slice(-3)).toEqual(["--web", "--port", "1"])
  expect(alreadyFollowed(env)).toBe(true)
  expect(alreadyFollowed(env)).toBe(false)
})
