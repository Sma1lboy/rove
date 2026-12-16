import { afterEach, beforeEach, expect, it, vi } from "vitest"

const calls: { name: string; payload: Record<string, unknown> }[] = []

vi.mock("@sma1lboy/rove-core/bots/store.ts", async (real) => ({
  ...(await real<object>()),
  listBots: () => [{ id: "scout-demo", taskId: "BOT-TASK" }],
}))
vi.mock("@sma1lboy/rove-core/client/daemon-session.ts", () => ({
  openDaemonSession: async () => ({
    client: {
      request: async (name: string, payload: Record<string, unknown>) => {
        calls.push({ name, payload })
        return { id: "ch-0123456789", name: payload.name ?? "repo_events_demo", icon: payload.icon ?? null }
      },
    },
    close: () => {},
  }),
}))

const { runInboxSubcommand } = await import("../../src/cli/commands/inbox-cmd.ts")

let errors: string[]
beforeEach(() => {
  calls.length = 0
  errors = []
  vi.stubEnv("ROVE_TASK_ID", "BOT-TASK")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.join(" ")))
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    errors.push(String(chunk))
    return true
  })
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new Error(`exit(${code})`)
  }) as never)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it("a bot's session changes any channel's name or icon through the owner's tokenEdit, and nothing else", async () => {
  await runInboxSubcommand(["token", "edit", "ch-0123456789", "--icon", "hammer"])
  await runInboxSubcommand(["token", "edit", "old_name_demo", "--name", "new_name_demo", "--icon", "bell"])
  await runInboxSubcommand(["token", "edit", "new_name_demo", "--icon", "default"])
  expect(calls).toEqual([
    { name: "inbox.tokenEdit", payload: { id: "ch-0123456789", icon: "hammer" } },
    { name: "inbox.tokenEdit", payload: { id: "old_name_demo", name: "new_name_demo", icon: "bell" } },
    { name: "inbox.tokenEdit", payload: { id: "new_name_demo", icon: null } },
  ])
})

it("a bot's session still cannot hand out a token or change a webhook", async () => {
  await expect(runInboxSubcommand(["token", "issue", "ch-0123456789"])).rejects.toThrow("exit(1)")
  await expect(runInboxSubcommand(["token", "webhook", "ch-0123456789", "rotate"])).rejects.toThrow("exit(1)")
  expect(calls).toEqual([])
  expect(errors.join("\n")).toContain("owner's to do")
})
