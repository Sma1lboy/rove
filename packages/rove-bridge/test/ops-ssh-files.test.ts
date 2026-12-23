import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addRemoteRepo } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import { type TaskOpsDeps, taskOps } from "../src/ops/tasks/taskops.ts"
import { T, fakeApi } from "./task-ops-harness.ts"

test("a file of an ssh session is not opened from the same path on this computer", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-ssh-open-"))
  const before = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = home
  try {
    addRemoteRepo({ host: "far.test", user: "dev", basePath: "/srv/far", auth: { kind: "key" } })
    const shown: string[] = []
    const deps = { reveal: (p: string) => shown.push(p), canonical: (p: string) => p } as unknown as TaskOpsDeps
    const { api } = fakeApi({ "get-task": { task: { worktreePath: "/srv/far/wt" } } })
    const asked = taskOps(deps)["file.reveal"]?.run({ taskId: T, path: "a.ts" }, { api })
    await expect(asked).rejects.toMatchObject({ code: "MACHINE_UNSUPPORTED" })
    expect(shown).toEqual([])
  } finally {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
    rmSync(home, { recursive: true, force: true })
  }
})
