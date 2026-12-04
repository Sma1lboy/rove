/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NewTaskPage } from "../../src/tui-react/component/new-task-dialog"
import { type Field, type NewTaskInput, nextField } from "../../src/tui/component/new-task-dialog/state"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-openproj-"))
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: dir })
  return dir
}

function Harness(props: {
  repo: string
  saved?: readonly string[]
  mainRepos?: ReadonlySet<string>
  onSubmit: (v: NewTaskInput) => void
}) {
  return (
    <NewTaskPage
      defaultRepo={props.repo}
      savedRepos={props.saved ?? [props.repo]}
      options={{ mainRepos: props.mainRepos }}
      focused
      onDone={(result) => {
        if (result) props.onSubmit(result)
      }}
    />
  )
}

async function mount(dir: string, mainRepos?: ReadonlySet<string>, saved?: readonly string[]) {
  const submitted: NewTaskInput[] = []
  const handle = await renderComponent(
    <Harness repo={dir} saved={saved} mainRepos={mainRepos} onSubmit={(v) => submitted.push(v)} />,
    {
      width: 100,
      height: 64,
      providers: { kv: true, dialog: true },
    },
  )
  await settle()
  return { ...handle, submitted }
}

test("a repo with no project checkout does not", async () => {
  const dir = repo()
  const { frame } = await mount(dir, new Set())
  expect(await frame()).not.toContain("the workspace itself")
})

function stopsTo(target: Field, opts: { intentVisible?: boolean; extrasVisible?: boolean } = {}): number {
  let field: Field = "prompt"
  for (let i = 1; i <= 24; i++) {
    field = nextField(field, "existing", {
      intentVisible: opts.intentVisible ?? false,
      extrasVisible: opts.extrasVisible ?? false,
      effortVisible: true,
      modelVisible: true,
      tierVisible: false,
    })
    if (field === target) return i
  }
  throw new Error(`the focus chain never reaches ${target}`)
}

function stopsFromTo(
  from: Field,
  target: Field,
  opts: { intentVisible?: boolean; skipBaseRef?: boolean } = {},
): number {
  const step = (f: Field): Field =>
    nextField(f, "existing", {
      intentVisible: opts.intentVisible ?? false,
      effortVisible: true,
      modelVisible: true,
      tierVisible: false,
    })
  let field: Field = from
  for (let i = 1; i <= 24; i++) {
    field = step(field)
    if (opts.skipBaseRef) while (field === "baseRef" || field === "prompt") field = step(field)
    if (field === target) return i
  }
  throw new Error(`the focus chain never reaches ${target} from ${from}`)
}

const BRANCH_CHIP = /│ +main +│/

async function pressTabs(mockInput: { pressTab: () => void }, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await act(async () => {
      mockInput.pressTab()
    })
    await settle()
  }
}

async function tabToIntent(mockInput: { pressTab: () => void }, extrasVisible = false): Promise<void> {
  await pressTabs(mockInput, stopsTo("intent", { intentVisible: true, extrasVisible }))
}

test("the intent row is reachable by keyboard, and choosing the project drops the branch field", async () => {
  const dir = repo()
  const { frame, mockInput } = await mount(dir, new Set([dir]))
  expect(await frame()).toMatch(BRANCH_CHIP)

  await tabToIntent(mockInput)
  await act(async () => {
    mockInput.pressArrow("right")
  })
  await settle()

  const text = await frame()
  expect(text).not.toMatch(BRANCH_CHIP)
  expect(text).toContain("the workspace itself")
})

test("tab from the project intent lands on Create, not the hidden branch field", async () => {
  const dir = repo()
  const { frame, mockInput } = await mount(dir, new Set([dir]))
  await tabToIntent(mockInput)
  await act(async () => {
    mockInput.pressArrow("right")
  })
  await settle()

  await act(async () => {
    mockInput.pressTab()
  })
  await settle()
  expect(await frame()).toContain("▸ [ Create ]")
})

test("picking a different repo resets the intent back to a task worktree", async () => {
  const a = repo()
  const b = repo()
  const { frame, mockInput } = await mount(a, new Set([a, b]), [a, b])

  await tabToIntent(mockInput, true)
  await act(async () => {
    mockInput.pressArrow("right")
  })
  await settle()
  expect(await frame()).not.toMatch(BRANCH_CHIP)

  await pressTabs(mockInput, stopsFromTo("intent", "repo", { intentVisible: true, skipBaseRef: true }))
  await act(async () => {
    mockInput.pressArrow("down")
  })
  await settle()
  await act(async () => {
    mockInput.pressEnter()
  })
  await settle()

  expect(await frame()).toMatch(BRANCH_CHIP)
})
