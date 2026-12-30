import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  daemonServiceNames,
  readServiceText,
  serviceInvocation,
  webServiceNames,
} from "@sma1lboy/rove-daemon/client/login-service.ts"
import { describe, expect, test } from "vitest"
import {
  launchdDaemonPlist,
  launchdPlist,
  systemdDaemonUnit,
  systemdUnit,
  windowsRunCommand,
} from "../../src/cli/daemon/daemon-autostart.ts"
import { WEB_SERVICE, webServiceCommand } from "../../src/cli/daemon/web-service.ts"

const ctx = {
  cli: ["/home/me/.bun/bin/bun", "/opt/my rove/rove-run.js"],
  env: { PATH: "/home/me/.bun/bin:/usr/bin" },
  logPath: "/home/me/.rove/daemon.log",
}

describe("daemon autostart", () => {
  test("the systemd unit runs a resident daemon with the installing shell's PATH and comes back after a crash", () => {
    const unit = systemdDaemonUnit(ctx)
    expect(unit).toContain("ExecStart=/home/me/.bun/bin/bun '/opt/my rove/rove-run.js' daemon start --resident")
    expect(unit).toContain("Environment=PATH=/home/me/.bun/bin:/usr/bin")
    expect(unit).toContain("Restart=on-failure")
    expect(unit).toContain("WantedBy=default.target")
  })

  test("the launchd agent starts once at login and is not kept alive, so a daemon restart is not fought", () => {
    const plist = launchdDaemonPlist({ ...ctx, env: { PATH: "/a&b" } })
    expect(plist).toContain("<string>--resident</string>")
    expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>")
    expect(plist).toContain("<string>/a&amp;b</string>")
    expect(plist).not.toContain("KeepAlive")
  })

  test("the web bridge's launchd agent runs rove --web and comes back when it dies, the way a phone keeps reaching it", () => {
    const plist = launchdPlist(ctx, WEB_SERVICE)
    expect(plist).toContain("<string>run.rove.web</string>")
    expect(plist).toContain("<string>--web</string>")
    expect(plist).toContain("<key>KeepAlive</key>")
  })

  test("a service file written for one Rove is read back and pointed at another, keeping the rest", () => {
    const next = ["/store/bun", "/store/it's here/rove-run.js"]
    const web = { ...WEB_SERVICE, args: ["--web", "--port", "7890"] }
    const texts = [systemdDaemonUnit(ctx), systemdUnit(ctx, web), launchdDaemonPlist(ctx), launchdPlist(ctx, web)]
    for (const text of [...texts, windowsRunCommand(ctx)]) {
      const read = readServiceText(text)
      expect(read?.invocation).toEqual(ctx.cli)
      const moved = read?.with(["/a/bun", "/a/rove-run.js"]) as string
      expect(readServiceText(moved)?.with(ctx.cli)).toBe(text)
    }
    for (const text of texts)
      expect(readServiceText(readServiceText(text)?.with(next) as string)?.invocation).toEqual(next)
    expect(readServiceText("[Service]\nExecStart=/usr/bin/tailscaled\n")).toBeNull()
  })

  test("a service of a Rove that Desktop brought starts the launcher, not one version's folder", () => {
    const home = mkdtempSync(join(tmpdir(), "rove-store-"))
    const core = [join(home, ".rove/core/0.9.400/bun"), join(home, ".rove/core/0.9.400/pkg/rove-run.js")]
    expect(serviceInvocation(core, home, "linux")).toEqual(core)
    mkdirSync(join(home, ".rove/core"), { recursive: true })
    writeFileSync(join(home, ".rove/core/rove"), "")
    expect(serviceInvocation(core, home, "linux")).toEqual([join(home, ".rove/core/rove")])
    expect(serviceInvocation(ctx.cli, home, "linux")).toEqual(ctx.cli)
    const unit = systemdDaemonUnit({ ...ctx, cli: serviceInvocation(core, home, "linux") })
    expect(readServiceText(unit)?.invocation).toEqual([join(home, ".rove/core/rove")])
  })

  test("a unit from before KillMode=process gets it when it is pointed elsewhere, so a restart ends no session", () => {
    const before = systemdDaemonUnit(ctx).replace("KillMode=process\n", "")
    expect(readServiceText(before)?.with(ctx.cli)).toBe(systemdDaemonUnit(ctx))
  })

  test("a second Rove home gets its own web service, so installing there leaves the default one alone", () => {
    expect(webServiceNames(undefined)).toEqual({ label: "run.rove.web", unit: "rove-web.service" })
    const other = webServiceNames("/tmp/other-home")
    expect(other.label).not.toBe("run.rove.web")
    expect(other.unit).not.toBe("rove-web.service")
    expect(webServiceNames("/tmp/other-home")).toEqual(other)
  })

  test("a second Rove home gets its own daemon autostart service names too", () => {
    expect(daemonServiceNames(undefined)).toEqual({
      label: "run.rove.daemon",
      unit: "rove.service",
      runValue: "Rove",
    })
    const other = daemonServiceNames("/tmp/other-home")
    expect(other.label).not.toBe("run.rove.daemon")
    expect(other.unit).not.toBe("rove.service")
    expect(other.runValue).not.toBe("Rove")
    expect(daemonServiceNames("/tmp/other-home")).toEqual(other)
  })

  test("webServiceCommand ignores --install=false and rejects conflicting lifecycle flags", async () => {
    expect(await webServiceCommand(["--install=false"])).toBe(false)
    await expect(webServiceCommand(["--install", "--stop"])).rejects.toThrow(/choose one/)
  })

  test("the Windows Run entry starts the daemon through the windowless launcher, quoting a path with spaces", () => {
    expect(windowsRunCommand({ ...ctx, cli: ["C:\\bun.exe", "C:\\Program Files\\rove\\rove-run.js"] })).toBe(
      'conhost.exe --headless C:\\bun.exe "C:\\Program Files\\rove\\rove-run.js" daemon autostart run',
    )
  })
})
