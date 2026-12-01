/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { type DialogTab, type Field, type NewTaskInput, nextField } from "../../src/tui/component/new-task-dialog/state"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

function repo(name: string): string {
  const parent = mkdtempSync(join(tmpdir(), "rove-tabcomplete-"))
  const dir = join(parent, name)
  mkdirSync(dir)
  execSync("git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init", { cwd: dir })
  return dir
}

async function mount(defaultRepo: string, savedRepos: readonly string[] = []) {
  const submitted: NewTaskInput[] = []
  const handle = await renderComponent(
    <NewTaskDialogView
      defaultRepo={defaultRepo}
      savedRepos={savedRepos}
      onSubmit={(v) => submitted.push(v)}
      onCancel={() => {}}
    />,
    { width: 200, height: 40, providers: { kv: true, dialog: true } },
  )
  await settle()
  return { ...handle, submitted }
}

async function pressTab(handle: { mockInput: { pressTab: () => void } }, times = 1) {
  for (let i = 0; i < times; i++) {
    act(() => handle.mockInput.pressTab())
    await settle()
  }
}

function stopsTo(target: Field, tab: DialogTab = "existing"): number {
  let field: Field = tab === "clone" ? "cloneUrl" : "prompt"
  for (let i = 1; i <= 24; i++) {
    field = nextField(field, tab, {
      intentVisible: false,
      effortVisible: true,
      modelVisible: true,
      tierVisible: false,
    })
    if (field === target) return i
  }
  throw new Error(`the focus chain never reaches ${target}`)
}
async function commit(h: { mockInput: { pressEnter: () => void } }) {
  for (let i = 0; i < 2; i++) {
    act(() => h.mockInput.pressEnter())
    await settle()
  }
}
const TO_REPO = stopsTo("repo")

async function focusEmptyRepo(h: Awaited<ReturnType<typeof mount>>) {
  await pressTab(h, TO_REPO)
  await act(async () => h.mockInput.typeText("\x15"))
  await settle()
}

test("browse mode: each Tab walks one directory deeper, in place", async () => {
  const parent = mkdtempSync(join(tmpdir(), "rove-tabwalk-"))
  mkdirSync(join(parent, "level1"))
  mkdirSync(join(parent, "level1", "level2"))
  const h = await mount(repo("origin"))

  await focusEmptyRepo(h)
  await act(async () => h.mockInput.typeText(`${parent}/`))
  await settle()
  expect(await h.frame()).toContain("level1/")

  await pressTab(h)
  expect(await h.frame()).toContain("/level1/")
  expect(await h.frame()).toContain("level2/")

  await pressTab(h)
  expect(await h.frame()).toContain("/level1/level2/")
  act(() => h.destroy())
})

test("saved mode: Tab finishes the name, the NEXT Tab leaves the field", async () => {
  const zephyr = repo("zephyr")
  const other = repo("mongoose")
  const h = await mount(repo("origin"), [zephyr, other])

  await focusEmptyRepo(h)
  await act(async () => h.mockInput.typeText("zeph"))
  await settle()

  await pressTab(h)
  expect(await h.frame()).toContain("zephyr")

  await pressTab(h)
  await pressTab(h)
  await commit(h)
  expect(h.submitted).toHaveLength(1)
  expect(h.submitted[0]).toMatchObject({ repo: zephyr })
  act(() => h.destroy())
})

test("Tab still advances when a search matches no saved folder without corrupting the selection", async () => {
  const dir = repo("solo")
  const h = await mount(dir)

  await focusEmptyRepo(h)
  await act(async () => h.mockInput.typeText("no-such-repo-anywhere"))
  await settle()

  await pressTab(h)
  await commit(h)
  expect(h.submitted).toHaveLength(1)
  expect(h.submitted[0]).toMatchObject({ repo: dir })
  act(() => h.destroy())
})

test("the Clone tab's parent dir walks the same way — one key, both path fields", async () => {
  const parent = mkdtempSync(join(tmpdir(), "rove-tabwalk-clone-"))
  mkdirSync(join(parent, "level1"))
  mkdirSync(join(parent, "level1", "level2"))
  const h = await mount(repo("origin"))

  act(() => h.mockInput.pressKey("]", { ctrl: true }))
  await settle()
  await pressTab(h, stopsTo("cloneParent", "clone"))
  await act(async () => h.mockInput.typeText("\x15"))
  await settle()
  await act(async () => h.mockInput.typeText(`${parent}/`))
  await settle()

  await pressTab(h)
  expect(await h.frame()).toContain("/level1/")
  await pressTab(h)
  expect(await h.frame()).toContain("/level1/level2/")
  act(() => h.destroy())
})
