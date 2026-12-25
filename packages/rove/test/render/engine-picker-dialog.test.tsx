/** @jsxImportSource @opentui/react */

import { describe, expect, test } from "bun:test"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { type EnginePickResult, EnginePickerDialogView } from "../../src/tui-react/component/engine-picker-dialog"
import { type RenderHandle, act, renderComponent, settle } from "./harness"

const ENGINES: readonly VendorId[] = ["claude", "codex", "kimi"]

function mount(
  current: VendorId = "claude",
  currentEffort?: string,
  currentModel?: string,
): Promise<RenderHandle> & { picked: EnginePickResult[] } {
  const picked: EnginePickResult[] = []
  const p = renderComponent(
    <EnginePickerDialogView
      engines={ENGINES}
      current={current}
      currentEffort={currentEffort}
      currentModel={currentModel}
      onSubmit={(v) => picked.push(v)}
      onCancel={() => {}}
    />,
    { providers: { dialog: true } },
  ) as Promise<RenderHandle> & { picked: EnginePickResult[] }
  p.picked = picked
  return p
}

describe("EnginePickerDialogView", () => {
  test("down then enter commits the NEXT engine in list order", async () => {
    const p = mount("claude")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([{ vendor: "codex", effort: "", model: "" }])
  })

  test("the cursor clamps at both ends instead of wrapping", async () => {
    const p = mount("kimi")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([{ vendor: "kimi", model: "" }])
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressArrow("up"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([
      { vendor: "kimi", model: "" },
      { vendor: "claude", effort: "", model: "" },
    ])
  })

  test("right arrow steps the level and enter commits engine + level together", async () => {
    const p = mount("codex")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([{ vendor: "codex", effort: "ultra", model: "" }])
  })

  test("opens ON the task's recorded level, so enter alone never rewrites it", async () => {
    const p = mount("codex", "high")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([{ vendor: "codex", effort: "high", model: "" }])
  })

  test("a level never rides along to an engine that declares none", async () => {
    const p = mount("codex", "xhigh")
    const { frame, mockInput } = await p
    await frame()
    act(() => mockInput.pressArrow("down"))
    act(() => mockInput.pressEnter())
    await frame()
    expect(p.picked).toEqual([{ vendor: "kimi", model: "" }])
  })

  test("tab reaches the model input; typed text is pinned verbatim on enter", async () => {
    const p = mount("claude")
    const { mockInput } = await p
    await settle()
    act(() => mockInput.pressTab())
    await settle()
    await act(async () => mockInput.typeText("opus"))
    await settle()
    act(() => mockInput.pressEnter())
    await settle()
    expect(p.picked).toEqual([{ vendor: "claude", effort: "", model: "opus" }])
  })

  test("arrow keys walk the whole model list, not just the first match", async () => {
    const p = mount("claude")
    const { mockInput } = await p
    await settle()
    act(() => mockInput.pressTab())
    for (let i = 0; i < 2; i++) {
      await settle()
      act(() => mockInput.pressArrow("down"))
    }
    await settle()
    act(() => mockInput.pressEnter())
    await settle()
    expect(p.picked[0]?.model).toBe("opus")
  })

  test("stepping back up past the first model returns to the engine's default", async () => {
    const p = mount("claude")
    const { frame, mockInput } = await p
    await settle()
    act(() => mockInput.pressTab())
    await settle()
    act(() => mockInput.pressArrow("down"))
    await settle()
    act(() => mockInput.pressArrow("up"))
    await settle()
    expect(await frame()).toContain("engine default")
    act(() => mockInput.pressEnter())
    await settle()
    expect(p.picked).toEqual([{ vendor: "claude", effort: "", model: "" }])
  })

  test("a pinned model never follows the cursor to another engine", async () => {
    const p = mount("claude", undefined, "sonnet")
    const { mockInput } = await p
    await settle()
    act(() => mockInput.pressArrow("down"))
    await settle()
    act(() => mockInput.pressEnter())
    await settle()
    expect(p.picked).toEqual([{ vendor: "codex", effort: "", model: "" }])
  })
})
