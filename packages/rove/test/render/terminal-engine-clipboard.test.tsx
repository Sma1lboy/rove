/** @jsxImportSource @opentui/react */
import { expect, spyOn, test } from "bun:test"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import * as clipboard from "../../src/tui/lib/clipboard-copy"
import { BunTerminalTaskPty } from "../../src/tui/panes/terminal/pty"
import { PtyRegistry } from "../../src/tui/panes/terminal/registry"
import { type RenderHandle, act, renderComponent } from "./harness"

test("text a program in the pane copies with OSC 52 reaches the user's clipboard", async () => {
  const payload = Buffer.from("copied by the engine").toString("base64")
  const command = ["sh", "-c", `read go; printf '\\033]52;c;${payload}\\007'; read stay`]
  const registry = new PtyRegistry((opts) => new BunTerminalTaskPty({ ...opts, command }))
  const copied = Promise.withResolvers<string>()
  const copy = spyOn(clipboard, "copyTextToSystemClipboard").mockImplementation(async (text) => {
    copied.resolve(text)
    return true
  })
  let mounted: RenderHandle | undefined
  await act(async () => {
    mounted = await renderComponent(
      <box height={8}>
        <Terminal cwd="/tmp" taskId="engine-copy" focused registry={registry} />
      </box>,
      { width: 40, height: 8, providers: { dialog: true } },
    )
  })
  try {
    await act(async () => {
      await mounted?.frame()
    })
    registry.get("engine-copy")?.write("\r")
    expect(await copied.promise).toBe("copied by the engine")
    expect(copy).toHaveBeenCalledTimes(1)
  } finally {
    copy.mockRestore()
    registry.get("engine-copy")?.kill()
    act(() => mounted?.destroy())
  }
})
