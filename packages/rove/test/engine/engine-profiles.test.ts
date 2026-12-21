import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  engineProfileDir,
  listProfilesForVendor,
  materializeEngineProfile,
  parseEngineProfiles,
  prepareEngineProfileEnv,
  resolveEngineProfile,
} from "@sma1lboy/rove-core/engine/routing/profiles.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { parse as parseToml } from "smol-toml"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let tmpRoot: string
let roveHome: string
let fakeUserHome: string

function writeState(state: Record<string, unknown>): void {
  const file = kvStatePath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(state))
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "rove-engine-profiles-"))
  roveHome = path.join(tmpRoot, "rove-home")
  fakeUserHome = path.join(tmpRoot, "user-home")
  fs.mkdirSync(roveHome, { recursive: true })
  fs.mkdirSync(fakeUserHome, { recursive: true })
  vi.stubEnv("ROVE_HOME_DIR", roveHome)
  vi.stubEnv("CLAUDE_CONFIG_DIR", "")
  vi.stubEnv("CODEX_HOME", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe("engine profile parsing and resolution", () => {
  it("parses valid entries, supports engine alias, and filters unsafe names and env keys", () => {
    const parsed = parseEngineProfiles({
      work: {
        vendor: "claude",
        description: "Work account",
        env: { ANTHROPIC_BASE_URL: "https://proxy.example", "BAD;KEY": "nope", NUMERIC: 123 },
        settings: { model: "opus" },
        sharedSubdirs: ["skills", "../escape", "plugins"],
      },
      codexTeam: {
        engine: "codex",
        env: { OPENAI_ORG_ID: "org-1" },
      },
      "../traversal": { vendor: "claude" },
      "bad/name": { vendor: "claude" },
      missingVendor: { description: "orphan" },
    })

    expect(Object.keys(parsed)).toEqual(["work", "codexTeam"])
    expect(parsed.work).toEqual({
      name: "work",
      vendor: "claude",
      description: "Work account",
      env: { ANTHROPIC_BASE_URL: "https://proxy.example" },
      settings: { model: "opus" },
      sharedSubdirs: ["skills", "plugins"],
    })
    expect(parsed.codexTeam).toEqual({
      name: "codexTeam",
      vendor: "codex",
      env: { OPENAI_ORG_ID: "org-1" },
    })
  })

  it("distinguishes valid match, invalid name, missing profile, and vendor mismatch", () => {
    const profiles = parseEngineProfiles({
      work: { vendor: "claude" },
      team: { vendor: "codex" },
    })

    expect(resolveEngineProfile("claude", "work", profiles)).toEqual({ ok: true, profile: profiles.work })
    expect(resolveEngineProfile("claude", "../bad", profiles)).toEqual({ ok: false, reason: "invalid_name" })
    expect(resolveEngineProfile("claude", "unknown", profiles)).toEqual({ ok: false, reason: "not_found" })
    expect(resolveEngineProfile("codex", "work", profiles)).toEqual({
      ok: false,
      reason: "vendor_mismatch",
      profileVendor: "claude",
    })
  })

  it("lists sorted vendor profiles with isolated profile directories", () => {
    const profiles = parseEngineProfiles({
      zebra: { vendor: "claude", description: "Z" },
      alpha: { vendor: "claude" },
      team: { vendor: "codex" },
    })
    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    expect(listProfilesForVendor("claude", profiles, profilesRoot)).toEqual([
      { name: "alpha", dir: path.join(profilesRoot, "claude", "alpha") },
      { name: "zebra", description: "Z", dir: path.join(profilesRoot, "claude", "zebra") },
    ])
    expect(listProfilesForVendor("codex", profiles, profilesRoot)).toEqual([
      { name: "team", dir: path.join(profilesRoot, "codex", "team") },
    ])
  })
})

describe("engine profile materialization", () => {
  it("symlinks declared shared subdirs, merges settings.json atomically, and isolates credentials", () => {
    const claudeSource = path.join(fakeUserHome, ".claude")
    fs.mkdirSync(path.join(claudeSource, "skills", "rove"), { recursive: true })
    fs.mkdirSync(path.join(claudeSource, "plugins", "cache"), { recursive: true })
    fs.writeFileSync(path.join(claudeSource, "skills", "rove", "SKILL.md"), "# skill")
    fs.writeFileSync(path.join(claudeSource, ".credentials.json"), '{"token":"main-secret"}')
    fs.writeFileSync(
      path.join(claudeSource, "settings.json"),
      JSON.stringify({ theme: "dark", alwaysThinkingEnabled: true, baseOnly: "from-base" }),
    )

    const profile = parseEngineProfiles({
      work: {
        vendor: "claude",
        env: { ANTHROPIC_BASE_URL: "https://corp.example", CLAUDE_CONFIG_DIR: "/ignored" },
        settings: { model: "opus" },
      },
    }).work

    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const first = materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })
    const expectedDir = engineProfileDir("claude", "work", profilesRoot)

    expect(first.dir).toBe(expectedDir)
    expect(first.env).toEqual({
      ANTHROPIC_BASE_URL: "https://corp.example",
      CLAUDE_CONFIG_DIR: expectedDir,
    })

    expect(fs.lstatSync(path.join(expectedDir, "skills")).isSymbolicLink()).toBe(true)
    expect(fs.readlinkSync(path.join(expectedDir, "skills"))).toBe(path.join(claudeSource, "skills"))
    expect(fs.lstatSync(path.join(expectedDir, "plugins")).isSymbolicLink()).toBe(true)
    expect(fs.readlinkSync(path.join(expectedDir, "plugins"))).toBe(path.join(claudeSource, "plugins"))
    expect(fs.existsSync(path.join(expectedDir, ".credentials.json"))).toBe(false)

    const mergedFirst = JSON.parse(fs.readFileSync(path.join(expectedDir, "settings.json"), "utf8"))
    expect(mergedFirst).toEqual({
      theme: "dark",
      alwaysThinkingEnabled: true,
      baseOnly: "from-base",
      model: "opus",
    })

    fs.writeFileSync(path.join(expectedDir, ".credentials.json"), '{"token":"work-secret"}')
    fs.writeFileSync(
      path.join(expectedDir, "settings.json"),
      JSON.stringify({ theme: "light", localOnly: "keep-me", model: "opus" }),
    )
    fs.writeFileSync(
      path.join(claudeSource, "settings.json"),
      JSON.stringify({ theme: "dark", alwaysThinkingEnabled: true, addedLater: 42 }),
    )

    materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })

    const mergedSecond = JSON.parse(fs.readFileSync(path.join(expectedDir, "settings.json"), "utf8"))
    expect(mergedSecond).toEqual({
      theme: "light",
      alwaysThinkingEnabled: true,
      addedLater: 42,
      localOnly: "keep-me",
      model: "opus",
    })
    expect(fs.readFileSync(path.join(expectedDir, ".credentials.json"), "utf8")).toBe('{"token":"work-secret"}')
    expect(fs.readdirSync(expectedDir).filter((name) => name.endsWith(".tmp"))).toEqual([])
  })

  it("writes Codex profile settings into its config.toml, not hooks.json", () => {
    const codexSource = path.join(fakeUserHome, ".codex")
    fs.mkdirSync(codexSource, { recursive: true })
    fs.writeFileSync(path.join(codexSource, "hooks.json"), '{"hooks":{}}')
    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const dir = engineProfileDir("codex", "work", profilesRoot)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "config.toml"), 'model = "old"\n\n[projects."/repo"]\ntrust_level = "trusted"\n')
    const staleHooksFromOlderRove = { hooks: {}, model: "gpt-5" }
    fs.writeFileSync(path.join(dir, "hooks.json"), JSON.stringify(staleHooksFromOlderRove))

    const profile = parseEngineProfiles({
      work: { vendor: "codex", settings: { model: "gpt-5", features: { shell_snapshot: false } } },
    }).work
    materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })

    expect(JSON.parse(fs.readFileSync(path.join(dir, "hooks.json"), "utf8"))).toEqual({ hooks: {} })
    expect(parseToml(fs.readFileSync(path.join(dir, "config.toml"), "utf8"))).toEqual({
      model: "gpt-5",
      features: { shell_snapshot: false },
      projects: { "/repo": { trust_level: "trusted" } },
    })
  })

  it("preserves independently customized subdirs and corrupt profile settings files", () => {
    const claudeSource = path.join(fakeUserHome, ".claude")
    fs.mkdirSync(path.join(claudeSource, "skills"), { recursive: true })
    fs.mkdirSync(path.join(claudeSource, "plugins"), { recursive: true })
    fs.writeFileSync(path.join(claudeSource, "settings.json"), '{"theme":"dark"}')

    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const dir = engineProfileDir("claude", "custom", profilesRoot)
    fs.mkdirSync(path.join(dir, "skills"), { recursive: true })
    fs.writeFileSync(path.join(dir, "skills", "custom.md"), "mine")
    fs.writeFileSync(path.join(dir, "settings.json"), "{ not valid json")

    const profile = parseEngineProfiles({ custom: { vendor: "claude" } }).custom
    materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })

    expect(fs.lstatSync(path.join(dir, "skills")).isSymbolicLink()).toBe(false)
    expect(fs.readFileSync(path.join(dir, "skills", "custom.md"), "utf8")).toBe("mine")
    expect(fs.lstatSync(path.join(dir, "plugins")).isSymbolicLink()).toBe(true)
    expect(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).toBe("{ not valid json")
  })

  it("ignores nested profile config env when resolving the base source directory", () => {
    const claudeSource = path.join(fakeUserHome, ".claude")
    fs.mkdirSync(path.join(claudeSource, "skills"), { recursive: true })
    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const activeProfileDir = engineProfileDir("claude", "outer", profilesRoot)
    fs.mkdirSync(activeProfileDir, { recursive: true })
    vi.stubEnv("CLAUDE_CONFIG_DIR", activeProfileDir)

    const profile = parseEngineProfiles({ inner: { vendor: "claude" } }).inner
    const out = materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })

    expect(fs.readlinkSync(path.join(out.dir as string, "skills"))).toBe(path.join(claudeSource, "skills"))
  })

  it("materializes codex profiles with CODEX_HOME, shared skills, and merged hooks.json", () => {
    const codexSource = path.join(fakeUserHome, ".codex")
    fs.mkdirSync(path.join(codexSource, "skills"), { recursive: true })
    fs.writeFileSync(path.join(codexSource, "auth.json"), '{"token":"main-codex"}')
    fs.writeFileSync(path.join(codexSource, "hooks.json"), JSON.stringify({ hooks: { Stop: [] } }))

    const profile = parseEngineProfiles({
      team: { vendor: "codex", env: { OPENAI_ORG_ID: "org-team" } },
    }).team

    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const out = materializeEngineProfile(profile, { profilesRoot, home: fakeUserHome })
    const expectedDir = engineProfileDir("codex", "team", profilesRoot)

    expect(out.env).toEqual({ OPENAI_ORG_ID: "org-team", CODEX_HOME: expectedDir })
    expect(fs.lstatSync(path.join(expectedDir, "skills")).isSymbolicLink()).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(expectedDir, "hooks.json"), "utf8"))).toEqual({
      hooks: { Stop: [] },
    })
    expect(fs.existsSync(path.join(expectedDir, "auth.json"))).toBe(false)
  })
})

describe("session-launch profile env injection", () => {
  it("exports configDirEnvVar and custom env vars when task.profile is set", () => {
    const sourceDir = path.join(fakeUserHome, "claude-src")
    fs.mkdirSync(path.join(sourceDir, "skills"), { recursive: true })
    writeState({
      engineProfiles: {
        work: {
          vendor: "claude",
          sourceDir,
          env: { ANTHROPIC_BASE_URL: "https://proxy.corp.example", CUSTOM_TAG: "hello world" },
        },
      },
    })

    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "claude", profile: "work", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "none" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })

    const script = launch.command[2] as string
    const expectedDir = path.join(roveHome, ".rove", "profiles", "claude", "work")
    expect(script).toContain(`CLAUDE_CONFIG_DIR='${expectedDir}'`)
    expect(script).toContain("ANTHROPIC_BASE_URL='https://proxy.corp.example'")
    expect(script).toContain("CUSTOM_TAG='hello world'")
    expect(fs.lstatSync(path.join(expectedDir, "skills")).isSymbolicLink()).toBe(true)
  })

  it("preserves configDirEnvVar on revive even if the profile was removed from state.json", () => {
    const profilesRoot = path.join(roveHome, ".rove", "profiles")
    const dir = engineProfileDir("codex", "retired", profilesRoot)
    fs.mkdirSync(dir, { recursive: true })
    writeState({})

    expect(prepareEngineProfileEnv("codex", "retired", { profilesRoot })).toEqual({ CODEX_HOME: dir })
  })
})
