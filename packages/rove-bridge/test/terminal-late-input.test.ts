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

test("typing while kept keys are sent again stays in order, and a failed one costs neither the output nor the rest", async () => {
  const typed: string[] = []
  const frames: string[] = []
  const on = new Map<string, (frame: { payload: unknown }) => void>()
  let moved = false
  let close = () => {}
  let first = () => {}
  const started = new Promise<void>((resolve) => {
    first = resolve
  })
  const b64 = (text: string) => Buffer.from(text).toString("base64")
  const pty = {
    async request(name: string, payload?: { data?: string }) {
      if (name === "pty.list") return { sessions: [{ key: "T1::tab-1", alive: true, pid: 42 }] }
      if (name === "pty.open")
        return {
          alive: true,
          replay: moved ? b64("REPLAY") : "",
          pid: 42,
          offset: moved ? 6 : 0,
          cols: 80,
          rows: 24,
          sinceValid: true,
        }
      if (name !== "pty.write") return {}
      if (!moved) return { written: false }
      const data = payload?.data ?? ""
      first()
      await Bun.sleep(5)
      if (data === "b") throw new Error("PTY_WRITE_FAILED")
      typed.push(data)
      on.get("pty.data")?.({ payload: { key: "T1::tab-1", data: b64(`echo-${data}`), offset: 10 + typed.length } })
      return { written: true }
    },
    on: (name: string, listener: (frame: { payload: unknown }) => void) => {
      on.set(name, listener)
      return () => {}
    },
    onLifecycle: (_event: string, listener: () => void) => {
      close = listener
      return () => {}
    },
    close() {},
  }
  const forwarder = new TerminalForwarder(pty as never, (frame) => {
    const { data } = JSON.parse(frame).data
    if (data) frames.push(Buffer.from(data, "base64").toString())
  })
  const { stream } = await forwarder.attach("T1", "tab-1", "/w")
  for (const key of ["a", "b", "c"]) await forwarder.input(stream, key)
  moved = true
  close()
  await started
  await forwarder.input(stream, "d")
  for (let i = 0; i < 100 && typed.length < 3; i++) await Bun.sleep(10)
  expect(typed).toEqual(["a", "c", "d"])
  expect(frames).toEqual(["REPLAY", "echo-a", "echo-c", "echo-d"])
  await forwarder.input(stream, "e")
  expect(typed.at(-1)).toBe("e")
  forwarder.dispose()
})
