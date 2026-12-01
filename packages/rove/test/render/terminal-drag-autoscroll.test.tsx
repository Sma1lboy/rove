/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { CapturedSpan } from "@opentui/core"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { createScriptedPtyRegistry } from "../../src/tui/panes/terminal/pty-scripted"
import { type RenderHandle, act, renderComponent } from "./harness"

const rgbMatches = (span: CapturedSpan, channel: "fg" | "bg", expected: readonly [number, number, number]): boolean => {
  const [r, g, b] = span[channel].toInts()
  return r === expected[0] && g === expected[1] && b === expected[2]
}

const isResolvedSelection = (span: CapturedSpan): boolean =>
  rgbMatches(span, "fg", [20, 20, 19]) && rgbMatches(span, "bg", [234, 231, 223])

const mountPane = async (
  taskId: string,
  content = Array.from({ length: 80 }, (_, i) => `line-${i + 1}`).join("\r\n"),
): Promise<[RenderHandle, ReturnType<typeof createScriptedPtyRegistry>]> => {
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
  expect(handle).toBeDefined()
  const mounted = handle as RenderHandle
  await act(async () => {
    harness.last().feed(content)
    await mounted.frame()
  })
  return [mounted, harness]
}

const hold = async (handle: RenderHandle, ms: number): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await handle.frame()
  })
}

const until = async (handle: RenderHandle, check: () => boolean | Promise<boolean>, timeoutMs = 3_000) => {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() >= deadline) throw new Error(`condition not met within ${timeoutMs}ms:\n${await handle.frame()}`)
    await hold(handle, 25)
  }
}

const SCROLLED = /scrolled|已回滚/
const scrolledBack = async (handle: RenderHandle): Promise<boolean> => SCROLLED.test(await handle.frame())

test("a selection drag held at the pane's top row scrolls into scrollback", async () => {
  const [handle] = await mountPane("drag-autoscroll")
  try {
    expect(await handle.frame()).toContain("line-80")

    await act(async () => {
      await handle.mockMouse.pressDown(20, 12)
      await handle.mockMouse.emitMouseEvent("drag", 20, 6)
      await handle.mockMouse.emitMouseEvent("drag", 20, 2)
      await handle.frame()
    })
    await until(handle, () => scrolledBack(handle))

    await act(async () => {
      await handle.mockMouse.emitMouseEvent("drag", 20, 6)
      await handle.frame()
    })
    const stopped = await handle.frame()
    await hold(handle, 250)
    expect(await handle.frame()).toBe(stopped)
  } finally {
    handle.destroy()
  }
})

test("a drag that leaves the pane on its first move still scrolls", async () => {
  const [handle] = await mountPane("drag-first-move-out")
  try {
    await act(async () => {
      await handle.mockMouse.pressDown(20, 2)
      await handle.mockMouse.emitMouseEvent("drag", 20, 0)
      await handle.frame()
    })
    await until(handle, () => scrolledBack(handle))
  } finally {
    handle.destroy()
  }
})

test("a drag held at the edge scrolls an app that owns its own scrollback", async () => {
  const doc = Array.from({ length: 80 }, (_, i) => `line-${i + 1}`)
  let top = 64
  const [handle, harness] = await mountPane("drag-forwards-wheel", doc.slice(top, top + 16).join("\n"))
  const wheels: string[] = []
  const pty = harness.last()
  pty.wheel = (direction: "up" | "down"): boolean => {
    wheels.push(direction)
    top = direction === "up" ? Math.max(0, top - 1) : Math.min(64, top + 1)
    pty.replaceScreen(doc.slice(top, top + 16).join("\n"))
    return true
  }
  const highlightedLines = async (): Promise<string[]> => {
    const frame = await handle.spans()
    return frame.lines
      .filter((line) => line.spans.some(isResolvedSelection))
      .map((line) =>
        line.spans
          .map((s) => s.text)
          .join("")
          .trim(),
      )
  }
  try {
    await act(async () => {
      await handle.mockMouse.pressDown(20, 12)
      await handle.mockMouse.emitMouseEvent("drag", 20, 2)
      await handle.frame()
    })
    await until(handle, async () => (await highlightedLines()).length > 11)
    expect(wheels.length).toBeGreaterThan(0)
    expect(wheels.every((d) => d === "up")).toBe(true)
    expect(await handle.frame()).not.toMatch(/scrolled|已回滚/)
    expect(top).toBeLessThan(64)

    const after = await highlightedLines()
    expect(after.length).toBeGreaterThan(11)
    expect(after[0]).toBe(`line-${top + 1}`)
    const anchorRow = after.indexOf("line-75")
    expect(anchorRow === -1 || anchorRow > 10).toBe(true)
  } finally {
    handle.destroy()
  }
})
