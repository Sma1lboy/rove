import {
  PS_PROBE_TIMEOUT_MS,
  PsProbeUnavailableError,
  type PsProcess,
  psSnapshot,
  psSnapshotWith,
  shareInflight,
  terminalScopedPsArgv,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { enginePresence } from "@sma1lboy/rove-core/engine/session/session-engine-presence.ts"
import { describe, expect, it, onTestFinished, vi } from "vitest"

function neverExits(): { spawn: () => PsProcess; killed: () => number } {
  let kills = 0
  return {
    spawn: () => ({
      text: new Promise<string>(() => {}),
      kill: () => {
        kills++
      },
    }),
    killed: () => kills,
  }
}

const PS_LINE = "  100     1 /bin/zsh -ilc\n  200   100 claude --session-id abc\n"

describe("ps probe deadline", () => {
  it("gives up on a ps that never exits, and kills it", async () => {
    const stub = neverExits()
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const given = expect(psSnapshotWith(stub.spawn, 150)).rejects.toBeInstanceOf(PsProbeUnavailableError)
    await vi.advanceTimersByTimeAsync(149)
    expect(stub.killed()).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    await given
    expect(stub.killed()).toBe(1)
  })

  it("returns the output and leaves the child alone when ps answers", async () => {
    const stub = neverExits()
    const spawn = (): PsProcess => ({ text: Promise.resolve(PS_LINE), kill: stub.spawn().kill })
    expect(await psSnapshotWith(spawn, 150)).toBe(PS_LINE)
    expect(stub.killed()).toBe(0)
  })

  it("ships a deadline wide enough that a healthy ps never hits it", () => {
    expect(PS_PROBE_TIMEOUT_MS).toBeGreaterThanOrEqual(1_000)
    expect(PS_PROBE_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
  })
})

describe("engine presence when the probe cannot answer", () => {
  const hang = () => psSnapshotWith(neverExits().spawn, 100)

  it("reports unknown rather than inventing an absence", async () => {
    expect(await enginePresence(200, undefined, hang)).toEqual({ kind: "unknown" })
  })

  it("still walks to a real verdict when ps answers", async () => {
    const ok = async () => PS_LINE
    expect(await enginePresence(100, undefined, ok)).toEqual({ kind: "engine", vendor: "claude" })
    expect(await enginePresence(999, undefined, ok)).toEqual({ kind: "none" })
    expect(await enginePresence(null, undefined, ok)).toEqual({ kind: "none" })
  })

  it("keeps the write GATE closed on unknown — refusing is not the same as reporting", async () => {
    expect((await enginePresence(200, undefined, hang)).kind).not.toBe("engine")
  })
})

describe("a snapshot with no rows in it is a failed probe, not an empty machine", () => {
  const empty = (text: string) => (): PsProcess => ({ text: Promise.resolve(text), kill: () => {} })

  it("rejects on empty output", async () => {
    await expect(psSnapshotWith(empty(""), 150)).rejects.toBeInstanceOf(PsProbeUnavailableError)
  })

  it("rejects when nothing in the output parses as a process row", async () => {
    await expect(psSnapshotWith(empty("ps: unknown option -- A\n"), 150)).rejects.toBeInstanceOf(
      PsProbeUnavailableError,
    )
  })

  it("travels to the reporting caller as unknown, not as an absence", async () => {
    expect(await enginePresence(100, undefined, () => psSnapshotWith(empty(""), 150))).toEqual({ kind: "unknown" })
  })

  it("leaves a healthy ps untouched — one row is already an answer", async () => {
    expect(await psSnapshotWith(empty("  1     0 /sbin/launchd\n"), 150)).toBe("  1     0 /sbin/launchd\n")
    expect(await psSnapshotWith(empty(PS_LINE), 150)).toBe(PS_LINE)
  })
})

describe("overlapping snapshots", () => {
  it("run ps once, and the next caller after it settles gets a fresh one", async () => {
    let runs = 0
    let release: (text: string) => void = () => {}
    const snapshot = shareInflight(() => {
      runs++
      return new Promise<string>((resolve) => {
        release = resolve
      })
    })
    const page = [snapshot(), snapshot(), snapshot()]
    release("1 0 ps")
    expect(await Promise.all(page)).toEqual(["1 0 ps", "1 0 ps", "1 0 ps"])
    expect(runs).toBe(1)

    const later = snapshot()
    release("2 0 ps")
    expect(await later).toBe("2 0 ps")
    expect(runs).toBe(2)
  })
})

describe("terminal-scoped ps", () => {
  it.skipIf(process.platform === "win32")("reads one anchor's terminal, and the whole table for several", async () => {
    const ran: string[] = []
    vi.stubGlobal("Bun", {
      spawn: (argv: string[]) => {
        ran.push(argv.slice(0, 3).join(" "))
        return { stdout: argv.includes("tty=") ? "ttys003\n" : PS_LINE, kill: () => {} }
      },
    })
    onTestFinished(() => void vi.unstubAllGlobals())
    await psSnapshot([7, 7])
    expect(ran.splice(0)).toEqual(["ps -o tty=", "ps -t ttys003"])
    await psSnapshot([7, 8])
    expect(ran).toEqual(["ps -A -o"])
  })

  it("falls back to the whole table when the anchor has no terminal or none answered", () => {
    expect(terminalScopedPsArgv("??\n")).toBeNull()
    expect(terminalScopedPsArgv("?\n")).toBeNull()
    expect(terminalScopedPsArgv("")).toBeNull()
  })
})
