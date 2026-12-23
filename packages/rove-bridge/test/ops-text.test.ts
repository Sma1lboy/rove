import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { textOps } from "../src/ops/files/text.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createDiffOps } from "../src/rove-ops-diff.ts"
import { run } from "./ops-harness.ts"

test("a save carries the whole text, also an empty one, and the version it was based on", async () => {
  const { calls } = await run(textOps, "files.save", { taskId: "t1", path: "a.ts", text: "", base: "r1" })
  expect(calls).toEqual([
    { kind: "verb", name: "worktree-write", payload: ["--task-id=t1", "--path=a.ts", "--base=r1", "--text="] },
  ])
  await expect(run(textOps, "files.save", { taskId: "t1", path: "a.ts" })).rejects.toMatchObject({ code: "BAD_ARGS" })
})

test("a file is shown as it is on disk now, not as it was a moment ago", async () => {
  const worktreePath = mkdtempSync(join(tmpdir(), "rove-shown-"))
  const ops = createDiffOps({} as BridgeApi, async (id) => ({ id, worktreePath }) as SerializedTask)
  const shown = () => ops.diffFile("t1", "a.txt", "working", false, undefined, true)
  for (const text of ["before", "after"]) {
    writeFileSync(join(worktreePath, "a.txt"), text)
    expect(await shown()).toMatchObject({ kind: "code", text })
  }
})
