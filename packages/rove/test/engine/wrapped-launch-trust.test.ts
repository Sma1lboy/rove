import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { worktreePathFor } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { execTempDir } from "../exec-temp-dir.ts"
import { stubUserHome } from "../user-home.ts"

const { bun, entry } = await vi.hoisted(async () => {
  const { execFileSync } = await import("node:child_process")
  const { fileURLToPath } = await import("node:url")
  return {
    bun:
      process.platform === "win32"
        ? "bun"
        : execFileSync("/bin/sh", ["-c", "command -v bun"], { encoding: "utf8" }).trim(),
    entry: fileURLToPath(new URL("../../src/cli/rove.ts", import.meta.url)),
  }
})
vi.mock("@sma1lboy/rove-core/lib/node/process/invocation.ts", () => ({
  roveCliInvocation: () => [bun, "--conditions=browser", entry],
  roveHookInvocation: () => ["rove"],
}))

const SESSION = "0b8f6a54-6a3c-4a51-9a55-0d6f0f3c1e11"
const SHELLS = ["/bin/zsh", "/bin/bash"].filter((shell) => fs.existsSync(shell))
const SHELL = SHELLS[0] ?? "/bin/sh"

let root: string
let repo: string
let worktree: string

const at = (...parts: string[]) => path.join(root, ...parts)
const projects = (file: string) => Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).projects ?? {})

function write(file: string, text: string, mode = 0o644): string {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, { mode })
  return file
}

function rc(body: string): void {
  const text = `export PATH="${at("bin")}:$PATH"\n${body}\n`
  write(at("home", ".zshrc"), text)
  write(at("home", ".bash_profile"), text)
}

const CPA = `claudecpa() { env CLAUDE_CONFIG_DIR="$HOME/.claude-cpa" ANTHROPIC_BASE_URL=http://127.0.0.1:9 claude --settings '{"a":"b c"}' "$@"; }`

beforeEach(() => {
  root = execTempDir("rwt-")
  repo = at("repo")
  fs.mkdirSync(repo)
  fs.mkdirSync(at("home"))
  stubUserHome(at("home"))
  vi.stubEnv("ROVE_HOME_DIR", at("rove"))
  worktree = worktreePathFor(repo, "otter")
  fs.mkdirSync(worktree, { recursive: true })
  write(
    at("bin", "claude"),
    `#!/bin/sh\n{ echo "cwd=$PWD"; echo "config=$CLAUDE_CONFIG_DIR"; echo "path=$PATH"; env | grep '^ROVE_LAUNCH_'; for a in "$@"; do echo "arg=[$a]"; done; } >> "${at("calls")}"\nexit "\${FAKE_EXIT:-0}"\n`,
    0o755,
  )
  rc(CPA)
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})

interface Run {
  shell?: string
  argv?: readonly string[]
  dir?: string
  kind?: "task" | "dir"
  repos?: readonly TaskRepoView[]
  after?: string
  prompt?: string
}

function run({ shell = SHELL, argv = ["claudecpa"], dir = worktree, kind = "task", repos, after, prompt }: Run = {}) {
  const launch = buildEngineSessionLaunch({
    task: { id: "task-1", kind, vendor: "claude", repo, repos },
    worktreePath: dir,
    shell,
    argv: [...argv, "--session-id", SESSION],
    promptIntent: { kind: "explicit", prompt: prompt ?? "fix it's\n$HOME" },
    protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
  })
  const script = `${launch.command[2]?.replace(/; \[ -n "\$__rove_shell_session" \] \|\| exec .*$/s, "")}\n${after ?? ""}`
  const result = spawnSync(shell, ["-ilc", script], {
    cwd: dir,
    encoding: "utf8",
    env: {
      HOME: at("home"),
      ROVE_HOME_DIR: at("rove"),
      PATH: "/usr/bin:/bin",
      SHELL: "/usr/bin/true",
      TERM: "dumb",
      TMPDIR: root,
    },
  })
  return { ...result, calls: fs.existsSync(at("calls")) ? fs.readFileSync(at("calls"), "utf8") : "" }
}

describe.skipIf(process.platform === "win32")(
  "a wrapped Claude launch trusts the worktree in the account it runs on",
  () => {
    test.each(SHELLS)("%s: the function's own config dir gets the trust, the default account is untouched", (shell) => {
      const original = '{"numStartups":3}'
      write(at("home", ".claude.json"), original)
      write(at("home", ".claude-cpa", ".claude.json"), '{"keep":1,"projects":{"/other":{"allowedTools":["Read"]}}}')

      const { calls } = run({ shell, after: `echo "after=$PATH" >> "${at("calls")}"; claude again` })

      const doc = JSON.parse(fs.readFileSync(at("home", ".claude-cpa", ".claude.json"), "utf8"))
      expect(doc.keep).toBe(1)
      expect(doc.projects["/other"]).toEqual({ allowedTools: ["Read"] })
      expect(doc.projects[worktree]).toMatchObject({ hasTrustDialogAccepted: true })
      expect(Object.keys(doc.projects)).toHaveLength(2)
      expect(fs.readFileSync(at("home", ".claude.json"), "utf8")).toBe(original)

      expect(calls).toContain(`cwd=${worktree}\nconfig=${at("home", ".claude-cpa")}\n`)
      expect(calls).toContain(
        `arg=[--settings]\narg=[{"a":"b c"}]\narg=[--session-id]\narg=[${SESSION}]\narg=[fix it's\n$HOME]\n`,
      )
      expect(calls).toContain("arg=[again]")
      expect(calls).not.toContain("ROVE_LAUNCH_")
      const paths = [...calls.matchAll(/^(?:path|after)=(.*)$/gm)].map((m) => m[1])
      expect(paths).toHaveLength(3)
      expect(new Set(paths).size).toBe(1)
    })

    test("a launch line that sets the config dir with env is trusted there too", () => {
      run({ argv: ["env", `CLAUDE_CONFIG_DIR=${at("alt")}`, "claude"] })
      expect(projects(at("alt", ".claude.json"))).toEqual([worktree])
      expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
    })

    test("plain claude keeps writing to the account the shell selects", () => {
      run({ argv: ["claude"] })
      expect(projects(at("home", ".claude.json"))).toEqual([worktree])
    })

    test("a helper call the wrapper makes on another account writes nothing there", () => {
      rc(`${CPA.replace("{ env", "{ claude --version; env")}`)
      const { calls } = run()
      expect(calls).toContain("arg=[--version]")
      expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
      expect(projects(at("home", ".claude-cpa", ".claude.json"))).toEqual([worktree])
    })

    test.each([["_headless"], ["claude _headless"], ["9f1c2d3e-0000-4000-8000-000000000000"]])(
      "a first message of %j does not change which account is trusted",
      (prompt) => {
        const { calls } = run({ prompt })
        expect(calls).toContain(`arg=[${prompt}]`)
        expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
        expect(projects(at("home", ".claude-cpa", ".claude.json"))).toEqual([worktree])
      },
    )

    test("a worktree that is gone when Claude starts is not trusted", () => {
      rc(`mv "${worktree}" "${at("moved")}"\n${CPA}`)
      const { calls } = run()
      expect(calls).toContain(`arg=[${SESSION}]`)
      expect(fs.existsSync(at("home", ".claude-cpa", ".claude.json"))).toBe(false)
    })

    test("a wrapper that runs Claude by absolute path is left to Claude's own question", () => {
      rc(`claudecpa() { CLAUDE_CONFIG_DIR="$HOME/.claude-cpa" "${at("bin", "claude")}" "$@"; }`)
      const { calls } = run()
      expect(calls).toContain(`arg=[${SESSION}]`)
      expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
      expect(fs.existsSync(at("home", ".claude-cpa", ".claude.json"))).toBe(false)
    })

    test("a wrapper that changes folder never gets that folder trusted", () => {
      rc(CPA.replace("{ env", `{ cd "${repo}"; env`))
      const { calls } = run()
      expect(calls).toContain(`cwd=${repo}\n`)
      expect(projects(at("home", ".claude-cpa", ".claude.json"))).toEqual([worktree])
    })

    test("Claude's exit code reaches the shell", () => {
      rc(`export FAKE_EXIT=7\n${CPA}`)
      expect(run().stdout).toContain("Engine exited (code 7)")
    })

    test.each([
      ["an adopted worktree elsewhere", () => at("adopted")],
      ["the managed folder itself", () => path.dirname(worktree)],
      ["a folder inside a worktree", () => path.join(worktree, "src")],
      ["a worktree Claude Code made in the repository", () => path.join(repo, ".claude", "worktrees", "x")],
      [
        "a link in the managed folder that points outside it",
        () => {
          fs.symlinkSync(repo, path.join(path.dirname(worktree), "link"))
          return path.join(path.dirname(worktree), "link")
        },
      ],
    ])("%s is never trusted", (_name, make) => {
      const dir = make()
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
      const { calls } = run({ dir })
      expect(calls).toContain(`arg=[${SESSION}]`)
      expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
      expect(fs.existsSync(at("home", ".claude-cpa", ".claude.json"))).toBe(false)
    })

    test("a folder session is never trusted", () => {
      run({ kind: "dir" })
      expect(fs.existsSync(at("home", ".claude-cpa", ".claude.json"))).toBe(false)
    })

    test("a worktree swapped for a link before Claude starts is not followed", () => {
      rc(`mv "${worktree}" "${at("moved")}"; ln -s "${repo}" "${worktree}"\n${CPA}`)
      run()
      expect(fs.existsSync(at("home", ".claude-cpa", ".claude.json"))).toBe(false)
    })

    test("an extra repository's worktree is trusted only when it is that repository's own managed one", () => {
      const api = at("api")
      fs.mkdirSync(api)
      const managed = worktreePathFor(api, "otter")
      const outside = at("outside")
      for (const dir of [managed, outside]) fs.mkdirSync(dir, { recursive: true })
      const view = (name: string, of: string, worktreePath: string, primary = false): TaskRepoView => ({
        name,
        repo: of,
        branch: "b",
        worktreePath,
        primary,
      })
      run({ repos: [view("web", repo, worktree, true), view("api", api, managed), view("docs", api, outside)] })
      expect(projects(at("home", ".claude-cpa", ".claude.json")).sort()).toEqual([managed, worktree].sort())
    })

    test.each([
      ["broken JSON", '{"projects":', 0o600],
      ["an empty file", "", 0o600],
      ["a read-only file", '{"keep":1}', 0o400],
      ["an unreadable file", '{"keep":1}', 0o000],
    ])("%s keeps its exact bytes and Claude still starts", (_name, bytes, mode) => {
      const file = write(at("home", ".claude-cpa", ".claude.json"), bytes)
      fs.chmodSync(file, mode)
      if (process.getuid?.() === 0 && mode !== 0o600) return
      const { calls } = run()
      expect(calls).toContain(`arg=[${SESSION}]`)
      expect(fs.statSync(file).mode & 0o777).toBe(mode)
      fs.chmodSync(file, 0o600)
      expect(fs.readFileSync(file, "utf8")).toBe(bytes)
      expect(fs.existsSync(at("home", ".claude.json"))).toBe(false)
    })

    test("a config that is a link stays a link and its target keeps its bytes", () => {
      const target = write(at("dotfiles", "claude.json"), '{"keep":1}')
      const link = at("home", ".claude-cpa", ".claude.json")
      fs.mkdirSync(path.dirname(link))
      fs.symlinkSync(target, link)
      run()
      expect(fs.readlinkSync(link)).toBe(target)
      expect(fs.readFileSync(target, "utf8")).toBe('{"keep":1}')
    })

    test("the process the wrapper starts is Claude itself, so its signals and job control reach it", () => {
      write(at("bin", "claude"), `#!/bin/sh\necho "claude=$$" >> "${at("calls")}"\n`, 0o755)
      rc(`claudecpa() { command claude "$@" & echo "child=$!" > "${at("child")}"; wait; }`)
      const { calls } = run()
      expect(calls.replace("claude=", "child=")).toBe(fs.readFileSync(at("child"), "utf8"))
      expect(projects(at("home", ".claude.json"))).toEqual([worktree])
    })
  },
)
