import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { switchFlag } from "@sma1lboy/rove-core/lib/argv.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env"
import { defaultDaemonLogPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { type AutostartContext, type LoginService, launchdPlist, systemdUnit } from "./daemon-autostart.ts"

export const WEB_SERVICE: LoginService = {
  description: "Rove web (rove --web)",
  launchdLabel: "run.rove.web",
  args: ["--web"],
  keepAlive: true,
}

const withFlags = (flags: readonly string[]): LoginService => ({
  ...WEB_SERVICE,
  args: [...WEB_SERVICE.args, ...flags],
})
export function serviceNames(roveHome: string | undefined): { label: string; unit: string } {
  if (!roveHome) return { label: WEB_SERVICE.launchdLabel, unit: "rove-web.service" }
  const tag = createHash("sha256").update(roveHome).digest("hex").slice(0, 8)
  return { label: `${WEB_SERVICE.launchdLabel}.${tag}`, unit: `rove-web-${tag}.service` }
}

const names = () => serviceNames(readRoveHomeDirEnv())

function servicePath(platform: NodeJS.Platform): string | null {
  if (platform === "linux") return join(homedir(), ".config", "systemd", "user", names().unit)
  if (platform === "darwin") return join(homedir(), "Library", "LaunchAgents", `${names().label}.plist`)
  return null
}

function run(cmd: string, args: readonly string[]): { ok: boolean; out: string } {
  const res = spawnSync(cmd, args, { encoding: "utf8" })
  return { ok: res.status === 0, out: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim() }
}

function context(): AutostartContext {
  const home = readRoveHomeDirEnv()
  return {
    cli: roveCliInvocation({ sameInstall: true }),
    env: { PATH: process.env.PATH ?? "", ...(home ? { ROVE_HOME_DIR: home } : {}) },
    logPath: join(dirname(defaultDaemonLogPath()), "bridge", "web.log"),
  }
}

const gui = () => `gui/${process.getuid?.() ?? 0}`

async function install(platform: NodeJS.Platform, flags: readonly string[]): Promise<string> {
  const path = servicePath(platform)
  if (!path) throw new Error(`no login service can be written on ${platform}; run \`rove --web\` in a terminal`)
  const existing = existsSync(path) ? readFileSync(path, "utf8") : null
  if (
    existing !== null &&
    !existing.includes(WEB_SERVICE.launchdLabel) &&
    !existing.includes(WEB_SERVICE.description)
  ) {
    throw new Error(`${path} exists and does not run rove --web; move it away first`)
  }
  const ctx = context()
  const bridge = await import("rove-bridge")
  const configPath = join(dirname(defaultDaemonLogPath()), "bridge", "config.json")
  const saved: unknown = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {}
  const savedConfig = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {}
  bridge.parseBridgeArgs(flags, {
    config: savedConfig,
    tailscale: () => ({ ipv4: "100.64.0.1", dnsName: null }),
  })
  if (!("relayServer" in savedConfig)) {
    bridge.saveRelayServer(configPath, bridge.DEFAULT_RELAY_SERVER)
  }
  mkdirSync(dirname(path), { recursive: true })
  mkdirSync(dirname(ctx.logPath), { recursive: true, mode: 0o700 })
  const service = { ...withFlags(flags), launchdLabel: names().label }
  writeFileSync(path, platform === "linux" ? systemdUnit(ctx, service) : launchdPlist(ctx, service))
  if (platform === "darwin") {
    run("launchctl", ["bootout", `${gui()}/${names().label}`])
    const load = run("launchctl", ["bootstrap", gui(), path])
    if (!load.ok) throw new Error(`wrote ${path}, but launchd did not load it: ${load.out}`)
  } else {
    const reload = run("systemctl", ["--user", "daemon-reload"])
    const enable = reload.ok ? run("systemctl", ["--user", "enable", "--now", names().unit]) : reload
    if (!enable.ok) throw new Error(`wrote ${path}, but systemd did not start it: ${enable.out}`)
  }
  return `rove --web now runs in the background and starts when you log in (${path}).\nLog: ${ctx.logPath}\nPair a phone in the page's Settings → Connectors → Phone, or from the link in the log.`
}

function uninstall(platform: NodeJS.Platform): string {
  const path = servicePath(platform)
  if (!path || !existsSync(path)) return "rove --web is not installed as a login service."
  if (platform === "darwin") run("launchctl", ["bootout", `${gui()}/${names().label}`])
  else run("systemctl", ["--user", "disable", "--now", names().unit])
  rmSync(path)
  if (platform === "linux") run("systemctl", ["--user", "daemon-reload"])
  return `Stopped and removed the rove --web login service (${path}).`
}

function stop(platform: NodeJS.Platform): string {
  const path = servicePath(platform)
  if (!path || !existsSync(path))
    return "rove --web is not installed as a login service; stop a terminal run with Ctrl-C."
  const res =
    platform === "darwin"
      ? run("launchctl", ["bootout", `${gui()}/${names().label}`])
      : run("systemctl", ["--user", "stop", names().unit])
  if (!res.ok && !/no such process|not loaded|could not find/i.test(res.out))
    throw new Error(`could not stop it: ${res.out}`)
  return "Stopped rove --web. It starts again at your next login, or now with `rove --web --start`; `--uninstall` removes it."
}

function start(platform: NodeJS.Platform): string {
  const path = servicePath(platform)
  if (!path || !existsSync(path)) return "rove --web is not installed as a login service: run `rove --web --install`."
  const res =
    platform === "darwin"
      ? run("launchctl", ["bootstrap", gui(), path])
      : run("systemctl", ["--user", "start", names().unit])
  if (!res.ok && !/already|input\/output error/i.test(res.out)) throw new Error(`could not start it: ${res.out}`)
  return `rove --web is running. Log: ${context().logPath}`
}

export class WebServiceUsageError extends Error {}

function parseLifecycleSwitch(args: readonly string[], flag: string): boolean {
  const value = switchFlag(args, flag)
  if (value === undefined) throw new WebServiceUsageError(`${flag} takes true or false`)
  return value
}

export async function webServiceCommand(args: readonly string[], platform = process.platform): Promise<boolean> {
  const doUninstall = parseLifecycleSwitch(args, "--uninstall")
  const doStop = parseLifecycleSwitch(args, "--stop")
  const doStart = parseLifecycleSwitch(args, "--start")
  const doInstall = parseLifecycleSwitch(args, "--install")
  const active = [
    doUninstall && "--uninstall",
    doStop && "--stop",
    doStart && "--start",
    doInstall && "--install",
  ].filter(Boolean) as string[]
  if (active.length > 1) {
    throw new WebServiceUsageError(`choose one of ${active.join(", ")}`)
  }
  if (doUninstall) {
    console.log(uninstall(platform))
    return true
  }
  if (doStop) {
    console.log(stop(platform))
    return true
  }
  if (doStart) {
    console.log(start(platform))
    return true
  }
  if (!doInstall) return false
  console.log(
    await install(
      platform,
      args.filter((arg) => arg !== "--install" && !arg.startsWith("--install=")),
    ),
  )
  return true
}
