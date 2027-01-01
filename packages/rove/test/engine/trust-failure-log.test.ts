import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { trustEngineWorktree } from "@sma1lboy/rove-core/engine/core/trust-worktree.ts"
import "@sma1lboy/rove-core/engine/core/registry.ts"
import { afterEach, expect, it, vi } from "vitest"

const logged = vi.hoisted(() => vi.fn())
vi.mock("@sma1lboy/rove-daemon/client/client-log.ts", () => ({ logClient: logged }))

const home = mkdtempSync(join(tmpdir(), "rove-trust-log-"))

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it("leaves a line when a folder could not be trusted, without quoting the config, and lets the engine start", () => {
  vi.stubEnv("PI_CODING_AGENT_DIR", join(home, "pi"))
  mkdirSync(join(home, "pi"))
  writeFileSync(join(home, "pi", "trust.json"), "SECRET not json")
  trustEngineWorktree("pi", "/wt/one")
  expect(logged.mock.calls).toEqual([["trust", expect.stringContaining("/wt/one")]])
  expect(JSON.stringify(logged.mock.calls)).not.toContain("SECRET")
})
