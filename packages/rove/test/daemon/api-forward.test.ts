import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { addMachine, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { DaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

const CLI = resolve(__dirname, "../../src/cli/rove.ts")

const REMOTE_TASK: Task = {
  id: "01REMOTETASK0000000000000",
  title: "remote probe",
  repo: "/srv/repo",
  branch: "rove/probe",
  worktreePath: "/srv/wt/probe",
  kind: "task",
  status: "in_progress",
  vendor: "claude",
  createdAt: 0,
  updatedAt: 0,
} as unknown as Task

describe("api.invoke across machines", () => {
  let hub: DaemonHarness
  let machine: DaemonServer | null = null
  let machineHome: string | null = null

  afterEach(async () => {
    await machine?.close()
    machine = null
    if (machineHome) rmSync(machineHome, { recursive: true, force: true })
    machineHome = null
    await hub.close()
  })

  async function bootHubAndMachine(runtime = daemonRuntime, task = REMOTE_TASK): Promise<void> {
    hub = await bootDaemonHarness()
    addMachine("narwhal", { host: "narwhal", auth: { kind: "key" } })
    const socketPath = localDaemonSocketPath("narwhal", hub.dir, { host: "narwhal" })
    mkdirSync(dirname(socketPath), { recursive: true })
    const home = mkdtempSync(join(tmpdir(), "rove-machine-"))
    machineHome = home
    machine = await startDaemonServer(
      () =>
        fakeOrchestrator({
          listTasks: () => [task],
          getTask: (id: string) => (id === task.id ? task : undefined),
        }),
      {
        runtime,
        socketPath,
        pidPath: join(home, "daemon.pid"),
        homeDir: home,
        updatePollMs: 0,
        autoTitlePollMs: 0,
        prStatusPollMs: 0,
        uiPrefsDebounceMs: 0,
        keybindingsDebounceMs: 0,
        worktreeChangesTickMs: 0,
        transcriptActivityTickMs: 0,
      },
    )
  }

  it("a file sent to another machine lands whole under that machine's attachments", async () => {
    await bootHubAndMachine()
    const bytes = Buffer.alloc(2_500_000, "rove")
    const local = join(hub.dir, "attach-20261005-deadbeef-shot.png")
    writeFileSync(local, bytes)
    const narwhal = listMachines().find((m) => m.alias === "narwhal")
    const there = await sendFileToMachine(narwhal as NonNullable<typeof narwhal>, local)
    expect(dirname(there)).toBe(join(machineHome as string, ".rove", "attachments"))
    expect(there).toMatch(/attach-20261005-[0-9a-f]{8}-shot\.png$/)
    expect(readFileSync(there).equals(bytes)).toBe(true)
    const again = await sendFileToMachine(narwhal as NonNullable<typeof narwhal>, local)
    expect(readFileSync(again).equals(bytes)).toBe(true)
  })

  it("runs a verb aimed at another machine's task on that machine", async () => {
    await bootHubAndMachine()
    const res = await hub.client().request("api.invoke", { verb: "get-task", params: { "task-id": REMOTE_TASK.id } })
    expect(res).toMatchObject({ ok: true, result: { task: { id: REMOTE_TASK.id, title: "remote probe" } } })
  })

  it("stopping a search ends the git process on the machine that runs it", async () => {
    const worktreePath = mkdtempSync(join(tmpdir(), "rove-far-search-"))
    execFileSync("git", ["init", "-q", worktreePath])
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim()
    const pidFile = join(worktreePath, "pid")
    const bin = join(worktreePath, "bin")
    mkdirSync(bin)
    writeFileSync(
      join(bin, "git"),
      `#!/bin/sh\ncase " $* " in *" grep "*) echo $$ > "${pidFile}"; exec sleep 60;; esac\nexec "${real}" "$@"\n`,
      { mode: 0o755 },
    )
    await bootHubAndMachine(daemonRuntime, { ...REMOTE_TASK, worktreePath })
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`)
    try {
      const stop = new AbortController()
      const params = { "task-id": REMOTE_TASK.id, query: "needle" }
      const reply = forwardVerb(requireMachine("narwhal"), "worktree-search", params, undefined, stop)
      const pid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0)
      const alive = () => {
        try {
          return process.kill(pid(), 0)
        } catch {
          return false
        }
      }
      expect(await waitFor(() => pid() > 0, 10_000)).toBe(true)
      expect(alive()).toBe(true)
      stop.abort()
      expect(await reply).toMatchObject({ ok: false })
      expect(await waitFor(() => !alive(), 5_000)).toBe(true)
    } finally {
      vi.unstubAllEnvs()
      rmSync(worktreePath, { recursive: true, force: true })
    }
  }, 30_000)

  it("routes --machine explicitly, and refuses an alias nobody registered", async () => {
    await bootHubAndMachine()
    const client = hub.client()
    await expect(client.request("api.invoke", { verb: "list", params: {}, machine: "narwhal" })).resolves.toMatchObject(
      { ok: true, result: { tasks: [{ id: REMOTE_TASK.id }] } },
    )
    await expect(client.request("api.invoke", { verb: "list", params: {}, machine: "otter" })).resolves.toMatchObject({
      ok: false,
      error: { code: "UNKNOWN_MACHINE" },
    })
  })

  it("never moves a call that was already forwarded", async () => {
    await bootHubAndMachine()
    const res = await hub
      .client()
      .request("api.invoke", { verb: "get-task", params: { "task-id": REMOTE_TASK.id }, forwarded: true })
    expect(res).toMatchObject({ ok: false, error: { code: "TASK_NOT_FOUND" } })
  })

  it("reads a file named in a command on the computer that runs it, and sends the text", async () => {
    const got: { verb: string; params: unknown }[] = []
    await bootHubAndMachine({
      ...daemonRuntime,
      invokeApi: async (verb, params) => {
        got.push({ verb, params })
        return { apiVersion: 1, ok: true, result: {} }
      },
    })
    writeFileSync(join(hub.dir, "note.md"), "two words\n")
    writeFileSync(join(hub.dir, "steps.json"), '[{"action":"snap"}]')
    writeFileSync(
      join(hub.dir, "report.json"),
      JSON.stringify({ delivery: "d-1", outcome: "done", summary: "it works", evidence: ["a", "b"] }),
    )
    const run = (args: string[], stdin = "") =>
      new Promise<string>((done, reject) => {
        const child = spawn("bun", ["--conditions=browser", CLI, "api", ...args, "--machine", "narwhal"], {
          cwd: hub.dir,
          env: { ...process.env, ROVE_DAEMON_SOCKET_PATH: hub.socketPath },
        })
        let out = ""
        child.stdout.on("data", (chunk) => {
          out += chunk
        })
        child.stderr.on("data", (chunk) => {
          out += chunk
        })
        child.on("error", reject)
        child.on("close", () => done(out))
        child.stdin.end(stdin)
      })
    const ops = [
      { verb: "dispatch", params: { "task-id": "t", "prompt-file": "note.md" } },
      { verb: "routine-respond", argv: ["--run", "r", "--prompt-file=note.md"] },
      { verb: "queue-edit", argv: ["--id", "q-1", "--prompt-file", "note.md"] },
    ]
    const cases: [string[], unknown, string?][] = [
      [["routine-respond", "--run", "r", "--prompt-file", "note.md"], { run: "r", text: "two words\n" }],
      [["queue-edit", "--id", "q-1", "--prompt-file", "-"], { id: "q-1", prompt: "from stdin" }, "from stdin"],
      [["memory-add", "--text-file", "note.md"], { text: "two words\n" }],
      [["memory-edit", "--old", "a", "--new-file", "note.md"], { old: "a", new: "two words\n" }],
      [["web", "batch", "--steps-file", "steps.json"], { action: "batch", steps: '[{"action":"snap"}]' }],
      [
        ["report", "--json", "report.json"],
        { delivery: "d-1", outcome: "done", summary: "it works", evidence: ["a", "b"] },
      ],
      [
        ["batch", "--file", "-"],
        {
          ops: JSON.stringify([
            { verb: "dispatch", params: { "task-id": "t", prompt: "two words\n" } },
            { verb: "routine-respond", argv: ["--run", "r", "--text=two words\n"] },
            { verb: "queue-edit", argv: ["--id", "q-1", "--prompt=two words\n"] },
          ]),
        },
        JSON.stringify(ops),
      ],
    ]
    for (const [args, params, stdin] of cases) {
      const out = await run(args, stdin)
      expect.soft(got.pop(), `${args.join(" ")}: ${out}`).toEqual({ verb: args[0], params })
    }
    expect(await run(["routine-respond", "--run", "r", "--prompt-file", "missing.md"])).toContain("cannot read")
    expect(await run(["routine-respond", "--run", "r", "--text", "a", "--prompt-file", "note.md"])).toContain(
      "not both",
    )
    expect(got).toEqual([])
  }, 60_000)

  it("reports a registered machine that does not answer", async () => {
    hub = await bootDaemonHarness()
    addMachine("narwhal", { host: "narwhal", auth: { kind: "key" } })
    await expect(
      hub.client().request("api.invoke", { verb: "list", params: {}, machine: "narwhal" }),
    ).resolves.toMatchObject({ ok: false, error: { code: "MACHINE_UNREACHABLE" } })
  })
})
