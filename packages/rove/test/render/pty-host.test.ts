import { afterEach, describe, expect, test } from "bun:test"
import type { DaemonFrame } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { PtyHost, foldOscTitle } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { type PtyRequest, dispatchPtyRequest } from "@sma1lboy/rove-daemon/daemon/pty/pty-server-verbs.ts"
import {
  foldDefaultColorQueries,
  parseTerminalDefaultColors,
} from "@sma1lboy/rove-daemon/daemon/tasks/terminal-colors.ts"

const hosts: PtyHost[] = []

function makeHost(opts: ConstructorParameters<typeof PtyHost>[0] = {}): PtyHost {
  const host = new PtyHost(opts)
  hosts.push(host)
  return host
}

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.killAll()))
})

function collector(): { frames: DaemonFrame[]; sink: (frame: DaemonFrame) => void } {
  const frames: DaemonFrame[] = []
  return { frames, sink: (frame) => frames.push(frame) }
}

function dataText(frames: DaemonFrame[]): string {
  let out = ""
  for (const frame of frames) {
    if (frame.type === "event" && frame.name === "pty.data") {
      out += Buffer.from((frame.payload as { data: string }).data, "base64").toString("utf8")
    }
  }
  return out
}

function withOuterTerminalIdentity<T>(run: () => T): T {
  const program = process.env.TERM_PROGRAM
  const version = process.env.TERM_PROGRAM_VERSION
  process.env.TERM_PROGRAM = "iTerm.app"
  process.env.TERM_PROGRAM_VERSION = "3.6.11"
  try {
    return run()
  } finally {
    if (program === undefined) Reflect.deleteProperty(process.env, "TERM_PROGRAM")
    else process.env.TERM_PROGRAM = program
    if (version === undefined) Reflect.deleteProperty(process.env, "TERM_PROGRAM_VERSION")
    else process.env.TERM_PROGRAM_VERSION = version
  }
}

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timeout waiting for condition")
    await new Promise((r) => setTimeout(r, 20))
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const SPEC = { cwd: process.cwd(), command: ["/bin/cat"], cols: 40, rows: 10 }

describe("PtyHost", () => {
  test("session survives detach and replays on reattach", async () => {
    const host = makeHost()
    const a = collector()
    const tokenA = {}
    host.open("t1::tab1", SPEC, tokenA, a.sink)
    host.write("t1::tab1", "persist-me\n")
    await until(() => dataText(a.frames).includes("persist-me"))

    host.detachClient(tokenA)
    expect(host.list()).toMatchObject([{ key: "t1::tab1", alive: true }])

    const b = collector()
    const res = host.open("t1::tab1", SPEC, {}, b.sink)
    expect(res.alive).toBe(true)
    expect(Buffer.from(res.replay, "base64").toString("utf8")).toContain("persist-me")
    host.write("t1::tab1", "after-reattach\n")
    await until(() => dataText(b.frames).includes("after-reattach"))
  })

  test("reports parked-screen retention and exact-delta versus fallback wakes", async () => {
    const host = makeHost({ scrollbackCap: 32 })
    const firstToken = {}
    const first = host.open("t1::tab1", SPEC, firstToken, collector().sink)
    host.write("t1::tab1", "one\n")
    await until(() => host.stats().ringBytes > 0)
    host.detach("t1::tab1", firstToken, true, 1234)

    expect(host.list()).toMatchObject([{ key: "t1::tab1", parked: true, parkedScreenBytes: 1234 }])
    expect(host.stats()).toMatchObject({ parkedSessions: 1, parkedScreenBytes: 1234 })

    const secondToken = {}
    host.open("t1::tab1", SPEC, secondToken, collector().sink, first.offset, first.pid ?? undefined)
    expect(host.stats()).toMatchObject({ parkedSessions: 0, parkRestoreDeltas: 1, parkRestoreFallbacks: 0 })

    host.detach("t1::tab1", secondToken, true, 99)
    host.open("t1::tab1", SPEC, {}, collector().sink, 0, -1)
    expect(host.stats().parkRestoreFallbacks).toBe(1)
  })

  test("an unrelated socket close leaves a parked session's bookkeeping alone", async () => {
    const host = makeHost()
    const tuiToken = {}
    host.open("t1::tab1", SPEC, tuiToken, collector().sink)
    host.write("t1::tab1", "parked\n")
    await until(() => host.stats().ringBytes > 0)
    host.detach("t1::tab1", tuiToken, true, 4096)
    expect(host.stats()).toMatchObject({ parkedSessions: 1, parkedScreenBytes: 4096 })

    host.detachClient({})

    expect(host.stats()).toMatchObject({ parkedSessions: 1, parkedScreenBytes: 4096 })
    expect(host.list()).toMatchObject([{ key: "t1::tab1", parked: true, parkedScreenBytes: 4096 }])
  })

  test("peek reads the ring without attaching, spawning, or resizing", async () => {
    const host = makeHost()
    expect(host.peek("t9::tab1")).toMatchObject({ exists: false, alive: false, pid: null })
    expect(host.list()).toEqual([])

    const token = {}
    host.open("t1::tab1", SPEC, token, collector().sink)
    host.write("t1::tab1", "peek-me\n")
    await until(() => host.stats().ringBytes > 0)
    host.detachClient(token)

    const full = host.peek("t1::tab1")
    expect(full.exists).toBe(true)
    expect(full.alive).toBe(true)
    await until(() => Buffer.from(host.peek("t1::tab1").data, "base64").toString("utf8").includes("peek-me"))

    const offset = host.peek("t1::tab1").offset
    host.open("t1::tab1", SPEC, token, collector().sink)
    host.write("t1::tab1", "later\n")
    await until(() => {
      const delta = host.peek("t1::tab1", offset)
      return delta.sinceValid && Buffer.from(delta.data, "base64").toString("utf8").includes("later")
    })
    const delta = host.peek("t1::tab1", offset)
    expect(Buffer.from(delta.data, "base64").toString("utf8")).not.toContain("peek-me")
  })

  test("kill ends the child, notifies sinks, and forgets the session", async () => {
    let ended = 0
    const host = makeHost({ onSessionEnd: () => ended++ })
    const { frames, sink } = collector()
    host.open("t1::tab1", SPEC, {}, sink)
    host.kill("t1::tab1")
    await until(() => frames.some((f) => f.type === "event" && f.name === "pty.exit"))
    expect(host.list()).toEqual([])
    expect(ended).toBe(1)
    expect(host.liveCount()).toBe(0)
  })

  test("kill escalates past a PTY child that ignores TERM and HUP", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    const res = host.open(
      "t1::stubborn",
      {
        ...SPEC,
        command: ["/bin/sh", "-c", "trap '' HUP TERM; echo ready; while :; do sleep 1; done"],
      },
      {},
      sink,
    )
    expect(res.pid).not.toBeNull()
    const pid = res.pid as number
    try {
      await until(() => dataText(frames).includes("ready"))
      host.kill("t1::stubborn")
      await until(() => !isAlive(pid), 1500)
      expect(host.list()).toEqual([])
    } finally {
      try {
        process.kill(-pid, "SIGKILL")
      } catch {}
    }
  })

  test("rename re-keys a running session; reattach sees the new owner", async () => {
    const host = makeHost()
    const a = collector()
    host.open("scratch::tab-1", SPEC, {}, a.sink)
    host.write("scratch::tab-1", "before-move\n")
    await until(() => dataText(a.frames).includes("before-move"))

    expect(host.rename("scratch::tab-1", "owner::tab-3")).toBe(true)
    expect(host.list()).toMatchObject([{ key: "owner::tab-3", alive: true }])
    await host.kill("scratch::tab-1")
    expect(host.list()).toMatchObject([{ key: "owner::tab-3", alive: true }])

    const b = collector()
    const res = host.open("owner::tab-3", SPEC, {}, b.sink)
    expect(res.alive).toBe(true)
    expect(Buffer.from(res.replay, "base64").toString("utf8")).toContain("before-move")

    expect(host.rename("nope::tab-1", "owner::tab-9")).toBe(false)
    host.open("owner::tab-4", SPEC, {}, collector().sink)
    expect(host.rename("owner::tab-4", "owner::tab-3")).toBe(false)
  })

  test("live sessions count toward liveCount, exited ones don't", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    host.open("t1::tab1", { ...SPEC, command: ["/bin/sh", "-c", "exit 0"] }, {}, sink)
    await until(() => frames.some((f) => f.type === "event" && f.name === "pty.exit"))
    expect(host.liveCount()).toBe(0)
    expect(host.list()).toMatchObject([{ key: "t1::tab1", alive: false }])
  })

  test("a real child's non-zero exit code lands in list(), the exit frame, and the death record", async () => {
    const deaths: Array<{ key: string; exit: { code: number | null }; tail: string }> = []
    const host = makeHost({ onSessionExit: (info) => deaths.push(info) })
    const { frames, sink } = collector()
    host.open("t1::tab1", { ...SPEC, command: ["/bin/sh", "-c", "echo dying-now; exit 7"] }, {}, sink)
    await until(() => frames.some((f) => f.type === "event" && f.name === "pty.exit"))

    const exitFrame = frames.find((f) => f.type === "event" && f.name === "pty.exit")
    expect((exitFrame as { payload: { code: number | null } }).payload.code).toBe(7)
    expect(host.list()[0]?.exit).toMatchObject({ code: 7, signal: null })
    expect(host.peek("t1::tab1").exit).toMatchObject({ code: 7 })
    expect(deaths[0]?.exit.code).toBe(7)
    expect(deaths[0]?.tail).toContain("dying-now")
  })

  test("a stream of small writes reaches clients as fewer frames, bytes and offsets intact", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    const script =
      "for (let i = 0; i < 200; i++) { process.stdout.write(`l${i};`); await Bun.sleep(1) }; await Bun.sleep(5000)"
    host.open("t1::tab1", { ...SPEC, command: [process.execPath, "-e", script] }, {}, sink)
    await until(() => dataText(frames).includes("l199;"), 10_000)

    const data = frames.filter((frame) => frame.type === "event" && frame.name === "pty.data")
    expect(dataText(frames)).toBe(Array.from({ length: 200 }, (_, i) => `l${i};`).join(""))
    expect(data.length).toBeLessThan(100)
    let total = 0
    for (const frame of data) {
      const payload = frame.payload as { data: string; offset: number }
      total += Buffer.from(payload.data, "base64").byteLength
      expect(payload.offset).toBe(total)
    }
    expect(host.peek("t1::tab1").offset).toBe(total)
  })

  test("tracks the child's last OSC window title in list()", async () => {
    const host = makeHost()
    host.open(
      "t1::tab1",
      { ...SPEC, command: ["/bin/sh", "-c", `printf '\\033]2;first\\007'; printf '\\033]0;实时进程\\007'; cat`] },
      {},
      collector().sink,
    )
    await until(() => host.list()[0]?.title === "实时进程")
    const row = host.list()[0]
    expect(row).toMatchObject({ key: "t1::tab1", alive: true, title: "实时进程" })
    expect(typeof row?.pid).toBe("number")
    expect(row?.command[0]).toBe("/bin/sh")
  })

  test("open() reports created on fresh spawn, not on reattach", () => {
    const host = makeHost()
    expect(host.open("t1::tab1", SPEC, {}, collector().sink).created).toBe(true)
    expect(host.open("t1::tab1", SPEC, {}, collector().sink).created).toBe(false)
  })

  test("warm shell: adopted by a matching open, invisible otherwise", async () => {
    let started = 0
    const host = makeHost({ onSessionStart: () => started++ })
    host.warm(process.cwd(), "/bin/cat", 40, 10)
    expect(host.liveCount()).toBe(0)
    expect(host.list()).toEqual([])
    expect(started).toBe(0)

    const first = host.open("t1::tab1", { ...SPEC, command: ["/bin/cat"] }, {}, collector().sink)
    expect(first.created).toBe(true)
    expect(started).toBe(1)
    const second = host.open("t1::tab2", { ...SPEC, command: ["/bin/cat"] }, {}, collector().sink)
    expect(second.created).toBe(true)
    expect(second.pid).not.toBe(first.pid)

    const { frames, sink } = collector()
    host.open("t1::tab1", { ...SPEC, command: ["/bin/cat"] }, {}, sink)
    host.write("t1::tab1", "warm-adopt\n")
    await until(() => dataText(frames).includes("warm-adopt"))

    const spareBefore = host.liveCount()
    const other = host.open("t2::tab1", { ...SPEC, cwd: "/", command: ["/bin/cat"] }, {}, collector().sink)
    expect(other.created).toBe(true)
    expect(host.liveCount()).toBe(spareBefore + 1)

    await host.killAll()
    expect(host.liveCount()).toBe(0)
  })

  test("does not leak the outer terminal emulator identity to hosted children", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    withOuterTerminalIdentity(() => {
      host.open(
        "t1::env",
        {
          ...SPEC,
          command: [
            "/bin/sh",
            "-c",
            'printf "program=%s version=%s\\n" "${TERM_PROGRAM-unset}" "${TERM_PROGRAM_VERSION-unset}"; sleep 1',
          ],
        },
        {},
        sink,
      )
    })

    await until(() => dataText(frames).includes("program="))
    expect(dataText(frames)).toContain("program=unset version=unset")
  })

  test("answers OSC 10/11 queries even when no terminal client is attached", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    const probe = [
      "process.stdin.setRawMode?.(true)",
      "process.stdin.resume()",
      "let input = ''",
      "process.stdin.on('data', (chunk) => {",
      "  input += chunk.toString('latin1')",
      "  if (input.includes('\\x1b]10;rgb:1212/3434/5656\\x1b\\\\') && input.includes('\\x1b]11;rgb:abab/cdcd/efef\\x1b\\\\')) {",
      "    process.stdout.write('colors-ok')",
      "    process.exit(0)",
      "  }",
      "})",
      "process.stdout.write('\\x1b]10;?\\x1b\\\\\\x1b]11;?\\x1b\\\\')",
      "setTimeout(() => process.exit(2), 1000)",
    ].join(";")

    host.open(
      "t1::colors",
      {
        ...SPEC,
        command: [process.execPath, "--eval", probe],
        defaultColors: { foreground: "#123456", background: "#abcdef" },
      },
      {},
      sink,
    )

    await until(() => frames.some((frame) => frame.type === "event" && frame.name === "pty.exit"))
    expect(dataText(frames)).toContain("colors-ok")
    expect(host.list()[0]?.exit?.code).toBe(0)
  })
})

describe("viewer colors change", () => {
  test("a program in mode 2031 gets DSR 997 and its re-query answers the new colors", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    const probe = [
      "process.stdin.setRawMode?.(true)",
      "process.stdin.resume()",
      "let input = ''",
      "process.stdin.on('data', (chunk) => {",
      "  input += chunk.toString('latin1')",
      "  if (input.includes('\\x1b[?997;2n') && !input.includes('\\x1b]11;rgb')) process.stdout.write('\\x1b]11;?\\x1b\\\\')",
      "  if (input.includes('\\x1b]11;rgb:fafa/f9f9/f5f5\\x1b\\\\')) { process.stdout.write('light-ok'); process.exit(0) }",
      "})",
      "process.stdout.write('\\x1b[?2031hready')",
      "setTimeout(() => process.exit(2), 2000)",
    ].join(";")
    host.open(
      "t1::scheme",
      {
        ...SPEC,
        command: [process.execPath, "--eval", probe],
        defaultColors: { foreground: "#eae7df", background: "#141413" },
      },
      {},
      sink,
    )
    await until(() => dataText(frames).includes("ready"))
    const request = { type: "request", id: "1", name: "pty.colors" } as PtyRequest
    const deps = { ptys: host, writeFrame() {}, requestStop() {} }
    dispatchPtyRequest(
      { ...request, payload: { key: "t1::scheme", defaultColors: { foreground: "#1a1917", background: "#faf9f5" } } },
      {} as never,
      deps,
    )

    await until(() => frames.some((frame) => frame.type === "event" && frame.name === "pty.exit"))
    expect(dataText(frames)).toContain("light-ok")
  })
})

describe("foldOscTitle", () => {
  const ESC = "\x1b"
  const BEL = "\x07"

  test("captures a BEL- and an ST-terminated title in one chunk", () => {
    expect(foldOscTitle("", `${ESC}]0;bel${BEL}`)).toEqual({ title: "bel", carry: "" })
    expect(foldOscTitle("", `${ESC}]2;st${ESC}\\`)).toEqual({ title: "st", carry: "" })
  })

  test("last title in the chunk wins; no title closed → null", () => {
    expect(foldOscTitle("", `${ESC}]2;first${BEL}output${ESC}]0;second${BEL}`)).toEqual({
      title: "second",
      carry: "",
    })
    expect(foldOscTitle("", "plain output, no escapes").title).toBeNull()
    expect(foldOscTitle("", `text ${ESC}[0m more`)).toEqual({ title: null, carry: "" })
  })

  test("a title whose ST terminator splits across chunks is still captured", () => {
    const first = foldOscTitle("", `${ESC}]0;split-st${ESC}`)
    expect(first).toEqual({ title: null, carry: `${ESC}]0;split-st${ESC}` })
    expect(foldOscTitle(first.carry, "\\")).toEqual({ title: "split-st", carry: "" })
  })

  test("a title whose introducer splits across chunks is still captured", () => {
    const first = foldOscTitle("", `done${ESC}`)
    expect(first).toEqual({ title: null, carry: ESC })
    expect(foldOscTitle(first.carry, `]2;boot${BEL}`)).toEqual({ title: "boot", carry: "" })
  })
})

describe("default terminal color protocol", () => {
  test("recognizes BEL/ST queries and carries a split ST terminator", () => {
    expect(foldDefaultColorQueries("", "\x1b]10;?\x07\x1b]11;?\x1b\\")).toEqual({ slots: [10, 11], carry: "" })

    const first = foldDefaultColorQueries("", "\x1b]10;?\x1b")
    expect(first).toEqual({ slots: [], carry: "\x1b]10;?\x1b" })
    expect(foldDefaultColorQueries(first.carry, "\\")).toEqual({ slots: [10], carry: "" })
  })

  test("accepts only complete six-digit foreground/background pairs", () => {
    expect(parseTerminalDefaultColors({ foreground: "#EAE7DF", background: "#141413" })).toEqual({
      foreground: "#eae7df",
      background: "#141413",
    })
    expect(parseTerminalDefaultColors({ foreground: "#fff", background: "#141413" })).toBeNull()
    expect(parseTerminalDefaultColors({ foreground: "#eae7df" })).toBeNull()
  })
})
