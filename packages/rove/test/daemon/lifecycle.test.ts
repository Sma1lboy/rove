import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Readable, Writable } from "node:stream"
import { isProcessAlive, stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type EventedChild = {
  readonly pid?: number
  once(event: "exit", listener: () => void): void
  kill(signal: NodeJS.Signals): boolean
}

const standIn = (...args: string[]) =>
  spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", ...args], { stdio: "ignore" })

describe("stopDaemonProcess", () => {
  let dir: string
  let socketPath: string
  let pidPath: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-lifecycle-"))
    socketPath = join(dir, "daemon.sock")
    pidPath = join(dir, "daemon.pid")
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it("reports absent and is a no-op when nothing is running", async () => {
    const result = await stopDaemonProcess(socketPath, pidPath)
    expect(result).toEqual({ pid: null, method: "absent" })
  })

  it("removes a stale socket file even with no pidfile", async () => {
    writeFileSync(socketPath, "")
    const result = await stopDaemonProcess(socketPath, pidPath)
    expect(result.method).toBe("absent")
    expect(existsSync(socketPath)).toBe(false)
  })

  it("clears a pidfile that points at a dead process", async () => {
    const child = spawn("sleep", ["30"], { stdio: "ignore" }) as unknown as EventedChild
    const deadPid = child.pid as number
    await new Promise<void>((resolve) => {
      child.once("exit", () => resolve())
      child.kill("SIGKILL")
    })

    writeFileSync(pidPath, `${deadPid}\n`)
    const result = await stopDaemonProcess(socketPath, pidPath)

    expect(result.pid).toBe(deadPid)
    expect(result.method).toBe("absent")
    expect(existsSync(pidPath)).toBe(false)
  })

  it.each(["", " ", "0", "-1", "1.5", "abc"])("never signals for a pidfile of %j", async (body) => {
    writeFileSync(pidPath, body)
    const kill = vi.spyOn(process, "kill")
    try {
      const result = await stopDaemonProcess(socketPath, pidPath)
      expect(result).toEqual({ pid: null, method: "absent" })
      expect(kill).not.toHaveBeenCalled()
    } finally {
      kill.mockRestore()
    }
  })

  it("still stops a daemon whose pidfile holds a live pid", async () => {
    const child = standIn("daemon", "start") as unknown as EventedChild
    const livePid = child.pid as number
    writeFileSync(pidPath, `${livePid}\n`)

    const kill = vi.spyOn(process, "kill")
    try {
      const stopping = stopDaemonProcess(socketPath, pidPath)
      await vi.waitFor(() => expect(kill).toHaveBeenCalledWith(livePid, 0))
      child.kill("SIGKILL")
      const result = await stopping

      expect(result.pid).toBe(livePid)
      expect(result.method).toBe("graceful")
      expect(kill).toHaveBeenCalled()
    } finally {
      kill.mockRestore()
    }
  })
})

describe("stopDaemonProcess and a pid file whose number now belongs to something else", () => {
  it.each([
    ["an unrelated program", ["unrelated"], 0],
    ["another Rove process started after the file was written", ["pty-host"], 60_000],
  ])("does not signal %s and clears the stale file", async (_, args, fileAgeMs) => {
    const dir = mkdtempSync(join(tmpdir(), "rove-reused-pid-"))
    const pidPath = join(dir, "pty.pid")
    const other = standIn(...args)
    try {
      writeFileSync(pidPath, `${other.pid}\n`)
      const written = new Date(Date.now() - fileAgeMs)
      utimesSync(pidPath, written, written)

      const result = await stopDaemonProcess(join(dir, "pty.sock"), pidPath, { homeDir: dir, force: true })

      expect(result.method).toBe("absent")
      expect(isProcessAlive(other.pid as number)).toBe(true)
      expect(existsSync(pidPath)).toBe(false)
    } finally {
      other.kill("SIGKILL")
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe.skipIf(process.platform === "win32")("isProcessAlive", () => {
  it("reads an exited child nobody reaped as dead", async () => {
    const shell = spawn("sh", ["-c", "cat <&3 >/dev/null & echo $!; exec cat 3<&-"], {
      stdio: ["pipe", "pipe", "ignore", "pipe"],
    })
    const [stdin, stdout, , hold] = shell.stdio as unknown as [Writable, Readable, null, Writable]
    try {
      let out = ""
      stdout.on("data", (d) => {
        out += String(d)
      })
      stdin.write("parent-is-cat\n")
      await vi.waitFor(() => expect(out).toContain("parent-is-cat"))
      const zombie = Number(out.split("\n")[0])
      expect(isProcessAlive(zombie)).toBe(true)

      hold.end()
      await vi.waitFor(() => expect(isProcessAlive(zombie)).toBe(false))
      expect(() => process.kill(zombie, 0)).not.toThrow()
      expect(isProcessAlive(shell.pid as number)).toBe(true)
    } finally {
      shell.kill("SIGKILL")
    }
  })
})
