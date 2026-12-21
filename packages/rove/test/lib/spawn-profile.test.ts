import { mkdtempSync, readFileSync } from "node:fs"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("spawn profile", () => {
  let dir: string
  let previous: string | undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-spawn-profile-"))
    previous = process.env.ROVE_SPAWN_PROFILE
    vi.resetModules()
  })

  afterEach(() => {
    if (previous === undefined) Reflect.deleteProperty(process.env, "ROVE_SPAWN_PROFILE")
    else process.env.ROVE_SPAWN_PROFILE = previous
  })

  it("writes one JSON line per spawn, carrying the site, argv and cwd", async () => {
    const target = join(dir, "spawns.log")
    process.env.ROVE_SPAWN_PROFILE = target
    const { recordSpawn, spawnProfileOn } = await import("@sma1lboy/rove-core/lib/node/process/spawn-profile.ts")
    expect(spawnProfileOn).toBe(true)

    recordSpawn("sidebar.worktreeChanges", ["git", "status", "--porcelain=v1"], "/wt/a")
    recordSpawn("engine.foregroundWalk", ["ps", "-A"])

    const rows = readFileSync(target, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      site: "sidebar.worktreeChanges",
      argv: ["git", "status", "--porcelain=v1"],
      cwd: "/wt/a",
      pid: process.pid,
    })
    expect(rows[1]).toMatchObject({ site: "engine.foregroundWalk" })
    expect(rows[1]).not.toHaveProperty("cwd")
  })

  it("touches no disk when the variable is unset", async () => {
    Reflect.deleteProperty(process.env, "ROVE_SPAWN_PROFILE")
    const { recordSpawn, spawnProfileOn } = await import("@sma1lboy/rove-core/lib/node/process/spawn-profile.ts")
    expect(spawnProfileOn).toBe(false)

    recordSpawn("sidebar.worktreeChanges", ["git", "status"], "/wt/a")

    expect(existsSync(join(dir, "spawns.log"))).toBe(false)
  })

  it("survives an unwritable target instead of taking the process down", async () => {
    process.env.ROVE_SPAWN_PROFILE = dir
    const { recordSpawn } = await import("@sma1lboy/rove-core/lib/node/process/spawn-profile.ts")
    expect(() => recordSpawn("tui.gitSnapshot", ["git", "status"], "/wt/a")).not.toThrow()
  })
})
