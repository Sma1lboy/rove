import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { WorktreeChangesCollector } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-changes-collector.ts"
import { createWorktreeFileWatch } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-file-watch.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

type Listener = (event: string, filename: string | null) => void

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-file-watch-"))
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(0)
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

function fakeWatch() {
  const live = new Map<string, Listener>()
  const errors = new Map<string, () => void>()
  const watchDir = ((dir: string, _opts: unknown, listener: Listener) => {
    live.set(dir, listener)
    return {
      on: (_name: string, fail: () => void) => errors.set(dir, fail),
      close: () => live.delete(dir),
    }
  }) as never
  const at = (map: Map<string, unknown>, name: string) => [...map.keys()].find((dir) => dir.endsWith(`/${name}`)) ?? ""
  return {
    files: createWorktreeFileWatch(watchDir),
    write: (name: string, file: string) => live.get(at(live, name))?.("change", file),
    fail: (name: string) => errors.get(at(errors, name))?.(),
    watching: () => [...live.keys()].map((dir) => dir.split("/").at(-1)).sort(),
  }
}

function busyFleet(names: string[]) {
  const watch = fakeWatch()
  const tasks = names.map((id) => {
    const worktreePath = join(root, id)
    mkdirSync(join(worktreePath, "src"), { recursive: true })
    return {
      id: toTaskId(id),
      title: id,
      repo: "/repo",
      branch: id,
      worktreePath,
      status: "backlog",
    } as unknown as Task
  })
  const runs = new Map<string, number>()
  let working = names
  let seconds = 0
  const collector = new WorktreeChangesCollector({ listTasks: () => tasks }, new DaemonEventBus(), {
    cadence: { timeoutMs: 1_000, slowRetryMs: 1_000, minIntervalMs: 0, durationFactor: 0 },
    probe: () => "same",
    activeTaskIds: () => working,
    files: watch.files,
    run: async (path) => {
      const name = path.split("/").at(-1) ?? ""
      runs.set(name, (runs.get(name) ?? 0) + 1)
      return { added: 0, deleted: 0 }
    },
  })
  return {
    ...watch,
    tasks,
    collector,
    setWorking: (ids: string[]) => {
      working = ids
    },
    async run(forSeconds: number): Promise<Record<string, number>> {
      runs.clear()
      for (let s = 0; s < forSeconds; s += 2) {
        seconds += 2
        vi.setSystemTime(seconds * 1_000)
        collector.tick()
        for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
      }
      return Object.fromEntries(runs)
    },
  }
}

describe("git status for working sessions", () => {
  test("20 working sessions that write nothing start one git each per minute, not one every 6 seconds", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `wt${i}`)
    const fleet = busyFleet(names)
    expect((await fleet.run(60)).wt3).toBe(10)

    fleet.write("wt0", "src/a.ts")
    await fleet.run(12)
    expect(await fleet.run(120)).toEqual(Object.fromEntries(names.map((name) => [name, 2])))
  })

  test("a write is counted as soon as it was before, and only for its own worktree", async () => {
    const fleet = busyFleet(["wt0", "wt1"])
    fleet.setWorking(["wt0", "wt1"])
    await fleet.run(4)
    fleet.write("wt0", "src/a.ts")
    await fleet.run(20)

    fleet.write("wt0", "src/b.ts")
    expect(await fleet.run(2)).toEqual({ wt0: 1 })
    fleet.write("wt0", "src/b.ts")
    expect(await fleet.run(6)).toEqual({ wt0: 1 })
  })

  test("events under .git and under a sibling whose name starts the same do not count", async () => {
    const fleet = busyFleet(["wt", "wt-2"])
    await fleet.run(4)
    fleet.write("wt", "src/a.ts")
    await fleet.run(20)
    fleet.write("wt", ".git/index.lock")
    fleet.write("wt", "-2/src/a.ts")
    expect(await fleet.run(10)).toEqual({})
  })

  test("a watcher that fails goes back to polling, and a session that is gone is not watched", async () => {
    const fleet = busyFleet(["wt0", "wt1"])
    await fleet.run(4)
    fleet.write("wt0", "src/a.ts")
    await fleet.run(20)
    fleet.fail("wt0")
    expect((await fleet.run(60)).wt0).toBe(10)

    expect(fleet.watching()).toEqual(["wt1"])
    fleet.tasks.splice(1, 1)
    await fleet.run(2)
    expect(fleet.watching()).toEqual([])
  })
})

test.runIf(process.platform === "darwin")(
  "sees a real nested write, also after another worktree joins",
  () => {
    const script = `
    const { createWorktreeFileWatch } = await import("@sma1lboy/rove-daemon/daemon/worktree/worktree-file-watch.ts")
    const { writeFileSync } = await import("node:fs")
    const [a, b] = process.argv.slice(1)
    const files = createWorktreeFileWatch()
    const until = async (want) => {
      for (let i = 0; i < 200; i++) {
        if (want()) return
        await new Promise((r) => setTimeout(r, 25))
      }
      throw new Error("no change seen")
    }
    const settle = (path, touch) => until(() => {
      if (files.unchanged(path)) return true
      if (touch) writeFileSync(path + "/src/deep/f.txt", String(Math.random()))
      files.markRead(path)
      return false
    })
    files.unchanged(a)
    let n = 0
    await until(() => {
      if (n++ % 2 === 0) writeFileSync(a + "/src/deep/f.txt", String(n))
      else files.markRead(a)
      return files.unchanged(a)
    })
    files.unchanged(b)
    await settle(a)
    await settle(b)
    for (const path of [a, b]) {
      writeFileSync(path + "/src/deep/g.txt", "x")
      await until(() => !files.unchanged(path))
    }
    files.close()
    console.log("ok")
    process.exit(0)
  `
    const paths = ["a", "b"].map((name) => join(root, name))
    for (const path of paths) mkdirSync(join(path, "src", "deep"), { recursive: true })
    for (const path of paths) writeFileSync(join(path, "src", "deep", "f.txt"), "0")
    expect(execFileSync("bun", ["-e", script, ...paths], { encoding: "utf8", timeout: 20_000 }).trim()).toBe("ok")
  },
  25_000,
)
