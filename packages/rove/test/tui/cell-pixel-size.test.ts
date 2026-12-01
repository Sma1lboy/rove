import { describe, expect, it } from "vitest"
import { type CellQueryInput, parseCellPixelReply, queryCellPixelSize } from "../../src/tui/lib/cell-pixel-size.ts"

function fakeStdin(script: string | null, opts: { isRaw?: boolean; paused?: boolean } = {}) {
  const listeners: Array<(chunk: Buffer | string) => void> = []
  const calls: string[] = []
  let paused = opts.paused ?? true
  const stdin: CellQueryInput & { calls: string[] } = {
    isTTY: true,
    isRaw: opts.isRaw ?? false,
    calls,
    setRawMode(mode: boolean) {
      calls.push(`setRawMode(${mode})`)
      paused = false
    },
    resume() {
      calls.push("resume")
      paused = false
      if (script !== null) for (const l of [...listeners]) l(Buffer.from(script, "latin1"))
    },
    pause() {
      calls.push("pause")
      paused = true
    },
    isPaused: () => paused,
    on(_e, l) {
      listeners.push(l)
    },
    off(_e, l) {
      const i = listeners.indexOf(l)
      if (i >= 0) listeners.splice(i, 1)
    },
  }
  return { stdin, listeners }
}

function fakeStdout() {
  const written: string[] = []
  return { isTTY: true, written, write: (chunk: string) => written.push(chunk) }
}

describe("parseCellPixelReply", () => {
  it("reads HEIGHT then WIDTH, in the order the terminal sends them", () => {
    expect(parseCellPixelReply("\x1b[6;34;16t")).toEqual({ width: 16, height: 34 })
  })

  it("finds the reply amid unrelated bytes typed during the window", () => {
    expect(parseCellPixelReply("q\x1b[6;34;16tz")).toEqual({ width: 16, height: 34 })
  })

  it("reads a zeros answer as no capability, not as a zero-sized cell", () => {
    expect(parseCellPixelReply("\x1b[6;0;0t")).toBeNull()
    expect(parseCellPixelReply("\x1b[6;34;0t")).toBeNull()
  })

  it("is null for input that carries no reply at all", () => {
    expect(parseCellPixelReply("")).toBeNull()
    expect(parseCellPixelReply("\x1b[6;34;16")).toBeNull()
  })
})

describe("queryCellPixelSize", () => {
  it("writes CSI 16 t behind a DA1 fence and resolves the terminal's answer", async () => {
    const { stdin } = fakeStdin("\x1b[6;34;16t")
    const stdout = fakeStdout()
    expect(await queryCellPixelSize({ stdin, stdout })).toEqual({ width: 16, height: 34 })
    expect(stdout.written).toEqual(["\x1b[16t\x1b[c"])
  })

  it("settles on a bare DA1 reply — a terminal that ignored the size query has answered", async () => {
    const { stdin } = fakeStdin("\x1b[?62;22c")
    const started = Date.now()
    expect(await queryCellPixelSize({ stdin, stdout: fakeStdout(), timeoutMs: 5000 })).toBeNull()
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it("restores the raw mode and the paused state it found", async () => {
    const { stdin } = fakeStdin("\x1b[6;34;16t", { isRaw: false, paused: true })
    await queryCellPixelSize({ stdin, stdout: fakeStdout() })
    expect(stdin.calls).toEqual(["setRawMode(true)", "resume", "setRawMode(false)", "pause"])
  })

  it("leaves an already-raw, already-flowing stdin exactly as raw and flowing", async () => {
    const { stdin } = fakeStdin("\x1b[6;34;16t", { isRaw: true, paused: false })
    await queryCellPixelSize({ stdin, stdout: fakeStdout() })
    expect(stdin.calls).toEqual(["setRawMode(true)", "resume", "setRawMode(true)"])
  })

  it("assembles a reply split across chunks", async () => {
    const { stdin, listeners } = fakeStdin(null)
    const pending = queryCellPixelSize({ stdin, stdout: fakeStdout(), timeoutMs: 1000 })
    const [listener] = listeners
    listener?.(Buffer.from("\x1b[6;", "latin1"))
    listener?.(Buffer.from("34;", "latin1"))
    listener?.(Buffer.from("16t", "latin1"))
    expect(await pending).toEqual({ width: 16, height: 34 })
  })

  it("gives up on a terminal that never answers", async () => {
    const { stdin } = fakeStdin(null)
    expect(await queryCellPixelSize({ stdin, stdout: fakeStdout(), timeoutMs: 5 })).toBeNull()
    expect(stdin.calls.at(-1)).toBe("pause")
  })

  it("settles immediately on a zeros answer instead of waiting out the timeout", async () => {
    const { stdin } = fakeStdin("\x1b[6;0;0t")
    const started = Date.now()
    expect(await queryCellPixelSize({ stdin, stdout: fakeStdout(), timeoutMs: 5000 })).toBeNull()
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it("never touches a non-tty stdin or a redirected stdout", async () => {
    const piped = fakeStdin("\x1b[6;34;16t")
    piped.stdin.isTTY = false
    expect(await queryCellPixelSize({ stdin: piped.stdin, stdout: fakeStdout() })).toBeNull()
    expect(piped.stdin.calls).toEqual([])

    const redirected = fakeStdin("\x1b[6;34;16t")
    const file = { ...fakeStdout(), isTTY: false }
    expect(await queryCellPixelSize({ stdin: redirected.stdin, stdout: file })).toBeNull()
    expect(file.written).toEqual([])
  })
})
