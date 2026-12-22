import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hostedStartFailure } from "@sma1lboy/rove-core/engine/session/hosted-session-readiness.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { readPtyExitRecords } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const banner = "⚠ Engine exited (code 1). Check Settings → Engines and fix the launch command.\r\n"
const before = `Not logged in · Please run /login\r\n${banner}`

function host(now: string): HostedSessionRpc {
  return {
    request: async (_op: string, args: { sinceOffset?: number }) => ({
      data: Buffer.from(before + now)
        .subarray(args.sinceOffset ?? 0)
        .toString("base64"),
    }),
  } as unknown as HostedSessionRpc
}

beforeEach(() => {
  vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(join(tmpdir(), "start-failure-")))
})
afterEach(() => {
  vi.unstubAllEnvs()
})

it("a reopened session that is still starting is not blamed for the exit in its old scrollback", async () => {
  const launchedAt = Buffer.byteLength(before)
  const starting = await hostedStartFailure(host("installing…\r\n"), "t::tab-1", "claude", launchedAt)
  expect(starting.failure).toBeUndefined()
  expect(readPtyExitRecords()["t::tab-1#engine"]).toBeUndefined()

  const died = await hostedStartFailure(host(`panic: boom\r\n${banner}`), "t::tab-1", "claude", launchedAt)
  expect(died.failure).toMatchObject({ cause: "unknown", output: "panic: boom" })
  expect(readPtyExitRecords()["t::tab-1#engine"]).toMatchObject({ code: 1, vendor: "claude", atStart: true })
})

it("a message to an engine that was stopped earlier says it was stopped, not that it failed to start", async () => {
  const goodbye = "Resume this session with:\r\nclaude --resume 3f0c\r\n"
  const { reason } = await hostedStartFailure(host(`${goodbye}${banner.replace("1", "143")}`), "t::tab-1", "claude")
  expect(reason).toBe("Claude was stopped while it was running")
})
