import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let dir: string
let fd: number

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-handoff-flush-"))
  writeFileSync(join(dir, "master"), "")
  fd = openSync(join(dir, "master"), "r")
})

afterEach(() => {
  closeSync(fd)
  rmSync(dir, { recursive: true, force: true })
})

function harness(): { host: PtyHost; emit: (text: string) => void } {
  let onData: ((data: string | Uint8Array) => void) | null = null
  const driver: PtyDriver = (request) => {
    onData = request.onData
    const child: PtyChild = {
      pid: process.pid,
      exited: new Promise<PtyExit>(() => {}),
      write: () => {},
      resize: () => {},
      close: () => {},
      kill: () => {},
      handoff: { fds: [fd], slavePath: "/dev/null", release: () => {} },
    }
    return child
  }
  return { host: new PtyHost({ driver }), emit: (text) => onData?.(Buffer.from(text)) }
}

describe("PtyHost live handoff", () => {
  it("hands the successor output that arrived after the candidates were taken", () => {
    const h = harness()
    h.host.open("t1::tab-1", { cwd: dir, command: ["/bin/cat"], cols: 80, rows: 24 }, {}, () => {})
    h.emit("before\r\n")
    const candidates = h.host.handoffCandidates()
    h.emit("first-late\r\n")
    h.emit("last-late\r\n")

    const [record] = h.host.holdForHandoff(candidates, () => openSync(join(dir, "master"), "r")).sessions

    const ring = Buffer.from(record?.ringB64 ?? "", "base64").toString("utf8")
    expect(ring).toContain("before")
    expect(ring).toContain("last-late")
    expect(record?.totalBytes).toBe(Buffer.byteLength(ring))
  })
})
