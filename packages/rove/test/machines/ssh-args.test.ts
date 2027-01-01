import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  hubKeyPath,
  localDaemonSocketPath,
  localPtySocketPath,
  machineSocketDir,
  machineSshArgs,
} from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { describe, expect, it } from "vitest"

const HOME = "/tmp/rove-home"
const config: MachineConfig = { host: "narwhal", auth: { kind: "key" } }

const POSIX = process.platform !== "win32"

describe.skipIf(!POSIX)("machineSshArgs", () => {
  it("multiplexes one connection per machine and fails fast", () => {
    const argv = machineSshArgs("narwhal", config, { home: HOME })
    expect(argv).toContain("ConnectTimeout=10")
    expect(argv).toContain("ServerAliveInterval=15")
    expect(argv[0]).toBe("ssh")
    expect(argv).toContain("BatchMode=yes")
    expect(argv).toContain("ControlMaster=auto")
    expect(argv.join(" ")).toContain(`ControlPath=${HOME}/.rove/machines/narwhal/cm.`)
    expect(argv).toContain("StrictHostKeyChecking=accept-new")
    expect(argv.slice(-2)).toEqual(["--", "narwhal"])
  })

  it("keeps one connection per address, so a name given to another computer does not reuse the old one", () => {
    const used = (at: Partial<MachineConfig>) => {
      const there = { ...config, ...at }
      return [
        machineSshArgs("box", there, { home: HOME }).find((arg) => arg.startsWith("ControlPath=")),
        localDaemonSocketPath("box", HOME, there),
        localPtySocketPath("box", HOME, there),
      ]
    }
    expect(used({ label: "renamed" })).toEqual(used({}))
    const all = [{}, { host: "other" }, { user: "me" }, { port: 2222 }].flatMap(used)
    expect(new Set(all).size).toBe(all.length)
  })

  it("never learns a new host key for a machine whose key a person confirmed", () => {
    const argv = machineSshArgs("m", { ...config, strictHostKey: true }, { home: HOME })
    expect(argv).toContain("StrictHostKeyChecking=yes")
    expect(argv).not.toContain("StrictHostKeyChecking=accept-new")
  })

  it("passes an explicit port and identity file through", () => {
    const argv = machineSshArgs("m", { ...config, port: 2222, auth: { kind: "key", keyPath: "/k" } }, { home: HOME })
    expect(argv).toContain("-p")
    expect(argv[argv.indexOf("-p") + 1]).toBe("2222")
    expect(argv[argv.indexOf("-i") + 1]).toBe("/k")
  })

  it("offers this hub's own key to a machine registered without one", () => {
    const home = mkdtempSync(join(tmpdir(), "rove-hubkey-"))
    try {
      expect(machineSshArgs("m", config, { home })).not.toContain("-i")
      mkdirSync(dirname(hubKeyPath(home)), { recursive: true })
      writeFileSync(hubKeyPath(home), "")
      const argv = machineSshArgs("m", config, { home })
      expect(argv[argv.indexOf("-i") + 1]).toBe(hubKeyPath(home))
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe.skipIf(!POSIX)("machineSocketDir", () => {
  it("falls back to a short path when a socket inside it would not fit", () => {
    const deep = "/Users/someone/.rove/worktrees/rove-0aff3858ab76/ocelot/.scratch/opentui-visual-5473/home"
    const dir = machineSocketDir("narwhal", deep)
    expect(dir).not.toContain(deep)
    expect(Buffer.byteLength(`${dir}/daemon.01234567.sock`)).toBeLessThanOrEqual(100)
  })

  it("leaves room for the name ssh binds the master under before renaming it", () => {
    const home = "/Users/someone/i/rove/packages/rove/.dev-sandbox/named/rwmcp/home"
    const dir = machineSocketDir("win", home)
    expect(Buffer.byteLength(`${dir}/cm.01234567.0123456789abcdef`)).toBeLessThanOrEqual(100)
  })

  it("gives the same fallback every time — a client must find the same socket", () => {
    const deep = "/Users/someone/.rove/worktrees/rove-0aff3858ab76/ocelot/.scratch/opentui-visual-5473/home"
    expect(machineSocketDir("narwhal", deep)).toBe(machineSocketDir("narwhal", deep))
    expect(machineSocketDir("narwhal", deep)).not.toBe(machineSocketDir("other", deep))
  })
})
