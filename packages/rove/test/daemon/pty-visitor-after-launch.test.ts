import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { PtyChild, PtyDriver } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import {
  SHELL_SESSION_CLEAR,
  SHELL_SESSION_MARK,
  afterLaunch,
} from "@sma1lboy/rove-daemon/daemon/pty/pty-shell-session.ts"
import { afterEach, expect, it } from "vitest"

const KEY = "t::tab-1"
let dir: string
let host: PtyHost
afterEach(async () => {
  await host?.kill(KEY).catch(() => {})
  fs.rmSync(dir, { recursive: true, force: true })
})

function launched(cols: number) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "rove-visitor-"))
  let typed = ""
  let emit: (data: Uint8Array) => void = () => {}
  const driver: PtyDriver = (request) => {
    emit = request.onData
    return {
      pid: 1,
      exited: new Promise(() => {}),
      write(data: string) {
        typed += data
      },
      resize() {},
      close() {},
      kill() {},
    } as unknown as PtyChild
  }
  host = new PtyHost({ driver })
  host.open(
    KEY,
    { cwd: dir, command: ["/bin/zsh", "-ilc", `${SHELL_SESSION_MARK}engine`], cols, rows: 6 },
    {},
    () => {},
  )
  const say = (text: string) => emit(Buffer.from(text))
  const echo = typed.replace("\r", "")
  const folded = (echo.match(new RegExp(`.{1,${cols}}`, "g")) ?? []).join("\r\n")
  const seen = (since?: number) => {
    const peek = host.peek(KEY)
    const launching = host.list().some((one) => one.key === KEY && one.launchRunning)
    const all = Buffer.from(peek.data, "base64")
    return {
      raw: all.toString(),
      offset: peek.offset,
      visitor: afterLaunch(all, peek.offset, peek.launchedAt ?? 0, launching, since).toString(),
    }
  }
  return { say, echo, folded, seen }
}

it("a visitor's terminal starts where the engine does, also when a narrow window folds the launch line", () => {
  const { say, echo, folded, seen } = launched(18)
  expect(echo).toContain("rove-launch-")
  expect(folded.split("\r\n").length).toBeGreaterThan(2)

  say(`${echo}\r\nowner@studio ~ % ${folded}\r\n`)
  expect(seen().raw).toContain("owner@studio")
  expect(seen().visitor).toBe("")

  say(`${SHELL_SESSION_CLEAR}engine is up\r\n`)
  expect(seen().raw).toContain("owner@studio")
  expect(seen().visitor).toBe("engine is up\r\n")
})

it("a visitor who joins later, or reads on from an earlier page, gets nothing from before the engine", () => {
  const { say, echo, seen } = launched(80)
  say(`owner@studio ~ % ${echo}\r\n`)
  const early = seen().offset
  say(`${SHELL_SESSION_CLEAR}first\r\n`)
  const middle = seen().offset
  say("second\r\n")

  expect(seen().visitor).toBe("first\r\nsecond\r\n")
  expect(seen(early).visitor).toBe("first\r\nsecond\r\n")
  expect(seen(Math.floor(early / 2)).visitor).toBe("first\r\nsecond\r\n")
  expect(seen(middle).visitor).toBe("second\r\n")
})

it("after the engine is started again in the same terminal, the new launch line stays hidden too", () => {
  const before = Buffer.from(`% . '/home/owner/rove-launch-1.sh'\r\n${SHELL_SESSION_CLEAR}old run\r\n`)
  const again = Buffer.concat([before, Buffer.from("% . '/home/owner/rove-launch-2.sh'\r\n")])
  expect(afterLaunch(again, again.length, before.length, true).toString()).toBe("")
  const up = Buffer.concat([again, Buffer.from(`${SHELL_SESSION_CLEAR}new run\r\n`)])
  expect(afterLaunch(up, up.length, before.length, true).toString()).toBe("new run\r\n")
})

it("a terminal that was not started by a typed launch is shown whole", () => {
  const plain = Buffer.from("C:\\> engine\r\nhello\r\n")
  expect(afterLaunch(plain, plain.length, 0, false).toString()).toBe(plain.toString())
})
