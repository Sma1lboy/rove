import { lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { stubUserHome } from "../user-home.ts"
import { skillHomeFixture } from "./skill-home-fixture.ts"

const mocks = vi.hoisted(() => ({ home: "" }))
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>()
  return { ...actual, homedir: () => mocks.home }
})

import {
  ROVE_SKILL_VERSION,
  installSkillErrors,
  refreshOutdatedSkills,
} from "@sma1lboy/rove-core/lib/node/skill-install.ts"

let fx: ReturnType<typeof skillHomeFixture>
beforeEach(() => {
  fx = skillHomeFixture(ROVE_SKILL_VERSION)
  mocks.home = fx.home
  stubUserHome(fx.home)
  vi.stubEnv("ROVE_HOME_DIR", undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  fx.cleanup()
})

describe("refreshOutdatedSkills", () => {
  it.each(["unset", "set to the default"])("updates outdated copies only, with ROVE_HOME_DIR %s", (how) => {
    if (how !== "unset") vi.stubEnv("ROVE_HOME_DIR", `${fx.home}/`)
    mkdirSync(join(fx.home, ".claude"))
    const codex = fx.installAt(".codex/skills/rove", ROVE_SKILL_VERSION - 1)
    const results = refreshOutdatedSkills(fx.source)
    expect(results.map((r) => [r.target.vendor, r.error])).toEqual([["codex", null]])
    expect(readFileSync(join(codex, "SKILL.md"), "utf8")).toBe(fx.skillBody(ROVE_SKILL_VERSION))
    expect(() => lstatSync(join(fx.home, ".claude", "skills"))).toThrow()
  })

  it("writes through an agent-skills symlink instead of replacing it", () => {
    const real = fx.installAt(".agents/skills/rove", ROVE_SKILL_VERSION - 1)
    mkdirSync(join(fx.home, ".claude", "skills"), { recursive: true })
    const link = join(fx.home, ".claude", "skills", "rove")
    symlinkSync(real, link)
    refreshOutdatedSkills(fx.source)
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(real, "SKILL.md"), "utf8")).toBe(fx.skillBody(ROVE_SKILL_VERSION))
  })

  it("leaves the user's copies alone when Rove runs on a state directory of its own, until they ask", () => {
    const codex = fx.installAt(".codex/skills/rove", ROVE_SKILL_VERSION - 1)
    const version = () => readFileSync(join(codex, "SKILL.md"), "utf8")
    vi.stubEnv("ROVE_HOME_DIR", join(fx.home, "sandbox"))
    expect(refreshOutdatedSkills(fx.source)).toEqual([])
    expect(version()).toBe(fx.skillBody(ROVE_SKILL_VERSION - 1))
    expect(installSkillErrors(fx.source)).toBeNull()
    expect(version()).toBe(fx.skillBody(ROVE_SKILL_VERSION))
  })

  it("does nothing when every copy is current", () => {
    fx.installAt(".codex/skills/rove", ROVE_SKILL_VERSION)
    expect(refreshOutdatedSkills(fx.source)).toEqual([])
  })
})
