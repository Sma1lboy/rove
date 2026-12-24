import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it } from "vitest"

class QuietChild {
  static nextPid = -7000
  readonly pid = QuietChild.nextPid++
  readonly exited = new Promise<PtyExit>(() => {})
  constructor(readonly emit: (data: string) => void) {}
  write(): void {}
  resize(): void {}
  close(): void {}
  kill(): void {}
}

function harness(scrollbackCap = 4096) {
  const children: QuietChild[] = []
  const driver: PtyDriver = (request) => {
    const child = new QuietChild((data) => {
      request.onData(data)
      host.flushOutput()
    })
    children.push(child)
    return child as unknown as PtyChild
  }
  const host: PtyHost = new PtyHost({ driver, scrollbackCap })
  host.open(KEY, SPEC, {}, () => {})
  const child = children[0] as QuietChild
  const replay = () =>
    Buffer.from(host.open(KEY, SPEC, {}, () => {}, undefined, undefined, true).replay, "base64").toString("latin1")
  return { child, replay }
}

const KEY = "t1::tab-1"
const SPEC = { cwd: "/wt/t1", command: ["sh"], cols: 80, rows: 24 }
const sixel = (n: number) => `\x1bPq"1;1;8;6#1;2;100;0;0${"~".repeat(n)}\x1b\\`
const iterm = (n: number) => `\x1b]1337;File=inline=1:${"A".repeat(n)}\x07`

describe("PtyHost image replay", () => {
  it("a picture bigger than the text cap is still replayed after more text arrives", () => {
    const h = harness()
    h.child.emit(`before ${sixel(20_000)} after`)
    h.child.emit(`${iterm(30_000)}tail`)
    h.child.emit("x".repeat(1000))
    const replay = h.replay()
    expect(replay.includes(sixel(20_000))).toBe(true)
    expect(replay.includes(iterm(30_000))).toBe(true)
  })

  it("text still leaves the ring at the text cap, pictures or not", () => {
    const h = harness()
    h.child.emit(`old ${sixel(100)}`)
    for (let i = 0; i < 20; i++) h.child.emit("y".repeat(1000))
    expect(h.replay()).not.toContain("old")
  })

  it("pictures have their own cap, so the ring cannot grow without bound", () => {
    const h = harness()
    for (let i = 0; i < 40; i++) h.child.emit(`<${i}>${sixel(1024 * 1024)}`)
    const replay = h.replay()
    expect(replay.length).toBeLessThan(10 * 1024 * 1024)
    expect(replay.includes(`<39>${sixel(1024 * 1024)}`)).toBe(true)
    expect(replay.includes("<0>")).toBe(false)
  })

  it("a kept Kitty a=T comes back as transmit-only, so replay does not place it twice", () => {
    const h = harness(64)
    h.child.emit("\x1b_Ga=T,f=100,i=5,c=4,r=2;AAAA\x1b\\")
    for (let i = 0; i < 4; i++) h.child.emit("z".repeat(100))
    expect(h.replay()).toContain("\x1b_Ga=t,f=100,i=5,c=4,r=2;AAAA\x1b\\")
    expect(h.replay()).not.toContain("a=T")
  })

  it("keeps a chunked upload whose last chunk repeats a=T and carries no m (kitten icat)", () => {
    const h = harness(64)
    h.child.emit("\x1b_Ga=T,i=9,q=2,f=100,m=1;AAAA\x1b\\\x1b_Ga=T,q=2;BBBB\x1b\\")
    for (let i = 0; i < 4; i++) h.child.emit("z".repeat(100))
    expect(h.replay()).toContain("\x1b_Ga=t,i=9,q=2,f=100,m=1;AAAA\x1b\\\x1b_Ga=t,q=2;BBBB\x1b\\")
  })
})
