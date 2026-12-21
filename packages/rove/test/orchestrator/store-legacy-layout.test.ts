import { preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
let store: TaskIndexStore

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "rove-store-legacy-"))
  store = new TaskIndexStore({ homeDir: home })
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

describe(`legacy ${preRenameStateDir("")} layout`, () => {
  it("reads the legacy index until migration and carries every legacy task into the first canonical save", async () => {
    const legacyPath = join(home, `${preRenameStateDir("")}`, "tasks.json")
    await mkdir(join(home, `${preRenameStateDir("")}`), { recursive: true })
    const legacyTask = {
      id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      title: "legacy",
      repo: "/r",
      branch: "rove/legacy",
      worktreePath: "/legacy/wt",
      status: "backlog",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }
    const legacyJson = JSON.stringify({ version: 3, tasks: [legacyTask] })
    await writeFile(legacyPath, legacyJson, "utf8")

    expect((await store.load()).tasks.map((task) => task.title)).toEqual(["legacy"])
    await store.create({
      repo: "/r",
      title: "new",
      branch: "rove/new",
      worktreePath: "/rove/wt",
      status: "backlog",
      kind: "task",
      vendor: "claude",
    })

    const canonical = JSON.parse(await readFile(store.filePath, "utf8")) as { tasks: Array<{ title: string }> }
    expect(canonical.tasks.map((task) => task.title)).toEqual(["legacy", "new"])
    expect(await readFile(legacyPath, "utf8")).toBe(legacyJson)
  })

  it("stops reading the legacy index once the daemon migration marker exists", async () => {
    const legacyPath = join(home, `${preRenameStateDir("")}`, "tasks.json")
    await mkdir(join(home, `${preRenameStateDir("")}`), { recursive: true })
    await writeFile(
      legacyPath,
      JSON.stringify({
        version: 3,
        tasks: [
          {
            id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
            title: "legacy",
            repo: "/r",
            branch: "",
            worktreePath: "",
            status: "backlog",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
      "utf8",
    )
    await mkdir(join(home, ".rove"), { recursive: true })
    await writeFile(join(home, ".rove", ".layout-daemon-migration-v1"), "", "utf8")

    expect((await store.load()).tasks).toEqual([])
    await store.create({
      repo: "/r",
      title: "new",
      branch: "",
      worktreePath: "",
      status: "backlog",
      kind: "task",
      vendor: "claude",
    })
    const canonical = JSON.parse(await readFile(store.filePath, "utf8")) as { tasks: Array<{ title: string }> }
    expect(canonical.tasks.map((task) => task.title)).toEqual(["new"])
  })
})
