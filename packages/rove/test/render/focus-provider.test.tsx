/** @jsxImportSource @opentui/react */
import { describe, expect, it } from "bun:test"
import { FocusProvider, type PaneId, useFocus } from "../../src/tui-react/context/focus"
import { act, renderComponent } from "./harness"

describe("FocusProvider", () => {
  it("setFocused moves focus and cycle wraps through PANE_ORDER", async () => {
    let cycleFn: ((delta: 1 | -1) => void) | undefined
    let setFocusedFn: ((pane: PaneId) => void) | undefined
    function Driver() {
      const focus = useFocus()
      cycleFn = focus.cycle
      setFocusedFn = focus.setFocused
      return <text>{`focused:${focus.focused}`}</text>
    }
    const { frame } = await renderComponent(
      <FocusProvider>
        <Driver />
      </FocusProvider>,
    )
    expect(await frame()).toContain("focused:sidebar")

    act(() => setFocusedFn?.("files"))
    expect(await frame()).toContain("focused:files")

    act(() => cycleFn?.(1))
    expect(await frame()).toContain("focused:terminal")

    act(() => cycleFn?.(1))
    expect(await frame()).toContain("focused:sidebar")
  })
  it("two moves in one tick end on the last one", async () => {
    let setFocusedFn: ((pane: PaneId) => void) | undefined
    function Driver() {
      const focus = useFocus()
      setFocusedFn = focus.setFocused
      return <text>{`focused:${focus.focused}`}</text>
    }
    const { frame } = await renderComponent(
      <FocusProvider initial="workspace">
        <Driver />
      </FocusProvider>,
    )
    act(() => {
      setFocusedFn?.("sidebar")
      setFocusedFn?.("workspace")
    })
    expect(await frame()).toContain("focused:workspace")
  })
})
