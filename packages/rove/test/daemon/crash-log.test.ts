import {
  formatCrashEntry,
  formatDaemonError,
  installDaemonCrashHandlers,
  resetDaemonCrashHandlersForTest,
} from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { afterEach, describe, expect, test } from "vitest"

afterEach(() => {
  resetDaemonCrashHandlersForTest()
})

describe("formatCrashEntry", () => {
  test("renders kind, ISO timestamp, and the error stack", () => {
    const at = new Date("2026-05-17T12:00:00.000Z")
    const line = formatCrashEntry("uncaughtException", new Error("kaboom"), at)
    expect(line).toContain("2026-05-17T12:00:00.000Z")
    expect(line).toContain("daemon uncaughtException")
    expect(line).toContain("kaboom")
    expect(line.endsWith("\n")).toBe(true)
  })

  test("survives a reason that cannot be JSON-stringified", () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => formatCrashEntry("unhandledRejection", circular)).not.toThrow()
  })
})

describe("formatDaemonError", () => {
  test("tags the line with the subsystem so daemon.log points at the failing area", () => {
    const at = new Date("2026-05-17T12:00:00.000Z")
    const line = formatDaemonError("plan-usage-poller", new Error("fetch failed"), at)
    expect(line).toContain("2026-05-17T12:00:00.000Z")
    expect(line).toContain("daemon error [plan-usage-poller]")
    expect(line).toContain("fetch failed")
    expect(line.endsWith("\n")).toBe(true)
  })
})

describe("installDaemonCrashHandlers", () => {
  test("is idempotent — a second call does not stack duplicate handlers", () => {
    resetDaemonCrashHandlersForTest()
    installDaemonCrashHandlers(() => {})
    const rejections = process.listenerCount("unhandledRejection")
    const exceptions = process.listenerCount("uncaughtException")

    installDaemonCrashHandlers(() => {})

    expect(process.listenerCount("unhandledRejection")).toBe(rejections)
    expect(process.listenerCount("uncaughtException")).toBe(exceptions)
  })

  test("the registered unhandledRejection handler logs through the injected sink", () => {
    const lines: string[] = []
    resetDaemonCrashHandlersForTest()
    const before = process.listeners("unhandledRejection")
    installDaemonCrashHandlers((l) => lines.push(l))
    const added = process.listeners("unhandledRejection").filter((h) => !before.includes(h))
    expect(added).toHaveLength(1)
    ;(added[0] as (reason: unknown) => void)(new Error("stray rejection"))
    expect(lines.some((l) => l.includes("unhandledRejection") && l.includes("stray rejection"))).toBe(true)
  })
})
