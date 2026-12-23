import { HANDOFF_FDS_ENV } from "@sma1lboy/rove-daemon/daemon/pty/pty-handoff.ts"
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
await startPtyHostServer({
  socketPath,
  pidPath,
  freezeDir,
  idleExitMs: 60_000,
  log: (event, message) => console.log(`[${process.pid}] ${event}: ${message}`),
  handoffCommand: () => [process.execPath, import.meta.path, socketPath, pidPath, freezeDir],
  onStop: () => process.exit(0),
})
console.log(`[${process.pid}] ready`)
