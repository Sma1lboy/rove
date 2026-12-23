import { expect, test, vi } from "vitest"

const link = vi.hoisted(() => ({ write: vi.fn(), alive: true, sessions: [{ key: "a::tab-1" }] }))
vi.mock("../../src/tui/panes/terminal/pty-hosted-client.ts", () => ({
  getMachinePtyClient: async () => ({
    request: async (name: string) => {
      if (name === "pty.list") return { sessions: link.sessions }
      if (name === "pty.open") return { alive: link.alive, created: false, replay: "", pid: 42, offset: 0 }
      return name === "pty.write" ? link.write() : {}
    },
    onLifecycle: () => () => {},
  }),
  routeAdd: () => {},
  routeRemove: () => {},
  routeCount: () => 1,
}))
vi.mock("@sma1lboy/rove-daemon/client/client-log.ts", () => ({ logClientError: () => {} }))

import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted.ts"

const join = () => new HostedTaskPty({ taskId: "a::tab-1", cwd: "/far", machine: "studio", cols: 60, rows: 12 })

test("only a link that broke is reported as lost; a process that ended there is an exit", async () => {
  link.write.mockRejectedValue(new Error("daemon connection closed"))
  const lost = join()
  lost.write("\x03")
  await vi.waitFor(() => expect(lost.killed).toBe(true))
  expect(lost.lostMachine).toBe("studio")

  link.alive = false
  const ended = join()
  await vi.waitFor(() => expect(ended.killed).toBe(true))
  expect(ended.lostMachine).toBeUndefined()
})
