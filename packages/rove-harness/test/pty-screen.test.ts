import { expect, it } from "vitest"
import { createScreen } from "../pty-screen.mjs"
import { FakeSocket, setup } from "./pty-fakes.ts"

it("reads back the tab's current screen and writes raw keys to its PTY", async () => {
  const { manager, ptys } = setup({ createScreen })
  await manager.attachSocket({ ws: new FakeSocket(), tabId: "tab", taskId: "task", mode: "engine", cols: 20, rows: 3 })

  ptys[0].data?.("old line\r\n\x1b[2J\x1b[Hsidebar\r\n  dialog")
  expect(await manager.readScreen("tab")).toEqual({
    cols: 20,
    rows: 3,
    cursor: { x: 8, y: 1 },
    lines: ["sidebar", "  dialog", ""],
  })

  expect(manager.sendKeys("tab", "\x11")).toBe(true)
  expect(ptys[0].writes).toContain("\x11")
  expect(manager.readScreen("missing")).toBeNull()
  expect(manager.sendKeys("missing", "x")).toBe(false)
})
