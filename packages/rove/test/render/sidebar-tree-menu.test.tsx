/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/terminal-tabs-shared"
import { BUNDLED_THEMES, DEFAULT_THEME, applyDisplayOverlay, resolveTheme } from "../../src/tui/context/theme-core"
import { act, renderComponent, settle } from "./harness"

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: `row-${id}`,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

const RIGHT = 2

async function step(frame: () => Promise<string>, fire: () => unknown): Promise<void> {
  await act(async () => {
    await fire()
  })
  await frame()
}

function tree(over: Partial<Parameters<typeof SidebarTree>[0]> = {}) {
  return (
    <SidebarTree
      tasks={[task("a"), task("b")]}
      selectedId="a"
      onSelect={() => {}}
      focused={true}
      width={40}
      {...over}
    />
  )
}

function lineOf(text: string, needle: string): number {
  const at = text.split("\n").findIndex((line) => line.includes(needle) && !line.includes("[ rove ]"))
  expect(at).toBeGreaterThan(-1)
  return at
}

test("escape closes the menu and hands j/k back to the tree", async () => {
  tabsByTask.clear()
  const chosen: string[] = []
  const { frame, mockMouse, mockInput } = await renderComponent(tree({ onSelect: (id) => chosen.push(id) }), {
    width: 40,
    height: 24,
  })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))
  expect(await frame()).toContain("Rename")

  act(() => mockInput.pressEscape())
  await settle()
  expect(await frame()).not.toContain("Rename")

  await step(frame, () => mockInput.typeText("j"))
  await step(frame, () => mockInput.pressEnter())
  expect(chosen).toEqual(["b"])
})

test("right-click on a project header offers the project's own actions", async () => {
  tabsByTask.clear()
  const { frame, mockMouse } = await renderComponent(tree(), { width: 40, height: 24 })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "rove"), RIGHT))

  const after = await frame()
  expect(after).toContain("New session")
  expect(after).toContain("Remove workspace")
  expect(after).toContain("Field notes")
  expect(after).not.toContain("Rename")
  expect(after).not.toContain("Delete")
})

test("a project header's move verbs name the neighbour it lands beside", async () => {
  tabsByTask.clear()
  const moves: Array<[string, string, string]> = []
  const { frame, mockMouse, mockInput } = await renderComponent(
    tree({
      tasks: [task("a"), task("f", { repo: "/repos/foxy" })],
      onMoveProjectRequest: (repo, target, side) => moves.push([repo, target, side]),
    }),
    { width: 40, height: 24 },
  )
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "foxy"), RIGHT))
  expect(await frame()).toContain("Move to top")
  expect(await frame()).toContain("Move up")
  expect(await frame()).not.toContain("Move down")

  await step(frame, () => mockInput.typeText("jj"))
  await step(frame, () => mockInput.pressEnter())
  expect(moves).toEqual([["/repos/foxy", "/repos/rove", "before"]])

  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "rove"), RIGHT))
  expect(await frame()).not.toContain("Move to top")
  expect(await frame()).not.toContain("Move up")
  expect(await frame()).toContain("Move down")
})

test("another machine's project offers no move verbs — it isn't in this daemon's partition", async () => {
  tabsByTask.clear()
  const origin = { machineId: "mac", hostLabel: "mac" }
  const REMOTE = task("r", { repo: "/repos/remote", origin })
  const { frame, mockMouse } = await renderComponent(tree({ tasks: [task("a"), REMOTE] }), {
    width: 40,
    height: 24,
  })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "remote"), RIGHT))
  expect(await frame()).toContain("New session")
  expect(await frame()).not.toContain("Move to top")
  expect(await frame()).not.toContain("Move down")
})

test("left-click still activates the row it lands on", async () => {
  tabsByTask.clear()
  const chosen: string[] = []
  const { frame, mockMouse } = await renderComponent(tree({ onSelect: (id) => chosen.push(id) }), {
    width: 40,
    height: 24,
  })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-b"), 0))

  expect(chosen).toEqual(["b"])
})

async function clickEntry(
  frame: () => Promise<string>,
  mockMouse: { click(x: number, y: number, button?: number): Promise<void> },
  label: string,
): Promise<void> {
  const lines = (await frame()).split("\n")
  const y = lines.findIndex((line) => line.includes(label))
  await step(frame, () => mockMouse.click((lines[y] ?? "").indexOf(label) + 1, y, 0))
}

test("a parent's menu folds its children away", async () => {
  tabsByTask.clear()
  const tasks = [task("a"), task("kid", { parentTaskId: toTaskId("a") })]
  const { frame, mockMouse } = await renderComponent(tree({ tasks }), { width: 40, height: 24 })
  expect(await frame()).toContain("kid")
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))
  await clickEntry(frame, mockMouse, "More")
  await clickEntry(frame, mockMouse, "Collapse children")

  expect(await frame()).not.toContain("kid")
})

test("a worktree row's New session starts a child session in that task", async () => {
  tabsByTask.clear()
  const asked: Array<[string, string]> = []
  const { frame, mockMouse, mockInput } = await renderComponent(
    tree({ onNewTab: (taskId, kind) => asked.push([taskId, kind]) }),
    { width: 40, height: 24 },
  )
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))
  expect(await frame()).toContain("New session")

  await step(frame, () => mockInput.typeText("j"))
  await step(frame, () => mockInput.pressEnter())

  expect(asked).toEqual([["a", "chat"]])
})

function posOf(text: string, needle: string): { x: number; y: number } {
  const y = lineOf(text, needle)
  const x = (text.split("\n")[y] ?? "").indexOf(needle)
  return { x, y }
}

test("a press anywhere else dismisses the menu", async () => {
  tabsByTask.clear()
  const { frame, mockMouse } = await renderComponent(tree(), { width: 40, height: 34 })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))
  expect(await frame()).toContain("Rename")

  await step(frame, () => mockMouse.click(30, 0, 0))
  expect(await frame()).not.toContain("Rename")
})

test("a press ON the menu still picks its entry", async () => {
  tabsByTask.clear()
  const renamed: string[] = []
  const { frame, mockMouse } = await renderComponent(tree({ onRenameRequest: (id) => renamed.push(id) }), {
    width: 40,
    height: 24,
  })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))

  const entry = posOf(await frame(), "Rename")
  await step(frame, () => mockMouse.click(entry.x, entry.y, 0))

  expect(renamed).toEqual(["a"])
  expect(await frame()).not.toContain("Delete")
})

test("Set status fires the row's callback with that row's task", async () => {
  tabsByTask.clear()
  const asked: string[] = []
  const { frame, mockMouse, mockInput } = await renderComponent(tree({ onSetStatusRequest: (id) => asked.push(id) }), {
    width: 40,
    height: 24,
  })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-b"), RIGHT))
  expect(await frame()).toContain("Set status")

  await step(frame, () => mockInput.typeText("jjjjjj"))
  await step(frame, () => mockInput.pressEnter())

  expect(asked).toEqual(["b"])
})

test("the menu panel sits on `backgroundMenu`, a step above the inset it covers", async () => {
  const theme = applyDisplayOverlay(resolveTheme(BUNDLED_THEMES[DEFAULT_THEME], "dark"), "primary", true)
  expect(theme.backgroundMenu.toInts()).not.toEqual(theme.backgroundElement.toInts())
  tabsByTask.clear()
  const { frame, spans, mockMouse } = await renderComponent(tree(), { width: 40, height: 24 })
  await step(frame, async () => mockMouse.click(2, lineOf(await frame(), "row-a"), RIGHT))
  const rename = (await spans()).lines.flatMap((line) => line.spans).find((span) => span.text.includes("Rename"))
  expect(rename).toBeDefined()
  expect(rename?.bg?.toInts()).toEqual(theme.backgroundMenu.toInts())
})
