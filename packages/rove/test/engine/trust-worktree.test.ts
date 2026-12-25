import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { trustAntigravityWorktree } from "@sma1lboy/rove-core/engine/adapters/antigravity-local/trust.ts"
import { trustCodexWorktree } from "@sma1lboy/rove-core/engine/adapters/codex-local/trust.ts"
import { trustCopilotWorktree } from "@sma1lboy/rove-core/engine/adapters/copilot-local/trust.ts"
import { kimiTrustFilePath, trustKimiWorktree } from "@sma1lboy/rove-core/engine/adapters/kimi-local/trust.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { trustClaudeWorktree } from "../../src/engine/claude-code-local/trust.ts"
import { corePath } from "../core-package.ts"
import "@sma1lboy/rove-core/engine/core/registry.ts"

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function tempHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "rove-trust-"))
  tempDirs.push(home)
  return home
}

const WORKTREE = "/wt/rove-task-1"

describe("trustKimiWorktree", () => {
  it("hashes the resolved path and lowercases the dirname segment", () => {
    const home = tempHome()
    const real = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "rove-real-"))
    tempDirs.push(real)
    const target = path.join(real, "Task-A")
    fs.mkdirSync(target)
    const link = path.join(real, "link")
    fs.symlinkSync(real, link)
    const viaLink = path.join(link, "Task-A")

    const file = kimiTrustFilePath(viaLink, home)
    expect(path.basename(file)).toBe(`wd_task-a_${createHash("sha256").update(target).digest("hex").slice(0, 12)}`)
    expect(kimiTrustFilePath(target, home)).toBe(file)
    trustKimiWorktree(viaLink, home)
    expect((JSON.parse(fs.readFileSync(file, "utf8")) as { root: string }).root).toBe(target)
  })

  it("is idempotent — an existing record is not rewritten", () => {
    const home = tempHome()
    trustKimiWorktree(WORKTREE, home)
    const file = kimiTrustFilePath(WORKTREE, home)
    fs.writeFileSync(file, JSON.stringify({ root: WORKTREE, trustedAt: 1 }))
    trustKimiWorktree(WORKTREE, home)
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ root: WORKTREE, trustedAt: 1 })
  })
})

describe("trustClaudeWorktree", () => {
  it("answers no to a bot's own CLAUDE.md for its work folder, and leaves other folders to ask", () => {
    const home = fs.realpathSync(tempHome())
    const work = path.join(home, ".rove", "bots", "ada", "work", "try")
    fs.mkdirSync(work, { recursive: true })
    const before = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = home
    try {
      trustClaudeWorktree(work, home)
      trustClaudeWorktree(WORKTREE, home)
    } finally {
      if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
      else process.env.ROVE_HOME_DIR = before
    }
    const { projects } = JSON.parse(fs.readFileSync(path.join(home, ".claude.json"), "utf8"))
    expect(projects[work]).toMatchObject({
      hasClaudeMdExternalIncludesApproved: false,
      hasClaudeMdExternalIncludesWarningShown: true,
    })
    expect(projects[WORKTREE]).not.toHaveProperty("hasClaudeMdExternalIncludesWarningShown")
  })

  it("merges into an existing store, preserving other projects and keys", () => {
    const home = tempHome()
    fs.writeFileSync(
      path.join(home, ".claude.json"),
      JSON.stringify({
        numStartups: 42,
        projects: {
          "/repo": { allowedTools: ["Bash(git *)"], hasTrustDialogAccepted: true },
          [WORKTREE]: { allowedTools: ["Read"] },
        },
      }),
    )
    trustClaudeWorktree(WORKTREE, home)
    const doc = JSON.parse(fs.readFileSync(path.join(home, ".claude.json"), "utf8"))
    expect(doc.numStartups).toBe(42)
    expect(doc.projects["/repo"]).toEqual({ allowedTools: ["Bash(git *)"], hasTrustDialogAccepted: true })
    expect(doc.projects[WORKTREE]).toMatchObject({
      allowedTools: ["Read"],
      hasTrustDialogAccepted: true,
      hasCompletedProjectOnboarding: true,
    })
  })

  it("merges trust into the active legacy store when both files exist", () => {
    const home = tempHome()
    const profile = path.join(home, ".claude")
    fs.mkdirSync(profile)
    const legacy = path.join(profile, ".config.json")
    const current = path.join(home, ".claude.json")
    fs.writeFileSync(legacy, '{"numStartups":9}')
    fs.writeFileSync(current, "{}")
    trustClaudeWorktree(WORKTREE, home)
    expect(JSON.parse(fs.readFileSync(legacy, "utf8"))).toMatchObject({
      numStartups: 9,
      projects: { [WORKTREE]: { hasTrustDialogAccepted: true } },
    })
    expect(fs.readFileSync(current, "utf8")).toBe("{}")
  })

  it("creates a fresh store when none exists, and skips a second accept", () => {
    const home = tempHome()
    trustClaudeWorktree(WORKTREE, home)
    const file = path.join(home, ".claude.json")
    expect(JSON.parse(fs.readFileSync(file, "utf8")).projects[WORKTREE].hasTrustDialogAccepted).toBe(true)
    const before = fs.readFileSync(file, "utf8")
    trustClaudeWorktree(WORKTREE, home)
    expect(fs.readFileSync(file, "utf8")).toBe(before)
  })
})

describe("trustCodexWorktree", () => {
  it("appends a trusted project table without touching existing config", () => {
    const home = tempHome()
    const dir = path.join(home, ".codex")
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, "config.toml")
    fs.writeFileSync(file, 'model = "gpt-5"\n\n[projects."/repo"]\ntrust_level = "trusted"\n')
    trustCodexWorktree(WORKTREE, home)
    const text = fs.readFileSync(file, "utf8")
    expect(text).toContain('model = "gpt-5"')
    expect(text).toContain(`[projects.${JSON.stringify(WORKTREE)}]\ntrust_level = "trusted"`)
  })

  it("repairs duplicate stanzas from a missed race — for any path, not just its own", () => {
    const home = tempHome()
    const dir = path.join(home, ".codex")
    fs.mkdirSync(dir, { recursive: true })
    const other = `[projects."/wt/other"]\n${'trust_level = "trusted"'}\n`
    fs.writeFileSync(path.join(dir, "config.toml"), `model = "gpt-5"\n\n${other}\n${other}`)
    trustCodexWorktree(WORKTREE, home)
    const text = fs.readFileSync(path.join(dir, "config.toml"), "utf8")
    expect(text.split(`[projects."/wt/other"]`)).toHaveLength(2)
    expect(text).toContain(`[projects.${JSON.stringify(WORKTREE)}]\ntrust_level = "trusted"`)
    expect(text).toContain('model = "gpt-5"')
    const headers = text.split("\n").filter((l) => l.startsWith("[projects."))
    expect(new Set(headers).size).toBe(headers.length)
  })

  it("waits for a rival writer holding the lock instead of overwriting it", async () => {
    const home = tempHome()
    const dir = path.join(home, ".codex")
    fs.mkdirSync(dir, { recursive: true })
    const lockFile = path.join(dir, "config.toml.rove.lock")
    const rival = spawn(
      process.execPath,
      [
        "-e",
        `const fs = require("node:fs");
         const lock = ${JSON.stringify(lockFile)};
         const fd = fs.openSync(lock, "wx");
         fs.writeFileSync(fd, String(process.pid));
         setTimeout(() => {
           fs.writeFileSync(${JSON.stringify(path.join(dir, "config.toml"))},
             '[projects."/wt/rival"]\\ntrust_level = "trusted"\\n');
           fs.closeSync(fd);
           fs.unlinkSync(lock);
         }, 300);`,
      ],
      { stdio: "ignore" },
    )
    try {
      await vi.waitFor(() => expect(fs.existsSync(lockFile)).toBe(true), { timeout: 2000, interval: 10 })
      trustCodexWorktree(WORKTREE, home)
      const text = fs.readFileSync(path.join(dir, "config.toml"), "utf8")
      expect(text).toContain('[projects."/wt/rival"]')
      expect(text).toContain(`[projects.${JSON.stringify(WORKTREE)}]`)
    } finally {
      rival.kill("SIGKILL")
    }
  })

  it("parallel spawns for the same worktree append exactly one stanza", async () => {
    const home = tempHome()
    const script = [
      `import { trustCodexWorktree } from ${JSON.stringify(corePath("engine/adapters/codex-local/trust.ts"))}`,
      "trustCodexWorktree(process.argv[1], process.argv[2])",
    ].join("\n")
    const children = Array.from({ length: 6 }, () => {
      const child = spawn("bun", ["-e", script, WORKTREE, home], { stdio: "ignore" })
      return new Promise<void>((resolve, reject) => {
        child.on("error", reject)
        child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`child exited ${code}`))))
      })
    })
    await Promise.all(children)
    const text = fs.readFileSync(path.join(home, ".codex", "config.toml"), "utf8")
    expect(text.split(`[projects.${JSON.stringify(WORKTREE)}]`)).toHaveLength(2)
    expect(fs.existsSync(path.join(home, ".codex", "config.toml.rove.lock"))).toBe(false)
  }, 30_000)
})

describe("trustAntigravityWorktree", () => {
  const settingsOf = (home: string) => path.join(home, ".gemini", "antigravity-cli", "settings.json")

  it("appends to trustedWorkspaces once, preserving the user's settings", () => {
    const home = tempHome()
    fs.mkdirSync(path.dirname(settingsOf(home)), { recursive: true })
    fs.writeFileSync(settingsOf(home), JSON.stringify({ model: "m", trustedWorkspaces: ["/repo"] }))
    trustAntigravityWorktree(WORKTREE, home)
    trustAntigravityWorktree(WORKTREE, home)
    expect(JSON.parse(fs.readFileSync(settingsOf(home), "utf8"))).toEqual({
      model: "m",
      trustedWorkspaces: ["/repo", WORKTREE],
    })
  })

  it("leaves a settings file it cannot parse untouched", () => {
    const home = tempHome()
    fs.mkdirSync(path.dirname(settingsOf(home)), { recursive: true })
    fs.writeFileSync(settingsOf(home), "{ not json")
    trustAntigravityWorktree(WORKTREE, home)
    expect(fs.readFileSync(settingsOf(home), "utf8")).toBe("{ not json")
  })
})

describe("trustCopilotWorktree", () => {
  const configOf = (home: string) => path.join(home, ".copilot", "config.json")

  it("appends to trustedFolders, preserving other keys and copilot's JSONC header", () => {
    const home = tempHome()
    fs.mkdirSync(path.join(home, ".copilot"), { recursive: true })
    fs.writeFileSync(
      configOf(home),
      `// User settings belong in settings.json.\n// This file is managed automatically.\n${JSON.stringify({ firstLaunchAt: "2026-01-01T00:00:00.000Z", trustedFolders: ["/repo"] }, null, 2)}`,
    )
    trustCopilotWorktree(WORKTREE, home)
    const raw = fs.readFileSync(configOf(home), "utf8")
    expect(raw.startsWith("// User settings belong in settings.json.")).toBe(true)
    const doc = JSON.parse(
      raw
        .split("\n")
        .filter((l) => !l.trim().startsWith("//"))
        .join("\n"),
    )
    expect(doc.firstLaunchAt).toBe("2026-01-01T00:00:00.000Z")
    expect(doc.trustedFolders).toEqual(["/repo", WORKTREE])
  })

  it("creates the config when absent and never double-appends", () => {
    const home = tempHome()
    trustCopilotWorktree(WORKTREE, home)
    expect(JSON.parse(fs.readFileSync(configOf(home), "utf8")).trustedFolders).toEqual([WORKTREE])
    const before = fs.readFileSync(configOf(home), "utf8")
    trustCopilotWorktree(WORKTREE, home)
    expect(fs.readFileSync(configOf(home), "utf8")).toBe(before)
  })

  it("treats a corrupt config as empty rather than refusing to trust", () => {
    const home = tempHome()
    fs.mkdirSync(path.join(home, ".copilot"), { recursive: true })
    fs.writeFileSync(configOf(home), "{ not json")
    trustCopilotWorktree(WORKTREE, home)
    expect(JSON.parse(fs.readFileSync(configOf(home), "utf8")).trustedFolders).toEqual([WORKTREE])
  })
})

describe("BUILTIN_ENGINES trust coverage", () => {
  const NO_TRUST_GATE: readonly string[] = ["omp"]

  it("every builtin engine pre-trusts a Rove worktree", async () => {
    const { BUILTIN_ENGINES } = await import("@sma1lboy/rove-core/engine/core/builtin-engines.ts")
    const missing = Object.entries(BUILTIN_ENGINES)
      .filter(([, entry]) => !entry.trustWorktree && !entry.trustWorktreeArgv)
      .map(([vendor]) => vendor)
      .filter((vendor) => !NO_TRUST_GATE.includes(vendor))
    expect(missing, `no trustWorktree hook: ${missing.join(", ")}`).toEqual([])
    expect(Object.keys(BUILTIN_ENGINES).sort()).toEqual(["bob", "claude", "codex", "copilot", "kimi", "omp", "pi"])
  })
})
