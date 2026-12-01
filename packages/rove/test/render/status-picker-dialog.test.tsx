/** @jsxImportSource @opentui/react */

import { describe, expect, test } from "bun:test"
import type { TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import { StatusPickerDialogView } from "../../src/tui-react/component/status-picker-dialog"
import { type RenderHandle, act, renderComponent } from "./harness"

function mount(current: TaskStatus = "in_progress"): Promise<RenderHandle> & { picked: TaskStatus[] } {
  const picked: TaskStatus[] = []
  const p = renderComponent(
    <StatusPickerDialogView current={current} onSubmit={(v) => picked.push(v)} onCancel={() => {}} />,
    { providers: { dialog: true } },
  ) as Promise<RenderHandle> & { picked: TaskStatus[] }
  p.picked = picked
  return p
}

describe("StatusPickerDialogView", () => {
  test("opens ON the task's current status — enter alone re-picks it, never a neighbour", async () => {
    const p = mount("done")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual(["done"])
  })

  test("down then enter commits the NEXT status in the union's order", async () => {
    const p = mount("in_review")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual(["done"])
  })

  test("up walks back toward backlog and clamps there rather than wrapping", async () => {
    const p = mount("in_progress")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual(["backlog"])
  })
})
