/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { useSidebarResizeGesture } from "../../src/tui-react/workspace/sidebar/sidebar-resize-gesture"
import { SidebarResizeGrip } from "../../src/tui-react/workspace/sidebar/sidebar-resize-grip"
import { renderComponent } from "./harness"

const RAIL_WIDTH = 24
const EDGE_X = RAIL_WIDTH - 1
const ROW_Y = 6

function Workspace(props: {
  onResize?: (w: number) => void
  onRelease?: (w: number) => void
  onReset?: () => void
}) {
  const gesture = useSidebarResizeGesture({
    width: RAIL_WIDTH,
    onResize: props.onResize ?? (() => {}),
    onRelease: props.onRelease,
    onReset: props.onReset ?? (() => {}),
  })
  return (
    <box width={60} height={12} flexDirection="row" onMouseDrag={gesture.onPaneDrag} onMouseUp={gesture.onPaneRelease}>
      <box width={RAIL_WIDTH} height={12} />
      <box flexGrow={1} height={12} />
      <SidebarResizeGrip width={RAIL_WIDTH} onGripDown={gesture.onGripDown} />
    </box>
  )
}

test("a drag that leaves the grip still resizes, by the cursor's travel", async () => {
  const widths: number[] = []
  const { mockMouse, rerender } = await renderComponent(<Workspace onResize={(w) => widths.push(w)} />, {
    width: 60,
    height: 12,
  })

  await mockMouse.pressDown(EDGE_X, ROW_Y)
  await mockMouse.moveTo(30, ROW_Y)
  await mockMouse.moveTo(38, ROW_Y)
  await mockMouse.moveTo(45, ROW_Y)
  await mockMouse.release(45, ROW_Y)
  await rerender()

  expect(widths.length).toBeGreaterThan(0)
  expect(widths.at(-1)).toBe(RAIL_WIDTH + (45 - EDGE_X))
})

test("dragging anywhere else in the workspace resizes nothing", async () => {
  const widths: number[] = []
  const { mockMouse, rerender } = await renderComponent(<Workspace onResize={(w) => widths.push(w)} />, {
    width: 60,
    height: 12,
  })

  await mockMouse.pressDown(40, ROW_Y)
  await mockMouse.moveTo(50, ROW_Y)
  await mockMouse.release(50, ROW_Y)
  await rerender()

  expect(widths).toEqual([])
})

test("double-click on the grip clears the pin, a lone click does not", async () => {
  let resets = 0
  const { mockMouse, rerender } = await renderComponent(<Workspace onReset={() => resets++} />, {
    width: 60,
    height: 12,
  })

  await mockMouse.click(EDGE_X, ROW_Y)
  await rerender()
  expect(resets).toBe(0)

  await mockMouse.click(EDGE_X, ROW_Y)
  await rerender()
  expect(resets).toBe(1)
})

test("two quick drags are two resizes, not a double-click", async () => {
  let resets = 0
  const { mockMouse, rerender } = await renderComponent(<Workspace onReset={() => resets++} />, {
    width: 60,
    height: 12,
  })

  await mockMouse.pressDown(EDGE_X, ROW_Y)
  await mockMouse.moveTo(40, ROW_Y)
  await mockMouse.release(40, ROW_Y)
  await mockMouse.pressDown(EDGE_X, ROW_Y)
  await mockMouse.moveTo(40, ROW_Y)
  await mockMouse.release(40, ROW_Y)
  await rerender()

  expect(resets).toBe(0)
})

test("the width is committed once, on release, not per motion", async () => {
  const live: number[] = []
  const committed: number[] = []
  const { mockMouse, rerender } = await renderComponent(
    <Workspace onResize={(w) => live.push(w)} onRelease={(w) => committed.push(w)} />,
    { width: 60, height: 12 },
  )
  await mockMouse.pressDown(EDGE_X, ROW_Y)
  await mockMouse.moveTo(30, ROW_Y)
  await mockMouse.moveTo(38, ROW_Y)
  await mockMouse.moveTo(45, ROW_Y)
  expect(committed).toEqual([])
  await mockMouse.release(45, ROW_Y)
  await rerender()
  expect(committed).toEqual([RAIL_WIDTH + (45 - EDGE_X)])
  expect(live.at(-1)).toBe(committed[0])
})
