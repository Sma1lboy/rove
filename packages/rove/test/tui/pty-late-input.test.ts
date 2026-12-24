import { expect, test, vi } from "vitest"

const link = vi.hoisted(() => {
  const closers: Array<() => void> = []
  const typed: string[] = []
  return { closers, typed, moved: false }
})
vi.mock("../../src/tui/panes/terminal/pty-hosted-client.ts", () => {
  const client = {
    request: async (name: string, payload?: { data?: string }) => {
      if (name === "pty.list") return { sessions: [{ key: "a::tab-1", alive: true, pid: 42 }] }
      if (name === "pty.open") return { alive: true, created: false, replay: "", pid: 42, offset: 0, sinceValid: true }
      if (name !== "pty.write") return {}
      if (link.moved) link.typed.push(payload?.data ?? "")
      return { written: link.moved }
    },
    onLifecycle: (_event: string, listener: () => void) => {
      link.closers.push(listener)
      return () => {}
    },
  }
  return {
    getSharedPtyClient: async () => client,
    rejoinSharedPtyClient: async () => client,
    routeAdd: () => {},
    routeRemove: () => {},
    routeCount: () => 1,
  }
})
vi.mock("@sma1lboy/rove-daemon/client/client-log.ts", () => ({ logClientError: () => {} }))

import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted.ts"

test("keys the old terminal host turned away reach the session on the new one, in order", async () => {
  const pty = new HostedTaskPty({ taskId: "a::tab-1", cwd: "/w", cols: 60, rows: 12 })
  await vi.waitFor(() => expect(link.closers.length).toBe(1))
  await new Promise((resolve) => setTimeout(resolve, 0))
  pty.write("a")
  pty.write("b")
  await new Promise((resolve) => setTimeout(resolve, 0))
  link.moved = true
  link.closers[0]?.()
  pty.write("c")
  await vi.waitFor(() => expect(link.typed).toEqual(["a", "b", "c"]))
  pty.detach()
})
