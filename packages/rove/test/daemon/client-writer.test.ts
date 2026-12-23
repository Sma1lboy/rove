import { callerOf } from "@sma1lboy/rove-daemon/daemon/runtime/client-connection.ts"
import { ClientWriter } from "@sma1lboy/rove-daemon/daemon/runtime/client-writer.ts"
import { describe, expect, it } from "vitest"

class FakeSocket {
  writes: string[] = []
  accept = true
  destroyed = false
  destroy(): void {
    this.destroyed = true
  }
  private drainListeners: Array<() => void> = []

  write(data: string): boolean {
    this.writes.push(data)
    return this.accept
  }

  once(event: "drain", listener: () => void): void {
    if (event === "drain") this.drainListeners.push(listener)
  }

  emitDrain(): void {
    const listeners = this.drainListeners
    this.drainListeners = []
    for (const listener of listeners) listener()
  }
}

describe("ClientWriter backpressure", () => {
  it("pauses when write() returns false and resumes (in order) on drain", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock)

    sock.accept = false
    writer.write("a\n", null)
    expect(sock.writes).toEqual(["a\n"])
    expect(writer.isPaused).toBe(true)

    writer.write("b\n", null)
    writer.write("c\n", null)
    expect(sock.writes).toEqual(["a\n"])
    expect(writer.pendingCount).toBe(2)

    sock.accept = true
    sock.emitDrain()
    expect(sock.writes).toEqual(["a\n", "b\n", "c\n"])
    expect(writer.isPaused).toBe(false)
    expect(writer.pendingCount).toBe(0)
  })

  it("replaces only superseded snapshots and preserves lifecycle order", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock, { highWaterMark: 12 })

    sock.accept = false
    writer.write("PAUSE", null)
    expect(writer.isPaused).toBe(true)

    writer.write("old01", "task.snapshot")
    writer.write("STOP!", null)
    writer.write("new02", "task.snapshot")
    expect(writer.dropped).toBe(1)
    expect(writer.pendingCount).toBe(2)

    sock.accept = true
    sock.emitDrain()

    expect(sock.writes).toEqual(["PAUSE", "STOP!", "new02"])
    expect(sock.writes).toContain("STOP!")
    expect(sock.writes).not.toContain("old01")
  })

  it("bounds critical responses even without an overflow callback", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock, { highWaterMark: 1024 })
    sock.accept = false
    writer.write("PAUSE", null)
    for (let i = 0; i < 100; i++) writer.write("x".repeat(1024), null)
    expect(sock.destroyed).toBe(true)
    expect(writer.pendingBytes).toBe(0)
    sock.emitDrain()
    expect(sock.writes).toEqual(["PAUSE"])
  })

  it("disconnects a critical-only slow stream instead of retaining an unbounded queue", () => {
    const sock = new FakeSocket()
    let overflows = 0
    let reported: { queuedBytes: number; frames: number; frameBytes: number } | undefined
    const writer = new ClientWriter(sock, {
      highWaterMark: 4,
      onOverflow: (info) => {
        overflows++
        reported = info
      },
    })

    sock.accept = false
    writer.write("PAUSE", null)
    writer.write("L1!!!", null)

    expect(overflows).toBe(1)
    expect(reported).toEqual({ queuedBytes: 5, frames: 1, frameBytes: 5 })
    expect(writer.pendingBytes).toBe(0)
    expect(writer.pendingCount).toBe(0)

    writer.write("L2!!!", null)
    expect(overflows).toBe(1)
    expect(writer.pendingCount).toBe(0)
  })

  it("keeps every delta for a paused client, and swaps a long backlog for one snapshot instead of leaving a gap", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock, { highWaterMark: 80 })
    sock.accept = false
    writer.write("PAUSE", null)
    writer.writeDelta("d1", "task.snapshot", () => "S1")
    writer.write("STOP!", null)
    writer.writeDelta("d2", "task.snapshot", () => "S2")
    sock.accept = true
    sock.emitDrain()
    expect(sock.writes).toEqual(["PAUSE", "d1", "STOP!", "d2"])

    sock.accept = false
    writer.write("PAUSE", null)
    for (let i = 0; i < 200; i++) writer.writeDelta(`<d${i}>`, "task.snapshot", () => `S${i}`)
    sock.accept = true
    sock.emitDrain()
    const after = sock.writes.slice(5)
    expect(sock.destroyed).toBe(false)
    const from = Number(after[0]?.slice(1))
    expect(after).toEqual([`S${from}`, ...Array.from({ length: 199 - from }, (_, i) => `<d${from + 1 + i}>`)])
  })

  it("large replies the client asked for do not disconnect it, but have a limit too", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock, { highWaterMark: 1024 })
    sock.accept = false
    writer.write("PAUSE", null)
    for (let i = 0; i < 8; i++) writer.write("x".repeat(1024), null, true)
    expect(sock.destroyed).toBe(false)
    writer.write("x", null, true)
    expect(sock.destroyed).toBe(true)
  })

  it("re-pauses mid-flush if the socket saturates again, losing nothing", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock)

    sock.accept = false
    writer.write("a\n", null)
    writer.write("b\n", null)
    writer.write("c\n", null)

    let served = 0
    const realWrite = sock.write.bind(sock)
    sock.write = (data: string): boolean => {
      realWrite(data)
      served++
      return served < 1
    }
    sock.emitDrain()
    expect(sock.writes).toEqual(["a\n", "b\n"])
    expect(writer.isPaused).toBe(true)
    expect(writer.pendingCount).toBe(1)

    sock.write = realWrite
    sock.accept = true
    sock.emitDrain()
    expect(sock.writes).toEqual(["a\n", "b\n", "c\n"])
    expect(writer.isPaused).toBe(false)
  })

  it("does not crash if the socket throws on write", () => {
    const sock = new FakeSocket()
    const writer = new ClientWriter(sock)
    sock.write = () => {
      throw new Error("EPIPE: socket destroyed")
    }
    expect(() => writer.write("a\n", null)).not.toThrow()
    expect(writer.isPaused).toBe(false)
    expect(writer.pendingCount).toBe(0)
  })
})

describe("hits sent while a verb runs", () => {
  it("wait for a slow reader, and are let go when it hangs up", async () => {
    const sock = new FakeSocket()
    const gone = new AbortController()
    const { progress } = callerOf({ writer: new ClientWriter(sock), gone }, {})
    const sent: string[] = []
    const send = (batch: string) => progress(batch).then(() => sent.push(batch))
    await send("one")
    sock.accept = false
    const two = send("two")
    await Promise.resolve()
    expect(sent).toEqual(["one"])
    sock.accept = true
    sock.emitDrain()
    await two
    sock.accept = false
    const three = send("three")
    gone.abort()
    await three
    expect(sent).toEqual(["one", "two", "three"])
    expect(sock.writes).toHaveLength(3)
  })
})
