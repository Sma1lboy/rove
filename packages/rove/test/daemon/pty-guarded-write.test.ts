import type { PtyPeekResult, PtyWriteResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { PtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { type PtyRequest, dispatchPtyRequest } from "@sma1lboy/rove-daemon/daemon/pty/pty-server-verbs.ts"
import { typedByHand } from "@sma1lboy/rove-daemon/daemon/tasks/typed-by-hand.ts"
import { expect, it } from "vitest"

const KEY = "t1::tab-1"

it("types only while nothing was drawn or typed since the terminal was read", () => {
  const typed: string[] = []
  let print: (data: Buffer) => void = () => {}
  const driver: PtyDriver = (opts) => {
    print = opts.onData
    return {
      pid: 1,
      exited: new Promise(() => {}),
      write: (data: string) => void typed.push(data),
      resize() {},
      close() {},
      kill() {},
    }
  }
  const ptys = new PtyHost({ driver })
  ptys.open(KEY, { cwd: "/", command: ["claude"] }, {}, () => {})
  const ask = <T>(name: string, payload: object) =>
    dispatchPtyRequest(
      { type: "request", id: "1", name, payload: { key: KEY, ...payload } } as PtyRequest,
      {} as never,
      { ptys } as never,
    ) as T
  const guarded = (seen: PtyPeekResult, data: string) =>
    ask<PtyWriteResult>("pty.writeIf", { data, offset: seen.offset, inputAt: seen.inputAt })

  const first = ask<PtyPeekResult>("pty.peek", {})
  const written = guarded(first, "a")
  expect(written.written).toBe(true)
  expect(guarded(first, "b").written).toBe(false)
  const second = ask<PtyPeekResult>("pty.peek", {})
  expect(second.inputAt).toBe(written.inputAt)
  print(Buffer.from("something new"))
  expect(guarded(second, "c").written).toBe(false)
  const third = ask<PtyPeekResult>("pty.peek", {})
  ask("pty.write", { data: "d" })
  expect(guarded(third, "e").written).toBe(false)
  expect(guarded({ ...third, offset: Number.NaN }, "f").written).toBe(false)
  expect(typed).toEqual(["a", "d"])
})

it("tells what a hand typed from what a terminal answers by itself", () => {
  expect(
    ["\r", "\x1b", "\x1b[B", "a", "\x1b[200~hi\x1b[201~", "\x1b[<0;4;5M"].filter((data) => !typedByHand(data)),
  ).toEqual([])
  expect(
    ["\x1b[I", "\x1b[O", "\x1b[?1;2c", "\x1b[12;40R", "\x1b]11;rgb:0/0/0\x07", "\x1b[<35;4;5M"].filter(typedByHand),
  ).toEqual([])
})
