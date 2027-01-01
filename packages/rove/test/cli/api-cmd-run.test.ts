import { type MockInstance, afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const fake = vi.hoisted(() => ({
  openError: null as Error | null,
  request: vi.fn(async (_name: string, _payload?: unknown) => ({ tasks: [] })),
  closed: 0,
}))

vi.mock("@sma1lboy/rove-core/client/daemon-session.ts", () => ({
  resolveActiveTaskId: vi.fn(async () => null),
  taskRows: async () => (await fake.request("task.list")).tasks,
  openDaemonSession: vi.fn(async () => {
    if (fake.openError) throw fake.openError
    return {
      client: { request: fake.request, subscribe: async () => {}, on: () => () => {} },
      close: () => {
        fake.closed++
      },
    }
  }),
}))

const { runApiSubcommand } = await import("@sma1lboy/rove-api/cli/api-cmd.ts")
const { resetVerifiedSelfSession, takeIdentityWarning, verifiedSelfSession } = await import(
  "@sma1lboy/rove-api/cli/api/runtime/dispatcher.ts"
)

type Write = typeof process.stdout.write
const write = ((_text: string, done?: () => void) => {
  done?.()
  return true
}) as Write

let stdoutSpy: MockInstance
let stderrSpy: MockInstance
let exitSpy: ReturnType<typeof vi.fn>

function stdoutText(): string {
  return stdoutSpy.mock.calls.map((c) => String(c[0])).join("")
}

function stderrJson(): { error: { message: string; code: string; hint?: string; nextCommandArgs?: string[] } } {
  return JSON.parse(stderrSpy.mock.calls.map((c) => String(c[0])).join(""))
}

beforeEach(() => {
  fake.openError = null
  fake.closed = 0
  fake.request.mockClear()
  stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(write)
  stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(write)
  exitSpy = vi.fn((code?: number) => {
    throw new Error(`exit(${code})`)
  })
  vi.spyOn(process, "exit").mockImplementation(exitSpy as unknown as typeof process.exit)
})

afterEach(() => {
  vi.restoreAllMocks()
  resetVerifiedSelfSession()
  takeIdentityWarning()
})

describe("runApiSubcommand", () => {
  test("no verb → compact JSON error on stderr with schema recovery, exit 2", async () => {
    await expect(runApiSubcommand([])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("MISSING_VERB")
    expect(err.message.split("\n")).toHaveLength(1)
    expect(err.nextCommandArgs).toEqual(["api", "schema"])
  })

  test("an error is written to the end before the command exits, however slowly it is read", async () => {
    let read = () => {}
    stderrSpy.mockImplementation(((_text: string, done: () => void) => {
      read = done
      return false
    }) as Write)
    const run = runApiSubcommand([]).catch((err: unknown) => err)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(stderrSpy).toHaveBeenCalled()
    expect(exitSpy).not.toHaveBeenCalled()
    read()
    await run
    expect(exitSpy).toHaveBeenCalledWith(2)
  })

  test("help prints usage to stdout without exiting", async () => {
    await runApiSubcommand(["--help"])
    expect(stdoutText()).toContain("rove api")
    expect(exitSpy).not.toHaveBeenCalled()
  })

  test("unknown verb → compact BAD_VERB with suggestions for typos, exit 2", async () => {
    await expect(runApiSubcommand(["frobnicate"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_VERB")
    expect(err.message).toBe("unknown verb: frobnicate")
    expect(err.hint).toBeTruthy()
    expect(err.nextCommandArgs).toEqual(["api", "schema"])

    stderrSpy.mockClear()
    await expect(runApiSubcommand(["lst"])).rejects.toThrow("exit(2)")
    const typo = stderrJson().error as { code: string; hint?: string; suggestions?: string[] }
    expect(typo.code).toBe("BAD_VERB")
    expect(typo.suggestions).toContain("list")
    expect(typo.hint).toContain("list")
  })

  test("accepts global flags (--pretty, --envelope) before the verb name", async () => {
    await runApiSubcommand(["--pretty", "--envelope", "schema"])
    const raw = stdoutText()
    expect(raw).toContain("\n  ")
    expect(JSON.parse(raw)).toMatchObject({ ok: true, result: { groups: expect.any(Object) } })
  })

  test("a verb still runs when the process's working directory was deleted", async () => {
    vi.spyOn(process, "cwd").mockImplementation(() => {
      throw Object.assign(new Error("ENOENT: uv_cwd"), { code: "ENOENT" })
    })
    await runApiSubcommand(["list"])
    expect(JSON.parse(stdoutText())).toMatchObject({ tasks: [] })
    expect(exitSpy).not.toHaveBeenCalled()
  })

  test("verb --help prints the verb's flag help without running it", async () => {
    await runApiSubcommand(["schema", "--help"])
    expect(stdoutText()).toContain("schema")
    expect(fake.request).not.toHaveBeenCalled()
  })

  test("a positional argument is a parse-stage BAD_FLAG JSON error, exit 2", async () => {
    await expect(runApiSubcommand(["list", "positional"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_FLAG")
    expect(err.message).toContain("unexpected positional arg: positional")
  })

  test("an offline verb emits its JSON result without touching the daemon", async () => {
    const { openDaemonSession } = await import("@sma1lboy/rove-core/client/daemon-session.ts")
    await runApiSubcommand(["schema"])
    expect(openDaemonSession).not.toHaveBeenCalled()
    const out = JSON.parse(stdoutText())
    expect(out).toHaveProperty("groups")
  })

  test("a daemon-backed verb that can't reach the daemon fails BAD_DAEMON, exit 2", async () => {
    fake.openError = new Error("socket refused")
    await expect(runApiSubcommand(["list"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_DAEMON")
    expect(err.message).toContain("socket refused")
    expect(err.nextCommandArgs).toEqual(["daemon", "status"])
  })

  test("a daemon 'task not found' RPC error maps to TASK_NOT_FOUND with the list recovery step", async () => {
    fake.request.mockRejectedValue(new Error("task not found: kb-dead"))
    await expect(runApiSubcommand(["get-task", "--task-id", "kb-dead"])).rejects.toThrow("exit(1)")
    const err = stderrJson().error
    expect(err.code).toBe("TASK_NOT_FOUND")
    expect(err.message).toContain("kb-dead")
    expect(err.hint).toBeTruthy()
    expect(err.nextCommandArgs).toEqual(["api", "list"])
  })

  test("a daemon-backed verb runs against the session and always closes it", async () => {
    fake.request.mockResolvedValue({ tasks: [] })
    await runApiSubcommand(["list"])
    expect(fake.request).toHaveBeenCalledWith("task.list", { fields: expect.arrayContaining(["id", "title"]) })
    expect(fake.closed).toBe(1)
    expect(JSON.parse(stdoutText())).toHaveProperty("tasks")
  })

  test("an unverified session identity rides the verb's own JSON result", async () => {
    fake.request.mockResolvedValue({ tasks: [] })
    await verifiedSelfSession(
      { ROVE_TASK_ID: "boccha", ROVE_TAB_ID: "tab-1" },
      {
        pid: 500,
        sessions: async () => [{ key: "boccha::tab-1", pid: 100, alive: true }],
        ps: async () => "  100     1 /bin/zsh -il\n  500     1 bun rove api list",
      },
    )
    await runApiSubcommand(["list"])
    expect(stderrSpy).not.toHaveBeenCalled()
    expect(JSON.parse(stdoutText()).identityWarning).toContain("not running inside that tab")
  })

  test("a handler RPC failure is a JSON error with exit 1 — and the session still closes", async () => {
    fake.request.mockRejectedValue(new Error("boom from daemon"))
    await expect(runApiSubcommand(["list"])).rejects.toThrow("exit(1)")
    expect(stderrJson().error.message).toContain("boom from daemon")
    expect(fake.closed).toBe(1)
  })

  test("PARTIAL_FANOUT emits the full result payload to STDOUT and exits 3", async () => {
    fake.request.mockImplementation(async (name: string) => {
      if (name === "task.create") throw new Error("create exploded")
      return { tasks: [] }
    })
    await expect(runApiSubcommand(["add", "--repo", process.cwd(), "--prompt", "go", "--count", "2"])).rejects.toThrow(
      "exit(3)",
    )
    expect(stderrSpy).not.toHaveBeenCalled()
    const out = JSON.parse(stdoutText()) as {
      count: number
      requested: number
      failures: Array<{ error: { code: string } }>
    }
    expect(out.count).toBe(0)
    expect(out.requested).toBe(2)
    expect(out.failures[0]?.error.code).toBe("CREATE_FAILED")
    expect(fake.closed).toBeGreaterThanOrEqual(1)
  })

  test.each([
    ["some", "a,b", 1],
    ["all", "b", 1],
  ])(
    "a command on several sessions exits 3 when %s of them failed, with its JSON as it was",
    async (_n, ids, failed) => {
      fake.request.mockImplementation(async (_name: string, payload?: unknown) => {
        if ((payload as { taskId?: string } | undefined)?.taskId === "b") throw new Error("task not found: b")
        return { tasks: [] }
      })
      await expect(runApiSubcommand(["update", "--task-ids", ids, "--status", "done"])).rejects.toThrow("exit(3)")
      expect(stderrSpy).not.toHaveBeenCalled()
      expect(JSON.parse(stdoutText())).toMatchObject({ ok: false, count: ids.split(",").length, failures: failed })
    },
  )

  test.each([
    ["failed", [{ id: "a", deletion: { phase: "error", error: "Permission denied" } }], 3],
    ["removed", [], 0],
  ])("delete --wait on one session whose removal %s exits with that outcome", async (status, tasks, code) => {
    fake.request.mockImplementation(async (name: string) =>
      name === "task.delete" ? { tasks: [], taskId: "a", queued: true, deleted: ["a"] } : { tasks: tasks as never[] },
    )
    const run = runApiSubcommand(["delete", "--task-id", "a", "--wait"])
    if (code) await expect(run).rejects.toThrow(`exit(${code})`)
    else await run
    expect(exitSpy).toHaveBeenCalledTimes(code ? 1 : 0)
    expect(JSON.parse(stdoutText())).toMatchObject({ taskId: "a", queued: true, status })
  })

  test("a command on several sessions that all worked exits 0", async () => {
    fake.request.mockResolvedValue({ tasks: [] })
    await runApiSubcommand(["update", "--task-ids", "a,b", "--status", "done"])
    expect(exitSpy).not.toHaveBeenCalled()
  })

  test("a MISSING_FLAG envelope carries the verb's --help recovery", async () => {
    await expect(runApiSubcommand(["get-task"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("MISSING_FLAG")
    expect(err.hint).toBeTruthy()
    expect(err.nextCommandArgs).toEqual(["api", "get-task", "--help"])
  })

  test("an unknown-flag envelope carries the verb's --help recovery", async () => {
    await expect(runApiSubcommand(["list", "--bogus", "x"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_FLAG")
    expect(err.nextCommandArgs).toEqual(["api", "list", "--help"])
  })

  test("a bad enum value is rejected locally, with recovery, before any daemon call", async () => {
    const { openDaemonSession } = await import("@sma1lboy/rove-core/client/daemon-session.ts")
    await expect(runApiSubcommand(["engine-report", "--kind", "bogus"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_FLAG")
    expect(err.message).toContain("turn-start")
    expect(err.nextCommandArgs).toEqual(["api", "engine-report", "--help"])
    expect(openDaemonSession).not.toHaveBeenCalled()
  })

  test("schema --verb on a name that never existed answers like the verb itself would", async () => {
    await expect(runApiSubcommand(["schema", "--verb", "nope"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("BAD_VERB")
    expect(err.nextCommandArgs).toEqual(["api", "schema"])
  })

  test("schema --verb on a RETIRED verb hands back the migration argv", async () => {
    await expect(runApiSubcommand(["schema", "--verb", "fan-out"])).rejects.toThrow("exit(2)")
    const err = stderrJson().error
    expect(err.code).toBe("UNKNOWN_VERB")
    expect(err.nextCommandArgs).toEqual(["api", "add", "--help"])
  })

  test("a verb with no --task-id and no active task refuses with MISSING_TARGET", async () => {
    await expect(runApiSubcommand(["pane-open"])).rejects.toThrow("exit(1)")
    expect(stderrJson().error.code).toBe("MISSING_TARGET")
  })

  test("pane-close reports the same MISSING_TARGET as pane-open", async () => {
    await expect(runApiSubcommand(["pane-close", "--title", "x"])).rejects.toThrow("exit(1)")
    expect(stderrJson().error.code).toBe("MISSING_TARGET")
  })

  test("--envelope=false leaves plain JSON output unwrapped and --envelope --pretty formats errors", async () => {
    await runApiSubcommand(["schema", "--envelope=false"])
    const plain = JSON.parse(stdoutText()) as Record<string, unknown>
    expect(plain).toHaveProperty("groups")
    expect(plain).not.toHaveProperty("ok")

    stdoutSpy.mockClear()
    await expect(runApiSubcommand(["get-task", "--envelope", "--pretty"])).rejects.toThrow("exit(2)")
    const formatted = stdoutText()
    expect(formatted).toContain("\n  ")
    expect(JSON.parse(formatted)).toMatchObject({ ok: false, error: { code: "MISSING_FLAG" } })
  })

  test("unreadable --prompt-file fails with BAD_FLAG (exit 2) instead of RPC_ERROR", async () => {
    await expect(
      runApiSubcommand(["add", "--repo", process.cwd(), "--prompt-file", "/nonexistent-rove-prompt-file.md"]),
    ).rejects.toThrow("exit(2)")
    expect(stderrJson().error.code).toBe("BAD_FLAG")
  })

  test("a one-task round that fails still exits 3 with count 0 — 'partial' can mean nothing created", async () => {
    fake.request.mockImplementation(async (name: string) => {
      if (name === "task.create") throw new Error("create exploded")
      return { tasks: [] }
    })
    await expect(runApiSubcommand(["add", "--repo", process.cwd(), "--prompt", "go", "--count", "1"])).rejects.toThrow(
      "exit(3)",
    )
    const out = JSON.parse(stdoutText()) as { count: number; tasks: unknown[] }
    expect(out.count).toBe(0)
    expect(out.tasks).toEqual([])
  })
})
