import { expect, test } from "bun:test"
import { TerminalForwarder } from "../src/feeds/terminal.ts"

test("keys the old terminal host turned away reach the session on the new one, in order", async () => {
  const typed: string[] = []
  let moved = false
  let close = () => {}
  const pty = {
    async request(name: string, payload?: { data?: string }) {
      if (name === "pty.list") return { sessions: [{ key: "T1::tab-1", alive: true, pid: 42 }] }
      if (name === "pty.open")
        return { alive: true, replay: "", pid: 42, offset: 0, cols: 80, rows: 24, sinceValid: true }
      if (name !== "pty.write") return {}
      if (moved) typed.push(payload?.data ?? "")
      return { written: moved }
    },
    on: () => () => {},
    onLifecycle: (_event: string, listener: () => void) => {
      close = listener
      return () => {}
    },
    close() {},
  }
  const forwarder = new TerminalForwarder(pty as never, () => {})
  const { stream } = await forwarder.attach("T1", "tab-1", "/w")
  await forwarder.input(stream, "a")
  await forwarder.input(stream, "b")
  moved = true
  close()
  await forwarder.input(stream, "c")
  for (let i = 0; i < 100 && typed.length < 3; i++) await Bun.sleep(10)
  expect(typed).toEqual(["a", "b", "c"])
  forwarder.dispose()
})
