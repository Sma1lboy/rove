import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  buildEngineSessionLaunch,
  engineLaunchLine,
  engineSessionKey,
  initMarkerSaysFinished,
  withCursorImages,
} from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { afterEach, describe, expect, test } from "vitest"
import { corePath } from "../core-package.ts"

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function makeWorktree(files: Record<string, string>): string {
  const worktree = fs.mkdtempSync(path.join(os.tmpdir(), "rove-session-launch-"))
  tempDirs.push(worktree)
  for (const [relativePath, content] of Object.entries(files)) {
    const file = path.join(worktree, relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  return worktree
}

describe("engine exit wrapper", () => {
  const run = (engine: string) =>
    execFileSync("/bin/sh", ["-c", engineLaunchLine(engine)], {
      env: { ...process.env, SHELL: "/usr/bin/true" },
    }).toString()

  test("a quit gets the quiet note and a shell, a failure or kill gets the banner", () => {
    expect(run("(exit 0)")).toContain("Engine ended.")
    expect(run("(exit 0)")).not.toContain("Engine exited")
    expect(run("(exit 3)")).toContain("Engine exited (code 3)")
    expect(run("sh -c 'kill -TERM $$'")).toContain("Engine exited (code 143)")
  })

  test("a suspended engine is not reported as exited", () => {
    expect(run(`(exit ${128 + os.constants.signals.SIGTSTP})`)).toBe("")
  })

  test("inside a shell session the engine returns to that shell instead of replacing it", () => {
    const out = execFileSync("/bin/sh", ["-c", `${engineLaunchLine("(exit 0)")}; echo same-shell`], {
      env: { ...process.env, SHELL: "/usr/bin/false", __rove_shell_session: "1" },
    }).toString()
    expect(out).toContain("same-shell")
  })
})

describe("hosted engine session launch", () => {
  test("uses the first engine tab as the canonical task session key", () => {
    expect(engineSessionKey("task-1")).toBe("task-1::tab-1")
  })

  test("builds an interactive shell launch with the explicit first prompt", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "claude", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })

    expect(launch.key).toBe("task-1::tab-1")
    expect(launch.command.slice(0, 2)).toEqual(["/bin/zsh", "-ilc"])
    expect(launch.command[2]).toContain("claude 'fix it'")
    expect(launch.command[2]).toContain("ROVE_TASK_ID='task-1'")
    expect(launch.command[2]).toContain("ROVE_TAB_ID='tab-1'")
    expect(launch.command[2]).toContain('exec "${SHELL:-/bin/sh}"')
  })

  test("a custom command line for a contrib engine still sends the first message through its argv hook", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "antigravity", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["agy", "--model", "gemini-4-neon-high", "--dangerously-skip-permissions"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })
    const script = launch.command[2] ?? ""
    expect(script).toContain("agy --model gemini-4-neon-high")
    expect(script).toContain("--dangerously-skip-permissions")
    expect(script).toContain("-i 'fix it'")
    expect(script.indexOf("--model gemini-4-neon-high")).toBeLessThan(script.indexOf("-i 'fix it'"))
  })

  describe("inline image env", () => {
    const launchFor = (vendor: "omp" | "claude" | "codex", inlineImages?: boolean) =>
      buildEngineSessionLaunch({
        task: { id: "task-1", kind: "task", vendor, repo: "/repo" },
        worktreePath: "/repo/.worktrees/task-1",
        shell: "/bin/zsh",
        argv: [vendor],
        promptIntent: { kind: "none" },
        protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
        inlineImages,
      }).command[2] as string

    test("cursor images are scoped to the Web engine command", () => {
      expect(withCursorImages(() => launchFor("codex"))).toContain("TERM_PROGRAM='rove-kitty' codex;")
      expect(withCursorImages(() => launchFor("claude"))).not.toContain("TERM_PROGRAM")
      expect(launchFor("codex", true)).not.toContain("TERM_PROGRAM")
    })

    test("omp launched from a Kitty-capable GUI gets the placeholder env", () => {
      const script = launchFor("omp", true)
      expect(script).toContain("PI_FORCE_IMAGE_PROTOCOL='kitty' PI_KITTY_PLACEHOLDERS='1' PI_FORCE_HYPERLINKS='1'")
    })

    test("a launch that never learned the outer terminal (daemon, CLI) gets none", () => {
      expect(launchFor("omp")).not.toContain("PI_")
      expect(launchFor("omp", false)).not.toContain("PI_")
    })

    test("engines that do not declare it get none even from a Kitty-capable GUI", () => {
      expect(launchFor("claude", true)).not.toContain("PI_")
    })
  })

  test("new-task intent puts the user's prompt on the argv, with nothing appended", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-9", kind: "task", vendor: "claude", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-9",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "new-task", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })
    expect(launch.command[2]).toContain("claude 'fix it'")
    expect(launch.command[2]).not.toContain("set-branch")
  })

  test("keeps a paste vendor's first message OUT of the argv and hands it to the spawner", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "kimi", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["kimi", "-y"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })

    expect(launch.command[2]).not.toContain("fix it")
    expect(launch.firstMessage).toBe("fix it")
  })

  test("an explicit argv override keeps the prompt on the launch line even for a paste vendor", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "kimi", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["kimi"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      firstMessageDelivery: "argv",
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })

    expect(launch.command[2]).toContain("kimi 'fix it'")
    expect(launch.firstMessage).toBeUndefined()
  })

  test("copilot carries the first message behind -i, never as a bare positional", () => {
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "copilot", repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      shell: "/bin/zsh",
      argv: ["copilot"],
      promptIntent: { kind: "explicit", prompt: "fix it" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })

    expect(launch.command[2]).toContain("copilot -i 'fix it'")
    expect(launch.firstMessage).toBeUndefined()
  })

  test("is owned by the engine layer without importing the retiring tmux runtime", () => {
    const source = fs.readFileSync(corePath("engine/session/session-launch.ts"), "utf8")
    expect(source).not.toMatch(/from ["'][^"']*tmux(?!-shim)/)
  })

  test("runs marker-gated repo init before the repo first message", () => {
    const worktree = makeWorktree({
      ".rove/init.sh": "export READY=1",
      ".rove/init-prompt.md": "read the repo docs",
    })
    const launch = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "claude", repo: worktree },
      worktreePath: worktree,
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "repo-init" },
      initTimeoutSeconds: 7,
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })
    const script = launch.command[2]

    expect(script).toContain("sh .rove/init.sh")
    expect(script).toContain("worktree-init")
    expect(script.indexOf("sh .rove/init.sh")).toBeLessThan(script.indexOf("claude 'read the repo docs'"))
    expect(launch.initMarkerPath).toContain("worktree-init")
    expect(launch.initTimeoutMs).toBe(7_000)
  })

  test("writes the init marker in the form the shell reads, not the OS's", () => {
    const script = engineLaunchLine("claude", {
      initScript: "echo hi",
      markerPath: "C:\\wt\\.rove\\worktree-init\\ab12",
      platform: "win32",
    })

    expect(script).toContain("[ ! -f '/c/wt/.rove/worktree-init/ab12' ]")
    expect(script).toContain("mkdir -p '/c/wt/.rove/worktree-init'")
    expect(script).not.toContain("\\wt\\")
  })

  test("leaves a POSIX marker path exactly as it is", () => {
    const script = engineLaunchLine("claude", {
      initScript: "echo hi",
      markerPath: "/repo/.rove/worktree-init/ab12",
      platform: "linux",
    })

    expect(script).toContain("[ ! -f '/repo/.rove/worktree-init/ab12' ]")
    expect(script).toContain("mkdir -p '/repo/.rove/worktree-init'")
  })

  describe("running the generated init script", () => {
    function launchScript(initScript: string, markerPath: string): string {
      return engineLaunchLine("printenv ROVE_INIT_PROBE || echo UNSET", {
        initScript,
        markerPath,
        timeoutSeconds: 10,
        platform: "linux",
      })
    }

    let runSeq = 0
    function runLaunch(cwd: string, script: string, env?: NodeJS.ProcessEnv): string {
      runSeq += 1
      const out = path.join(cwd, `run-${runSeq}.log`)
      execFileSync("/bin/sh", ["-c", `{ ${script}\n} > ${JSON.stringify(out)} 2>&1`], {
        cwd,
        stdio: "ignore",
        ...(env ? { env } : {}),
      })
      return fs.readFileSync(out, "utf8")
    }

    function scratch(): { dir: string; marker: string } {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-init-run-"))
      tempDirs.push(dir)
      return { dir, marker: path.join(dir, "state", "worktree-init", "abc123") }
    }

    test.each([
      ["echo ok", "0"],
      ["echo nope; exit 3", "3"],
    ])("records the init outcome in the marker (init %j → %j)", (initScript, expected) => {
      const { dir, marker } = scratch()
      runLaunch(dir, launchScript(initScript, marker))
      expect(fs.readFileSync(marker, "utf8")).toBe(expected)
    })

    test("re-runs init after a recorded failure, and stops re-running after a success", () => {
      const { dir, marker } = scratch()
      const counter = path.join(dir, "runs")
      const bump = `printf x >> ${JSON.stringify(counter)}`
      const runs = () => (fs.existsSync(counter) ? fs.readFileSync(counter, "utf8").length : 0)

      runLaunch(dir, launchScript(`${bump}; exit 1`, marker))
      expect(runs()).toBe(1)
      runLaunch(dir, launchScript(`${bump}; exit 1`, marker))
      expect(runs()).toBe(2)
      runLaunch(dir, launchScript(bump, marker))
      expect(runs()).toBe(3)
      runLaunch(dir, launchScript(bump, marker))
      expect(runs()).toBe(3)
    })

    test("restores the init script's exports for EVERY session, not just the first", () => {
      const { dir, marker } = scratch()
      const script = launchScript("export ROVE_INIT_PROBE=1", marker)
      expect(runLaunch(dir, script).split("\n")[0]).toBe("1")
      expect(runLaunch(dir, script).split("\n")[0]).toBe("1")
      expect(runLaunch(dir, script).split("\n")[0]).toBe("1")
    })

    test("two shells racing one worktree run init exactly once", () => {
      const { dir, marker } = scratch()
      const counter = path.join(dir, "runs")
      const script = launchScript(
        `printf x >> ${JSON.stringify(counter)}; export ROVE_INIT_PROBE=racewinner; sleep 1`,
        marker,
      )
      const out = path.join(dir, "race")
      execFileSync("/bin/sh", [
        "-c",
        `{ ${script}\n} > ${JSON.stringify(`${out}-a.log`)} 2>&1 & ` +
          `{ ${script}\n} > ${JSON.stringify(`${out}-b.log`)} 2>&1 & wait`,
      ])

      expect(fs.readFileSync(counter, "utf8").length).toBe(1)
      expect(fs.readFileSync(marker, "utf8")).toBe("0")
      const outputs = ["a", "b"].map((suffix) => fs.readFileSync(`${out}-${suffix}.log`, "utf8"))
      for (const output of outputs) expect(output).toMatch(/(?:^|\n)racewinner\n/)
      expect(outputs.join("")).toMatch(/Setting up the repository.*\nracewinner/)
    })

    function gitWorktree() {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-init-wt-")))
      tempDirs.push(root)
      const git = (...args: string[]) => execFileSync("git", args, { cwd: path.join(root, "repo"), stdio: "ignore" })
      fs.mkdirSync(path.join(root, "repo"))
      git("init", "-q")
      git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init")
      const worktree = path.join(root, "armadillo")
      const counter = path.join(root, "runs")
      const add = () => {
        git("worktree", "add", "-q", "--detach", worktree)
        fs.mkdirSync(path.join(worktree, ".rove"))
        fs.writeFileSync(path.join(worktree, ".rove", "init.sh"), `printf x >> ${JSON.stringify(counter)}\n`)
      }
      const build = () =>
        buildEngineSessionLaunch({
          task: { id: "task-1", kind: "task", repo: path.join(root, "repo") },
          worktreePath: worktree,
          shell: "/bin/sh",
          argv: ["true"],
          promptIntent: { kind: "none" },
          protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
        })
      const run = (built: ReturnType<typeof build>) => {
        runLaunch(worktree, built.command[2], { ...process.env, SHELL: "/usr/bin/true" })
        return fs.readFileSync(counter, "utf8").length
      }
      return { git, worktree, add, build, run }
    }

    test("a worktree re-created at a path an earlier one used runs init again", () => {
      const { git, worktree, add, build, run } = gitWorktree()
      for (const runsAfterTwoLaunches of [1, 2]) {
        add()
        run(build())
        const second = build()
        expect(run(second)).toBe(runsAfterTwoLaunches)
        fs.writeFileSync(`${second.initMarkerPath}.lock`, "")
        git("worktree", "remove", "--force", worktree)
      }
    })

    test("init that ran while `.git` couldn't be stat'd counts once it can be", () => {
      const { worktree, add, build, run } = gitWorktree()
      add()
      const dotGit = path.join(worktree, ".git")
      fs.renameSync(dotGit, `${dotGit}.hidden`)
      const blind = build()
      fs.renameSync(`${dotGit}.hidden`, dotGit)
      run(blind)
      expect(run(build())).toBe(1)
    })

    test("keeps the env dump 0600 — an init script's exports are where a key would be", () => {
      const { dir, marker } = scratch()
      runLaunch(dir, launchScript("export ROVE_INIT_PROBE=1", marker))
      expect(fs.statSync(`${marker}.env`).mode & 0o777).toBe(0o600)
    })

    test("carries only what init exported — never the first session's own identity", () => {
      const { dir, marker } = scratch()
      runLaunch(dir, launchScript("export ROVE_INIT_PROBE=1", marker), { ...process.env, ROVE_TAB_ID: "tab-1" })
      const dump = fs.readFileSync(`${marker}.env`, "utf8")
      expect(dump).toContain("ROVE_INIT_PROBE")
      expect(dump).not.toContain("ROVE_TAB_ID")
    })

    test("a failed init leaves no env dump behind", () => {
      const { dir, marker } = scratch()
      runLaunch(dir, launchScript("export ROVE_INIT_PROBE=1; exit 1", marker))
      expect(fs.existsSync(`${marker}.env`)).toBe(false)
    })

    test("an empty pre-0.9.101 marker re-runs init, and the shared predicate agrees", () => {
      const { dir, marker } = scratch()
      fs.mkdirSync(path.dirname(marker), { recursive: true })
      fs.writeFileSync(marker, "")
      expect(initMarkerSaysFinished(marker)).toBe(false)

      const counter = path.join(dir, "runs")
      runLaunch(dir, launchScript(`printf x >> ${JSON.stringify(counter)}`, marker))

      expect(fs.readFileSync(counter, "utf8")).toBe("x")
      expect(fs.readFileSync(marker, "utf8")).toBe("0")
      expect(initMarkerSaysFinished(marker)).toBe(true)
    })
  })

  describe("initMarkerSaysFinished", () => {
    test.each([
      ["absent — init never ran, or this launch deleted it to retry", null, false],
      ["empty — a pre-0.9.101 success touch the shell will re-run", "", false],
      ["a recorded success", "0", true],
      ["a recorded failure", "1", true],
    ])("%s", (_label, contents, finished) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-init-marker-"))
      tempDirs.push(dir)
      const marker = path.join(dir, "marker")
      if (contents !== null) fs.writeFileSync(marker, contents)
      expect(initMarkerSaysFinished(marker)).toBe(finished)
    })
  })

  test("every task, a directory session too, gets the worktree protocol with its own id", () => {
    const dir = buildEngineSessionLaunch({
      task: { id: "dir-1", kind: "dir", vendor: "claude" },
      worktreePath: "/repo",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "none" },
      protocolGates: { status: () => true, notes: () => false },
    })

    expect(dir.command[2]).toContain("report it by running")
    expect(dir.command[2]).toContain("task dir-1")
  })

  test("seeds both worktree and directory sessions with the repo's field notes", () => {
    const readNotes = (repoRoot: string) => {
      seen.push(repoRoot)
      return [{ text: "build needs --no-sandbox", author: "worker A" }]
    }
    const seen: string[] = []
    const card = buildEngineSessionLaunch({
      task: { id: "task-1", kind: "task", vendor: "claude", repo: "/repo" },
      worktreePath: "/worktree",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "none" },
      protocolGates: { status: () => false, notes: () => true, dispatcher: () => false },
      readNotes,
    })
    const dir = buildEngineSessionLaunch({
      task: { id: "dir-1", kind: "dir", vendor: "claude", repo: "/repo" },
      worktreePath: "/repo",
      shell: "/bin/zsh",
      argv: ["claude"],
      promptIntent: { kind: "none" },
      protocolGates: { status: () => false, notes: () => true },
      readNotes,
    })

    expect(card.command[2]).toContain("build needs --no-sandbox")
    expect(dir.command[2]).toContain("build needs --no-sandbox")
    expect(seen).toEqual(["/repo", "/repo"])
  })
})

test("a session in a bot's own work folder starts without the trust question; no other folder does", () => {
  const home = fs.realpathSync(makeWorktree({ "outside/x": "" }))
  const work = path.join(home, ".rove", "bots", "ada", "work")
  fs.mkdirSync(path.join(work, "try"), { recursive: true })
  fs.symlinkSync(path.join(home, "outside"), path.join(work, "link"))
  const before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  try {
    const launched = (dir: string) =>
      buildEngineSessionLaunch({
        task: { id: "dir-1", kind: "dir", vendor: "claude" },
        worktreePath: dir,
        shell: "/bin/zsh",
        argv: ["claude"],
        promptIntent: { kind: "none" },
      }).command[2]
    expect(launched(path.join(work, "try"))).toMatch(/_trust-claude-worktree\S* \S*--exact/)
    for (const dir of [work, path.join(work, "link"), path.join(home, "outside"), path.dirname(work)])
      expect(launched(dir)).not.toContain("_trust-claude-worktree")
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
  }
})

describe("remote projects", () => {
  const remote = {
    shell: "/bin/zsh",
    argv: ["claude"],
    promptIntent: { kind: "explicit" as const, prompt: "go" },
    protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
  }

  test("refuses a launch whose project is an ssh:// key", () => {
    expect(() =>
      buildEngineSessionLaunch({
        task: { id: "task-r", kind: "task", vendor: "claude", repo: "ssh://me@box/srv/app" },
        worktreePath: "/srv/rove/task-r",
        ...remote,
      }),
    ).toThrow(/hosted engine launch over SSH is not implemented/)
  })

  test("refuses one whose worktree is remote even when the repo key reads local", () => {
    expect(() =>
      buildEngineSessionLaunch({
        task: { id: "task-r", kind: "task", vendor: "claude", repo: "/repo" },
        worktreePath: "ssh://me@box/srv/rove/task-r",
        ...remote,
      }),
    ).toThrow(/hosted engine launch over SSH is not implemented/)
  })

  test("a local project is untouched", () => {
    expect(() =>
      buildEngineSessionLaunch({
        task: { id: "task-l", kind: "task", vendor: "claude", repo: "/repo" },
        worktreePath: "/repo/.worktrees/task-l",
        ...remote,
      }),
    ).not.toThrow()
  })
})
