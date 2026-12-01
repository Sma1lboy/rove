/** @jsxImportSource @opentui/react */
import { expect, spyOn, test } from "bun:test"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import * as clipboard from "../../src/tui/lib/clipboard-copy"
import { createScriptedPtyRegistry } from "../../src/tui/panes/terminal/pty-scripted"
import { type RenderHandle, act, renderComponent } from "./harness"

test.each(["win32", "darwin", "linux"] as const)("%s routes selected and unselected Ctrl+C", async (targetPlatform) => {
  const fixture = createScriptedPtyRegistry()
  const activity: string[] = []
  const copy = spyOn(clipboard, "copyTextToSystemClipboard").mockResolvedValue(true)
  const platform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor
  let mounted: RenderHandle | undefined
  await act(async () => {
    mounted = await renderComponent(
      <box height={12} flexDirection="column">
        <box height={2}>
          <text>spacer</text>
        </box>
        <Terminal
          cwd="/fixture"
          taskId="copy-test"
          focused
          registry={fixture.registry}
          onUserInput={(data) => activity.push(data)}
        />
      </box>,
      { width: 60, height: 12, exitOnCtrlC: false, providers: { dialog: true } },
    )
  })
  await act(async () => {
    await mounted?.frame()
  })
  expect(mounted).toBeDefined()
  const handle = mounted as RenderHandle
  try {
    await act(async () => {
      fixture.last().feed("  COPY_THIS_TEXT\r\nsecond line\r\nthird line")
      await handle.frame()
    })
    await act(async () => {
      await handle.frame()
    })
    await act(async () => {
      await handle.mockMouse.pressDown(2, 2)
      await handle.mockMouse.emitMouseEvent("drag", 20, 3)
    })
    await act(async () => {
      await handle.frame()
    })
    Object.defineProperty(process, "platform", { ...platform, value: targetPlatform })
    await act(async () => {
      handle.mockInput.pressKey("c", { ctrl: true })
    })
    expect(copy).toHaveBeenCalledTimes(1)
    expect(copy.mock.calls[0]?.[0]).toContain("COPY_THIS_TEXT")
    expect(fixture.last().writeLog).toEqual([])
    expect(activity).toEqual([])
    await act(async () => {
      handle.mockInput.pressKey("c", { ctrl: true })
    })
    expect(copy).toHaveBeenCalledTimes(1)
    expect(fixture.last().writeLog).toEqual(["\x03"])
    expect(activity).toEqual(["\x03"])
  } finally {
    Object.defineProperty(process, "platform", platform)
    copy.mockRestore()
    act(() => handle.destroy())
  }
})

const CMD_C = "\x1b[99;9u"
const CTRL_SHIFT_C = "\x1b[99;6u"
const PLAIN_C = "c"

test.each([
  ["cmd+c (macOS Command)", CMD_C],
  ["ctrl+shift+c", CTRL_SHIFT_C],
])("%s copies the selection and never types a literal", async (_label, wireBytes) => {
  const fixture = createScriptedPtyRegistry()
  const copy = spyOn(clipboard, "copyTextToSystemClipboard").mockResolvedValue(true)
  let mounted: RenderHandle | undefined
  await act(async () => {
    mounted = await renderComponent(
      <box height={12} flexDirection="column">
        <box height={2}>
          <text>spacer</text>
        </box>
        <Terminal cwd="/fixture" taskId="cmdc-test" focused registry={fixture.registry} />
      </box>,
      { width: 60, height: 12, exitOnCtrlC: false, providers: { dialog: true } },
    )
  })
  await act(async () => {
    await mounted?.frame()
  })
  expect(mounted).toBeDefined()
  const handle = mounted as RenderHandle
  try {
    await act(async () => {
      fixture.last().feed("  COPY_THIS_TEXT\r\nsecond line\r\nthird line")
      await handle.frame()
    })
    await act(async () => {
      await handle.frame()
    })
    await act(async () => {
      await handle.mockMouse.pressDown(2, 2)
      await handle.mockMouse.emitMouseEvent("drag", 20, 3)
    })
    await act(async () => {
      await handle.frame()
    })
    await act(async () => {
      handle.renderer.stdin.emit("data", Buffer.from(wireBytes))
    })
    expect(copy).toHaveBeenCalledTimes(1)
    expect(copy.mock.calls[0]?.[0]).toContain("COPY_THIS_TEXT")
    expect(fixture.last().writeLog).toEqual([])

    await act(async () => {
      handle.renderer.stdin.emit("data", Buffer.from(wireBytes))
    })
    expect(fixture.last().writeLog).toEqual([])

    await act(async () => {
      handle.renderer.stdin.emit("data", Buffer.from(PLAIN_C))
    })
    expect(fixture.last().writeLog).toEqual(["c"])
  } finally {
    copy.mockRestore()
    act(() => handle.destroy())
  }
})
