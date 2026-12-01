/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { type Field, nextField } from "../../src/tui/component/new-task-dialog/state"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

function repoWithBranches(count: number): string {
  const repo = mkdtempSync(join(tmpdir(), "rove-shortterm-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: repo })
  for (let i = 0; i < count; i++) execSync(`git branch feature/branch-name-${i}`, { cwd: repo })
  return repo
}

function stopsTo(target: Field, opts: { intentVisible?: boolean } = {}): number {
  let field: Field = "prompt"
  for (let i = 1; i <= 24; i++) {
    field = nextField(field, "existing", {
      intentVisible: opts.intentVisible ?? false,
      effortVisible: true,
      modelVisible: true,
      tierVisible: false,
    })
    if (field === target) return i
  }
  throw new Error(`the focus chain never reaches ${target}`)
}

async function withBranchPickerOpen(repo: string, height: number): Promise<string> {
  const { frame, mockInput } = await renderComponent(
    <NewTaskDialogView defaultRepo={repo} savedRepos={[]} onSubmit={() => {}} onCancel={() => {}} />,
    { width: 100, height, providers: { kv: true, dialog: true } },
  )
  for (let i = 0; i < stopsTo("baseRef"); i++) {
    act(() => mockInput.pressTab())
    await settle()
  }
  for (let i = 0; i < 8; i++) {
    act(() => mockInput.pressBackspace())
    await settle()
  }
  return await frame()
}

test("24 rows: the Create button survives a full branch picker", async () => {
  const text = await withBranchPickerOpen(repoWithBranches(20), 24)
  expect(text).toContain("Create")
  expect(text).toContain("more")
  expect(text).toContain("FROM BRANCH")
  expect(text).not.toContain("╭")
})
