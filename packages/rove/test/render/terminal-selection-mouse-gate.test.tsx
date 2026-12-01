/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { CapturedFrame } from "@opentui/core"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { createScriptedPtyRegistry } from "../../src/tui/panes/terminal/pty-scripted"
import { type RenderHandle, act, renderComponent } from "./harness"

const SELECTION_BG = [234, 231, 223] as const
const PROMPT_SCREEN = Array.from({ length: 12 }, (_, i) => `line-${i + 1}`).join("\r\n")
const APP_SCREEN = "VIM SCREEN\r\nrow2\r\nrow3\r\nrow4"

const highlightedCells = (frame: CapturedFrame): number => {
  let cells = 0
  for (const line of frame.lines) {
    for (const span of line.spans) {
      const [r, g, b] = span.bg.toInts()
      if (r === SELECTION_BG[0] && g === SELECTION_BG[1] && b === SELECTION_BG[2]) cells += span.width
    }
  }
  return cells
}

const mountPane = async (taskId: string) => {
  const harness = createScriptedPtyRegistry()
  let handle: RenderHandle | undefined
  await act(async () => {
    handle = await renderComponent(
      <box flexDirection="column" height={18}>
        <box height={2}>
          <text>spacer</text>
        </box>
        <Terminal cwd="/wt" taskId={taskId} focused registry={harness.registry} />
      </box>,
      { width: 60, height: 18, providers: { dialog: true } },
    )
  })
  await act(async () => {
    await handle?.frame()
  })
  if (!handle) throw new Error("terminal mount failed")
  const mounted = handle
  await act(async () => {
    harness.last().feed(PROMPT_SCREEN)
    await mounted.frame()
  })
  return { handle: mounted, harness }
}

const appTakesOver = async (
  handle: RenderHandle,
  harness: Awaited<ReturnType<typeof mountPane>>["harness"],
): Promise<number> => {
  harness.last().appOwnsMouse = true
  await act(async () => {
    harness.last().replaceScreen(APP_SCREEN)
    await handle.frame()
  })
  return highlightedCells(await settled(handle))
}

const settled = async (handle: RenderHandle): Promise<CapturedFrame> => {
  await act(async () => {
    await handle.frame()
  })
  return handle.spans()
}

test("a selection is cleared when the app takes the mouse under it", async () => {
  const control = await mountPane("gate-control")
  const dragged = await mountPane("gate-dragged")
  try {
    await act(async () => {
      await dragged.handle.mockMouse.pressDown(2, 4)
      await dragged.handle.mockMouse.emitMouseEvent("drag", 40, 6)
    })
    const selected = highlightedCells(await settled(dragged.handle))
    const baseline = highlightedCells(await settled(control.handle))
    expect(selected).toBeGreaterThan(baseline)

    expect(await appTakesOver(dragged.handle, dragged.harness)).toBe(
      await appTakesOver(control.handle, control.harness),
    )
  } finally {
    dragged.handle.destroy()
    control.handle.destroy()
  }
})

test("a shift-drag inside a mouse-aware app keeps its highlight", async () => {
  const { handle, harness } = await mountPane("gate-shift")
  try {
    harness.last().appOwnsMouse = true
    await act(async () => {
      harness.last().replaceScreen(APP_SCREEN)
      await handle.frame()
    })
    const baseline = highlightedCells(await settled(handle))

    await act(async () => {
      await handle.mockMouse.pressDown(2, 3, 0, { modifiers: { shift: true } })
      await handle.mockMouse.emitMouseEvent("drag", 40, 4, 0, { modifiers: { shift: true } })
    })
    expect(highlightedCells(await settled(handle))).toBeGreaterThan(baseline)
  } finally {
    handle.destroy()
  }
})
