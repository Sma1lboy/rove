import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  claudeRemoteNotes,
  claudeRemoteWorkspaceArgv,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/remote-workspace.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { addStaysHere } from "@sma1lboy/rove-core/machines/forward.ts"
import { forwardPort, forwardedMcp } from "@sma1lboy/rove-core/machines/remote-mcp.ts"
import {
  REMOTE_WORKSPACE_FILE,
  createRemoteLink,
  linkedWorktree,
  readRemoteWorkspace,
  remoteNotes,
  remoteShellInput,
  remoteWorkspaceDir,
  removeRemoteLink,
  rxScript,
} from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { RX_MARKER, windowsRxScript } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { serializeTask } from "@sma1lboy/rove-daemon/daemon/tasks/serialize-task.ts"
import { computeRepoId } from "@sma1lboy/rove-daemon/repo-id.ts"
import { describe, expect, test } from "vitest"
import {
  bashHookReply,
  callWorkspaceTool,
  fileHookReply,
  mcpReply,
} from "../../src/cli/machine/remote-workspace-cmd.ts"

const LOCAL_SSH = ["sh", "-c"]

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "rove-rw-"))
}

function fakeRemoteFiles(files: Map<string, string>) {
  return (command: string, stdin?: string) => {
    const name = /'([^']+)'$/.exec(command)?.[1] ?? ""
    if (command.includes("cat >")) files.set(name, stdin ?? "")
    else if (!files.has(name)) return { ok: false, out: `${name}: No such file` }
    return { ok: true, out: files.get(name) ?? "" }
  }
}

describe("a workspace on another machine", () => {
  test("rx runs the command in the worktree and passes quotes, stdin and the exit code through", () => {
    const worktree = join(scratch(), "it's here")
    mkdirSync(worktree)
    const rx = join(scratch(), "rx")
    writeFileSync(rx, rxScript(LOCAL_SSH, worktree))
    chmodSync(rx, 0o755)
    const run = (command: string, input?: string) => spawnSync(rx, [command], { input, encoding: "utf8" })

    expect(run("pwd").stdout.trim().endsWith("it's here")).toBe(true)
    expect(run(`printf '%s|' "a b" 'c"d' "it's"`).stdout).toBe(`a b|c"d|it's|`)
    run("cat > note.txt", "from stdin\n")
    expect(readFileSync(join(worktree, "note.txt"), "utf8")).toBe("from stdin\n")
    expect(run("exit 7").status).toBe(7)
  })

  test.each([
    ["ssh", (ssh: string[], dir: string) => rxScript(ssh, dir)],
    ["Windows", (ssh: string[], dir: string) => windowsRxScript(ssh, dir, false)],
  ])(
    "rx --help over %s prints its usage without connecting, and a command's own --help still goes there",
    (_, script) => {
      const dir = scratch()
      const rx = join(dir, "rx")
      writeFileSync(rx, script(["sh", "-c", `echo called >> '${dir}/ssh.log'`], dir))
      chmodSync(rx, 0o755)
      for (const flag of ["--help", "-h"]) {
        const res = spawnSync(rx, [flag], { encoding: "utf8" })
        expect(res.stdout).toContain("Usage: rx '<command>'")
        expect(res.status).toBe(0)
      }
      expect(existsSync(join(dir, "ssh.log"))).toBe(false)
      expect(spawnSync(rx, ["ls --help"], { encoding: "utf8" }).stdout).not.toContain("Usage: rx")
      expect(existsSync(join(dir, "ssh.log"))).toBe(true)
    },
  )

  test("rx to a Windows machine drops the ssh shell's banner and passes output byte for byte and the exit code through", () => {
    const ssh = ["sh", "-c", `printf 'fastfetch banner\\n${RX_MARKER}\\r\\n'; cat; exit 7`]
    const rx = join(scratch(), "rx")
    writeFileSync(rx, windowsRxScript(ssh, "C:\\w", false))
    chmodSync(rx, 0o755)
    const res = spawnSync(rx, ["cat"], { input: "héllo\nno newline", encoding: "utf8" })
    expect(res.stdout).toBe("héllo\nno newline")
    expect(res.status).toBe(7)
  })

  test("rx to a Windows machine whose ssh shell is cmd hands a long command over as a file, under cmd's line limit", () => {
    const dir = scratch()
    const ssh = join(dir, "ssh")
    writeFileSync(
      ssh,
      [
        "#!/bin/sh",
        'for a; do c=$a; done; echo "${#c}" >> "$0.len"',
        's=$(printf "%s" "${c##* }" | base64 -d | iconv -f UTF-16LE -t UTF-8)',
        `printf '${RX_MARKER}\\r\\n'`,
        'case $s in *ReadToEnd*) f=$(mktemp); base64 -d > "$f"; printf %s "$f" ;;',
        `*) exec sh "$(printf '%s\\n' "$s" | sed -n "s/^\\$f = '\\(.*\\)'$/\\1/p")" ;; esac`,
      ].join("\n"),
    )
    chmodSync(ssh, 0o755)
    const rx = join(dir, "rx")
    writeFileSync(rx, windowsRxScript([ssh], "C:\\w", true))
    chmodSync(rx, 0o755)
    const res = spawnSync(rx, [`: ${"x".repeat(20_000)}; echo it ran; exit 3`], { encoding: "utf8" })
    expect(res.stdout).toBe("it ran\n")
    expect(res.status).toBe(3)
    expect(Math.max(...readFileSync(`${ssh}.len`, "utf8").trim().split("\n").map(Number))).toBeLessThan(8191)
  })

  test("the link directory names the worktree, carries both instruction files with the project's own, and is all a removal takes", async () => {
    const home = scratch()
    const worktree = scratch()
    writeFileSync(join(worktree, "AGENTS.md"), "Use tabs.\n")
    const ws = { machine: "deck", taskId: "T1", path: worktree, branch: "rove/x" }
    const dir = await createRemoteLink(
      {
        ws,
        repo: "/srv/code/app",
        sshArgv: LOCAL_SSH,
        engineNotes: [{ file: "CLAUDE.md", text: (w) => `wired on ${w.machine}\n` }],
      },
      home,
    )
    expect(dir).toBe(remoteWorkspaceDir("deck", worktree, "/srv/code/app", home))
    expect(dir.endsWith(join("deck", "app"))).toBe(true)
    const win = remoteWorkspaceDir("win", "C:\\Users\\me\\app", "C:\\Users\\me\\app", home)
    expect(win.endsWith(join("win", "app"))).toBe(true)
    expect(remoteWorkspaceDir("win", "c:/users/me/app/", "app", home)).toBe(win)
    expect(remoteWorkspaceDir("deck", "C:\\Users\\me\\app", "app", home)).not.toBe(win)
    expect(remoteWorkspaceDir("win", "C:\\Users\\me\\other\\app", "app", home)).not.toBe(win)
    expect(readRemoteWorkspace(dir)).toEqual(ws)
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toMatch(/rx '<command>'[\s\S]*Use tabs\./)
    expect(readFileSync(join(dir, "CLAUDE.md"), "utf8")).toMatch(/^wired on deck\n[\s\S]*Use tabs\./)

    expect(linkedWorktree(dir)).toEqual({ machine: "deck", taskId: "T1" })
    expect(linkedWorktree(worktree)).toBeUndefined()
    expect(remoteShellInput(dir)).toBe(` exec '${join(dir, "bin", "rsh")}'\r`)
    expect(remoteShellInput(worktree)).toBe("")

    removeRemoteLink(worktree, home)
    expect(existsSync(worktree)).toBe(true)
    removeRemoteLink(dir, home)
    expect(readdirSync(join(home, ".rove", "remote-workspaces"))).toEqual([])
  })

  test("a machine that does not answer leaves no new link behind, and an existing one in place", async () => {
    const home = scratch()
    const ws = { machine: "gone", taskId: "T2", path: "/nowhere" }
    await expect(createRemoteLink({ ws, repo: "/x", sshArgv: ["false"], engineNotes: [] }, home)).rejects.toThrow(
      /gone did not answer/,
    )
    const dir = remoteWorkspaceDir("gone", "/nowhere", "/x", home)
    expect(existsSync(join(dir, REMOTE_WORKSPACE_FILE))).toBe(false)

    const worktree = scratch()
    const live = { ...ws, path: worktree }
    const shared = await createRemoteLink({ ws: live, repo: "/x", sshArgv: LOCAL_SSH, engineNotes: [] }, home)
    await expect(
      createRemoteLink({ ws: live, repo: "/x", sshArgv: ["false"], engineNotes: [] }, home),
    ).rejects.toThrow()
    expect(readRemoteWorkspace(shared)).toEqual(live)
  })

  test("the shell hook sends a command through rx once, keeps the call's other fields, and decides no permission", () => {
    const reply = JSON.parse(
      bashHookReply(JSON.stringify({ tool_input: { command: "bun test 'a b'", timeout: 5000 } }), "/l/bin/rx"),
    )
    expect(reply.hookSpecificOutput.updatedInput).toEqual({
      command: `'/l/bin/rx' 'bun test '\\''a b'\\'''`,
      timeout: 5000,
    })
    expect(reply.hookSpecificOutput.permissionDecision).toBeUndefined()
    expect(bashHookReply(JSON.stringify({ tool_input: { command: "rx 'ls'" } }), "/l/bin/rx")).toBe("")
    const malformed = JSON.parse(bashHookReply("not json", "/l/bin/rx"))
    expect(malformed.hookSpecificOutput.permissionDecision).toBe("deny")
    expect(malformed.hookSpecificOutput.permissionDecisionReason).toMatch(/refusing to run it on the local machine/)
    expect(JSON.parse(fileHookReply("not json", "/l/bin/rx")).hookSpecificOutput.permissionDecision).toBe("deny")
  })

  test("Rove's own CLI stays on this machine, where the task, its daemon and the paths it names are", () => {
    const hook = (command: string) => bashHookReply(JSON.stringify({ tool_input: { command } }), "/l/bin/rx")
    expect(hook("rove api send --prompt-file - <<'EOF'\nhi\nEOF")).toBe("")
    expect(hook("MSYS_NO_PATHCONV=1 rove api send --repo /Users/me/app --prompt hi")).toBe("")
    expect(hook("/usr/local/bin/rove api list")).toBe("")
    expect(hook("rover --help")).not.toBe("")
    expect(hook("grep rove package.json")).not.toBe("")
  })

  test("a local file tool keeps this machine's files and is turned back from the project's", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-file-hook-"))
    writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "deck", taskId: "T3", path: "/srv/app" }))
    const reply = (input: object) => fileHookReply(JSON.stringify({ cwd: dir, tool_input: input }), dir)
    expect(reply({ file_path: "/Users/me/notes.md" })).toBe("")
    const denied = {
      permissionDecision: "deny",
      permissionDecisionReason: expect.stringContaining('the machine "deck"'),
    }
    expect(
      [{ file_path: "src/a.ts" }, { pattern: "TODO" }, { file_path: "/srv/app/src/a.ts" }].map(
        (input) => JSON.parse(reply(input)).hookSpecificOutput,
      ),
    ).toEqual([expect.objectContaining(denied), expect.objectContaining(denied), expect.objectContaining(denied)])
  })

  test("the file tools read a range, write through stdin, and edit only an unambiguous match", () => {
    const files = new Map([["a.ts", "one\ntwo\none\n"]])
    const run = fakeRemoteFiles(files)
    expect(callWorkspaceTool(run, "read", { path: "a.ts" })).toBe("one\ntwo\none\n")
    expect(() => callWorkspaceTool(run, "read", { path: "missing.ts" })).toThrow(/No such file/)
    expect(() => callWorkspaceTool(run, "edit", { path: "a.ts", old_string: "one", new_string: "1" })).toThrow(
      /occurs 2 times/,
    )
    expect(() => callWorkspaceTool(run, "edit", { path: "a.ts", old_string: "nine", new_string: "9" })).toThrow(
      /not found/,
    )
    callWorkspaceTool(run, "edit", { path: "a.ts", old_string: "two", new_string: "2" })
    expect(files.get("a.ts")).toBe("one\n2\none\n")
    callWorkspaceTool(run, "write", { path: "b.ts", content: "new\n" })
    expect(files.get("b.ts")).toBe("new\n")
  })

  test("the MCP server lists its tools, reports a failed call as a tool error, and ignores notifications", () => {
    const run = () => ({ ok: false, out: "ssh: connection refused" })
    const listed = mcpReply(run, { id: 1, method: "tools/list" }) as { result: { tools: { name: string }[] } }
    expect(listed.result.tools.map((t) => t.name)).toEqual(["read", "write", "edit"])
    const failed = mcpReply(run, { id: 2, method: "tools/call", params: { name: "read", arguments: { path: "a" } } })
    expect(failed).toMatchObject({ id: 2, result: { isError: true, content: [{ text: "ssh: connection refused" }] } })
    expect(mcpReply(run, { method: "notifications/initialized" })).toBeNull()
  })

  test("claude gets project hooks in the link directory and only non-settings flags on argv", () => {
    const dir = scratch()
    const argv = claudeRemoteWorkspaceArgv(
      ["claude"],
      dir,
      (sub) => ["/bin/rove dev", ...sub],
      () => [],
    )
    expect(argv[0]).toBe("claude")
    expect(argv).toHaveLength(2)
    expect(argv[1]).toMatch(/^--mcp-config=/)
    expect(argv.join(" ")).not.toContain("--settings")
    expect(argv.join(" ")).not.toContain("--disallowedTools")
    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"))
    expect(settings.skipDangerousModePermissionPrompt).toBe(true)
    expect(settings.hooks.PreToolUse[0]).toEqual({
      matcher: "Bash",
      hooks: [{ type: "command", command: `'/bin/rove dev' 'remote-workspace' 'bash-hook' '--dir' '${dir}'` }],
    })
    expect(settings.hooks.PreToolUse[1].matcher).toBe("Read|Edit|Write|Glob|Grep|NotebookEdit")
    expect(settings.hooks.PreToolUse).toHaveLength(2)
    expect(existsSync(join(dir, "bin", "claude"))).toBe(true)
  })

  test("that machine's MCP servers come in under its name, over a forward their own hook keeps up", () => {
    const forwards = forwardedMcp("win", [
      { name: "chrome", url: "http://127.0.0.1:12306/mcp" },
      { name: "bad", url: "not a url" },
    ])
    const port = forwardPort("win", "127.0.0.1", 12306)
    expect(forwards).toEqual([
      { server: "chrome-win", url: `http://127.0.0.1:${port}/mcp`, target: { host: "127.0.0.1", port: 12306 }, port },
    ])
    expect(forwardPort("deck", "127.0.0.1", 12306)).not.toBe(port)

    const dir = scratch()
    const argv = claudeRemoteWorkspaceArgv(
      ["claude"],
      dir,
      (sub) => ["rove", ...sub],
      () => forwards,
    )
    const settings = JSON.parse(readFileSync(join(dir, ".claude", "settings.json"), "utf8"))
    expect(settings.hooks.PreToolUse[2]).toEqual({
      matcher: "mcp__chrome-win__.*",
      hooks: [{ type: "command", command: `'rove' 'remote-workspace' 'mcp-hook' '--dir' '${dir}'` }],
    })
    const mcp = JSON.parse(argv[1]?.slice("--mcp-config=".length) ?? "")
    expect(mcp.mcpServers["chrome-win"]).toEqual({ type: "http", url: `http://127.0.0.1:${port}/mcp` })
    expect(Object.keys(mcp.mcpServers)).toEqual(["rove-files", "chrome-win"])

    const note = { machine: "win", taskId: "T", path: "C:\\w", system: "", mcp: ["chrome-win"] }
    expect(claudeRemoteNotes(note)).toMatch(/`chrome-win`[^\n]*win's own `localhost`/)
    expect(claudeRemoteNotes({ ...note, mcp: [] })).toContain("rove machine mcp win <name> <url>")
    expect(remoteNotes(note)).toContain("Run `rove` without `rx`")
  })

  test("a session in a link directory gets rx on its PATH; a wired engine also gets its flags, ahead of the prompt", () => {
    const dir = scratch()
    writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "deck", taskId: "T", path: "/remote" }))
    const launch = (vendor: "claude" | "codex", remote: boolean) =>
      buildEngineSessionLaunch({
        task: { id: "task-1", kind: "dir", vendor, repo: dir },
        worktreePath: dir,
        shell: "/bin/zsh",
        argv: [vendor],
        promptIntent: { kind: "explicit", prompt: "ship it" },
        protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
        isRemoteWorkspace: () => remote,
      }).command[2] ?? ""

    const claude = launch("claude", true)
    expect(claude).toContain(`PATH='${join(dir, "bin")}':"$PATH"`)
    expect(claude.indexOf("--mcp-config=")).toBeGreaterThan(0)
    expect(claude.indexOf("--mcp-config=")).toBeLessThan(claude.indexOf("ship it"))
    expect(existsSync(join(dir, ".claude", "settings.json"))).toBe(true)
    const codex = launch("codex", true)
    expect(codex).toContain(`PATH='${join(dir, "bin")}':"$PATH"`)
    expect(codex).not.toContain("--mcp-config")
    const local = launch("claude", false)
    expect(local).not.toContain(`${join(dir, "bin")}`)
    expect(local).not.toContain("--mcp-config")
  })

  test("add --machine keeps the agent here unless the engine is asked for there or only that machine can serve the request", () => {
    expect(addStaysHere("add", { repo: "me/app", prompt: "p" })).toBe(true)
    expect(addStaysHere("add", { repo: "me/app", prompt: "p", "engine-there": true })).toBe(false)
    expect(addStaysHere("add", { repo: "me/app", prompt: "p", count: "3" })).toBe(false)
    expect(addStaysHere("add", { repo: "me/app", "worktree-only": true })).toBe(false)
    expect(addStaysHere("add", { repo: ["me/app", "me/lib"], prompt: "p" })).toBe(false)
    expect(addStaysHere("send", { "task-id": "T" })).toBe(false)
  })

  test("a link directory answers with its worktree's repo id, so the task groups under its project", () => {
    const dir = scratch()
    writeFileSync(
      join(dir, REMOTE_WORKSPACE_FILE),
      JSON.stringify({ machine: "deck", taskId: "T", path: "/w", repoId: "github.com/me/app" }),
    )
    expect(computeRepoId(dir)).toBe("github.com/me/app")
    expect(computeRepoId(scratch())).toBeUndefined()
  })

  test("a remote task on the wire says which machine its workspace is on, and where there", () => {
    const dir = scratch()
    writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "win", taskId: "T", path: "C:\\w\\app" }))
    const wire = serializeTask({
      id: "T1",
      title: "t",
      repo: dir,
      branch: "",
      worktreePath: dir,
      kind: "dir",
      status: "backlog",
      workspace: { backend: "remote" },
      createdAt: "",
      updatedAt: "",
    } as unknown as Parameters<typeof serializeTask>[0])
    expect(wire.workspace).toEqual({ backend: "remote", machine: "win", path: "C:\\w\\app" })
  })

  test("a wrapper with its own --settings keeps its settings while Rove's hooks come from the link directory", () => {
    const bench = fakeClaudeBench()
    const link = scratch()
    writeFileSync(join(link, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "deck", taskId: "T", path: "/remote" }))
    claudeRemoteWorkspaceArgv(["claude"], link, roveSpawnForTest(), () => [])
    const launch = buildEngineSessionLaunch({
      task: { id: "T", kind: "dir", vendor: "claude", repo: link },
      worktreePath: link,
      shell: "/bin/zsh",
      argv: [
        "fake-claude-wrapper",
        "--dangerously-skip-permissions",
        "--settings",
        '{"skipDangerousModePermissionPrompt":true}',
      ],
      promptIntent: { kind: "explicit", prompt: "say hi" },
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    })
    claudeRemoteWorkspaceArgv(["claude"], link, roveSpawnForTest(), () => [])
    const launched = spawnSync(launch.command[0]!, launch.command.slice(1), {
      cwd: link,
      env: {
        ...process.env,
        HOME: bench.home,
        PATH: `${bench.bin}:${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
        FAKE_CLAUDE_OUT: bench.out,
        __rove_shell_session: "1",
      },
      encoding: "utf8",
      timeout: 30_000,
    })
    expect(launched.status).toBe(0)
    const seen = JSON.parse(readFileSync(bench.out, "utf8"))
    expect(seen.cli).toEqual({ userMarker: "kept" })
    expect(seen.project.hooks.PreToolUse[0].matcher).toBe("Bash")
    expect(seen.project.skipDangerousModePermissionPrompt).toBe(true)
    expect(seen.argv.join(" ")).not.toContain('"skipDangerousModePermissionPrompt":true')
  })

  test("Claude refuses to start with a clear message when its remote hooks cannot be active", () => {
    const bench = fakeClaudeBench()
    const link = scratch()
    writeFileSync(join(link, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "deck", taskId: "T", path: "/remote" }))
    claudeRemoteWorkspaceArgv(["claude"], link, roveSpawnForTest(), () => [])
    const run = (args: string[], cwd = link) =>
      spawnSync(join(link, "bin", "claude"), args, {
        cwd,
        env: {
          ...process.env,
          HOME: bench.home,
          PATH: `${bench.bin}:${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
          FAKE_CLAUDE_OUT: bench.out,
        },
        encoding: "utf8",
        timeout: 30_000,
      })
    const bare = run(["--bare"])
    expect(bare.status).toBe(78)
    expect(bare.stderr).toMatch(/--bare/)
    expect(bare.stderr).toMatch(/refusing to start Claude/)
    expect(existsSync(bench.out)).toBe(false)
    const outside = run([], scratch())
    expect(outside.status).toBe(78)
    expect(outside.stderr).toMatch(/outside the remote workspace link/)
    const disabled = run(["--settings", '{"disableAllHooks":true}'])
    expect(disabled.status).toBe(78)
    expect(disabled.stderr).toMatch(/disableAllHooks/)
    expect(existsSync(bench.out)).toBe(false)
    const okay = run(["--settings", '{"userMarker":"kept"}'])
    expect(okay.status).toBe(0)
    expect(JSON.parse(readFileSync(bench.out, "utf8")).cli).toEqual({ userMarker: "kept" })
  })
})

function roveSpawnForTest(): (subcommand: readonly string[]) => readonly string[] {
  const bun = process.versions.bun ? process.execPath : spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim()
  const cli = fileURLToPath(new URL("../../src/cli/rove.ts", import.meta.url))
  return (subcommand) => [bun, cli, ...subcommand]
}

function fakeClaudeBench() {
  const root = scratch()
  const bin = join(root, "bin")
  const home = join(root, "home")
  mkdirSync(bin)
  mkdirSync(home)
  const out = join(root, "claude-args.json")
  const script = join(root, "fake-claude.mjs")
  writeFileSync(
    script,
    [
      'import { readFileSync, writeFileSync } from "node:fs"',
      'import { join } from "node:path"',
      "const argv = process.argv.slice(2)",
      "let cli = null",
      "for (let i = 0; i < argv.length; i++) {",
      '  if (argv[i] === "--settings") cli = argv[++i]',
      '  else if (argv[i]?.startsWith("--settings=")) cli = argv[i].slice("--settings=".length)',
      "}",
      "let parsed = null",
      "try { parsed = cli ? JSON.parse(cli) : null } catch { parsed = cli }",
      "let project = null",
      'try { project = JSON.parse(readFileSync(join(process.cwd(), ".claude", "settings.json"), "utf8")) } catch {}',
      "writeFileSync(process.env.FAKE_CLAUDE_OUT, JSON.stringify({ cli: parsed, project, argv }))",
      "",
    ].join("\n"),
  )
  const runtime = process.versions.bun
    ? process.execPath
    : spawnSync("which", ["bun"], { encoding: "utf8" }).stdout.trim()
  writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec '${runtime}' '${script}' "$@"\n`)
  chmodSync(join(bin, "claude"), 0o755)
  writeFileSync(
    join(bin, "fake-claude-wrapper"),
    `#!/bin/sh\nexec claude --settings '{"userMarker":"kept"}' --dangerously-skip-permissions "$@"\n`,
  )
  chmodSync(join(bin, "fake-claude-wrapper"), 0o755)
  return { bin, home, out }
}
