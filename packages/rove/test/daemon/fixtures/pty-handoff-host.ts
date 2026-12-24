import { existsSync, readFileSync } from "node:fs"
import { HANDOFF_FDS_ENV } from "@sma1lboy/rove-daemon/daemon/pty/handoff/handoff.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"

const [socketPath, pidPath, freezeDir] = process.argv.slice(2) as [string, string, string]
if (process.env[HANDOFF_FDS_ENV] !== undefined && process.env.ROVE_TEST_FAIL_SUCCESSOR === "1") process.exit(3)
if (process.env.ROVE_TEST_REPEAT_TERMINAL === "1") {
  const candidates = PtyHost.prototype.handoffCandidates
  PtyHost.prototype.handoffCandidates = function () {
    const real = candidates.call(this)
    const fd = Math.max(...real.map((c) => c.fd))
    return real.map((c) => ({ ...c, fd }))
  }
}
if (process.env.ROVE_TEST_OLD_RECORDS === "1") {
  const adopt = PtyHost.prototype.adoptHandedOff
  PtyHost.prototype.adoptHandedOff = function (entries, ...rest) {
    const old = entries.map(({ record: { programStatusEvent: _, ...record }, fd }) => ({ record, fd }))
    return adopt.call(this, old, ...rest)
  }
}
const failFile = `${freezeDir}.fail`
const fail = existsSync(failFile) ? readFileSync(failFile, "utf8") : ""
if (fail && process.env[HANDOFF_FDS_ENV] !== undefined) {
  const adopt = PtyHost.prototype.adoptHandedOff
  PtyHost.prototype.adoptHandedOff = function (...args) {
    adopt.apply(this, args)
    if (fail === "exit") process.exit(4)
    if (fail === "slow") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)
    if (fail === "stall") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4000)
    if (fail === "error") throw new Error("cannot take over")
  }
}
await startPtyHostServer({
  socketPath,
  pidPath: fail === "bound" && process.env[HANDOFF_FDS_ENV] !== undefined ? freezeDir : pidPath,
  freezeDir,
  handoffTimeoutMs: 2500,
  idleExitMs: 60_000,
  log: (event, message) => console.log(`[${process.pid}] ${event}: ${message}`),
  handoffCommand: () => [process.execPath, import.meta.path, socketPath, pidPath, freezeDir],
  onStop: () => process.exit(0),
})
setInterval(() => Bun.gc(true), 50).unref()
console.log(`[${process.pid}] ready`)
