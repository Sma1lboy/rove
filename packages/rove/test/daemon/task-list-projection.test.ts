import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { afterEach, describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator } from "./harness.ts"

const PROMPT = "brief ".repeat(200)
const task = (id: string) => ({
  id,
  title: `title ${id}`,
  branch: `b/${id}`,
  repo: "/repo",
  worktreePath: "",
  status: "backlog",
  prompt: PROMPT,
  createdAt: new Date(0),
  updatedAt: new Date(0),
})

describe("a daemon with long prompts", () => {
  let h: DaemonHarness
  const boot = async (count: number) => {
    const tasks = Array.from({ length: count }, (_, i) => task(`t${i}`))
    h = await bootDaemonHarness({ orchestrator: fakeOrchestrator({ listTasks: () => tasks }) })
  }

  afterEach(async () => {
    await h.close()
  })

  it("task.list sends only the asked keys, also next to a full read on the same socket", async () => {
    await boot(2)
    const client = h.client()
    type Reply = { tasks: Array<Record<string, unknown>> }
    const [full, slim, again] = await Promise.all([
      client.request<Reply>("task.list"),
      client.request<Reply>("task.list", { fields: ["id", "title"] }),
      client.request<Reply>("task.list"),
    ])
    expect(slim.tasks).toEqual([
      { id: "t0", title: "title t0" },
      { id: "t1", title: "title t1" },
    ])
    expect([full.tasks[0]?.prompt, again.tasks[0]?.prompt]).toEqual([PROMPT, PROMPT])
  })

  it("hello leaves the tasks out only when asked to", async () => {
    await boot(1)
    const client = h.client()
    expect(await client.request("hello", { tasks: false })).not.toHaveProperty("tasks")
    expect(await client.request("hello", {})).toMatchObject({ tasks: [{ id: "t0" }] })
  })

  it("rove api prints its whole answer to a slow pipe before it exits", async () => {
    await boot(400)
    const cli = createRequire(import.meta.url).resolve("../../src/cli/rove.ts")
    const child = spawn("bun", ["--conditions=browser", cli, "api", "list", "--full"], {
      env: { ...process.env, ROVE_HOME_DIR: h.dir, ROVE_DAEMON_SOCKET_PATH: h.socketPath },
      stdio: ["ignore", "pipe", "inherit"],
    })
    const chunks: Buffer[] = []
    for await (const chunk of child.stdout) {
      chunks.push(chunk)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const { tasks } = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { tasks: unknown[] }
    expect(tasks).toHaveLength(400)
  }, 20_000)
})
