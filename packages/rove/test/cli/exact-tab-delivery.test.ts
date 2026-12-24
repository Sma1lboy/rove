import { deliverToExactTab } from "@sma1lboy/rove-api/cli/api/tabs/exact-tab-delivery.ts"
import type { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it } from "vitest"
import { INPUT_SCREEN } from "../engine/input-screen.ts"

function session(key: string, command: string[], alive = true): PtySessionInfo {
  return { key, alive, pid: alive ? 123 : null, command, title: "" }
}

function psWith(child: string): () => Promise<string> {
  return async () => `123 1 -zsh\n456 123 ${child}\n`
}

function echoingPeek(): { onWrite: (data: string) => void; peek: () => unknown } {
  let buffer = ""
  return {
    onWrite: (data: string) => {
      buffer += data
    },
    peek: () => ({
      exists: true,
      alive: true,
      data: Buffer.from(`${INPUT_SCREEN}${buffer}`).toString("base64"),
      offset: 0,
    }),
  }
}

describe("deliverToExactTab", () => {
  function rpcWith(sessions: PtySessionInfo[]) {
    const calls: string[] = []
    const engine = echoingPeek()
    const rpc = {
      request: async <T>(name: string, payload?: unknown): Promise<T> => {
        calls.push(name)
        if (name === "pty.list") return { sessions, admissionToken: "test" } as T
        if (name === "pty.peek") return engine.peek() as T
        if (name === "pty.write") engine.onWrite((payload as { data?: string }).data ?? "")
        return {} as T
      },
    }
    return { rpc, calls }
  }

  it("a DIFFERENT vendor's engine in the addressed tab still receives (cross-vendor send)", async () => {
    const { rpc, calls } = rpcWith([session("t1::tab-2", ["codex"])])
    const result = await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go", {
      maxLiveEngines: 1,
      engineBin: "claude",
      snapshot: psWith("codex"),
    })
    expect(result).toMatchObject({ session: "t1::tab-2", delivered: true })
    expect(calls).toContain("pty.write")
  })

  it("refuses a tab that is a plain shell (ENGINE_NOT_RUNNING, not a paste)", async () => {
    const { rpc, calls } = rpcWith([session("t1::tab-2", ["/bin/zsh"])])
    const err = await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go", {
      snapshot: psWith("grep something"),
    }).then(
      () => null,
      (e) => e,
    )
    expect((err as ApiError).code).toBe("ENGINE_NOT_RUNNING")
    expect(calls).not.toContain("pty.write")
  })

  it("refuses a dead/absent tab (TAB_NOT_FOUND)", async () => {
    const { rpc } = rpcWith([session("t1::tab-2", ["claude"], false)])
    const err = await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go").then(
      () => null,
      (e) => e,
    )
    expect((err as ApiError).code).toBe("TAB_NOT_FOUND")
  })

  it("distinguishes a freeze-restored tab from an absent one (TAB_RESTORED, not TAB_NOT_FOUND)", async () => {
    const { rpc, calls } = rpcWith([{ ...session("t1::tab-2", ["claude"], false), restored: true }])
    const err = await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go").then(
      () => null,
      (e) => e,
    )
    expect((err as ApiError).code).toBe("TAB_RESTORED")
    expect(calls).not.toContain("pty.open")
    expect(calls).not.toContain("pty.write")
  })

  it("respawns a freeze-restored tab and delivers into it when the caller opts in", async () => {
    const restored = { ...session("t1::tab-2", ["claude"], false), restored: true }
    const sessions: PtySessionInfo[] = [restored]
    const { rpc, calls } = rpcWith(sessions)
    const inner = rpc.request
    rpc.request = async <T>(name: string, payload?: unknown): Promise<T> => {
      const out = await inner<T>(name, payload)
      if (name === "pty.open") sessions[0] = session("t1::tab-2", ["claude"])
      return name === "pty.open" ? ({ alive: true, respawned: true } as T) : out
    }
    const result = await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go", {
      engineBin: "claude",
      snapshot: psWith("claude"),
      respawn: () => ({ key: "t1::tab-2", command: ["zsh", "-lc", "claude --resume abc"] }),
    })
    expect(calls).toContain("pty.open")
    expect(result).toMatchObject({ session: "t1::tab-2", delivered: true, respawned: true, started: false })
  })

  it("a respawn that never comes back fails with the task and tab in the envelope", async () => {
    const restored = { ...session("t1::tab-2", ["claude"], false), restored: true }
    const { rpc } = rpcWith([restored])
    const inner = rpc.request
    rpc.request = async <T>(name: string, payload?: unknown): Promise<T> =>
      name === "pty.open" ? ({ alive: false, respawned: false } as T) : inner<T>(name, payload)
    const err = (await deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go", {
      engineBin: "claude",
      respawn: () => ({ key: "t1::tab-2", command: ["zsh", "-lc", "claude"] }),
    }).then(
      () => null,
      (e) => e,
    )) as ApiError
    expect(err.code).toBe("SESSION_FAILED")
    expect(err.data).toMatchObject({ taskId: "t1", tabId: "tab-2" })
    expect(err.data?.nextCommandArgs).toEqual([
      "api",
      "read-output",
      "--task-id",
      "t1",
      "--tab",
      "tab-2",
      "--source",
      "terminal",
    ])
  })
  it("applies the cap to an exact frozen-tab respawn", async () => {
    const { rpc, calls } = rpcWith([
      session("other::tab-1", ["claude"]),
      { ...session("t1::tab-2", ["claude"], false), restored: true },
    ])
    await expect(
      deliverToExactTab(rpc, "t1", "tab-2", "/wt/t1", "go", {
        respawn: () => null,
        maxLiveEngines: 1,
        snapshot: psWith("claude"),
      }),
    ).rejects.toMatchObject({
      code: "ENGINE_LIMIT",
      data: {
        nextCommandArgs: ["api", "send", "--task-id", "t1", "--tab", "tab-2", "--respawn", "--plain", "--prompt", "go"],
      },
    })
    expect(calls).not.toContain("pty.openChecked")
    expect(calls).not.toContain("pty.write")
  })
})
