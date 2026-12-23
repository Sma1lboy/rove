import { expect, it } from "vitest"
import { FakeTransportPty } from "./pty-fake"

const osc52 = (text: string) => `\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`

class ReplayPty extends FakeTransportPty {
  replay(data: string): void {
    this.feedReplay(data)
  }
}

function pane() {
  const pty = new ReplayPty({ taskId: "t", cwd: "/wt", cols: 40, rows: 6, scrollback: 10 })
  const copied: string[] = []
  pty.onClipboardWrite((text) => copied.push(text))
  return { pty, copied }
}

it("hands an engine's copy to the pane, and never answers a clipboard read", async () => {
  const { pty, copied } = pane()
  await pty.pump(osc52("复制 this"))
  await pty.pump("\x1b]52;c;?\x07")
  expect(copied).toEqual(["复制 this"])
  pty.kill()
})

it("does not repeat old copies when replays queue back to back, then copies live output", async () => {
  const { pty, copied } = pane()
  pty.replay(osc52("old one"))
  pty.replay(osc52("old two"))
  await pty.pump(osc52("new"))
  expect(copied).toEqual(["new"])
  pty.kill()
})
