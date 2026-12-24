import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { ensureDaemonReachable, resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { defaultDaemonLogPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { shellQuote, xml } from "../../machines/reverse-tunnel.ts"

const CLI_NAME = ROVE_PRODUCT_NAME
const LAUNCHD_LABEL = "run.rove.daemon"
const SYSTEMD_UNIT = "rove.service"
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
const RUN_VALUE = "Rove"

export function daemonServiceNames(roveHome: string | undefined): { label: string; unit: string; runValue: string } {
  if (!roveHome) return { label: LAUNCHD_LABEL, unit: SYSTEMD_UNIT, runValue: RUN_VALUE }
  const tag = createHash("sha256").update(roveHome).digest("hex").slice(0, 8)
  return { label: `${LAUNCHD_LABEL}.${tag}`, unit: `rove-${tag}.service`, runValue: `${RUN_VALUE}-${tag}` }
}

const daemonNames = () => daemonServiceNames(readRoveHomeDirEnv())

export interface AutostartContext {
  readonly cli: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly logPath: string
}

export interface LoginService {
  readonly description: string
  readonly launchdLabel: string
  readonly args: readonly string[]
  readonly keepAlive: boolean
}

const DAEMON_SERVICE: LoginService = {
  description: "Rove daemon",
  launchdLabel: LAUNCHD_LABEL,
  args: ["daemon", "start", "--resident"],
  keepAlive: false,
}

export function systemdUnit(ctx: AutostartContext, service: LoginService): string {
  return [
    "[Unit]",
    `Description=${service.description}`,
    "",
    "[Service]",
    `ExecStart=${[...ctx.cli, ...service.args].map(shellQuote).join(" ")}`,
    ...Object.entries(ctx.env).map(([name, value]) => `Environment=${shellQuote(`${name}=${value}`)}`),
    `StandardOutput=append:${ctx.logPath}`,
    `StandardError=append:${ctx.logPath}`,
    "Restart=on-failure",
    ...(service.keepAlive ? ["RestartSec=10"] : []),
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n")
}

export function launchdPlist(ctx: AutostartContext, service: LoginService): string {
  const args = [...ctx.cli, ...service.args].map((a) => `    <string>${xml(a)}</string>`).join("\n")
  const env = Object.entries(ctx.env)
    .map(([name, value]) => `    <key>${xml(name)}</key>\n    <string>${xml(value)}</string>`)
    .join("\n")
  const keepAlive = service.keepAlive
    ? `
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>10</integer>`
    : ""
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${service.launchdLabel}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${env}
  </dict>
  <key>RunAtLoad</key>
  <true/>${keepAlive}
  <key>StandardOutPath</key>
  <string>${xml(ctx.logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(ctx.logPath)}</string>
</dict>
</plist>
`
}

export const systemdDaemonUnit = (ctx: AutostartContext): string => systemdUnit(ctx, DAEMON_SERVICE)

export const launchdDaemonPlist = (ctx: AutostartContext): string => launchdPlist(ctx, DAEMON_SERVICE)

export function windowsRunCommand(ctx: AutostartContext): string {
  const quote = (arg: string) => (/[\s"]/.test(arg) ? `"${arg}"` : arg)
  return ["conhost.exe", "--headless", ...[...ctx.cli, "daemon", "autostart", "run"].map(quote)].join(" ")
}

function servicePath(platform: NodeJS.Platform): string | null {
  const names = daemonNames()
  if (platform === "linux") return join(homedir(), ".config", "systemd", "user", names.unit)
  if (platform === "darwin") return join(homedir(), "Library", "LaunchAgents", `${names.label}.plist`)
  return null
}

function run(cmd: string, args: readonly string[]): { ok: boolean; out: string } {
  const res = spawnSync(cmd, args, { encoding: "utf8", windowsHide: true })
  return { ok: res.status === 0, out: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim() }
}

function context(): AutostartContext {
  const home = readRoveHomeDirEnv()
  return {
    cli: roveCliInvocation({ sameInstall: true }),
    env: { PATH: process.env.PATH ?? "", ...(home ? { ROVE_HOME_DIR: home } : {}) },
    logPath: defaultDaemonLogPath(),
  }
}

export function autostartEntry(platform: NodeJS.Platform = process.platform): string | null {
  const names = daemonNames()
  if (platform === "win32") {
    const query = run("reg.exe", ["query", RUN_KEY, "/v", names.runValue])
    return query.ok ? (/REG_SZ\s+(.*)$/m.exec(query.out)?.[1]?.trim() ?? names.runValue) : null
  }
  const path = servicePath(platform)
  return path && existsSync(path) ? path : null
}

export function enableAutostart(platform: NodeJS.Platform = process.platform): string {
  const ctx = context()
  const names = daemonNames()
  if (platform === "win32") {
    const add = run("reg.exe", [
      "add",
      RUN_KEY,
      "/v",
      names.runValue,
      "/t",
      "REG_SZ",
      "/d",
      windowsRunCommand(ctx),
      "/f",
    ])
    if (!add.ok) throw new Error(`could not write the Run entry: ${add.out}`)
    return `the daemon starts when you sign in to Windows (${RUN_KEY}\\${names.runValue})`
  }
  const path = servicePath(platform)
  if (!path) throw new Error(`no login service ${CLI_NAME} can write on ${platform}`)
  const service = { ...DAEMON_SERVICE, launchdLabel: names.label }
  const body = platform === "linux" ? systemdUnit(ctx, service) : launchdPlist(ctx, service)
  if (existsSync(path) && !readFileSync(path, "utf8").includes("daemon start")) {
    throw new Error(`${path} exists and does not start the ${CLI_NAME} daemon; move it away first`)
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
  if (platform === "darwin") return `the daemon starts when you log in (${path})`
  const reload = run("systemctl", ["--user", "daemon-reload"])
  const enable = reload.ok ? run("systemctl", ["--user", "enable", names.unit]) : reload
  if (!enable.ok) throw new Error(`wrote ${path}, but systemd did not enable it: ${enable.out}`)
  return `the daemon starts when you log in (${path}). To start it at boot, before any login: loginctl enable-linger $USER`
}

export function disableAutostart(platform: NodeJS.Platform = process.platform): boolean {
  const names = daemonNames()
  if (autostartEntry(platform) === null) return false
  if (platform === "win32") return run("reg.exe", ["delete", RUN_KEY, "/v", names.runValue, "/f"]).ok
  const path = servicePath(platform) as string
  if (platform === "linux") run("systemctl", ["--user", "disable", names.unit])
  rmSync(path)
  if (platform === "linux") run("systemctl", ["--user", "daemon-reload"])
  return true
}

export async function runAutostart(): Promise<void> {
  await ensureDaemonReachable((subcommand) => [...resolveRoveSpawn(subcommand), "--resident"])
}

export const AUTOSTART_USAGE = `Usage: ${CLI_NAME} daemon autostart [on|off]\n`

export async function autostartCommand(argv: readonly string[]): Promise<void> {
  const [action = "status", ...rest] = argv
  if (action === "--help" || action === "-h" || action === "help" || rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(AUTOSTART_USAGE)
    return
  }
  if (rest.length > 0 || !["status", "on", "off", "run"].includes(action)) {
    process.stderr.write(AUTOSTART_USAGE)
    process.exit(2)
  }
  if (action === "run") return runAutostart()
  try {
    if (action === "on") console.log(`${CLI_NAME} daemon: ${enableAutostart()}`)
    else if (action === "off") {
      console.log(
        disableAutostart()
          ? `${CLI_NAME} daemon: autostart is off. The running daemon was left alone.`
          : `${CLI_NAME} daemon: autostart was not on`,
      )
    } else {
      const entry = autostartEntry()
      console.log(`${CLI_NAME} daemon: autostart is ${entry ? `on (${entry})` : "off"}`)
    }
  } catch (err) {
    process.stderr.write(`${CLI_NAME} daemon: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  }
}
