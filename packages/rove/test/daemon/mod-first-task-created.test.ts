import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import { describe, expect, it } from "vitest"
import { type DaemonHarness, bootDaemonHarness, waitFor } from "./harness.ts"

const MOD_ID = "test.first-created"

const TASK = {
  id: "t1",
  title: "first after start",
  repo: "/repo",
  branch: "b",
  worktreePath: "/wt",
  status: "idle",
  vendor: "claude",
  createdAt: 1,
  updatedAt: 1,
}

function seedMod(dir: string): void {
  const root = join(dir, "mod")
  mkdirSync(root, { recursive: true })
  writeFileSync(
    join(root, "rove-mod.toml"),
    [
      `id = "${MOD_ID}"`,
      'name = "First Created Probe"',
      'version = "0.0.1"',
      'min_rove_version = "0.0.1"',
      "",
      "[[events]]",
      'on = "task.created"',
      `command = ["sh", "-c", "echo \\"$ROVE_MOD_TASK_ID\\" >> \\"$ROVE_MOD_STATE_DIR/hits.txt\\""]`,
      "",
    ].join("\n"),
  )
  mkdirSync(join(dir, ".rove"), { recursive: true })
  writeFileSync(
    join(dir, ".rove", "mods.json"),
    JSON.stringify({
      version: 1,
      mods: [{ id: MOD_ID, source: { kind: "link" }, root, enabled: true, version: "0.0.1", installedAt: 1 }],
    }),
  )
}

function hits(harness: DaemonHarness): string[] {
  const file = join(harness.dir, ".rove", "mods", MOD_ID, "state", "hits.txt")
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8").trim().split("\n").filter(Boolean)
}

async function bootWith(baseline: unknown[]): Promise<{ harness: DaemonHarness; push: (tasks: unknown[]) => void }> {
  let listener: ((snapshot: unknown[]) => void) | undefined
  const orchestrator = {
    subscribeTasks: (sink: (snapshot: unknown[]) => void) => {
      listener = sink
      sink(baseline)
      return () => {}
    },
    listTasks: () => baseline,
    getTask: () => undefined,
    settleProjectRows: async () => {},
  } as unknown as Orchestrator
  const harness = await bootDaemonHarness({
    orchestrator,
    seedHome: seedMod,
    server: { mods: { binPath: "sh" } },
  })
  return { harness, push: (tasks) => listener?.(tasks) }
}

describe("mod events across a daemon start", () => {
  it("fires task.created for the FIRST mutation, not just the second", async () => {
    const { harness, push } = await bootWith([])
    try {
      push([TASK])
      expect(await waitFor(() => hits(harness).length > 0, 3000)).toBe(true)
      expect(hits(harness)).toEqual(["t1"])
    } finally {
      await harness.close()
    }
  })

  it("does not replay pre-existing tasks as creates", async () => {
    const { harness, push } = await bootWith([TASK])
    try {
      const t2 = { ...TASK, id: "t2", title: "second" }
      push([TASK, t2])
      expect(await waitFor(() => hits(harness).length > 0, 3000)).toBe(true)
      push([TASK, t2, { ...TASK, id: "t3", title: "third" }])
      expect(await waitFor(() => hits(harness).includes("t3"), 3000)).toBe(true)
      expect(hits(harness).sort()).toEqual(["t2", "t3"])
    } finally {
      await harness.close()
    }
  })
})
