/** @jsxImportSource @opentui/react */

import { describe, expect, test } from "bun:test"
import { RunAgainDialogView } from "../../src/tui-react/component/run-again-dialog"
import { type RenderHandle, act, renderComponent } from "./harness"

const BRIEF = "Print the third line of README.md.\n\nStop after that — do not edit anything."

function mount(prompt: string = BRIEF): Promise<RenderHandle> & { picked: boolean[] } {
  const picked: boolean[] = []
  const p = renderComponent(
    <RunAgainDialogView
      draftKey={crypto.randomUUID()}
      taskTitle="seed the brief"
      target="demo · main · Claude"
      prompt={prompt}
      onConfirm={() => picked.push(true)}
      onCancel={() => picked.push(false)}
    />,
    { providers: { dialog: true }, width: 90, height: 24 },
  ) as Promise<RenderHandle> & { picked: boolean[] }
  p.picked = picked
  return p
}

describe("RunAgainDialogView", () => {
  test("shows the source task and the brief's every line, blank line included", async () => {
    const { frame } = await mount()
    const f = await frame()
    expect(f).toContain("Run again")
    expect(f).toContain("seed the brief")
    expect(f).toContain("Print the third line of README.md.")
    expect(f).toContain("do not edit anything")
    expect(f).toContain("New session · new worktree · demo · main · Claude")
  })

  test("tab edits the saved brief and submits the changed text with line breaks intact", async () => {
    const sent: string[] = []
    const { frame, mockInput } = await renderComponent(
      <RunAgainDialogView
        draftKey={crypto.randomUUID()}
        taskTitle="original"
        prompt={BRIEF}
        target="demo · main · Claude"
        onConfirm={(text) => sent.push(text)}
        onCancel={() => {}}
      />,
      { providers: { dialog: true }, width: 90, height: 24 },
    )
    await frame()
    act(() => mockInput.pressTab())
    await act(async () => mockInput.typeText("Review only. "))
    act(() => mockInput.pressEnter())
    expect(sent).toEqual([`Review only. ${BRIEF}`])
  })

  test("left moves to cancel, and enter there cancels instead of creating", async () => {
    const p = mount()
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("left"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([false])
  })

  test("up/down scroll the brief instead of moving between the buttons", async () => {
    const p = mount(Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n"))
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([true])
  })
})
