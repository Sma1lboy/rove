import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  flushClientLog,
  installClientCrashHandlers,
  logClient,
  resetClientCrashHandlersForTest,
  setClientLogContext,
} from "@sma1lboy/rove-daemon/client/client-log.ts"
import { DEFAULT_LOG_ROTATE_CAP_BYTES } from "@sma1lboy/rove-daemon/daemon/infra/log-rotate.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("client-log", () => {
  describe("file write", () => {
    let home: string
    const prev = process.env.ROVE_HOME_DIR

    beforeEach(async () => {
      home = await mkdtemp(join(tmpdir(), "rove-clientlog-"))
      process.env.ROVE_HOME_DIR = home
    })

    afterEach(async () => {
      // biome-ignore lint/performance/noDelete: env must fully unset when it was unset pre-test (assigning undefined leaves the string "undefined").
      if (prev === undefined) delete process.env.ROVE_HOME_DIR
      else process.env.ROVE_HOME_DIR = prev
      await rm(home, { recursive: true, force: true })
    })

    it("appends to <home>/.rove/client.log, creating the dir if absent", async () => {
      setClientLogContext("ops")
      logClient("reconnect", "daemon socket closed")
      logClient("reconnect", "reconnected after 2 attempts")
      await flushClientLog()
      const contents = await readFile(join(home, ".rove", "client.log"), "utf8")
      const lines = contents.trim().split("\n")
      expect(lines).toHaveLength(2)
      expect(lines[0]).toContain("client ops [reconnect] ")
      expect(lines[0]).toContain("daemon socket closed")
      expect(lines[1]).toContain("reconnected after 2 attempts")
    })

    it("rotates client.log to .old once it's over the cap, then keeps appending fresh", async () => {
      const logPath = join(home, ".rove", "client.log")
      await mkdir(join(home, ".rove"), { recursive: true })
      await writeFile(logPath, "x".repeat(DEFAULT_LOG_ROTATE_CAP_BYTES + 1))

      setClientLogContext("ops")
      logClient("reconnect", "post-rotation line")
      await flushClientLog()

      const oldStat = await stat(`${logPath}.old`)
      expect(oldStat.size).toBe(DEFAULT_LOG_ROTATE_CAP_BYTES + 1)

      const contents = await readFile(logPath, "utf8")
      expect(contents).toContain("post-rotation line")
      const freshStat = await stat(logPath)
      expect(freshStat.size).toBeLessThan(DEFAULT_LOG_ROTATE_CAP_BYTES)
    })
  })

  describe("crash handlers", () => {
    afterEach(() => resetClientCrashHandlersForTest())

    it("registers one unhandledRejection + one uncaughtException handler", () => {
      const rejBefore = process.listenerCount("unhandledRejection")
      const excBefore = process.listenerCount("uncaughtException")
      installClientCrashHandlers()
      expect(process.listenerCount("unhandledRejection")).toBe(rejBefore + 1)
      expect(process.listenerCount("uncaughtException")).toBe(excBefore + 1)
    })

    it("is idempotent — a second install adds no further handlers", () => {
      installClientCrashHandlers()
      const rej = process.listenerCount("unhandledRejection")
      const exc = process.listenerCount("uncaughtException")
      installClientCrashHandlers()
      expect(process.listenerCount("unhandledRejection")).toBe(rej)
      expect(process.listenerCount("uncaughtException")).toBe(exc)
    })
  })
})
