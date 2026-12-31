import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ openPtyHost: vi.fn() }))

vi.mock("@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts")>()),
  openPtyHost: mocks.openPtyHost,
}))

import { type ApiRuntime, invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"

const TAIL = "SENTINEL ENGINE UP argv: phase A\n"

function sessions(engineWord: string) {
  return [
    { key: "t1::tab-1", alive: false, pid: null, command: ["/bin/zsh", "-ilc", `${engineWord} 'x'`], title: "" },
    { key: "t1::tab-2", alive: true, pid: 4242, command: ["/bin/zsh", "-ilc", `${engineWord} 'x'`], title: "" },
  ]
}

function fakeHost(engineWord: string) {
  const peeked: string[] = []
  mocks.openPtyHost.mockResolvedValue({
    rpc: {
      request: async (name: string, payload?: unknown) => {
        if (name === "pty.list") return { sessions: sessions(engineWord) }
        if (name === "pty.peek") {
          peeked.push((payload as { key: string }).key)
          return {
            exists: true,
            alive: true,
            pid: 4242,
            offset: TAIL.length,
            data: Buffer.from(TAIL).toString("base64"),
            sinceValid: true,
          }
        }
        throw new Error(`unexpected pty request ${name}`)
      },
    },
    close: () => {},
  })
  return peeked
}

function client(task: Record<string, unknown>): DaemonRpc {
  return {
    request: async <T>(name: string) => {
      if (name === "task.get") return { task } as T
      throw new Error(`fake daemon has no responder for "${name}"`)
    },
    subscribe: async () => ({}),
    onChannel: () => () => {},
  }
}

const runtime = { isTaskRunning: async () => true } as unknown as ApiRuntime

async function readTerminal(task: Record<string, unknown>) {
  return (await invokeVerb("read-output", ["--task-id", "t1", "--source", "terminal"], {
    client: client(task),
    runtime,
  })) as { terminal?: { tail?: unknown[]; live?: boolean }; warnings?: string[] }
}

describe("read-output resolves the engine tab from the task's own command", () => {
  it("finds a wrapper-command engine sitting on tab-2", async () => {
    const peeked = fakeHost("claudecpa")
    const out = await readTerminal({
      id: "t1",
      worktreePath: "/wt/t1",
      vendor: "claude",
      command: "claudecpa --model claude-opus-5[1m]",
    })

    expect([...new Set(peeked)]).toEqual(["t1::tab-2"])
    expect(out.terminal?.live).toBe(true)
    expect(out.terminal?.tail).not.toEqual([])
    expect(out.warnings ?? []).not.toContain("no live terminal session for this task")
  })
})
